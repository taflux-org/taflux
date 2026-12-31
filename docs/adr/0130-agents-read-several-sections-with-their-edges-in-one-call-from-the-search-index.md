# ADR 0130 — Agents read several sections with their edges in one call, from the search index

## Status

Accepted and decided by the user, 2026-12-31.

## Context

A person asks an agent for a summary. After the search, the agent reads the
sections it needs. `read_section` gave one section per call, `list_relations`
the edges of one. After every answer the model has to decide anew, which costs
time, with a local model most of all.

What shapes the choice:

- **At the cloud endpoint an agent could not read at all.** `read_section` opened
  the file of the note, and the files also hold what this endpoint must not
  have. Such tools do not exist there, and that must stay so.
- **A rule looks complete without its exception.**
- **A model can only take in so much text at once.** taflux does not reliably know
  which model asks.

### Out of Scope

- What a search returns is not decided here.
- That a change needs the checksum is not decided here.
- People read a note in the editor, from its file (ADR 0129).

## Decision

1. **`read_sections` replaces `read_section`.** One call names up to 20 sections,
   each by file and ID, and gets text, state, checksum and edges of each.
2. **It reads from the search index of its endpoint, at every endpoint, never from
   the files.** Every endpoint that reads offers it, also the cloud endpoint.
   *Why:* its database holds only what it may have. The rule that tools which
   open files do not exist there stays as it is. And there is one way for all.
3. **What the endpoint does not have is «not here», without a reason:** too
   confidential, not confirmed, in quarantine, unknown, or saved a moment ago.
   A section in a bundle the person may not read is called that, as at every
   tool (ADR 0010). This follows from the path alone and says nothing about
   whether the section exists.
4. **One section that is missing does not hold up the others.** So the tool checks
   the bundle of each section itself, instead of the check before the tool.
5. **Exceptions, contradictions and refinements always come along, in full**, in the
   same form as in a search. The hint about an exception this endpoint does not
   have (ADR 0114) belongs to them.
6. **The other edges come along up to a limit**, 10 for each section: kind,
   direction, remark, and title and address of the other side. The answer says
   how many of which kind are missing. Headings above, below and beside a
   section are no such edges.
7. **The answer has a maximum length in characters**, 12,000 by default. The caller can
   ask for more, up to 40,000. Sections that do not fit are named with their
   length. taflux never cuts in silence.
8. **A section longer than the whole answer comes with its beginning only**, marked,
   and without a checksum.
   *Why:* otherwise an agent could replace a text it has read half of.
9. **The checksum has 12 characters** and covers title and text (`seenHash`).
   *Why so short:* a small model copies 64 characters wrongly more often.
10. **The limits are settings of the endpoint** (`TAFLUX_READ_SECTIONS`,
    `TAFLUX_READ_CHARS`, `TAFLUX_READ_CHARS_MAX`, `TAFLUX_READ_EDGES`). The defaults
    are not measured.

## Considered Options

- **Read the files at the local endpoint, the database in the cloud.** The local
  agent would see a new text at once. Rejected: the rule for the cloud endpoint
  would need an exception, and the files also hold text in quarantine.
- **taflux follows the edges by itself and adds the neighbours.** Rejected: taflux does
  not know which direction matters for the question. The agent sees it from kind
  and remark.
- **An error for the whole call if one section is missing.** Rejected: the agent would
  have to ask for all the others again.
- **Keep `read_section` as well.** Rejected: a model would go on calling it once per
  section.

## Consequences

- Seven sections need one call instead of seven, and their edges none of their own.
- An agent at the cloud endpoint can read a section it has found, and its
  neighbours.
- A text is there only once the index service has read its commit. Without the
  embedding model it stays at the old one (ADR 0129).
- Who may maintain a section and who owns it is not in the answer; the search
  index does not hold it.
- Programs and instructions that name `read_section` must be changed.

## References

- Code: `packages/mcp-server/src/tools/read-sections.ts`,
  `packages/mcp-server/src/operations/read-sections.ts`,
  `packages/mcp-server/src/agent-limits.ts`,
  `packages/retrieval/src/postgres-index.ts` (`readSections`),
  `packages/knowledge-store/src/derive.ts` (`sectionChecksum`)
- Tests: `packages/mcp-server/test/read-sections.test.ts`,
  `packages/mcp-server/test/m4b-leak-attempts.test.ts`,
  `packages/mcp-server/test/delivery-log.test.ts`
- [Plan](../further_dev/suche-und-lesen-fuer-agenten.md) (in German)
- [ADR 0010](0010-leserkreis-an-der-werkzeuggrenze.md),
  [ADR 0113](0113-encrypted-log-of-the-sections-an-agent-received.md),
  [ADR 0114](0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md),
  [ADR 0128](0128-for-an-agent-a-section-in-quarantine-does-not-exist.md),
  [ADR 0129](0129-the-directory-does-not-wait-for-the-vectors.md)
