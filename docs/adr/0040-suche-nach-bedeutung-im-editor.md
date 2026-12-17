# ADR 0040 — Das Suchfeld des Editors sucht nach Bedeutung; Filter wirken vor der Rangfolge; Suchen im Editor ist keine Auslieferung

## Status

Accepted, 2026-11-23. Löst für das Suchfeld den Entscheid E-UX1 (Variante
A, wörtliche Suche im Browser) ab, der mit ADR 0024 auf den Server
übergegangen war. Entwurf und Begründung:
[`entwurf/suche-nach-bedeutung-im-editor.md`](../graveyard/entwurf/suche-nach-bedeutung-im-editor.md).
Punkt 5 (wann) geändert durch
[ADR 0041](0041-reranker-kopf-aus-beiden-armen.md): nach Bedeutung erst
nach Enter.

## Context

Das Suchfeld des Editors fand nur Buchstabenfolgen (pg_trgm im
Abschnittsverzeichnis). Die Suche nach Bedeutung (BM25, Vektoren,
Reranker) gab es nur für Agenten (`search_knowledge`). Sie war für das
Suchfeld verworfen worden, weil sie nur gültige Abschnitte liefert und
jeder Aufruf eine Zeile `delivery` schreibt. Der Nutzer will die Suche nach
Bedeutung im Editor; Hauptbedingung: Ein Filter auf Ordner oder andere
Merkmale muss weiter wirken.

## Decision

1. **`find_sections` mit `ranking: "meaning"`**, kein neues Werkzeug. Nur
   in den Ansichten «Alle» und «Gültig»; «Prüfung» und «Quarantäne»
   bleiben wörtlich (Abschnitte in Quarantäne stehen nicht im Suchindex).
2. **Filter wirken vor der Rangfolge.** Mit Filtern holt der Weg die
   erlaubten Abschnitte aus dem Abschnittsverzeichnis und gibt sie der
   Suche (`QueryOptions.only`); beide Arme halten sich in ihrem SQL daran,
   der Vektor-Arm rechnet dann genau statt über den HNSW-Index
   (`exactVectorKeys`). Ein kleiner Ordner bekommt so seine besten
   Abschnitte, nicht den Rest der besten aller. Ohne Filter: nur Leserkreis
   und Ansicht (`anyValidity`, `mode: "strict"` für «Gültig»).
3. **Wörtliche Treffer bleiben**, nach den Treffern nach Bedeutung.
4. **Suchen im Editor ist keine Auslieferung**: keine Zeile `delivery`.
   Eine Auslieferung ist, was ein Modell erreicht.
5. **Wann:** Die wörtliche Liste erscheint beim Tippen wie bisher; die
   Rangfolge nach Bedeutung 400 ms danach und ersetzt sie. Ohne
   Embedding-Dienst bleibt die wörtliche Liste, mit einem Hinweis.

## Abweichungen vom Entwurf

- Wörtliche Treffer werden nicht in die Rangfolge eingemischt, sondern
  folgen ihr: Das Verzeichnis liefert sie nach Pfad, nicht nach Relevanz;
  eingemischt hätte diese Reihenfolge als Rang gezählt.
- Enter überspringt die Pause nicht; die Rangfolge kommt immer 400 ms nach
  der wörtlichen Antwort.

## Consequences

- Das Ziel «jeder Schritt unter 100 ms» (ADR 0029) gilt für die wörtliche
  Liste; die Rangfolge nach Bedeutung ist nicht gemessen (vom Nutzer so
  entschieden: wenn zu langsam, später optimieren).
- Mit Filtern liest der Weg einmal die Schlüssel aller erlaubten
  Abschnitte aus dem Verzeichnis (ohne Text); der Vektor-Arm rechnet über
  sie alle.
- Dateien ausserhalb jedes Bundles findet nur die wörtliche Suche (die
  Suche nach Bedeutung sucht in lesbaren Bundles, wie für Agenten).
- Stolperdrähte: `mcp-server/test/find-sections-meaning.test.ts` (Filter
  erreicht beide Arme; Leserkreis; Ansichten; keine Zeile `delivery`;
  Rückfall), `editor/test/use-found-rows-meaning.test.ts`.

## References

- `retrieval/src/postgres-index.ts` (`query`, `bm25Keys`,
  `exactVectorKeys`), `knowledge-store/src/index-port.ts`
  (`QueryOptions.only`, `anyValidity`),
  `mcp-server/src/operations/find-sections.ts` (`rankedByMeaning`),
  `mcp-server/src/tools/lists.ts`, `editor/src/lib/use-found-rows.ts`.
- ADR 0024 (Listen aus dem Verzeichnis), ADR 0029 (Leistungsziel).
