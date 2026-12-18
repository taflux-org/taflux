# Fussnoten und Belege je Abschnitt

Entschieden am 2026-12-18: Variante C (Abschnitt «Entscheid» unten),
noch nicht gebaut. Entstanden beim Umstieg auf OKF v0.3
([`okf-v0.3.md`](okf-v0.3.md), Entscheid E5). Bis zum
Bau übernimmt `import_note` keine fremden `sources` und keine Zuordnung von
Fussnoten; der Text einer Fussnote bleibt als Text im Abschnitt stehen.

## Worum es geht

OKF v0.3 belegt eine einzelne Aussage mit einer Markdown-Fussnote, deren
Kennung die `id` eines Eintrags in `sources` ist
([`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §4.2 und §5.1):

```markdown
Die Tabelle wird täglich geteilt.[^ga4-schema]

[^ga4-schema]: GA4 BigQuery Export schema
```

Ein Leser findet die Quelle über die Kennung im Header, nicht über den Text
der Fussnote. OKF denkt dabei in **Dateien**: `sources` steht einmal je
Datei, die Fussnoten stehen irgendwo im Text, die Definitionen meist am
Ende der Datei.

taflux denkt in **Abschnitten**. Ein Abschnitt (eine Überschrift mit ihrem
Text) ist die Einheit, die

- im Suchindex steht und als Treffer zitiert wird;
- eine eigene Vertraulichkeit (`classification`), Gültigkeit, Verbindlichkeit
  und Pflege hat;
- bestätigt wird, über den Hash **seines** Texts (ADR 0068, Punkt 15);
- einzeln exportiert oder zurückgehalten wird (ADR 0068, Punkt 12).

Eine Fussnote, deren Verweis in Abschnitt A und deren Definition am Ende
der Datei in Abschnitt Z steht, passt dazu nicht: Wer nur A sieht (Suche,
Cloud-Index, Export ohne Z), sieht einen Verweis ohne Ziel; wer Z ändert,
ändert den Beleg von A, ohne dass A neu bestätigt werden muss.

## Was taflux heute kann

- **Quellen je Abschnitt gibt es schon.** Die Datei führt `sources` (OKF),
  jede Abschnittszeile nennt mit `sources: [id, …]`, auf welche Einträge
  sie sich stützt. Das Gate prüft, dass jede genannte Kennung in der Datei
  existiert (`gate.ts`, `assertSectionLine`). Geschrieben wird das heute
  vom Import (eine Quelle für den ganzen Import, `import.ts`) und von einem
  Recherche-Lauf (`runs.ts`, URL in `resource`, `researched_at` und
  `query` im taflux-Teil der Quelle).
- **Der Export** lässt Quellen weg, auf die nur zurückgehaltene Abschnitte
  verweisen (`okf-export.ts`).
- **Der Editor** zeigt weder die Quellen einer Datei noch die eines
  Abschnitts an.
- **Fussnoten im Text:** Der Parser der Kern-Bibliothek liest sie
  (`remark-gfm` in `markdown.ts`). Die Leseansicht des Editors zeigt einen
  Verweis als hochgestellte Kennung und eine Definition als einfachen Text
  `[^id] …` (`packages/editor/src/panels/Prose.tsx`, Zeilen 108 bis 114
  und 231). Ob der Bearbeiten-Modus (Milkdown mit `preset-gfm`) Fussnoten
  beim Speichern unverändert lässt, ist nicht geprüft. Einfügen kann man
  sie im Editor nicht.

## Was jede Lösung einhalten muss

1. **Ein Beleg gehört zu genau einem Abschnitt.** Verweis und Ziel liegen
   im selben Abschnitt, oder das Ziel liegt im Header und ist dem
   Abschnitt über `sources` zugeordnet.
2. **Ein geänderter Beleg ist eine Änderung des Abschnitts.** Wer die
   Quelle einer Aussage austauscht, ändert, was ein Mensch bestätigt hat.
   Die Bestätigung muss danach neu sein.
3. **Ein Beleg darf nicht mehr verraten als sein Abschnitt.** Ein Titel
   oder eine URL einer Quelle kann vertraulich sein. Sie geht nur dorthin,
   wohin auch der Abschnitt geht (Cloud-Index, Export, Treffer).
4. **Ein fremder OKF-Leser versteht das Ergebnis** ohne taflux:
   Fussnotenkennung = `sources[].id`.
5. **Ein Agent kann es schreiben**, ohne die Struktur des Headers zu
   kennen.

## Offene Fragen

Beantwortet durch den Abschnitt «Entscheid» unten. Frage 3 betrifft auch
den Export; dieser Teil ist mit dem Export vertagt
(`docs/uebergabe/todo.md`, Abschnitt C1).

1. **Wo steht der Text des Belegs?** Im Abschnittstext (als
   Fussnoten-Definition) oder nur im Header (`sources[].title`,
   `resource`)?
2. **Zählt eine Änderung an einem Eintrag in `sources` als Änderung des
   Abschnitts**, der auf ihn verweist? Heute geht nur der Abschnittstext in
   den Hash ein; ein im Header geänderter `resource` hebt keine
   Bestätigung auf.
3. **Teilen sich zwei Abschnitte eine Quelle?** Dann hat die Quelle keine
   eigene Vertraulichkeit; sie bekommt die des offensten Abschnitts, der
   sie nennt, oder sie wird je Abschnitt doppelt geführt.
4. **Was macht der Import mit einer Definition am Ende der Datei?**
   Verschieben in den Abschnitt, der sie zuerst verwendet? Oder in jeden,
   der sie verwendet?
5. **Was sieht ein Agent in einem Treffer?** Den Abschnittstext mit
   Fussnoten, dazu die aufgelösten Quellen (Titel, URL)? Heute bekommt er
   keine Quellen.
6. **Wie fügt ein Mensch einen Beleg im Editor ein?** Ein Knopf «Beleg» an
   der markierten Stelle, der eine Quelle wählt oder anlegt?
7. **Wie verhält sich ein Beleg zur Recherche-Quelle** (`runs.ts`), die
   heute nur am Abschnitt hängt, nicht an einer Aussage?

## Variante A: Fussnoten im Abschnittstext, Definition im selben Abschnitt

Die Fussnote ist gewöhnliches Markdown **innerhalb des Abschnitts**:
Verweis und Definition stehen beide unter derselben Überschrift. Die
Kennung der Fussnote ist die `id` eines Eintrags in `sources` der Datei.
taflux leitet die Zeile `sources: [id, …]` des Abschnitts aus den
Fussnoten in seinem Text ab, statt sie zu speichern.

- **Bestätigung:** Die Definition gehört zum Text, also zum Hash. Eine
  geänderte Quelle im Text hebt die Bestätigung auf (Regel 2), ohne neue
  Mechanik.
- **Vertraulichkeit:** Die Definition reist mit dem Abschnitt (Regel 3).
  Ein Header-Eintrag, auf den nur zurückgehaltene Abschnitte verweisen,
  fällt im Export weg (wie heute).
- **Gate:** neue Regel «eine Fussnote, deren Definition nicht im selben
  Abschnitt steht, wird abgelehnt» und «jede Fussnotenkennung ist ein
  Eintrag in `sources`».
- **Editor:** Fussnoten anzeigen (gibt es fast schon), einfügen über einen
  Knopf, der eine Quelle der Datei wählt oder neu anlegt und Verweis und
  Definition in den Abschnitt schreibt.
- **Import:** Eine Definition am Ende der Datei wird in jeden Abschnitt
  kopiert, der sie verwendet (Frage 4).
- **Vorteil:** OKF-nah; ein fremder Leser sieht Fussnoten wie gewohnt;
  wenig neue Regeln, weil der Text die Wahrheit ist.
- **Nachteil:** Der Belegtext steht doppelt (Definition und
  `sources[].title`) und kann auseinanderlaufen; Abschnitte werden länger;
  zwei Abschnitte mit derselben Quelle tragen dieselbe Definition.

## Variante B: Belege nur im Header, im Text nur der Verweis

Im Text steht nur der Verweis `[^id]`, **keine** Definition. Die Quelle
steht einmal im Header (`sources`), die Zeile des Abschnitts nennt sie
(`sources: [id]`). Der Hash eines Abschnitts umfasst zusätzlich die Einträge
in `sources`, auf die er verweist (Regel 2).

- **Bestätigung:** Der Hash wird erweitert: Text plus die verwiesenen
  Quellen in kanonischer Form. Eine geänderte URL hebt die Bestätigung
  aller Abschnitte auf, die sie nennen.
- **Vertraulichkeit:** Eine Quelle bekommt die höchste Stufe der
  Abschnitte, die sie nennen; der Export lässt sie weg, wenn einer davon
  zurückbleibt und sie sonst mehr verriete (Frage 3).
- **Editor:** zeigt unter jedem Abschnitt die Liste seiner Belege (aus dem
  Header) und den Verweis im Text als hochgestellte Nummer; einfügen wie
  bei A.
- **Fremder Leser:** sieht `[^id]` ohne Definition im Text. Das ist nach
  CommonMark/GFM keine Fussnote, sondern Text; nach OKF §5.1 trotzdem
  auflösbar, weil die Kennung der Schlüssel in `sources` ist («Consumers
  find the attribution through the matching entry. They do not parse the
  footnote text.»).
- **Vorteil:** keine doppelte Beschreibung; Quellen strukturiert
  (Autor, Datum der Quelle), auswertbar für den Prüfzyklus (geänderte
  Quelle → Abschnitt prüfen).
- **Nachteil:** ein Markdown-Programm ohne taflux zeigt `[^id]` als Text;
  der Hash umfasst mehr als den Text, das ändert eine Grundregel
  (ADR 0068, Punkt 15) und braucht einen eigenen ADR.

## Variante C: Quelle im Header, Definition daraus erzeugt

Der Eintrag in `sources` ist massgebend, wie OKF §5.1 es vorsieht: Ein
fremder Leser findet die Quelle über den Eintrag und liest den Text der
Fussnote nicht. Im Abschnitt stehen Verweis und Definition wie bei A. Die
Definition ist aber kein freier Text: taflux erzeugt sie aus dem Eintrag,
und das Gate lehnt jede Abweichung ab.

- **Bestätigung:** Wer `resource` oder `title` einer Quelle ändert, muss
  die Definitionen neu schreiben. Damit ändert sich der Abschnittstext,
  sein Hash passt nicht mehr zur Bestätigung, und die Bestätigung fällt
  weg (Regel 2). ADR 0068, Punkt 15 bleibt unverändert.
- **Fremder Leser:** sieht eine echte Fussnote; Eintrag und Definition
  stimmen garantiert überein. Nutzen zwei Abschnitte dieselbe Quelle,
  steht dieselbe Definition zweimal in der Datei. GitHub Flavored Markdown
  (GFM) nimmt dann die erste; beide sind gleich.
- **Agent:** schreibt nur den Verweis `[^id]`.

**Warum nicht A:** Bei A geht nur die Definition in den Hash ein, ein
fremder OKF-Leser folgt aber dem Eintrag im Header. Wer dort `resource`
austauscht, ändert, was der fremde Leser sieht, und keine Bestätigung
fällt weg.

**Warum nicht B:** B ändert die Hash-Regel (ADR 0068, Punkt 15) und
braucht dafür einen eigenen ADR. Ein Markdown-Programm ohne taflux zeigt
`[^id]` ohne Definition als gewöhnlichen Text.

## Entscheid (2026-12-18)

Variante C, mit diesen Regeln:

1. **Form der Definition:** Die Definition enthält den Titel und die
   `resource` der Quelle; ohne `title` nur die `resource`. Ihre genaue
   Schreibweise legt nicht eine Regel von Hand fest, sondern der
   Markdown-Writer des Stores (`remark-stringify` mit `remark-gfm` in
   `packages/knowledge-store/src/markdown.ts`; der Editor schreibt mit
   denselben Einstellungen, `markdownStyle.ts`). Der Server baut die
   Definition als Syntaxbaum: der Titel als Text, die `resource` als Link,
   wenn sie eine absolute URL ist, sonst als Text. Was der Writer daraus
   schreibt, ist die kanonische Form; das Gate erzeugt sie für den
   Vergleich auf demselben Weg. Eine URL steht danach in spitzen Klammern,
   zum Beispiel
   `[^ga4-schema]: GA4 BigQuery Export schema, <https://developers.google.com/analytics/bigquery/export-schema>`.
   Grund (Nutzer, 2026-12-18, nach dem Throwaway Test unten): Eine nackte
   URL liest GFM als Link (Autolink Literal), und remark schreibt einen
   Link, dessen Text gleich seiner Adresse ist, in spitzen Klammern. Eine
   von Hand festgelegte Form mit nackter URL änderte sich darum beim
   ersten Speichern. Mit einem einzigen Ort für die Schreibweise können
   Editor, Server und Gate nicht auseinanderlaufen; auch Sonderzeichen in
   einer Beschreibung schützt der Writer von selbst. `author`,
   `usage_count`, `last_modified` und der taflux-Teil der Quelle stehen
   nicht in der Definition: Sie beschreiben die Quelle, nicht den Beleg.
   Ändert sich der Inhalt der Quelle selbst (nicht ihr Eintrag), meldet
   das weiterhin der Source Watcher mit `reopened: { reason: source }`.
2. **Die Zeile `sources` eines Abschnitts bleibt gespeichert**; taflux
   leitet sie nicht aus den Fussnoten ab. Das Gate prüft: Jede
   Fussnotenkennung im Abschnitt steht in seiner Zeile `sources`.
   Umgekehrt gilt das nicht: Eine Kennung ohne Fussnote heisst «der ganze
   Abschnitt stützt sich auf diese Quelle» (Herkunft). So schreiben der
   Import (`import.ts`) und der Recherche-Lauf (`runs.ts`,
   `attachSourceOp`) weiter, ohne den Text und damit die Bestätigung zu
   ändern. Ein Recherche-Lauf belegt also den ganzen Abschnitt, nicht eine
   einzelne Aussage (Frage 7).
3. **Eine Quelle ändern:** Ein Schreibweg ändert den Eintrag und alle
   Definitionen dieser Quelle in einem Commit. Abschnitte mit Fussnote
   verlieren dadurch ihre Bestätigung. Abschnitte, die die Quelle nur in
   der Zeile `sources` nennen (Herkunft), eröffnet derselbe Commit wieder
   mit `reopened: { reason: source }`. Auch ein Agent darf Quellen ändern:
   Die Änderung stuft nur herab, ein Mensch bestätigt danach neu.
4. **Abschnitt schreiben:** `writeSection`
   (`packages/mcp-server/src/operations/write-section.ts`) und
   `createSectionOp` (`create-section.ts`) setzen für jeden Verweis die
   kanonische Definition ein und ersetzen eine abweichende; das Ergebnis
   meldet die Ersetzung. `writeSection` nutzen der Editor, das Werkzeug
   `write_section` (`tools/notes.ts`) und die Vorschläge
   (`inbox/proposals.ts`). Einen Verweis auf eine unbekannte Kennung ohne
   Titel und `resource` lehnt taflux mit einer Meldung ab, die die
   fehlenden Angaben nennt.
5. **Import fremder Fussnoten:** Hat eine Fussnote einen Eintrag in
   `sources` mit derselben Kennung, schreibt der Import die kanonische
   Definition in jeden Abschnitt, der sie verwendet, und meldet einen
   abweichenden fremden Text. Hat sie keinen Eintrag (gewöhnliche
   Markdown-Fussnote wie `[^1]: Müller 2019, S. 12`), legt der Import einen
   an, mit dem Text als `title` und als `resource`, und meldet auch das.
   OKF §5.1 erlaubt eine `resource`, der man nicht folgen kann.
6. **Editor:** nächster Abschnitt.
7. **Letzter Verweis gelöscht:** Löscht ein Mensch den letzten Verweis auf
   eine Quelle in einem Abschnitt, bleibt die Kennung in der Zeile
   `sources` stehen; die Quelle gilt dann als Herkunft. Entfernen geht nur
   ausdrücklich in der Liste der Belege unter dem Abschnitt. Grund: Die
   Zeile zeigt nicht, ob die Kennung wegen der Fussnote oder schon vorher
   als Herkunft dort stand.
8. **Export:** vertagt auf einen späteren Auftrag
   (`docs/uebergabe/todo.md`, Abschnitt C1).

## Editor (am 2026-12-18 im Code nachgesehen)

Ein Mensch gibt nie eine Definition ein, sondern eine Quelle. Im
Bearbeiten-Modus erscheint die Definition nicht.

- **Verweis im Text:** `preset-gfm` stellt einen Verweis als Inline-Knoten
  `footnote_reference` dar. Der Knoten ist ein Atom
  (`@milkdown/preset-gfm`, `src/node/footnote/reference.ts`,
  `atom: true`): Man löscht, kopiert und verschiebt ihn als Ganzes und
  tippt nicht darin. Beim Speichern schreibt Milkdown ihn als `[^id]`,
  auch ohne Definition (`mdast-util-gfm-footnote`, `lib/index.js`,
  Funktion `footnoteReference`).
- **Definitionen erst nach dem Einlesen entfernen:** Der Markdown-Parser
  erkennt `[^id]` nur als Verweis, wenn im selben Text eine Definition mit
  dieser Kennung steht; sonst ist es gewöhnlicher Text
  (`micromark-extension-gfm-footnote`, `lib/syntax.js`, Zeile 249). Darum
  bekommt Milkdown den gespeicherten Text mit den Definitionen. Direkt
  nach dem Erzeugen des Editors entfernt ein Schritt alle Knoten
  `footnote_definition` aus dem Dokument, und zwar bevor der Editor den
  Vergleichstext für «ungespeicherte Änderungen» festhält
  (`packages/editor/src/lib/editor/TafluxMarkdownEditor.tsx`, Zeile 225,
  `baseline.current`). Sonst gälte jeder frisch geöffnete Abschnitt mit
  Fussnote als geändert. Vom Throwaway Test bestätigt (unten).
- **Schutz vor gleichzeitigem Speichern:** Der Editor schickt als
  `base_body` den gespeicherten Text, nicht den Text aus Milkdown
  (`packages/editor/src/panels/MarkdownField.tsx`, Zeilen 107 und 174).
  Dass Milkdown die Definitionen nicht hat, stört diesen Vergleich nicht.
- **Einfügen:** Knopf «Beleg» an der Cursorstelle. Ein Popover (kleines
  Fenster an der Textstelle) wählt eine Quelle der Datei aus einer Liste
  mit Suche oder legt eine neue an, mit zwei Feldern: Titel sowie URL oder
  Beschreibung. Die Kennung bildet taflux, eindeutig in der Datei.
- **Zeigen und Ändern:** Zeigt man auf einen Verweis, erscheinen Titel und
  URL aus dem Header. Ein Klick öffnet dasselbe Popover. Vor dem Ändern
  einer Quelle nennt der Editor, wie viele Abschnitte sie belegt und dass
  deren Bestätigung wegfällt.
- **Liste der Belege unter dem Abschnitt:** zeigt die Quellen aus der
  Zeile `sources` des Abschnitts, mit und ohne Fussnote. Dort entfernt man
  eine Quelle ausdrücklich (Entscheid, Punkt 7).
- **Leseansicht:** bleibt wie heute (`Prose.tsx`, Zeilen 108 bis 114 und
  231).

**Throwaway Test vom 2026-12-18** (in der Testseite der Browser-Tests,
`packages/editor/e2e/harness`, mit dem echten Milkdown; die Datei
`wegwerf-fussnoten.e2e.ts` ist wieder gelöscht). Die Definitionen wurden
dort nachgestellt entfernt: Der Test nahm die Knoten
`dl[data-type="footnote_definition"]` aus der Seite, und ProseMirror las
die Änderung in sein Dokument zurück. Im Bau macht das ein Schritt im
Editor selbst. Ergebnisse:

- Ohne Definition im Dokument speichert Milkdown `[^id]` Byte für Byte
  unverändert. Geprüft mit `ga4-schema`, `ga4_schema`, `v1.2`,
  `2026-bericht` und `Quelle1`; vor keine Kennung kommt ein `\`.
- Steht beim **Einlesen** keine Definition im Text, wird der Verweis zu
  gewöhnlichem Text und beim Speichern als `\[^ga4-schema]` geschrieben.
  Darum dürfen die Definitionen erst nach dem Einlesen entfernt werden
  (oben).
- Eingefügter Text `[^neu]` ohne Definition bleibt gewöhnlicher Text und
  wird als `\[^neu]` gespeichert. Ein Verweis entsteht nur über den Knopf
  oder durch Kopieren eines Verweises im Editor.
- Ein Abschnitt mit Verweis **und** Definition kam nicht unverändert
  zurück: Aus der nackten URL in der Definition wurde `<https://…>`. Das
  führte zum Entscheid, Punkt 1 (Schreibweise durch den Writer).

Beim Bau in einen Throwaway Test aufnehmen: eine Definition, wie der
Server sie schreibt, im Editor öffnen, den Text davor ändern, speichern;
die Definition bleibt Byte für Byte gleich. Dazu am Server: Eine
Definition, die der Writer einmal geschrieben hat, schreibt er beim
nächsten Speichern gleich (am 2026-12-18 nur im Code gelesen, nicht mit
einem Test belegt).

Aufwand: M bis L (Gate, Definitionen im Schreibweg, Import, Editor mit
Popover und Liste der Belege).
