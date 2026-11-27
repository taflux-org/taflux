# Erweiterung: Stemmer und Füllwörter je Sprache des Bundles

*Notiz 2026-11-26, nicht eingeplant. Entstanden aus der Diskussion nach den
Füllwörtern in der Wortsuche (ADR 0045,
[`entwurf/suche-nach-bedeutung-im-editor.md`](../entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4),
§8.3c). Die zwei Entscheide unten hat der Nutzer am selben Tag getroffen.*

## Was heute gilt

Die Wortsuche hat einen Stemmer und eine Liste von Füllwörtern für alle
Texte, eingestellt in `.env`:

- `TAFLUX_FTS_STOPWORDS`: eine oder mehrere Sprachen, zum Beispiel
  `German,Italian,French`; die Füllwörter sind die Vereinigungsmenge.
- `TAFLUX_FTS_STEMMER`: genau eine Sprache oder `none`.
- `TAFLUX_FTS_EXTRA_STOPWORDS`: eigene Füllwörter, nur in der Anfrage.

Bei Texten in mehreren Sprachen ist der Stemmer darum `none`: Ein deutscher
Stemmer kürzt französische Wörter falsch.

Die Suche nach Bedeutung braucht nichts davon. Das Modell
(Qwen3-Embedding) kennt viele Sprachen; eine deutsche Frage findet auch
einen französischen Abschnitt.

## Entscheide des Nutzers (2026-11-26)

1. **Die Vorgabe-Sprache steht in `.env`.** Sie gilt für jedes Bundle, das
   keine eigene Sprache nennt.
2. **Die Sprache gilt je Bundle**, nicht je Abschnitt und nicht je Datei.
   Sie steht im Manifest des Bundles (`.taflux.yaml`, neben `readers` und
   `maintainers`), zum Beispiel `language: French`.

Keine Erkennung der Sprache aus dem Text: Sie ist bei kurzen Abschnitten
unsicher, und dieselbe Notiz könnte nach einer kleinen Änderung anders
eingeordnet werden.

## Was damit gemeint wäre

Wer was wann tut:

- **Beim Einlesen** liest der Indexdienst die Sprache aus dem Manifest des
  Bundles, ohne Angabe die Vorgabe aus `.env`. Er schreibt den Text jedes
  Abschnitts in das Feld seiner Sprache im Suchindex. Jedes Feld hat den
  Stemmer und die Füllwörter seiner Sprache. pg_search kann mehrere Felder
  mit je eigenem Tokenizer in einem Index führen.
- **Bei der Suche** ist die Sprache der Anfrage unbekannt: zwei, drei
  Wörter lassen sich nicht verlässlich zuordnen. Der Server sucht darum in
  allen Feldern, jedes mit seinem Stemmer, und führt die Treffer zusammen.
  Die Füllwörter fallen je Feld weg.
- **Im Repository** steht nur die Angabe im Manifest.

## Offen

- **Name der Variable für die Vorgabe.** Naheliegend: `TAFLUX_FTS_STEMMER`
  wird zur Vorgabe-Sprache, oder eine neue Variable
  `TAFLUX_FTS_LANGUAGE`, die Stemmer und Füllwörter zusammen setzt.
- **Unbekannte Sprache im Manifest** (`language: Deutsch`): Die Wortsuche
  verweigert heute bei einer unbekannten Sprache in `.env` den Start (fail
  closed). Ein Fehler in einem Manifest darf aber nicht alle Bundles
  stilllegen. Vorschlag: Vorgabe nehmen und den Fehler melden, wie bei
  anderen Fehlern im Manifest.
- **Sprache eines Bundles ändern:** Seine Abschnitte müssen ins Feld der
  neuen Sprache. Das heisst: das Bundle neu einlesen; die Vektoren kommen
  aus dem Zwischenspeicher.
- **Abschnitt in ein Bundle einer anderen Sprache verschieben:** wird ohnehin
  neu eingelesen, also nichts Besonderes.
- **Mischung der Ränge über Felder:** Die BM25-Werte zweier Felder sind nicht
  direkt vergleichbar. Zu prüfen, ob der beste Wert je Abschnitt reicht oder
  ob die Felder wie die zwei Listen der gemischten Anzeige nach Rang
  zusammengeführt werden.

## Anlass zum Bauen

- Ein Kunde mit Bundles in mehreren Sprachen, etwa Deutsch und Französisch,
  bei dem die Wortsuche ohne Stemmer zu wenig findet (Plural, Beugung).
- Aufwand: M–L (Indexaufbau, Suche über mehrere Felder, Manifest, Tests).
