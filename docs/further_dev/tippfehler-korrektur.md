# Erweiterung: Tippfehler in der Suche korrigieren («Meintest du …»)

*Notiz 2026-11-26, nicht eingeplant. Entstanden, als «Meintest du …» aus
den Titeln der Treffer verworfen wurde: Block 2 «Ähnliche Abschnitte»
zeigt dieselben Titel schon, und ein Klick öffnet den Abschnitt direkt.*

## Was heute gilt

Wer im Editor «Fluchweg» statt «Fluchtweg» tippt, findet mit der Wortsuche
nichts. Die Suche nach Bedeutung verkraftet Tippfehler meist und zeigt die
Fluchtwege trotzdem, unter «Ähnliche Abschnitte» (Block 2 der gemischten
Anzeige,
[`entwurf/suche-nach-bedeutung-im-editor.md`](../entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4),
§8.3c). Ohne Modelle, oder wenn der Kosinus unter 0,35 liegt, bleibt die
Liste leer.

## Was damit gemeint wäre

Über der Liste stünde «Meintest du: Fluchtweg?». Ein Klick sucht mit dem
korrigierten Wort.

Wer was wann tut:

- **Bei der Suche** sucht der Server zu jedem Wort der Anfrage, das die
  Wortsuche nicht kennt, das ähnlichste bekannte Wort. Ähnlich heisst: viele
  gleiche Dreiergruppen von Buchstaben (Trigramme, PostgreSQL-Erweiterung
  `pg_trgm`).
- **Woher die bekannten Wörter kommen:** aus den Abschnitten, die die
  Person lesen darf. Der Katalog hat dafür schon eine Spalte mit dem ganzen
  Text jedes Abschnitts in Kleinbuchstaben und einen Trigramm-Index darauf
  (`packages/retrieval/src/catalog.ts`, Spalte `words`). Die Funktion
  `word_similarity` von `pg_trgm` vergleicht ein Wort mit den Wörtern
  darin. `pg_trgm`
  ist im Abbild `docker/postgres` enthalten.
- **Im Repository** steht nichts davon.

## Worauf zu achten wäre

- **Nur Wörter aus lesbaren Abschnitten vorschlagen.** Ein Vorschlag aus
  einem Abschnitt, den die Person nicht lesen darf, verrät, dass es dieses
  Wort gibt. Der Filter nach Bundles muss vor dem Vergleich greifen, wie bei
  der Suche selbst.
- **Nicht vorschlagen, wenn die Anfrage Treffer hat.** Sonst erscheint der
  Vorschlag bei jedem seltenen Wort.

## Anlass zum Bauen

- Personen tippen im Alltag oft falsch, und die Liste bleibt dann leer,
  zum Beispiel ohne Modelle oder in einem Bundle mit wenig Text.
