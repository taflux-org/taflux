# ADR 0075 — Similar sections in the editor's panel come from a search of their own, without reranker and without a delivery line

## Status

Accepted and decided by the user, 2026-12-11, 

## Context

The panel «Zusammenhang» of the editor lists sections similar to the one
being read («Ähnlich»). It asked `search_knowledge`, the search of the
agents. That search reranks its hits with Qwen3-Reranker-4B (ADR 0045) and
writes a line into the log of deliveries for every call.

The timing log (ADR 0074) showed 2.4 to 4.6 s per opened section in the demo
«Ingenieurbüro». And a person reading in the editor is no delivery to a model
(ADR 0040): the log of deliveries filled with lines nobody had delivered.

## Decision

1. A tool **`similar_sections`** for people only (`human_only`), not offered
   to an agent: inputs `query` (the title and text of the section, at most
   2 000 characters), `except` (the section itself, left out) and `limit`
   (at most 10, default 6).
2. It asks the same index with the readable bundles of the person, as
   `search_knowledge` does, but **without reranker** (`rerank: false`, the
   fused order of ADR 0041) and **without a delivery line**. It gives no
   precedence lines: the person opens a hit to see more.
3. The editor's panel asks `similar_sections` instead of `search_knowledge`,
   still only once the block is opened.

## Considered Options

- **A — a tool of its own (chosen).** One more tool schema; the list keeps
  its meaning: the sections most similar to this one.
- **B — `find_sections` with the text as words and `except`.** No new
  schema, but the mixed list puts the hits of the word search first; for a
  text of 500 characters that is a list of shared words, not of similar
  sections.
- **C — a flag on `search_knowledge`.** The agents' tool would carry an
  input only the editor may use; refused, the tools stay apart.

## Consequences

- The list appears in about the time of the editor's own search (no model
  reads the candidates again); its order may differ from before in places
  where the reranker changed it.
- The log of deliveries holds deliveries again, not the reading of people.
- The tool table (`tool-registry.ts`, `roles.ts`) has one more entry;
  the reader circle and the roles treat it as `search_knowledge`.

## References

- [ADR 0040](0040-suche-nach-bedeutung-im-editor.md) (searching in the
  editor is no delivery), [ADR 0041](0041-reranker-kopf-aus-beiden-armen.md),
  [ADR 0045](0045-reranker-4b-nur-fuer-agenten.md),
  [ADR 0074](0074-edge-ends-and-section-lookups-read-only-their-partitions.md)
  (the timing log)
