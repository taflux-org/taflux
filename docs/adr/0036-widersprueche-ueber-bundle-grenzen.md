# ADR 0036 — Widersprüche über Bundle-Grenzen: eine Verweigerung nennt nichts aus einem unlesbaren Bundle; Regeln können nur im eigenen Bundle gelten; «beide gelten, je für sich» als Ausgang

## Status

Accepted, 2026-11-23. Punkt 1 (die Bestätigung bleibt verweigert) für
einen Widerspruch zwischen einer übergreifenden Regel und einer Regel eines
anderen Bundles, die nur dort gilt, und Punkt 2 (ein Abschnitt kann von der
Geltung seines Bundles abweichen) abgelöst durch
[ADR 0049](0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)
(2026-11-27). Ergänzt [`entwurf/vorrang.md`](../entwurf/vorrang.md) (Entscheid 1 und
§3, Zustände eines Paares) und ADR 0018 (eine Ausnahme entsteht nur beim
Auflösen). Welche Kanten zwischen zwei Bundles mit `scope: local` entstehen
dürfen, regelt neu
[ADR 0086](0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md)
(2026-12-14): nur die Art mit der Rolle `related`.

## Context

**Der gemeldete Fehler.** In der Demo liess sich «Länge der Fluchtwege»
(`brandschutz/fluchtwege.md`, alle lesen es) nicht bestätigen. Die Meldung
lautete «widerspricht "Fluchtweglänge im 2. UG"». Dieser Abschnitt liegt in
Projekt B, das nur die Gruppe `projekt-b` lesen darf. Thomas Wyss
(`sicherheit`, `projekt-d`) fand ihn nicht und konnte den Widerspruch nicht
auflösen. Zwei Fehler steckten darin:

1. **Ein Leck.** Die Prüfung beim Bestätigen (`openContradictions`) suchte
   in allen Notizen, ohne den Leserkreis der fragenden Person. Die
   Verweigerung nannte Titel, Pfad und Abschnitts-ID des Abschnitts aus dem
   unlesbaren Bundle, im englischen Text auch die Notiz der Kante.
2. **Eine Sackgasse.** Die Meldung verlangte, den Widerspruch unter
   «Zusammenhang» aufzulösen, aber dort sah die Person ihn nicht. Auflösen
   kann nur, wer beide Seiten lesen darf: `set_relation`,
   `delete_relation` und `resolve_contradiction` prüfen beide Enden gegen
   den Leserkreis (ADR 0010).

**Die Lücke dahinter.** Zwei Projektteams können je einen eigenen,
verbindlichen Styleguide haben. Widersprechen sich die beiden, ist das kein
Problem: Jeder gilt nur in seinem Projekt. taflux kannte dafür keinen Weg.
Ein Widerspruch blockierte beide Seiten (docs/entwurf/vorrang.md, Entscheid 1), und
die drei Ausgänge beim Auflösen (Ausnahme, Ablösen, Kante entfernen) sagen
alle etwas anderes als «beide gelten». Sieht niemand beide Seiten, gibt es
gar keinen Ausweg.

Dass zwei Leserkreise keine gemeinsame Person haben, kann der Server nicht
sicher feststellen. Leserkreise sind Gruppen. Eine Person kann in mehreren
Gruppen sein (in der Demo Sandra Huber in `projekt-a` und `projekt-b`).
Mit einem Identity Provider kennt der Server die Gruppen einer Person erst,
wenn sie sich anmeldet.

### Out of Scope

- Dass die Werkzeuge zum Verschieben (`file_referenced`) und Ablösen
  (`supersede_note`, Felder `kept` und `reopened`) Pfade verweisender Stellen
  nennen, auch aus unlesbaren Bundles. Gleiche Regel wie Punkt 1, eigenes
  Paket.
- Dass Bestätigen Vorschläge in Dateien erledigt, die die Person nicht lesen
  darf (`settleIncomingProposals`): eine Frage des Schreibens, nicht des
  Nennens.

## Decision

1. **Eine Verweigerung nennt nichts aus einem Bundle, das die fragende
   Person nicht lesen darf.** Sie sagt, dass etwas blockiert und wer es
   lösen kann. Für Widersprüche beim Bestätigen (`confirm_section`,
   «Speichern und bestätigen»):
   - Die Bestätigung bleibt verweigert. Sonst bürgte jemand für einen Text,
     dem ein anderer widerspricht.
   - Liegt der andere Abschnitt in einem unlesbaren Bundle, lautet der Grund
     `contradiction_open_hidden`, ohne Parameter. Die Meldung nennt weder
     Titel noch Pfad noch Abschnitts-ID noch Bundle noch die Notiz der Kante:
     «Dieser Abschnitt widerspricht einem Abschnitt in einem Bundle, das du
     nicht lesen darfst. Auflösen kann das jemand, der beide Abschnitte
     lesen darf; danach kannst du bestätigen.»
   - Gibt es auch einen lesbaren Widerspruch, wird zuerst dieser genannt,
     wie bisher (`contradiction_open` mit Titel).
   - Im Editor steht derselbe Hinweis unter «Zusammenhang», sobald unter
     den Kanten in unlesbare Bundles ein Widerspruch ist.
2. **Regeln können nur im eigenen Bundle gelten** (`scope`):
   - Das Manifest eines Bundles trägt `scope: local` («gilt nur in diesem
     Bundle») oder `scope: shared` («gilt übergreifend»). Fehlt der
     Schlüssel, gilt `shared`, wie für jedes Bundle vor diesem Entscheid.
     Ein anderer Wert wird abgewiesen, nicht als einer der beiden gelesen.
   - Ein Abschnitt kann davon abweichen (`scope` in seiner Zeile im Kopf
     der Datei).
   - Ein Widerspruch zwischen zwei Abschnitten aus **verschiedenen** Bundles,
     die **beide** `local` sind, gilt nicht als Widerspruch. Er blockiert
     keine Bestätigung, wird nicht als offener Widerspruch markiert oder
     ausgeliefert, sondern als «anders geregelt in» (Rolle `parallel`). Die
     Kante bleibt in der Datei.
   - `set_relation` lehnt einen neuen Widerspruch dieser Art ab
     (`contradiction_between_local`).
   - Den Wert setzt ein Mensch: für das Bundle wer die Rollen setzt
     (`set_bundle_roles`), für einen Abschnitt wer dort ändern darf
     (`set_section_state`). Ein Agent nicht (`scope_human_only`).
3. **«Beide gelten, je für sich» ist ein vierter Ausgang beim Auflösen**
   (`resolve_contradiction`, `outcome: parallel`):
   - Die Kante «widerspricht» wird zu einer Kante der Rolle `parallel` (in
     der Demo `anders_geregelt_in`), beim selben Besitzer, in derselben
     Richtung, mit der Begründung der Person, im selben Commit.
   - Kein Vorrang, keine Blockade. Beide Texte werden ausgeliefert, jeder
     mit dem Hinweis auf den anderen; eine unlesbare Seite wird nur gezählt
     (ADR 0017).
   - So entsteht eine solche Kante ausschliesslich. Direkt gesetzt wird sie
     abgewiesen (`parallel_by_resolving`), wie eine Ausnahme (ADR 0018):
     Dass eine Person beide Texte gesehen und so entschieden hat, steht
     damit immer fest.

## Considered Options

- **C, Vorrang zwischen Bundles** (das Manifest sagt «dieses Bundle hat in
  seinem Bereich Vorrang vor jenem»): verworfen. Zwei gleichrangige
  Projekte haben keinen Vorrang voreinander; der Styleguide-Fall bliebe
  offen. Für den Fall «Projekt gegen Firmenregel» würde ein Projekt
  verbindliche Regeln wie den Brandschutz ohne Menschen durchbrechen; eine
  Ausnahme zu einer verbindlichen Regel verlangt aber einen Menschen
  (docs/entwurf/vorrang.md §3). Vorrang über ganze Bundles hat docs/entwurf/vorrang.md §2
  schon verworfen: Zwei Treffer aus verschiedenen Bundles handeln meist von
  verschiedenen Dingen.
- **D, Geltung über Schlagwörter** (eine Relation `gilt_fuer`, im Konzept
  vorgesehen, nicht gebaut): verworfen. Flexibler, weil der Geltungsbereich
  vom Leserkreis getrennt wäre, aber deutlich mehr Arbeit, und die Regel
  wird schwer prüfbar (wann überschneiden sich zwei Geltungsbereiche?). Das
  Konzept legt die Ablage ohnehin nach Geltungsbereich an, und die
  Bundle-Grenze trägt ihn schon.
- **E, die Blockade richtet sich nach der fragenden Person** (blockiert nur,
  wer beide Seiten lesen darf): verworfen. Es lockert docs/entwurf/vorrang.md,
  Entscheid 1, für jeden Fall, nicht nur für den gemeinten: Eine Person
  bestätigte einen Text, den jemand anderes für widerlegt hält. Mit Punkt 2
  ist der eigentliche Fall gelöst.
- **Unauflösbare Widersprüche ignorieren, wenn die Leserkreise keine
  gemeinsame Person haben:** verworfen. Die Schnittmenge ist nicht sicher
  bestimmbar (siehe Context). Vertraulich heisst nicht unabhängig: Zwei
  Regeln können dieselbe Wirklichkeit betreffen, auch wenn verschiedene
  Leute sie lesen.
- **Den Namen des Bundles in der Meldung nennen:** verworfen. Er verrät,
  dass es in diesem Bundle einen Widerspruch zu diesem Abschnitt gibt.

## Consequences

- Bis jemand auflöst, der beide Seiten lesen darf, lässt sich ein Abschnitt
  mit einem verdeckten Widerspruch nicht bestätigen. In der Demo trifft das
  «Länge der Fluchtwege»: Niemand liest Projekt B **und** darf in
  `brandschutz` bestätigen. Auflösen können Lukas Meier oder Sandra Huber
  von Projekt B aus.
- Das Abschnittsverzeichnis trägt je Abschnitt den geltenden `scope`
  (Format 6). Beim ersten Lauf nach dem Update liest der Indexdienst es
  einmal ganz neu ein; eine Änderung an einem Manifest liest es ohnehin neu
  ein.
- `read_note` liefert je Abschnitt `derived.scope` und je Notiz `bundle_id`;
  `list_relations` markiert einen Widerspruch, der keiner ist, mit
  `in_force: false`.
- Ein Abschnitt kann seine Abweichung vom Bundle heute nur auf einen der
  beiden Werte setzen, nicht wieder entfernen.
- Neu zu entscheiden, wenn ein echter Fall ohne gemeinsame Leser auftritt,
  der nicht unter Punkt 2 fällt (eine Regel gilt übergreifend, und niemand
  liest beide Seiten).

## References

- [`entwurf/vorrang.md`](../entwurf/vorrang.md) (Entscheid 1, §3, §4), ADR 0010 (Leserkreis an
  der Werkzeuggrenze), ADR 0017 (Kanten in jedes Bundle, gezählt statt
  genannt), ADR 0018 (Ausnahme nur beim Auflösen).
- `packages/knowledge-store/src/scope.ts` (`ruleScopeOf`,
  `contradictionInForce`), `bundles.ts` (`scope` im Manifest).
- `packages/mcp-server/src/operations/contradictions.ts`
  (`openContradictions`, `assertNoOpenContradiction`, `mayReadForRefusal`,
  Ausgang `parallel`), `operations/relations.ts` (`set_relation`),
  `operations/precedence.ts`, `packages/retrieval/src/catalog.ts` (Format 6).
- Tests: `mcp-server/test/contradiction-hidden.test.ts`,
  `mcp-server/test/scope-parallel.test.ts`, `knowledge-store/test/scope.test.ts`,
  `retrieval/test/catalog.test.ts`, `editor/test/relations.test.tsx`,
  `editor/test/precedence-lines.test.tsx`, `editor/test/bundle-roles.test.tsx`,
  `editor/test/axes-panel.test.tsx`.
