# ADR 0128 — For an agent, a section in quarantine does not exist

## Status

Accepted and decided by the user, 2026-12-31.

## Context

Text from a source nobody vouches for waits in quarantine until a person has
decided about it. It may hold hidden instructions for agents. The concept
says that such text does not exist for the system until then.

The search index keeps this: it holds no section in quarantine, and none gets
a vector. The tools that open a note by its path did not. An agent at the
local endpoint could:

- read the whole text with `read_note` and `read_section`;
- read titles with `list_relations`, with the preview of `set_heading`, with
  `list_notes` and in the inbox of `list_review_queue`;
- delete such a section with `delete_section`, before a person had seen it.

### Out of Scope

- What people see. The editor lists these sections, and a person decides.
- What a write-only endpoint may add to its own waiting note.
- Links and edges that already name such a section by its ID: an agent sees
  them like a link to a section that is missing.

## Decision

1. **For an agent, a section in quarantine does not exist**, at every tool that
   reads or changes. It gets the same answer as for an ID that does not exist.
2. **The input is checked in one place, before every tool**
   (`assertOutsideQuarantine`), as a step of its own after the check of reader
   groups and roles.
   *Why:* a check in each tool would be forgotten in the next one.
3. **A tool that answers from a whole note leaves these sections out**, also their
   lines in the header and the sources only they name.
4. **A note that holds nothing else is not there either.** `list_notes` and the
   inbox of `list_review_queue` leave it out.
5. **Two refusals say that something waits, and nothing about it:** a new note
   whose name is taken, and a heading whose level cannot change because text
   below it waits. Without a reason, the agent would try again and again.
6. **A test has a call for every tool an agent is offered.** A new tool without one
   makes it fail.

## Considered Options

- **Say «locked, waits for a person».** The agent could explain why something is
  missing. Rejected: there would be a second kind of answer at every tool, and
  the editor already tells the person.
- **Only hide the text.** Rejected: a title can hold an instruction too.
- **Do not store such text in the directory** (the table from which the editor
  takes its lists). Rejected: the editor needs it for the list of the
  quarantine, and no tool for agents hands it out from there.

## Consequences

- Text in quarantine reaches no model through taflux.
- An agent cannot say why a section is missing.
- An agent can no longer remove such a section. A person discards it, or it
  expires.

## References

- Code: `packages/mcp-server/src/quarantine-guard.ts`,
  `packages/mcp-server/src/tools.ts`,
  `packages/mcp-server/src/operations/notes.ts`,
  `packages/mcp-server/src/operations/relations.ts`,
  `packages/mcp-server/src/operations/set-heading.ts`,
  `packages/mcp-server/src/operations/review-queue.ts`
- Test: `packages/mcp-server/test/quarantine-agent.test.ts`
- [Quarantine](../technical/runtime/quarantine.md)
- [ADR 0010](0010-leserkreis-an-der-werkzeuggrenze.md),
  [ADR 0031](0031-cloud-endpunkt-ohne-geschlossenen-bestand.md)
