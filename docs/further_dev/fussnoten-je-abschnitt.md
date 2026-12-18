# Fussnoten und Belege je Abschnitt

Stand: nicht gebaut, nicht entschieden. Entstanden beim Umstieg auf
OKF v0.3 ([`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md), Entscheid E5).
Bis zu einem Entscheid übernimmt `import_note` keine fremden `sources`
und keine Zuordnung von Fussnoten; der Text einer Fussnote bleibt als Text
im Abschnitt stehen.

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

## Empfehlung

**Variante A**, weil sie ohne Änderung an der Hash-Regel auskommt und
OKF-nah ist; die doppelte Beschreibung wird dadurch klein gehalten, dass
`sources[].title` beim Einfügen aus der Definition übernommen wird und das
Gate keine Abweichung verlangt (der Text ist massgebend). Vor dem Bau zu
klären: Fragen 3, 5 und 6.

Aufwand: M bis L (Gate, Ableitung von `sources` je Abschnitt, Import,
Editor mit Knopf und Anzeige, Treffer für Agenten).
