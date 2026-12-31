# ADR 0133 — Agents learn about notes and edges from the database

## Status

Accepted and decided by the user, 2026-12-31.

## Context

At the endpoint of the most closed trust space, `read_note`, `list_notes` and
`list_relations` opened the files of the knowledge base, for people and agents
alike. `read_note` returned the whole note: an agent could load a very long text
with one call, past every limit of `read_sections` (ADR 0130), and got the state
of each section twice. `list_notes` opened every file.

What shapes the choice:

- **The files hold text in quarantine, the search index does not.** The directory
  (`catalog`) holds it too, marked.
- **An agent needs three things of a whole note:** which sections it has, its
  sources, and the fingerprint `set_source` compares with.
- **People need more:** the editor shows and edits the note itself.

### Out of Scope

- Filtering trust spaces are not changed: they have no directory, and these
  tools do not exist there.
- `list_review_queue` still reads the files that wait for a decision.
- Nothing changes for people.

## Decision

1. **For an agent, the three tools answer from the database only.** How a note is
   built and which notes there are comes from the directory, edges from the search
   index.
2. **`read_note` returns no texts to an agent:** address, title, level, state and length of
   each section, the sources, and the fingerprint. The texts come from `read_sections`.
3. **Sections in quarantine are left out by the query itself.** A source that only
   they name is left out too. A note without a title of its own is not named
   after a heading in quarantine.
   *Why in the query:* what never leaves the database cannot be forgotten later.
4. **All of it comes from one statement**, so sections, sources and fingerprint belong to the
   same version of the note.
5. **The directory stores the fingerprint and the sources an agent may see**, and is
   therefore written anew once (`CATALOG_LAYOUT` 11).
6. **If the directory has not read the newest commit, the answer waits up to two
   seconds**, then comes with what is there. Without a usable directory, the
   call is refused; there is no way back to the files.
7. **`list_relations` no longer says to an agent** why an exception was rejected, whether
   the confirmation of an edge has lapsed, or how a contradiction could be
   resolved. Only a person decides about these.
8. **The check before every tool that a named section is not in quarantine keeps
   reading the file** (ADR 0128). *Why:* the file is newer than the database.

## Considered Options

- **Read the file and leave the texts out.** Rejected: the database is the one source for
  agents, and every new field would need the check for quarantine again.
- **Build `read_note` from the search index.** Rejected: it does not know the order of the
  sections, the sources or the fingerprint.
- **Remove `read_note` for agents.** Rejected: without it an agent cannot change a
  source, and cannot see what else a note contains.
- **Fall back to the file if the directory is missing.** Rejected: that would keep the second
  way, and it would only be used when something is wrong.

## Consequences

- No tool for agents returns the text of a section past the limits of
  `read_sections`.
- `list_notes` no longer opens every file.
- The index service writes the directory anew once after the update. The vectors
  stay.
- The encrypted log (ADR 0113) lists the sections of `read_note` as titles.
- Programs that read texts from `read_note` as an agent must be changed. A section
  is named by `section_id` there, as in the other tools, not by `id`.

## References

- Code: `packages/mcp-server/src/operations/agent-notes.ts`,
  `packages/mcp-server/src/tools/notes.ts`,
  `packages/retrieval/src/catalog.ts` (`agentNotes`, `noteOutline`),
  `packages/mcp-server/src/indexer/catalog-rows.ts`
- Tests: `packages/mcp-server/test/agent-notes.test.ts`,
  `packages/mcp-server/test/quarantine-agent.test.ts`
- [Plan](../further_dev/suche-und-lesen-fuer-agenten.md) (in German)
- [ADR 0128](0128-for-an-agent-a-section-in-quarantine-does-not-exist.md),
  [ADR 0129](0129-the-directory-does-not-wait-for-the-vectors.md),
  [ADR 0130](0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md)
