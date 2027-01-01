# ADR 0131 — A search returns excerpts and at most one whole text, and the server tells the agent how to go on

## Status

Accepted and decided by the user, 2026-12-31. Point 3 now holds only for endpoints set to
`excerpt`, see [ADR 0134](0134-a-search-follows-the-edges-of-its-first-hits-itself.md).

## Context

`search_knowledge` sent the whole text of the first three hits, the first words
of the others, and the headings of every note with a hit. An agent could not
judge the fourth hit, received three texts of which it often needed none, and
searched again. Since ADR 0130 it can read all the sections it needs in one
call. The search only has to let it choose.

What shapes the choice:

- **The search by meaning does not know where in a section the match is.** Each
  section has one vector for its whole text.
- **The first place is not always earned.** If the search by words and the search
  by meaning find different sections, their first ones have the same score.
  Without a reranker, the bindingness or the alphabet decides.
- **Not every client passes the instructions of a server on to the model.**

### Out of Scope

- Which sections a search finds, and in which order, is not changed. Neither is
  when it says that nothing fits well (`weak_match`).
- The search in the editor is not changed.

## Decision

1. **Every hit comes with an excerpt**, about 300 characters, and the length of the
   whole text. If a word of the request stands in the text, the excerpt shows
   the place with the most different ones; otherwise the beginning. The hit says
   which. A text no longer than an excerpt comes whole.
   *Why say it:* a beginning proves nothing about why the section was found.
2. **The words are found by the index itself**, with its word stems, not by a second
   search in the program. Only for word beginnings (ADR 0076), whose place the
   index does not report, does the program look.
3. **At most one hit comes with its whole text: the first**, and only if all of this
   holds:
   - the reranker has put the hits in order, or both searches have this section
     in first place;
   - the search does not say that nothing fits well;
   - the text has at most 1,500 characters.

   It then has the checksum of ADR 0130. An excerpt never has one.
4. **The headings of the notes no longer come along.** *Why:* they made up much of
   the answer. The path names the note, and `read_note` shows how it is built.
5. **When connecting, the server tells an agent how to get to an answer:** search
   once, read all that fits in one call, follow edges only if something is
   missing, answer. The descriptions of both tools say the same. An endpoint
   that does not offer both tools says nothing, nor does the editor.
6. **The sizes are settings of the endpoint** (`TAFLUX_SEARCH_HITS`,
   `TAFLUX_SEARCH_EXCERPT`, `TAFLUX_SEARCH_WHOLE`). The defaults are not measured.
7. **Who only needs to know which sections fit gets no text:** the editor, the
   suggester and the hint at similar sections.

## Considered Options

- **Keep three whole texts.** Rejected: they fill the model's context before it has
  chosen.
- **No whole text at all.** Rejected: a simple question would always need a second
  call.
- **The whole text of the first hit in every case.** Rejected: where the first place
  comes from the alphabet, the model would take a random section for the answer.
- **Let a language model write a summary of each section.** Rejected: it could leave
  out an exception, and nobody would have confirmed it.
- **Keep the headings of the notes.** Rejected by the user; see point 4.

## Consequences

- An agent sees of every hit why it was found, and chooses among ten instead of
  three.
- Most questions need two calls: search and read. A simple one may need only one.
- An excerpt can leave out what matters in a section. The tool and each answer say
  that it must be read first; whether a model keeps to it is for the measurement
  to show.
- The [encrypted log](0113-encrypted-log-of-the-sections-an-agent-received.md) counts an
  excerpt as text that went out.
- Each search with excerpts asks the database once more, for all hits together.
- Programs that read `toc` or `summary` from the answer must be changed.

## References

- Code: `packages/retrieval/src/excerpt.ts`,
  `packages/retrieval/src/postgres-index.ts` (`withTexts`, `foundPlaces`),
  `packages/mcp-server/src/tools/notes.ts`,
  `packages/mcp-server/src/agent-instructions.ts`,
  `packages/mcp-server/src/agent-limits.ts`
- Tests: `packages/retrieval/test/excerpt.test.ts`,
  `packages/mcp-server/test/search-excerpts.test.ts`
- [Plan](../further_dev/suche-und-lesen-fuer-agenten.md) (in German)
- [ADR 0041](0041-reranker-kopf-aus-beiden-armen.md),
  [ADR 0045](0045-reranker-4b-nur-fuer-agenten.md),
  [ADR 0076](0076-word-search-finds-word-beginnings.md),
  [ADR 0130](0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md)
