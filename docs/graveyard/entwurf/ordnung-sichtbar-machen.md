# Entwurf: Explorer, Breadcrumb und Zugriffsanzeige im Editor

*Bauvorlage. Gebaut sind Stufe 1
([ADR 0101](../../adr/0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md))
und Stufe 2
([ADR 0102](../../adr/0102-explorer-with-favourites-and-a-list-view-bundles-and-roles-in-one-table.md)).*

<a id="tfx-08ae71b"></a>
## Das Wichtigste in Kürze

- **Problem:** Im Editor erkennt man kaum, in welchem Bundle und Ordner ein
  Abschnitt liegt. Wer ihn lesen, ändern und bestätigen darf, steht nur in den
  Einstellungen. Auch Notizen in ihren Ordnern sieht man nur dort.
- **Lösung:**
  1. **Zugriffsanzeige und Breadcrumb** (der Pfad als Folge anklickbarer Teile)
     auf der Notizseite und im Suchergebnis.
  2. **Explorer:** ein Baum aus Bundles, Ordnern und Notizen mit eigener Suche,
     in einem **Navigation Drawer** (Panel am linken Fensterrand, das
     ausgeblendet ist, bis man es öffnet).
  3. **Schlankere Einstellungen:** Was maintainer an Ordnern und Notizen tun,
     ist neu im Explorer.
- **Server:** ein neues Lesewerkzeug, `browse_notes`.

<a id="tfx-62a25ef"></a>
## Die Ebenen

```text
Ordner ohne Bundle    projekte            enthält nur Bundles, keine Notizen
└─ Bundle             └─ sonnenhalde      legt fest, wer Zugriff hat
   └─ Ordner             └─ (Ordner)      gliedert die Notizen des Bundles
      └─ Notiz              └─ planlauf.md      eine Datei
         └─ Abschnitt          └─ «Freigabe»    ab einer Überschrift
```

Bundles liegen nie ineinander. Der Zugriff hängt allein am Bundle: Alle Ordner,
Notizen und Abschnitte darin haben dieselben Rollen.

<a id="tfx-55b0c9f"></a>
## Wie es heute ist

1. **Der Zugriff ist nicht erkennbar.** Weder Suchergebnis noch Notizseite noch
   «Details» zeigen, welche Gruppen lesen, ändern und bestätigen dürfen. Man
   muss in die Einstellungen gehen und dort das Bundle suchen.
2. **«intern» wird leicht als Zugriff missverstanden.** Das Wort unter
   «Grundwerte» ist die Klassifizierung. Sie bestimmt, welches KI-Modell den
   Text verarbeiten darf, nicht welche Personen ihn lesen dürfen
   ([Glossar](../../glossary.md), «Klassifizierung»).
3. **Bundle und Ordner sind kaum zu unterscheiden.** In den Suchvorschlägen
   heissen beide «Wert». Ordner in einem Bundle und Ordner ausserhalb tragen
   denselben Tooltip (`packages/editor/src/lib/ui/FolderMark.tsx`).
4. **Der Pfad in der Liste ist am Ende gekürzt** (`packages/editor/src/styles.css`,
   Zeile 1244). Bei tiefen Ordnern fehlt der letzte Ordner, bei Notizen ohne
   Titel der Dateiname.
5. **Notizen in ihren Ordnern sieht man nur in den Einstellungen.** Der
   Ordnerbaum der Suche ist ein Filter und zeigt keine Notizen.
6. **Von der Notizseite kommt man nicht in den Ordner.** Der Pfad ist nicht
   anklickbar.
7. **Dateinamen sind nicht suchbar.** «Kontro» findet
   `geschaeftsleitung/baustellenkontrollen.md` nur, wenn das Wort auch in Titel
   oder Text steht.
8. **Eine Notiz ohne Titel heisst je nach Ort anders:** «ohne Titel»,
   Überschrift oder ganzer Pfad.
9. **Das Suchpanel nennt immer «⌘K»**, auch auf Windows, wo es Ctrl+K ist.

<a id="tfx-ae6b1e6"></a>
## Entschieden

| Thema | Entscheid |
| --- | --- |
| Zugriff | Anzeige im Kopf der Notizseite und im Suchergebnis |
| Explorer | Navigation Drawer mit Baum, Suche und Pfad |
| Suche im Explorer | Autovervollständigung über Bundle-, Ordner- und Dateinamen; der Text darf irgendwo im Namen stehen |
| Vorschau und Metadaten einer Notiz | nein; ein Klick öffnet die Notiz und schliesst den Drawer |
| Angaben zu Bundle und Ordner | ja: Rollen, Anzahl Notizen und Abschnitte |
| Icons | die bestehenden aus «Einstellungen → Bundles», unverändert |
| Neues Lesewerkzeug | `browse_notes`, wie [unten](#tfx-1c01171) beschrieben |
| Tastenkürzel | Explorer ⌘E auf macOS, Ctrl+E auf Windows und Linux; Kürzel für Explorer und Suche in den Einstellungen änderbar |
| ⌘E beim Bearbeiten | bleibt «Code», solange der Cursor im Texteditor steht |
| Verwalten | Ordner und Notizen im Explorer; Bundles und Rollen in den Einstellungen, vom Explorer aus verlinkt |
| Eingang | kein Ordner im Baum, aber am Bundle die Zeile «2 Notizen im Eingang». Die Suche findet diese Notizen, mit dem Vermerk «im Eingang» |
| Notizen ohne Titel | Listen zeigen den Dateinamen |
| Import | unverändert: Ein Titel, der gleich lautet wie die erste Überschrift, wird nicht gespeichert |
| Favoriten | im Browser gespeichert (Local Storage), in Stufe 2 |
| Listenansicht | Stufe 2, siehe [Begründung](#tfx-bee5591) |
| Einstellungen → Bundles | in Stufe 1 nur entfernen, was der Explorer kann; am Schluss ganz aufräumen |

<a id="tfx-8f9076c"></a>
## Zugriffsanzeige

Neben dem Pfad steht ein Button mit dem Leserkreis. Ein Klick öffnet ein
**Popover** (kleines Fenster direkt am Button).

```text
← Alle Notizen   grundlagen › versicherung.md   [ Lesen: alle ⌄ ]   Verschieben…
                                                ┌────────────────────────────────┐
                                                │ Zugriff über Bundle grundlagen │
                                                │ Lesen        alle              │
                                                │ Ändern       geschaeftsleitung │
                                                │ Bestätigen   geschaeftsleitung │
                                                │ ────────────────────────────── │
                                                │ Du darfst: lesen               │
                                                │ Gilt für alle Notizen in       │
                                                │ diesem Bundle.                 │
                                                │ Rollen je Bundle…              │
                                                └────────────────────────────────┘
```

- **Notizseite:** im Kopf. Er bleibt beim Scrollen und beim Bearbeiten stehen.
- **Suchergebnis:** derselbe Button in der Titelzeile jeder Notiz. Bei mehreren
  Gruppen steht die erste und die Anzahl weiterer: «Lesen: geschaeftsleitung, +1».
- **«Rollen je Bundle…»** öffnet die Einstellungen.
- **Daten:** `list_bundles` liefert die Rollen schon heute, und nur für Bundles,
  die die Person sehen darf
  ([ADR 0015](../../adr/0015-gesperrte-bundles-unsichtbar.md)).
- **Grenze:** Es stehen Gruppen da, nicht die Personen darin. Die kennt nur der
  Identity Provider (der Dienst für die Anmeldung).
- **Klassifizierung:** Ihr Tooltip sagt neu «bestimmt, welches KI-Modell den Text
  verarbeiten darf – nicht, wer ihn lesen darf».

<a id="tfx-d45f062"></a>
## Breadcrumb und Beschriftungen

- **Ort:** Notizseite und Titelzeile jeder Notiz im Suchergebnis.
- **Klick auf Bundle oder Ordner** öffnet den Explorer an dieser Stelle.
- **Wenig Platz:** Die mittleren Teile werden durch «…» ersetzt. Bundle und
  letzter Ordner bleiben stehen.
- **Titelzeile in der Liste:** Heute ist sie als Ganzes ein Button. Sie wird in
  mehrere Buttons aufgeteilt, weil HTML keinen Button in einem Button erlaubt.
- **Notizen ohne Titel:** Liste, Suchpanel, «Zuletzt geprüft», Einstellungen und
  Explorer zeigen den Dateinamen. Im Kopf der Notizseite bleibt «ohne Titel».
- **Suchvorschläge zu `ordner:`:** Rechts steht «Bundle» oder «Ordner» statt
  «Wert», davor das Icon. Bundles stehen zuerst. `bundle:` wirkt gleich wie
  `ordner:`.
- **Tooltips:**

| Ebene | Text |
| --- | --- |
| Bundle | «Bundle: legt fest, wer die Notizen darin lesen, ändern und bestätigen darf» |
| Ordner in einem Bundle | «Ordner: gliedert die Notizen eines Bundles» |
| Ordner ausserhalb jedes Bundles | «Ordner: enthält nur Bundles, keine Notizen» |

<a id="tfx-ea38ad4"></a>
## Explorer

```text
┌────────────────────────────────────┬─────────────────────────────┐
│ Explorer                         × │                             │
│ [ Bundle, Ordner oder Datei      ] │   Seite dahinter,           │
│                                    │   abgedunkelt,              │
│ ⌄ fachwissen                  1726 │   Layout unverändert        │
│   ⌄ anlagentyp-gebaeudetechnik  22 │                             │
│       energiemanagementsystem.md   │                             │
│       gebaeudeheizung.md   (offen) │                             │
│   › arbeitsschutz              670 │                             │
│ › geschaeftsleitung              7 │                             │
│     2 Notizen im Eingang           │                             │
│ › projekte                      39 │                             │
│ ────────────────────────────────── │                             │
│ fachwissen › anlagentyp-gebaeude…  │                             │
│ 22 Notizen · 204 Abschnitte        │                             │
│ Lesen: alle                        │                             │
│ Ändern: redaktion-fachwissen       │                             │
└────────────────────────────────────┴─────────────────────────────┘
```

Die Icons fehlen in der Skizze. Gebaut werden die bestehenden.

### Öffnen und schliessen

- **Öffnen:** Button ganz links in der Kopfzeile, Klick auf einen Teil des
  Breadcrumb, ⌘E / Ctrl+E, Befehl `/explorer` im Suchfeld.
- **Beim Öffnen** steht der Cursor im Suchfeld des Explorers.
- **Schliessen:** Notiz öffnen, Esc, Klick neben den Drawer oder auf ×.
- **Ungespeicherter Text:** Den Drawer zu öffnen ändert nichts daran. Erst wer
  eine andere Notiz öffnet, bekommt die bekannte Rückfrage.
- **Beim nächsten Öffnen** im selben Browser-Tab sind dieselben Ordner
  aufgeklappt (Session Storage). Pfade stehen nie in der URL, weil sie
  vertraulich sein können.

### Baum

- Er zeigt nur Bundles, die die Person lesen darf, auch leere.
- Ein Klick auf Bundle oder Ordner klappt auf oder zu und markiert die Zeile.
- Ein Klick auf eine Notiz öffnet sie.
- Die offene Notiz ist markiert, der Weg zu ihr aufgeklappt. Unter ihr stehen
  ihre Abschnitte; ein Klick darauf springt zum Abschnitt.
- Ein Ordner zeigt 50 Notizen, dann «Weitere 50».
- Er nutzt den bestehenden Baum mit seiner Tastaturbedienung
  ([ADR 0093](../../adr/0093-one-folder-tree-for-every-place-ark-tree-view-inbox-left-out.md)).

### Pfad und Angaben

Unten steht der Pfad der markierten Zeile. Ein Klick auf einen Teil markiert ihn
im Baum. Darunter stehen Anzahl Notizen und Abschnitte sowie die Rollen des
Bundles, in dem die Zeile liegt.

### Suche

- **Durchsucht** werden Namen und Pfade von Bundles und Ordnern sowie Dateiname,
  Pfad und Titel von Notizen. Text in Notizen findet weiterhin die normale Suche.
- **Regel** wie überall bei Ordnern: Jedes getippte Wort muss irgendwo vorkommen,
  Gross- und Kleinschreibung zählt nicht. Ein getipptes `*` wird ignoriert.
- **Reihenfolge:** zuerst Bundles und Ordner, dann Notizen; in jeder Gruppe zuerst
  Namen, die mit dem Wort beginnen, dann alphabetisch.
- **Menge:** höchstens 25 je Gruppe, danach «x weitere – tippe weiter».
- **Tastatur:** ↑ und ↓ wählen, Enter öffnet. Bei Bundle oder Ordner leert Enter
  die Suche und zeigt die Stelle im Baum.

```text
[ kontro                                         ]
  NOTIZEN
  geschaeftsleitung/baustellenkontrollen.md
  fachwissen/lueftungstechnik/kontrollierte-wohnraumlueftung.md
  …
```

### Verwalten

Das Menü «…» an der Zeile zeigt nur, was die Person dort darf.

| Zeile | Wer | Aktionen |
| --- | --- | --- |
| Bundle, Ordner | alle | «Hier suchen» |
| Bundle, Ordner | maintainer | «Neue Notiz hier…», «Unterordner anlegen…», «Notizen auswählen» |
| Ordner | maintainer | «Umbenennen…», «Zusammenlegen mit…», «Auflösen» |
| Bundle | alle | «Rollen je Bundle…» (öffnet die Einstellungen) |
| Bundle | admin | «Bundle verwalten…» (öffnet die Einstellungen) |

- **Notizen auswählen:** Erst dann erscheinen Checkboxen. Ein Klick auf eine Notiz
  wählt sie aus, statt sie zu öffnen. «Verschieben nach…» oder «Abbrechen»
  beendet die Auswahl.
- **Formulare und Vorschau** öffnen als Modal über dem Drawer. Verschoben wird wie
  heute: im selben Bundle, mit Vorschau und «Rückgängig», ohne Drag and drop
  ([ADR 0088](../../adr/0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md)).
- **«Neue Notiz hier…»** öffnet das bestehende Fenster mit gewähltem Ordner. Die
  Notiz wartet wie immer im Eingang des Bundles; der Ordner wird als
  vorgeschlagener Ort gespeichert. Der Server kann das schon
  (`packages/mcp-server/src/operations/inbox.ts`, `resolvePlacement`).

### Startseite

Unter den bestehenden Zeilen stehen die Bundles mit Icon und Anzahl Notizen,
höchstens zwölf, dann «alle zeigen». Ein Klick öffnet den Explorer an dieser
Stelle.

<a id="tfx-1c01171"></a>
## Das Werkzeug `browse_notes`

Es liest nur, steht nur Personen im Editor zur Verfügung und wird KI-Agenten
nicht angeboten.

| Eingabe | Bedeutung |
| --- | --- |
| `folder` | Notizen, die direkt in diesem Ordner liegen |
| `words` | Notizen, bei denen jedes Wort in Pfad oder Titel vorkommt |
| `offset`, `limit` | Seite; höchstens 100 Notizen je Aufruf |
| `fresh` | nach einer eigenen Änderung auf den neuen Stand warten, höchstens fünf Sekunden |

Genau eines von `folder` und `words` muss angegeben sein, sonst lehnt der Server
ab.

| Antwort | Bedeutung |
| --- | --- |
| `notes` | je Notiz: Pfad, Titel, ob es ein eigener Titel ist, Anzahl Abschnitte, ob sie im Eingang liegt |
| `total` | Anzahl passender Notizen |
| `below` | nur mit `folder`: Anzahl Notizen und Abschnitte in diesem Ordner und allen darunter, ohne Eingang |
| `behind` | der Index-Dienst hat die neuesten Änderungen noch nicht gelesen |

**Rechte:** Der Server filtert zuerst nach Bundles, die die Person lesen darf,
und zählt erst dann. Für einen Ordner in einem anderen Bundle antwortet er gleich
wie für einen Ordner, den es nicht gibt.

**Quelle:** das Verzeichnis in PostgreSQL, nicht die Dateien. Ist es noch nicht
bereit, antwortet der Server `directory_unavailable`, wie bei den anderen Listen.

**Geschwindigkeit:** unter 100 ms bei 2000 Notizen
([ADR 0029](../../adr/0029-leistungsziel-jeder-schritt-unter-100-ms.md)). Ob es
dafür einen zusätzlichen Index auf Pfad und Titel braucht, entscheidet die
Messung.

**Warum die heutigen Werkzeuge nicht reichen:**

| Werkzeug | Grund |
| --- | --- |
| `list_notes` | liest jede Datei unter dem Ordner von der Platte, bei `fachwissen` 1726; sucht nicht nach Namen |
| `find_sections` | liefert Abschnitte, dieselbe Notiz also mehrfach; durchsucht den Dateinamen nicht |
| `directory_overview` | kennt Ordner und Anzahl Notizen, aber keine Dateinamen und keine Anzahl Abschnitte |
| alle Namen beim Start laden | widerspricht [ADR 0024](../../adr/0024-editor-listen-vom-server-aus-dem-verzeichnis.md) |

<a id="tfx-e1d77ff"></a>
## Tastenkürzel

| Aktion | macOS | Windows, Linux |
| --- | --- | --- |
| Explorer öffnen und schliessen | ⌘E | Ctrl+E |
| Suche öffnen und schliessen | ⌘K | Ctrl+K |

- **Ausnahme:** Steht der Cursor im Texteditor eines Abschnitts, formatiert
  ⌘E / Ctrl+E weiterhin «Code». Den Explorer öffnet dort der Button.
- **Einstellungen → Konto → Tastenkürzel** (neu): Man klickt ins Feld und drückt
  die Tasten. «Zurücksetzen» stellt die Vorgabe wieder her.
- **Abgelehnt** wird mit Begründung: ein Kürzel ohne ⌘, Ctrl oder Alt; eines, das
  taflux schon verwendet; eines, das Browser nicht freigeben (zum Beispiel ⌘W).
- **Speicherort:** im Browser. So gilt je Gerät ein eigenes Kürzel.
- **Anzeige:** Tooltips, Suchpanel und Hilfe nennen das eingestellte Kürzel in der
  Schreibweise des Betriebssystems.
- **Zu prüfen in Block 3:** ob Chrome, Safari und Firefox ⌘E und ob Chrome, Edge
  und Firefox auf Windows Ctrl+E an taflux weitergeben. Das zeigt nur ein echter
  Browser; der Nutzer bekommt dafür eine kleine Testseite.

<a id="tfx-ac57797"></a>
## Einstellungen → Bundles

**Stufe 1:** Es verschwindet, was der Explorer kann, und erst, wenn er es kann.

| Entfällt hier, ist im Explorer | Bleibt |
| --- | --- |
| Notizen im Baum, Checkboxen, Verschieben | Bundles und Ordner ausserhalb von Bundles |
| Ordner in Bundles: anlegen, umbenennen, zusammenlegen, auflösen | Bundle anlegen, umbenennen, löschen, prüfen |
| | Leserkreis, neu ungekürzt und mit «alle» statt `everyone` |
| | Prüfung der Baumform, «Leere Bundles zeigen» |

Der Satz «Nur Navigation — kein eigener Leserkreis.» entfällt; die Tooltips
erklären die Zeilen.

**Zum Schluss (Stufe 2):** «Bundles» und «Rollen je Bundle» werden eine Tabelle
ohne Baum: eine Zeile je Bundle mit Rollen, Anzahl Notizen, letzter Prüfung und
einem Menü für admins. Ganz entfallen kann sie nicht: Ein admin verwaltet auch
Bundles, die er nicht lesen darf, und die zeigt der Explorer nicht.

<a id="tfx-bee5591"></a>
## Reihenfolge

### Stufe 1

| Block | Inhalt | Geprüft mit |
| --- | --- | --- |
| 1 | Zugriffsanzeige, Breadcrumb, Beschriftungen, Name von Notizen ohne Titel | gezielte Tests im Editor |
| 2 | `browse_notes` | Tests gegen PostgreSQL: Rechte, Eingang, Seiten, Sonderzeichen in der Suche; Messung bei 2000 Notizen |
| 3 | Explorer mit Baum, Suche, Pfad und Angaben; Tastenkürzel; Bundles auf der Startseite | Tests im Editor und im Browser (Chromium) |
| 4 | Verwalten im Explorer | bestehende Tests des Baums, auf den Explorer übertragen; Browser-Test |
| 5 | Einstellungen → Bundles kürzen | Tests der Einstellungen |

Bis Block 3 gebaut ist, sucht ein Klick auf den Breadcrumb in diesem Ordner.

**Ablauf:** Gebaut wird in der Arbeitskopie im Container. Nach jedem Block laufen
dort die betroffenen Tests, auch gegen PostgreSQL aus dem fertigen Abbild. Erst
nach Block 5 ruft der Nutzer `scripts/pruefungen.sh` auf.

### Stufe 2

1. **Favoriten** für Bundles, Ordner und Notizen, oben im Explorer; gespeichert im
   Browser, getrennt je Person. Bundles werden über ihre Kennung gemerkt, Notizen
   über die ihres ersten Abschnitts; sie überstehen damit Umbenennen und
   Verschieben. Ordner haben keine Kennung: Ein umbenannter Ordner fällt aus den
   Favoriten.
2. **Listenansicht** des Explorers: Inhalt *eines* Ordners statt Baum. Sie nutzt
   dieselben Daten, ist aber nicht fast ohne Aufwand zu haben: Sie braucht eigene
   Zeilen, eigene Tastaturbedienung mit einem Weg in den Ordner darüber, einen
   Umschalter und eigene Tests.
3. **«Suchen in»**: Auswahl von Bundle oder Ordner neben dem Suchfeld, gleich wie
   `ordner:`.
4. **«Neue Notiz» mit Ordnerauswahl** auch von der Startseite aus.
5. **Einstellungen → Bundles und Rollen je Bundle zusammenlegen**, als letzter
   Schritt.

<a id="tfx-5bf41dc"></a>
## Was an Konzept, ADRs und Tests zu ändern ist

- **Konzept, Titel einer Notiz:** «Ohne Titel zeigt der Editor ‹ohne Titel› …» wird
  zu «Ohne Titel zeigt der Kopf der Notizseite ‹ohne Titel›; Listen zeigen den
  Dateinamen.»
- **Konzept, Seitenmodell:** ein Satz zum Explorer, siehe
  [«Zuletzt entschieden»](#tfx-b0d601c), Punkt 2.
- **Neuer ADR** (auf Englisch) zu Explorer und `browse_notes`. Er hält auch die
  verworfenen Varianten mit Grund fest und sagt, was sich an ADR 0088 (Verwalten
  in den Einstellungen) und ADR 0093 (Eingang) ändert.
- **Test** `packages/editor/test/note-page.test.tsx`, Zeile 236: Er hält «ohne
  Titel» in der Liste fest und wird auf den Dateinamen umgeschrieben.
- **Texte** in allen vier Sprachen der Oberfläche.

<a id="tfx-b0d601c"></a>
## Zuletzt entschieden

Der Nutzer hat beides mit «ja» entschieden:

| # | Entscheid | Folge |
| --- | --- | --- |
| 1 | Die Suche nach Bundles, Ordnern und Dateien behandelt Umlaute gleich wie ihre Umschrift: «lüftung» findet `lueftungstechnik`. | Die gemeinsame Suchregel aus ADR 0093 ändert sich, also auch im Suchpanel und beim Verschieben. |
| 2 | Das Konzept bekommt im Seitenmodell den Satz: «Der Explorer öffnet auf jeder Seite als Navigation Drawer über der Seite; er ist keine Seitenleiste.» | «Notizseite ohne Seitenleiste» widerspricht dem Explorer nicht. |
