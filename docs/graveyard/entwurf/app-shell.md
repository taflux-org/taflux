# Entwurf: `App.tsx` zerlegen

**Stand:** Vom Nutzer genehmigt und gebaut; alle fünf Prüfungen grün. Der
Entscheid steht in
[ADR 0094](../../adr/0094-app-shell-split-into-src-shell-without-a-change-of-behaviour.md).
Die Zeilennummern unten beziehen sich auf `App.tsx` vor dem Umbau.

<a id="tfx-3df3ee1"></a>
## 1. Worum es geht

`packages/editor/src/App.tsx` hat 2287 Zeilen. Davon sind rund 2050 Zeilen
eine einzige Funktion, `Shell` (Zeile 187 bis 2256). Sie enthält:

- 30 `useState`, 16 `useEffect`, 13 der 14 `biome-ignore` der Datei;
- die ganze Navigation zwischen Startseite, Ergebnisseite, Notiz und
  Quarantäne-Eintrag;
- die Logik der Runs (Prüf-Durchgang und Quarantäne-Durchgang, also das
  Abarbeiten einer Liste mit ← →);
- das JSX (die Oberfläche) aller Seiten: Startseite, App-Bar,
  Ergebnisliste, Notizseite, acht Fenster.

Wer heute eine Zeile im Run ändert, muss 2000 Zeilen Kontext im Kopf
halten. Die Tests (`test/app-shell.test.tsx`, `sessions.test.tsx`,
`hits-and-keys.test.tsx` und weitere) rendern `App` als Ganzes und prüfen
nur, was man sieht und klickt. Das ist für einen Umbau günstig: Sie prüfen
das Verhalten, nicht den inneren Aufbau.

<a id="tfx-9db15c3"></a>
## 2. Ziel und Grenzen

**Ziel:** Jede Aufgabe der Shell steht in einer eigenen Datei, die man für
sich lesen kann. `App.tsx` hält nur noch den Zustand der Seite und verbindet
die Teile.

**Was sich nicht ändert:**

- Das Verhalten. Kein Knopf, kein Text, keine Tastenkombination, keine
  Reihenfolge von Aufrufen an den Server ändert sich.
- Die Tests. Kein bestehender Test wird angepasst. Wird einer rot, ist das
  ein Fehler im Umbau, nicht im Test (arbeitsweise.md, «Umgang mit Tests»).
- Die Kommentare, die ein «Warum» festhalten. Sie ziehen mit dem Code um.
  Zeilen zu sparen, indem man Begründungen löscht, ist kein Ziel.

**Zur Zahl der Zeilen, ehrlich gerechnet:** `App.tsx` schrumpft deutlich
(Ziel: unter 600 Zeilen). Über alle Dateien zusammen spart der Umbau nur,
wo heute Code doppelt steht (Abschnitt 5), geschätzt 150 bis 250 Zeilen.
Jede neue Datei bringt Imports und einen Kopfkommentar mit. Mehr Zeilen
spart nur ein Reducer für den Seitenzustand; er ist ein eigener Auftrag
(Abschnitt 9).

<a id="tfx-5b67834"></a>
## 3. Was heute in `Shell` steckt

Die Zeilen sind ungefähr; die Grenzen der Blöcke sind nicht überall scharf.

| Aufgabe | Zeilen heute (ca.) | wohin |
| --- | --- | --- |
| Hilfsfunktionen ausserhalb (`receiptTokenFromUrl`, `scrollTo`, `useWide`, `isTyping`) | 98–156 | `lib/ui/` |
| Zustand der Seite (`started`, `ctx`, `q`/`listQ`, `mode`, `sel`, `selQ`, `hits`, `session`) und `applyEntry` | 196–262, 332–358 | bleibt in `App.tsx` |
| Offene Fenster (8 Booleans: Einstellungen, Einordnen, Kanten, Vorschläge, Ausnahmen …) | 257–273 | `shell/use-windows.ts` |
| Toast (kurze Statusmeldung unten) | 280–288 | `shell/use-toast.ts` |
| Fokus beim Seitenwechsel, Fenstertitel | 360–418 | `shell/use-page-focus.ts` |
| Ergebnisliste: Liste nach Bedeutung und nach Wörtern, gemischte Liste, Quarantäne gefiltert | 427–503 | `shell/use-result-lists.ts` |
| Zahlen der Startseite aus `directory_overview` | 504–546 | `shell/use-result-lists.ts` |
| Vorschau im Suchfeld | 547–567 | Funktion in `shell/preview.ts` |
| `jump`, `pick`, `goCtx`, `openMine`, `start`, `hitsFor` | 569–720 | bleibt in `App.tsx` |
| **Runs:** Prüfung der Einträge beim Server, ← →, Ende des Runs, Nachladen, Einträge, die anderswo erledigt wurden | 722–935, 1424–1487, 1786–1804 | `shell/use-run.ts` + reine Funktionen in `lib/run.ts` |
| Notizseite: Zeilen der Prüfung, Ziele für Kanten, Text ausserhalb von taflux, Inhaltsverzeichnis, `renderDetail` | 937–1196 | `shell/DetailPage.tsx` |
| Ergebnisseite: wartet / leer, Scroll-Position je Verlaufseintrag, `resultList` | 1198–1273, 1557–1640 | `shell/ResultsPage.tsx`, `shell/use-list-scroll.ts` |
| Link zurück | 1274–1310 | Funktion in `shell/back-link.ts` |
| Treffer-Leiste, Alt+I, Alt+↑/↓, ⌘K | 1311–1417 | `shell/use-hit-bar.ts`, `shell/use-shortcuts.ts` |
| Befehle im Suchfeld («/») | 1488–1521 | `shell/command-actions.ts` |
| App-Bar: Ansichtsmenü, Marke, Sprache, Einstellungen, Konto | 1642–1785 | `shell/AppBar.tsx` |
| Startseite mit den Zeilen je Stapel | 1823–2010 | `shell/StartPage.tsx` |
| Hinweis «warten auf Prüfung», Toast | 2091–2117 | bleibt in `App.tsx` |
| Acht Fenster (NewNote, Ausnahmen, Kanten, Einordnen, Einstellungen …) | 2119–2254 | `shell/Windows.tsx` |
| `useListColumnUnderView` | 2258–2287 | `lib/ui/` |

<a id="tfx-37908e7"></a>
## 4. Aufteilung

Ein neuer Ordner `packages/editor/src/shell/`. Grund: Die Panels unter
`panels/` wissen nichts von Seiten; das steht so in `App.tsx` selbst (Zeile
368 f.: «its panel, which knows nothing of pages»). Die neuen Teile
wissen von Seiten, Verlauf und Runs. Gehörten sie nach `panels/`, wäre diese
Trennung aufgehoben. Nach `lib/` kommen nur Dinge, die nichts von der Shell
wissen (Hilfsfunktionen, reine Logik).

Geschätzte Grösse nach dem Umbau:

| Datei | Inhalt | ca. Zeilen |
| --- | --- | --- |
| `App.tsx` | `App`, Zustand der Seite, `jump` und die anderen Wege, Zusammenbau | 450–600 |
| `shell/use-run.ts` | Runs: Zustand beim Server, Schritte, Ende, Nachladen | 220 |
| `lib/run.ts` | reine Funktionen der Runs: `waits`, `stepTarget`, Text am Ende | 80 |
| `shell/StartPage.tsx` | Startseite, Zeilen je Stapel aus einer Liste | 140 |
| `shell/AppBar.tsx` | App-Bar, Ansichtsmenü, Sprachmenü | 170 |
| `shell/ResultsPage.tsx` | Ergebnisseite mit Liste und Leerzustand | 160 |
| `shell/DetailPage.tsx` | Notiz, Quarantäne-Eintrag, Datei ausserhalb taflux, unbekannter Abschnitt | 260 |
| `shell/Windows.tsx` | die acht Fenster | 130 |
| `shell/use-result-lists.ts` | Listen, gemischte Liste, Quarantäne, Zahlen | 170 |
| `shell/use-hit-bar.ts`, `use-shortcuts.ts`, `use-page-focus.ts`, `use-list-scroll.ts`, `use-toast.ts`, `use-windows.ts` | je eine Aufgabe | je 30–70 |
| `shell/back-link.ts`, `preview.ts`, `command-actions.ts` | reine Funktionen | je 30–60 |
| `lib/ui/use-wide.ts`, `lib/ui/keys.ts` (`isTyping`), `lib/ui/scroll-to.ts`, `lib/ui/use-list-column.ts` | Hilfen ohne Wissen über die Shell | je 15–35 |

**Wie die Teile verbunden werden:** über Props, nicht über einen neuen
React Context. Ein Context würde verstecken, was eine Komponente braucht;
die Props zeigen es an der Aufrufstelle. Die Ausnahme bleibt, wie sie ist:
`LeaveGuardProvider` und `SectionLinkContext` gibt es schon.

<a id="tfx-19f4f46"></a>
## 5. Wo wirklich Code doppelt steht

1. **Zeilen der Startseite** (Zeile 1859–1985): neun fast gleiche Blöcke
   «Zahl — Grund — Knopf». Eine Komponente `StackLine` ersetzt sie.
2. **Notiz aus einem Fenster öffnen** (Zeile 2126, 2141, 2156, 2170,
   2237, dazu die zuletzt geprüften Abschnitte auf der Startseite, Zeile
   1994): sechsmal derselbe Ablauf «Fenster schliessen, Startseite
   verlassen, Ansicht ‹Alle Notizen›, Abschnitt öffnen», zweimal zusätzlich
   «erster Abschnitt der Note beim Server erfragen» (Zeile 2215, 2245).
   Eine Funktion `openFromWindow`.
3. **Zur Startseite** steht zweimal gleich: in `goBack` (Zeile 1301) und
   im Knopf der Marke (Zeile 1707). Eine Funktion `goHome`.
4. **Drei Tastatur-Listener** (Alt+I, Alt+↑/↓, ⌘K, Zeile 1357–1410) mit
   demselben Gerüst «anmelden, prüfen, abmelden». Ein Hook
   `useDocumentKeydown`.
5. **`reviewPage`** (Zeile 1434) baut `since` noch einmal selbst, obwohl
   `reviewSince` (Zeile 292) denselben Wert hat.
6. **`waitingRowsForNote`** (Zeile 948) ist nur ein zweiter Name für
   `noteRows`.

<a id="tfx-aadc040"></a>
## 6. Reihenfolge der Umsetzung

1. **Hilfen nach `lib/ui/`** (`useWide`, `isTyping`, `scrollTo`,
   `useListColumnUnderView`). Rein mechanisch.
2. **Reine Funktionen herausziehen:** `lib/run.ts`, `back-link.ts`,
   `preview.ts`, `command-actions.ts`. Unit Tests (Tests einer einzelnen
   Funktion ohne Oberfläche) für `lib/run.ts` und `back-link.ts`
   (Abschnitt 9, Punkt 4).
3. **JSX in Komponenten:** `StartPage`, `AppBar`, `Windows`,
   `ResultsPage`, `DetailPage`. Dabei die Doppelungen aus Abschnitt 5.
4. **Hooks:** `use-run`, `use-result-lists`, `use-hit-bar`,
   `use-shortcuts`, `use-page-focus`, `use-list-scroll`, `use-toast`,
   `use-windows`.

<a id="tfx-5c03b3d"></a>
## 7. Risiken

- **Reihenfolge der Effekte.** React führt die `useEffect` einer Komponente
  in der Reihenfolge aus, in der sie stehen, auch wenn sie in eigenen Hooks
  stecken. Zwei Effekte hängen voneinander ab: die Prüfung der Run-Einträge
  beim Server (Zeile 741) und die Reaktion, wenn der gezeigte Eintrag
  anderswo erledigt wurde (Zeile 896). Der Hook der Runs wird darum an der
  Stelle aufgerufen, an der die Effekte stehen.
- **Absichtlich unvollständige Abhängigkeiten.** Acht Effekte in `Shell`
  laufen nur bei bestimmten Änderungen
  (`biome-ignore lint/correctness/useExhaustiveDependencies`). Ihre Listen
  ziehen Wort für Wort mit um, mit ihrem Grund.
- **Stabile Funktionen über `useRef`.** `jump` liest `selRef`,
  `noteFileRef` und `ctxRef`, damit es sich nicht bei jedem Render ändert.
  Das bleibt erhalten, sonst melden sich die Tastatur-Listener bei jedem
  Render neu an.
- **`biome-ignore` wandern mit.** Sie erscheinen im Diff als neue Zeilen in
  neuen Dateien und brauchen nach arbeitsweise.md («Kommentare im Code»)
  die Genehmigung des Nutzers.

<a id="tfx-78bc450"></a>
## 8. Befunde beim Lesen

- **Verweise ins Leere.** Der Kopfkommentar nennt «editor-ux-konzept-18»
  (Zeile 75), zwei Kommentare «entwurf-seitenmodell.md» (Zeile 200, 354);
  dazu kommen Abschnittsnummern wie «§4.4» aus diesem Dokument. Keines der
  beiden Dokumente war je in git; das Konzept hat einen Abschnitt
  «Seitenmodell: Suche, Ergebnisse, Notiz», aber ohne diese Nummern und
  ohne Anker. Dieselben Verweise stehen in 22 weiteren Dateien des Editors
  (Code und Tests); sie sind nicht Teil dieses Auftrags.
- **Ein verwaister Kommentar.** Der JSDoc-Kommentar «After a confirmation
  in the review view, opens … the next section» (Zeile 723–727) steht über
  dem Block der Runs, gehört aber zu `onConfirmed` (Zeile 910).
- **Geschichte in Kommentaren.** Fünf Kommentare erzählen, wie es früher
  war (Zeile 305, 325, 952, 998, 1090: «Until Stufe 4 …», «before beside
  the path …»). Das widerspricht arbeitsweise.md («Kein Datum und keine
  Geschichte»).

<a id="tfx-e5d0a61"></a>
## 9. Entschieden

Der Nutzer ist allen Empfehlungen gefolgt:

1. **Kein Reducer für den Seitenzustand in diesem Auftrag.** Er wird ein
   eigener Auftrag danach.
2. **Neuer Ordner `src/shell/`** für die Teile, die von Seiten, Verlauf und
   Runs wissen.
3. **Kommentare werden beim Umziehen bereinigt:** Der Teil, der erzählt,
   wie es früher war, fällt weg; was der Code heute tut und warum, bleibt.
   Verweise auf Dokumente, die es nicht gibt, werden gestrichen.
4. **Unit Tests nur für die Runs (`lib/run.ts`) und den Link zurück
   (`shell/back-link.ts`)**, je wenige Tests für die Grenzfälle.
5. **Die acht Booleans der Fenster bleiben getrennt.** Zwei Fenster dürfen
   weiterhin gleichzeitig offen sein.

Nach dem Bau, ebenfalls vom Nutzer entschieden:

6. **Mehr Zeilen insgesamt werden hingenommen.** Die Schätzung in
   Abschnitt 2 war falsch: `App.tsx` hat noch 876 statt 2287 Zeilen, alle
   betroffenen Dateien zusammen aber 3048 statt 2287. Mehr sind es wegen
   der Imports je Datei, eines Kopfkommentars je Datei und der
   ausgeschriebenen Props. Die kleinsten Dateien zusammenzulegen hätte etwa
   60 Zeilen gespart und wurde verworfen.
7. **Die neun umgezogenen `biome-ignore` sind genehmigt**, Wortlaut
   unverändert. Fünf `noNonNullAssertion` fielen weg, weil der Code den
   Wert jetzt selbst prüft.
