# ADR 0100 — A footnote cites a `sources` entry, and taflux writes its definition into the section from that entry

## Status

Accepted, 2026-12-19, decided by the user on 2026-12-18 and 2026-12-19.
Amends ADR 0096, point 8 (the import no longer drops foreign `sources`)
and ADR 0097 (a new key `imported_with` in `x-taflux-source`). Design:
[`graveyard/entwurf/fussnoten-je-abschnitt.md`](../graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-6f17b4e).

## Context

OKF v0.3 cites a single claim with a Markdown footnote (§4.2, §5.1): the
footnote's label is the `id` of an entry in the file's `sources`, and a
reader finds the source through that entry, not through the footnote's
text. OKF thinks in files: `sources` is listed once per file, and the
definitions usually stand at the end of the file.

taflux confirms, searches, exports and withholds **sections**. A section
is confirmed by the hash of its own text (ADR 0068, point 15). A footnote
whose definition stands in another section breaks that: whoever sees only
the section (a hit, the cloud index, an export without the other section)
sees a reference without a target, and whoever changes the definition
changes the evidence of a section without it losing its confirmation.

Every section line already names the sources it rests on
(`sources: [id, …]`); the import and research runs write it. Nothing
writes footnotes, and the import kept a foreign footnote as plain text.

### Out of Scope

- Which sources an export may carry beyond the rule in point 9.
- How a change of the cited document itself is noticed (the source
  watcher, `reopened: { reason: source }`).

## Decision

1. **The `sources` entry is authoritative; the definition is derived from
   it.** A section that cites a source carries the reference `[^id]` and
   the definition `[^id]: …` in its own text. taflux builds the definition
   as a syntax tree from the entry — the title as text, then the
   `resource`, as a link if it starts with `http:` or `https:`, otherwise
   as text; the `resource` alone if there is no title or the title equals
   it — and writes it with the store's Markdown writer. What the writer
   produces is the canonical form (a URL appears as `<https://…>`). The
   gate builds it the same way and refuses any other text.
2. Because the definition is part of the section's text, it is part of the
   hash: a changed source takes away the confirmation of every section
   that cites it. The hash rule of ADR 0068, point 15 stays as it is.
3. **The section line `sources` stays stored.** Every footnote label in a
   section must be in its line. An id in the line without a footnote means
   «the whole section rests on this source» (provenance), as the import
   and research runs write it.
4. **Gate rules per section:** every reference has exactly one definition
   in the same section, equal to the canonical form; every definition has
   a reference in the same section; every label is a `sources` entry of
   the file, spelled exactly like its id, and stands in the section line.
   There is no transition for existing data.
5. **Writing a section** (`write_section`, `create_section`, the editor,
   proposals): taflux puts in the canonical definition for every
   reference, after the last block of the section, and takes out
   definitions without a reference; the result reports both. Referenced
   ids are added to the section line. Both tools take
   `sources: [{ id, title?, resource }]` for new entries; a reference to an
   unknown id without them is refused, naming the id.
6. **Changing a source:** the tool `set_source` changes `title` and/or
   `resource` of an entry and every definition of it in one commit, after
   checking the note's fingerprint (`base`). Sections that name the source
   only in their line are reopened with `reopened: { reason: source }`. An
   agent may call it: it only takes trust away.
7. **Removing:** the tool `remove_source` is offered to people only, like
   `confirm_section`; an agent's endpoint does not list it. With a section, it drops the id from that
   section's line, refused while the text cites it. Without a section, it
   drops the entry from the header, refused while a section names it. A
   human deleting the last reference keeps the id as provenance.
8. **Import:** foreign `sources` entries are taken over with their OKF
   fields, each marked `x-taflux-source.imported_with: <id of the import's
   own entry>`. A foreign footnote with an entry gets the canonical
   definition in every section that uses it; one without an entry gets an
   entry with its text as `title` and `resource`. The import reports every
   footnote text it replaced.
9. **Export:** a source that no section names leaves only with the whole
   note.

## Considered Options

- **The definition as free text in the section (variant A).** Rejected:
  a foreign reader follows the entry, not the definition; changing the
  entry's `resource` would change what that reader sees without taking
  away any confirmation.
- **Only the reference in the text, the hash extended by the cited
  entries (variant B).** Rejected: it changes the hash rule of ADR 0068,
  and a Markdown reader without taflux shows `[^id]` without a definition
  as plain text.
- **A canonical form written by hand** (a bare URL). Rejected after a
  throwaway test: GFM reads a bare URL as a link, and the writer then
  writes it in angle brackets, so the text changed on the first save.
- **Every absolute URL as a link.** Rejected: a `taflux://` link in a
  definition would fall under the link rewriting of ADR 0098 and stop
  matching its canonical form.
- **Changing or removing sources through a field of `write_section`.**
  Rejected: a call that names one section would change others.
- **Removing as a tool for agents.** Rejected by the user: rarely needed,
  easy to misuse, and what is removed is out of sight.
- **Checking only sections that a write changes.** Not needed: there is
  no data with footnotes from before.

## Consequences

- The same definition can stand in several sections of a file; GFM takes
  the first, and all are equal.
- An agent writes only `[^id]`; taflux writes the definition.
- The editor removes the definitions from its document after reading the
  text and shows a list of the section's sources instead.
- An imported note can carry sources that no section names.
- The demos are generated anew.

## References

- [`graveyard/entwurf/fussnoten-je-abschnitt.md`](../graveyard/entwurf/fussnoten-je-abschnitt.md)
- OKF v0.3, §4.2 and §5.1 ([`okf/okf-v0.3.md`](../okf/okf-v0.3.md))
- ADR 0068, ADR 0096, ADR 0097, ADR 0098
- Code: `packages/knowledge-store/src/footnotes.ts`,
  `packages/knowledge-store/src/gate.ts`,
  `packages/mcp-server/src/operations/sources.ts`
