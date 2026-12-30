# ADR 0099 — Section ids start with four hex digits and are checked against the whole base, by the database or else by `git grep`

## Status

Accepted, 2026-12-18, decided by the user while ADR 0098 was built.
Amends ADR 0098, point 6 (section ids unique in the whole base): the
length of a new id, the way a taken id moves on, the search without a
database, and the report of duplicate ids. Design:
[`graveyard/entwurf/okf-links.md`](../graveyard/entwurf/okf-links.md#tfx-c48a0f2).

## Context

ADR 0098 made section ids unique in the whole base and kept the form of
§4.3: 6 hex digits, lengthened by two on a collision. Once every new id is
checked against the whole base, a short id costs nothing in a small bundle,
and a long one only where the short space is full.

Checking against the whole base needs to know which ids exist. The index
service's directory in PostgreSQL answers that by one query. It does not
answer right after a start, before the index service has read the newest
commit, after a rebuild, or when PostgreSQL is down. Reading and parsing
every note instead took seconds per thousand notes.

ADR 0098 also had the index service report duplicate ids that arise
anyway, «two writes at the same time». Every write in a repository runs
under its write lock (`write-lock.ts`), so two writes cannot take the same
id there. Demo and test data are generated anew.

### Out of Scope

- Ids that a person writes by hand outside taflux.
- A check digit against typing errors.

## Decision

1. **A new id starts with the first 4 hex digits of its hash.** If it is
   taken, a step of 1 to 15 is added, then one more digit of the hash is
   appended, alternately, up to 16 digits:
   `sec-3a7f → sec-3a82 → sec-3a820 → sec-3a826 → sec-3a826c → …`.
   The step comes from a digit of the hash, read from its end (a digit *n*
   gives the step *(n mod 15) + 1*), not from a new random draw.
2. **All candidates of a hash are known in advance.** A write asks once
   which of them are taken and runs again with those reserved; with the
   same salt it draws the same hashes, so a taken id moves one step along
   its candidates instead of being replaced by an unrelated one.
3. **Who answers which ids are taken:** the database (the directory's
   `takenSectionIds`, by the index on `section_id`); if it does not answer,
   one `git grep -F` for the markers `{#sec-…}` over every file in git; if
   that fails too, the write is refused (`section_lookup_unavailable`).
   The same order holds for finding a link's section by its id when a write
   makes links unambiguous (ADR 0098, point 4).
4. **No report of duplicate ids** by the index service: the write lock
   leaves no way for one to arise through taflux.
5. A section id is `sec-` followed by 4 or more lower-case hex digits.

## Considered Options

- **Plus one on a collision.** Rejected: an id placed after a collision
  sits next to a taken one, and the next collision there hits its
  neighbour more often than chance (primary clustering); and a full short
  space (4 million sections, every 4-digit id taken) would take many steps.
- **A random step drawn anew at each try.** Rejected: the candidates would
  not be known in advance (one question to the database per step), and a
  retry would not give the same ones.
- **Reading every note when no database answers.** Rejected by the user:
  `git grep` searches in C without parsing, in milliseconds for thousands
  of notes; a parse costs seconds.
- **Writing without the check when neither answers.** Rejected: an id that
  exists twice points an edge or a link at the wrong section without anyone
  noticing.
- **A new operational notice for duplicate ids.** Rejected, see point 4.

## Consequences

- Small bundles keep short ids; in a large base most ids have 5 to 8
  digits.
- With 4 digits a mistyped id hits an existing section more often than with
  6. The tools name title and file of every target, so an agent sees what it
  hit.
- A write that mints ids fails while neither PostgreSQL nor git answers.
- A marker `{#sec-…}` inside a code block counts as taken; the new id moves
  one step further.
- The demo's ids change; tests that name them were adjusted.

## References

- [`graveyard/entwurf/okf-links.md`](../graveyard/entwurf/okf-links.md)
- Code: `packages/knowledge-store/src/ids.ts` (`idCandidates`),
  `packages/mcp-server/src/operations/unique-ids.ts`,
  `packages/mcp-server/src/fs-adapter.ts` (`findFixed`)
- ADR 0098, ADR 0070
