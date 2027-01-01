---
type: Runtime View
title: "One search, step by step"
description: "What happens between the question of an agent and the hits it gets back."
tags: [runtime, search]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T16:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/tools/notes.ts
  - packages/mcp-server/src/tools/delivery-finding.ts
  - packages/mcp-server/src/agent-instructions.ts
  - packages/mcp-server/src/operations/read-sections.ts
  - packages/mcp-server/src/operations/search-index.ts
  - packages/mcp-server/src/operations/search-texts.ts
  - packages/mcp-server/src/agent-limits.ts
  - packages/mcp-server/src/operations/precedence.ts
  - packages/retrieval/src/postgres-index.ts
  - packages/retrieval/src/excerpt.ts
  - packages/retrieval/src/rrf.ts
  - packages/retrieval/src/reranker.ts
  - compose.yaml
---

# One search, step by step

An agent calls `search_knowledge` with a query. The endpoint searches in its
database and returns hits: the sections that match best. A search changes neither
the notes nor the search index.

![Sequence: the endpoint works out the readable bundles, gets a vector for the query, searches PostgreSQL by words and by meaning, combines both lists, may ask the reranker, and returns the hits](../diagrams/svg/search.svg)

## Steps

- **Steps 1 and 2:** The endpoint works out which bundles the person may read. It
  uses the [reader groups](../glossary/reader-groups.md) of the bundles. The agent cannot influence this.
- **Steps 3 and 4:** The model server turns the query into a vector.
- **Steps 5 to 8:** PostgreSQL searches by words and by meaning. Both searches look
  only at the readable bundles and only at sections that are currently valid. Each
  returns at most 50 sections.
- **Step 9:** The endpoint combines both lists with Reciprocal Rank Fusion (RRF, a
  method that uses the position of a section in each list). A binding section
  then gets a higher weight than a recommended one, and a recommended one a higher
  weight than an informational one.
- **Steps 10 and 11:** If the best results of the two searches differ, a second
  model, the reranker, reads these sections and sorts them again. This can be
  switched off. The search in the editor runs without it by default.
- **Step 12:** The endpoint returns 10 hits, unless the agent asks for another
  number (at most 50).

## What a hit contains

| Part | Purpose |
| --- | --- |
| File and section ID | The agent can cite the section, and a person can open it. |
| Title and length | The headings above it are named too (`under`). |
| Whole text or excerpt | An excerpt shows the place where the words of the query stand. If the section was found without a word of its text, it shows the beginning. The hit says which (`excerpt.from`). |
| State | Classification, validity, bindingness, and whether a person confirmed the current text |
| Precedence | Named if the section is an exception, contradicts another section, or refines it. At `taflux-cloud` also how many exceptions and contradictions are missing there, as far as the [disclosure level](../glossary/disclosure-level.md) allows |

## Which whole texts come along

The endpoint follows the edges of the first hits itself, one step far, so that the agent can usually answer
after one call. It collects whole texts in this order:

1. the first three sections of the word search and the first three of the search by meaning
2. their exceptions, contradictions and refinements, also in other notes
3. the parent, the children and the neighbours in the same note
4. the other edges; suggestions and mere mentions last

It stops at 10,000 characters. A text is never cut: one that does not fit is named with its title (`left_out`).
What came along because of an edge is in `neighbours`, with the hit it belongs to.

`TAFLUX_SEARCH_DETAIL` changes this for an endpoint: `edges` is the default, `text` leaves out the connected
sections, and `excerpt` brings at most one whole text. Then the first hit comes whole if the search is sure of the first
place, does not warn, and the text has at most 1,500 characters. The [settings](../deployment/settings.md#what-an-agent-gets-at-once)
list all sizes.

How several small models get along with this: [Local models, measured](../quality/local-models.md).

## After the search

Each answer ends with the next step that fits it. When an agent connects, the endpoint also tells it how to
proceed. If something is still missing, the agent reads up to 20 sections in one call with `read_sections`. This tool
reads the same database as the search, so `taflux-cloud` offers it too. Each section comes
with its exceptions, contradictions and refinements, and with its other edges.

What the endpoint does not have is «not here», without a reason. An agent can therefore not find out by
trying which confidential sections exist.

At `taflux-local`, the agent can also see with `read_note` how a note is built: its sections with state and
length, and its sources. It gets no texts there. The answer comes from the [directory](../interfaces/database.md#directory),
which `taflux-cloud` does not have; so that endpoint does not offer the tool.

## Good to know

- With `mode: strict`, the search returns only sections whose current text a person
  confirmed.
- If no hit fits well, the answer says so (`weak_match`).
- The answer names the words of the query that stand in no section searched (`words_nowhere`). The agent then
  knows that searching with similar words does not help. A word that stands only in a section the person may not
  read is reported like one that does not exist.
- At `taflux-cloud`, the search leaves out all sections that the [trust space](../glossary/trust-space.md) does
  not admit. The index service counts them afterwards. The settings of the trust
  space decide what the agent learns about this.
- A text that was just saved is found only after the index service has read the
  commit.

## Decisions

- [ADR 0004](../../adr/0004-hybride-suche-pg-search-und-pgvector.md): word search and search by meaning together
- [ADR 0009](../../adr/0009-suche-nur-in-lesbaren-bundles.md): search only in readable bundles
- [ADR 0041](../../adr/0041-reranker-kopf-aus-beiden-armen.md): what the reranker reads
- [ADR 0045](../../adr/0045-reranker-4b-nur-fuer-agenten.md): the reranker only for agents by default
- [ADR 0130](../../adr/0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md): reading several sections in one call
- [ADR 0131](../../adr/0131-a-search-returns-excerpts-and-at-most-one-whole-text.md): excerpts, and at most one whole text
- [ADR 0133](../../adr/0133-agents-learn-about-notes-and-edges-from-the-database.md): what an agent learns about a whole note
- [ADR 0134](../../adr/0134-a-search-follows-the-edges-of-its-first-hits-itself.md): the search follows the edges of its first hits

## See also

- [Search databases](../building-blocks/search-databases.md)
- [mcp-server](../building-blocks/mcp-server.md)
- [Storage, index and endpoints](../building-blocks/storage-index-endpoints.md)
- [Find knowledge](../ux/user-flows/find-knowledge.md)
