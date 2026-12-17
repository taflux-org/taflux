# Ordnerbaum und Ordnerwahl: eine Darstellung für alle Stellen

*So ist dieses Dokument zu lesen: §1 beschreibt, was heute im Editor steht.
§2 hält fest, was der Nutzer entschieden hat. §3 bis §7 beschreiben, wie
gebaut wird. §8 sagt, was verworfen ist und warum. Was noch offen ist,
steht in §9.*

<a id="tfx-ba6e585"></a>
## 0. Kurz

Der Editor zeigt Ordner heute an fünf Stellen auf vier verschiedene Arten.
Zwei Funktionen bauen daraus einen Baum, jede auf ihre Art. Dieses Vorhaben
macht daraus:

- **ein Modell** in `packages/editor/src/lib/folder-tree.ts`;
- **eine Baum-Komponente** `FolderTreeView` auf der Tree View von Ark UI
  (`@ark-ui/react/tree-view`, schon installiert);
- **eine Auswahl-Komponente** `FolderPicker` für jede Stelle, an der man
  einen Ordner wählt: Ist das Feld leer, zeigt sie den Baum. Ist etwas
  getippt, zeigt sie die Treffer als flache Liste, so schnell wie heute
  beim Verschieben;
- **eine Suchregel** für alle Stellen;
- **eigene Icons** für Bundle, Ordner und Notiz statt ◆ und ▫.

Die Datenquellen bleiben getrennt. Die Komponenten laden nichts selbst
(§3).

<a id="tfx-c7613fe"></a>
## 1. Heute

| Stelle | Datei | Aussehen | Daten |
| --- | --- | --- | --- |
| Filter-Panel, Ordner | `SearchField.tsx`, `FolderTree` | flache Liste, immer ganz aufgeklappt, eingerückt nach Tiefe; ein Klick setzt `ordner:` | `directory_overview` → `folderTree()` in `corpus.ts` |
| Einstellungen → Bundles | `BundleTree.tsx` | aufklappbar (▸/▾), ◆ Bundle, ▫ Ordner, Zahl, Leserkreis, Menü «…», Notizen mit Checkbox, Filter auf den Ordnernamen | `list_bundles` → `buildTree()` in `folder-tree.ts` |
| Ziel beim Verschieben im Baum | `BundleTree.tsx`, `TargetForm` | flache Liste mit Radio-Knöpfen und vollen Pfaden, Filter | Knoten aus `buildTree` |
| Ablegen aus dem Eingang | `InboxFiling.tsx` | flache Liste mit Radio-Knöpfen, ◆/▫, Leserkreis | `list_bundles` |
| Notiz verschieben | `MoveNote.tsx` | Combobox (Eingabefeld mit Vorschlägen) über `TermCombobox` | `list_bundles` |

Befunde:

- `bundleOf` in `BundleTree.tsx` und `ownerOf` in `folder-tree.ts` tun
  dasselbe: Sie suchen das Bundle, in dem ein Pfad liegt.
- Die Zahl bedeutet nicht überall dasselbe. Im Filter zählt sie die
  lesbaren Notizen im Ordner und darunter. In den Einstellungen zählt sie
  die Notizen dieses Bundles, ohne die Bundles darin, aber mit dem Eingang
  (`packages/mcp-server/src/operations/bundles.ts`, `own`).
- Der Filter kennt den Unterschied zwischen Bundle und Ordner nicht, weil
  `directory_overview` ihn nicht liefert. ADR 0088 verlangt aber, dass
  beide verschieden aussehen ([ADR 0088](../../adr/0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md)).
- `BundleTree.tsx` verzichtet bewusst auf einen ARIA-Baum: «ein Baum
  verspricht Pfeiltasten, hier geht Tab von Knopf zu Knopf». Mit der Tree
  View von Ark bekommt der Baum die Pfeiltasten; der Grund fällt weg.
- Warum «Notiz verschieben» schnell ist: `filterTerms`
  (`TermCombobox.tsx`) sucht den getippten Text irgendwo im ganzen Pfad.
  Der Fokus bleibt im Eingabefeld (`aria-activedescendant`), die
  Pfeiltasten verschieben nur die Markierung, und jede Zeile ist ein
  Treffer.

<a id="tfx-5d6dabb"></a>
## 2. Entschieden

Vom Nutzer im Gespräch entschieden:

1. **`directory_overview` liefert eine Liste `bundles`**: die Pfade der
   Bundles, die die Person lesen darf, in derselben Schreibweise wie die
   Ordner in `folders`. Der Nutzer hat diese Änderung an der Schnittstelle
   des Werkzeugs ausdrücklich erlaubt
   ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../../arbeitsweise.md#tfx-4f13e81)).
   Zuerst war ein Feld `bundle: true` je Ordner entschieden. Das reicht
   nicht: `folders` nennt nur Ordner, in denen direkt Notizen liegen. Ein
   Bundle, dessen Notizen alle in Unterordnern liegen, steht dort nicht und
   hätte kein Feld bekommen.
2. **Der Baum im Filter-Panel ist zugeklappt.** Offen ist nur der Pfad zum
   gewählten Ordner. Wie Liste und Baum beim Tippen zusammenspielen, steht
   in §6.
3. **Tastatur im Baum der Einstellungen:** Die Pfeiltasten wechseln die
   Zeile. Die Leertaste hakt eine Notiz an, Enter öffnet sie. Das Menü «…»
   öffnet sich per Klick und mit der Kontextmenü-Taste bzw. Shift+F10; es
   erscheint, sobald die Zeile den Fokus hat.
4. **Eine Bedeutung für die Zahl:** Überall zählt sie die Notizen, die die
   Person lesen darf, in diesem Ordner und in allen darunter, ohne den
   Eingang. Darf die Person ein Bundle nicht lesen, steht «—» wie heute.
   **Die Eingangsordner** (`<bundle>/inbox`) erscheinen darum auch im
   Filter-Panel nicht mehr als Zeilen, wie schon in den Einstellungen. Der
   allgemeine Eingang (das Bundle `inbox`) ist ein Bundle und bleibt eine
   Zeile, wie in den Einstellungen. Suchen bleibt möglich: Wer
   `ordner:brandschutz/inbox` tippt, findet die Notizen weiterhin.
5. **Zielwahl mit `FolderPicker`**, als eigener Schritt nach dem Modell,
   dem Filter-Panel und den Einstellungen. Bedingung: Mit der Tastatur
   ist sie so schnell wie heute beim Verschieben. Man tippt ein Teilwort
   irgendeines Ordners im Pfad, und der Ordner erscheint.
6. **Mehrere Wörter** in der Suche: Jedes Wort muss im Pfad vorkommen
   (§5).
7. **Neue Ordner** legt jede Stelle so an wie heute (§7). Der
   `FolderPicker` wählt nur vorhandene Ordner. Damit verschwindet nichts
   Sichtbares.
8. **Eigene Icons** für Bundle, Ordner und Notiz, im Stil von
   `lib/icons.tsx` (§4).
9. **Höchstens 25 Treffer** in einer flachen Liste (`FolderPicker` und
   die Vorschläge im Filter-Panel). Gibt es mehr, steht darunter die Zeile
   «x weitere — tippe weiter». Grund: Nach einem kurzen Wort können es
   Hunderte sein, und wer so viele vor sich hat, tippt schneller ein
   weiteres Wort, als er scrollt.

<a id="tfx-a53d534"></a>
## 3. Modell und Datenquellen

- `buildTree()` in `folder-tree.ts` wird das einzige Modell eines
  Ordnerbaums. Neu nimmt es die Zahl je Ordner entgegen. `corpus.folderTree`
  und `bundleOf` in `BundleTree.tsx` fallen weg; an ihre Stelle treten
  `buildTree` und `ownerOf`.
- `toTreeCollection(nodes)` macht aus den Knoten die Collection für Ark
  (`createTreeCollection`).
- **Die Komponenten laden keine Daten.** Jede Stelle reicht ihre Knoten
  herein. Grund: Die Stellen zeigen bewusst Verschiedenes. Das
  Filter-Panel zeigt nur Ordner mit Notizen, die die Person lesen darf,
  und den eigenen Bereich als `@mine`. Ein Admin sieht in den
  Einstellungen auch Bundles, die er nicht lesen darf, dort ohne Zahl.
  Lüde die gemeinsame Komponente selbst, liefe diese Trennung über eine
  einzige Stelle, und ein Fehler dort zeigte Namen, die jemand nicht sehen
  darf.

<a id="tfx-1e443ee"></a>
## 4. Zeile und Icons

Jede Zeile ist überall gleich aufgebaut:

`Chevron | Icon | Name oder Pfad | Zahl | [Leserkreis] | [«…»]`

Welche Spalten eine Stelle zeigt, bestimmt sie selbst (`renderMeta`,
`renderActions`). Die Icons kommen als neue Einträge nach `PATHS` in
`lib/icons.tsx`, im Raster 24×24, Strichbreite 1.6, runde Enden, wie die
bestehenden. Sie sind dekorativ (`aria-hidden`). Was ein Icon bedeutet,
sagt der Titel der Zeile in Worten, wie heute bei ◆ und ▫.

| Name | Bedeutet | Pfad (`d`) |
| --- | --- | --- |
| `bundle` | Bundle: Ordner mit `.taflux.yaml`, Grenze eines Leserkreises; ein Paket | `M12 3.5 19.5 7.5v9L12 20.5 4.5 16.5v-9z` und `M4.5 7.5 12 11.5l7.5-4M12 11.5v9M8.2 5.5l7.5 4` |
| `folder` | Ordner in einem Bundle (gibt es schon) | `M3 7h6l2 2h10v10H3z` |
| `folderNav` | Ordner ausserhalb jedes Bundles, nur Navigation | wie `folder`, mit `strokeDasharray="2.2 2.4"` |
| `note` | Notiz als Blatt im Baum der Einstellungen | `M6 3.5h8l4 4v13H6z` und `M14 3.5v4h4M9 12h6M9 15.5h6` |
| `folders` | Zeile «alle Ordner» im Filter-Panel | `M3 9.5h5l2 2h8v8H3z` und `M6 9.5V6.5h5l2 2h8v8h-3` |

Das Bundle bekommt die Akzentfarbe, die heute ◆ hat (`.ns-mark`). Ordner
stehen in der Farbe des Nebentexts. Der Chevron ist das bestehende Icon
`chev`, um 90° gedreht, wenn die Zeile offen ist; die Zeichen ▸ und ▾
fallen weg. Verworfen als Bundle-Icon: ein Ordner mit Schild (§8).

`folderNav` braucht in `Icon` eine kleine Erweiterung, weil die
Strichlinie ein Attribut des Pfads ist; sie steht direkt im Eintrag von
`PATHS`, `Icon` selbst bleibt gleich.

<a id="tfx-6c6ead7"></a>
## 5. Die Suchregel

Eine Funktion `matchFolderPath(path, query)` in `folder-tree.ts`, für alle
Stellen:

- Die Eingabe wird an Leerzeichen in Wörter geteilt. Gross- und
  Kleinschreibung zählen nicht.
- Ein Ordner ist ein Treffer, wenn **jedes Wort irgendwo in seinem ganzen
  Pfad** vorkommt. «bau» findet `fachwissen/bauingenieurwesen/geotechnik`,
  weil «bau» im Pfad steht. «bau wasser» findet
  `fachwissen/bauingenieurwesen/wasserbau` und alles darunter; heute
  findet es nichts, weil `filterTerms` den Text als ein Stück sucht.
- **Rangfolge der flachen Liste:** zuerst Pfade, in denen ein Wort am
  Anfang eines Ordnernamens steht, dann die übrigen; innerhalb jeder
  Gruppe alphabetisch. Heute kommt zuerst, was am Anfang des ganzen Pfads
  passt.
- **Hervorhebung:** jede Stelle im Pfad, an der ein Wort steht.

Im Filter-Panel trennt die Suchsprache an Leerzeichen; dort gibt es nach
`ordner:` darum nur ein Wort.

<a id="tfx-104a988"></a>
## 6. Die Komponenten und wo sie stehen

### `FolderTreeView` (Baum)

Ark `TreeView` mit der Collection aus §3. Pfeiltasten, Typeahead (zum
Namen springen, indem man die ersten Buchstaben tippt) und Roving Focus
(nur die aktive Zeile ist mit Tab erreichbar) bringt Ark mit. Notizen als
Blätter lädt Ark erst beim Aufklappen (`loadChildren`); «Weitere 50…» ist
ein eigenes Blatt.

**Filtern im Baum** (Einstellungen): Arks `collection.filter()` mit
`matchFolderPath`. Ark behält dabei die Ordner über jedem Treffer
(nachgelesen in `@zag-js/collection`, `tree-visit.mjs`, Funktion
`filter`). Aufgeklappt wird nur bis zum **obersten Treffer jedes
Zweigs**. Ohne diese Regel stünde bei «fachwissen» jeder Unterordner
aufgeklappt da, weil jeder Pfad darunter das Wort enthält. Mit ihr
erscheint `fachwissen` zugeklappt und lässt sich aufklappen.

### `FolderPicker` (wählen)

Ein Eingabefeld, darunter je nach Inhalt des Felds:

- **leer:** der Baum (`FolderTreeView`), zugeklappt, der Pfad zur
  aktuellen Wahl bzw. zum Vorschlag offen. ↓ im Feld setzt den Fokus in
  den Baum. Im Baum wählt Enter den Ordner. Ein Buchstabe im Baum setzt
  den Fokus zurück ins Feld und tippt ihn dort; Arks Typeahead ist darum
  aus.
- **etwas getippt:** die Treffer als flache Liste nach §5, höchstens 25
  (§2, Punkt 9), wie heute beim Verschieben. Der Fokus bleibt im Feld (`aria-activedescendant`), ↑ und ↓
  verschieben die Markierung, Enter wählt, Escape leert das Feld.

Beide Ansichten zeigen die Zeile aus §4. In der Liste steht der ganze
Pfad; ist er zu lang, wird er vorne gekürzt (`…/arbeitsschutz/baugrubenverbau`),
und der volle Pfad steht im Titel der Zeile.

Gebaut auf Ark `Combobox` für die Liste (wie `TermCombobox`) und
`FolderTreeView` für den Baum.

### Wo was steht

| Stelle | Komponente | Spalten |
| --- | --- | --- |
| Filter-Panel | Liste der Vorschläge (besteht) und `FolderTreeView` daneben | Zahl |
| Einstellungen → Bundles | `FolderTreeView` mit Filter | Zahl, Leserkreis, Menü «…», Notizen |
| `TargetForm` | `FolderPicker` | Zahl |
| `InboxFiling` | `FolderPicker` | Leserkreis, «anderer Leserkreis», «Vorschlag» |
| `MoveNote` | `FolderPicker` | Leserkreis |

### Filter-Panel beim Tippen von `ordner:`

Heute stehen links bis zu 5 Vorschläge (`MAX_FOLDER_SUGGESTIONS`), rechts
der ganze Baum, ungefiltert. Neu, vom Nutzer zum Ausprobieren
freigegeben:

- **Links** stehen bis zu 25 Treffer nach §5 statt 5 (§2, Punkt 9).
  Der Fokus bleibt im Suchfeld wie heute.
- **Rechts** bleibt der Baum ungefiltert. Er zeigt, **wo** der markierte
  Treffer liegt: Wandert die Markierung links mit ↑/↓, öffnet der Baum den
  Pfad dorthin und hebt die Zeile hervor. Gewählt wird erst mit Enter
  oder Klick.

So stehen die Treffer nicht zweimal da, und der Baum gibt der flachen
Liste den Ort im Ganzen dazu. Bewährt es sich nicht, ist die Alternative
ein Baum, der rechts mitfiltert (§8).

<a id="tfx-ccbf1fb"></a>
## 7. Neue Ordner

Unverändert je Stelle: das Feld «Neuer Ordner im gewählten» in
`TargetForm`, «Anderer Ort» in `InboxFiling` und der frei getippte Pfad
in `MoveNote`. In `MoveNote` bleibt darum erlaubt, was keine Zeile der
Liste trifft; Enter übernimmt dann den getippten Pfad wie heute.

<a id="tfx-a72221b"></a>
## 8. Verworfen

- **Nur ein gefilterter Baum zum Wählen.** Er findet dieselben Treffer wie
  die flache Liste, ist mit der Tastatur aber langsamer:
  1. Die Tree View setzt den echten Fokus auf die Zeile. Wer nach ↓
     weitertippen will, muss zurück ins Feld; im Baum springt das Tippen
     zu einem Ordnernamen, statt den Filter zu ergänzen.
  2. Ordner über einem Treffer stehen als eigene Zeilen da und kosten
     Tastendrücke. Ark überspringt mit den Pfeiltasten nur zugeklappte
     Zeilen, deaktivierte nicht (`@zag-js/tree-view`,
     `utils/visit-skip.mjs`).
  3. Ein Baum hat die Reihenfolge des Baums, eine Rangfolge nach §5 geht
     nicht.
- **Ein Baum, der im Filter-Panel mitfiltert** (zuerst so entschieden).
  Neben der Liste links stünden dieselben Treffer ein zweites Mal.
- **Ordner mit Schild als Bundle-Icon.** Es sagt «Schutzgrenze» genauer als
  ein Paket, ist bei 13–15 px aber kaum vom Ordner zu unterscheiden.
- **Daten in der Komponente laden.** Siehe §3.

<a id="tfx-4deff1f"></a>
## 9. Schritte und Offenes

Schritte, je mit den fünf Prüfungen:

1. Modell zusammenführen (§3), Suchregel (§5), die Liste `bundles` in
   `directory_overview`, Icons (§4). Sichtbar ändert sich: Im
   Filter-Panel stehen die Icons, die Eingangsordner fehlen, und die
   Zahlen zählen den Eingang nicht mehr. In den Einstellungen und beim
   Ablegen aus dem Eingang ersetzen die Icons ◆ und ▫. Die Zahlen in den
   Einstellungen ändern sich erst mit Schritt 3, weil sie dort heute aus
   `list_bundles` kommen.
2. `FolderTreeView` bauen; das Filter-Panel umstellen (§6).
3. Einstellungen → Bundles umstellen. Dabei so gebaut:
   - Die Zahlen kommen aus `directory_overview`, derselben Quelle wie im
     Filter-Panel. Ist das Verzeichnis noch nicht bereit, steht keine
     Zahl da. Nach einem Verschieben wartet die Abfrage auf den neuen
     Commit (`fresh`).
   - Zugeklappte Äste hängt Ark nicht in die Seite ein (`lazyMount`,
     `unmountOnExit`): Bei tausend Ordnern stehen nur die offenen da.
   - Das Menü «…» steht neben der Zeile, nicht in ihr. So erreichen seine
     Klicks und Tasten den Baum nicht.
   - Beim Filtern ist offen nur der Weg zum obersten Treffer jedes Zweigs.
   Bestehende Tests warten nach einem Klick, bis Ark den Ast geöffnet hat,
   wie die übrigen Ark-Tests; keine Prüfung ist abgeschwächt.
4. `FolderPicker` bauen; `TargetForm`, `InboxFiling` und `MoveNote`
   umstellen.
5. **Zurück in den Eingang.** Anforderung des Nutzers: Eine Notiz muss
   wieder in den Eingang ihres Bundles gelegt werden können, etwa wenn
   jemand sie versehentlich eingeordnet hat und eine andere Person sie
   einordnen soll. Ein Throwaway Test gegen den echten Server hat gezeigt:
   `file_note` legt eine Notiz schon heute nach `<bundle>/inbox`, und sie
   steht danach in `list_inbox`. Es fehlte nur der Weg in der Oberfläche.
   Entschieden:
   - Im Dialog «Diese Notiz verschieben» gibt es «Zurück in den Eingang».
     Es legt die Notiz mit `file_note` in den Eingang ihres eigenen
     Bundles. Nicht angeboten wird es, solange die Notiz in einem Eingang
     wartet (das sagt `list_inbox`, die Regel des Servers), für eine Notiz
     im allgemeinen Eingang und für das Bundle an der Wurzel des
     Repositorys, dessen Ordner `inbox` ein anderes Bundle sein kann.
   - Der Eingang erscheint weiterhin in keinem Ordnerbaum (ADR 0093). Den
     Pfad von Hand zu tippen geht weiterhin.
   - Die Notiz bekommt keinen Vorschlag: Der alte Ort war der Fehler, und
     ein Vorschlag bräuchte ein neues Eingabefeld an `file_note`.
   - Das Verschieben im Baum (`move_notes`) bleibt für Eingänge gesperrt
     (ADR 0088).
   - Die Suche `ordner:…` findet weiterhin auch Notizen im Eingang; die
     Zahl im Baum zählt sie nicht mit (ADR 0093, «Consequences»).

Offen ist nichts.
