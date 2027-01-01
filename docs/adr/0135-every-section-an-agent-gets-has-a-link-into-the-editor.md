# ADR 0135 — Every section an agent gets has a link into the editor

## Status

Accepted and decided by the user, 2027-01-01.

## Context

Agents name their sources as `geschaeftsleitung/organisation.md#sec-543a`. Whoever
wants to check an answer has to look for the section in the editor by hand. The editor
already has an address for every section: `<editor>/#/note/<section ID>`. The agents did
not know it.

### Out of Scope

- **The sign-in does not remember the address.** Whoever is not signed in lands on the
  start page once, and opens the link again. People who ask an agent are almost always
  signed in.
- Sections that are only named, such as the other side of an edge, get no link.

## Decision

1. **Every section that comes with its text or an excerpt carries its whole address,** in
   `search_knowledge` and `read_sections`: in the data as `url`, in the text for the model
   as a Markdown link. The answer ends with the request to name sources as these links.
2. **The address contains the section ID only,** no title and no path. It opens nothing:
   the editor asks for the sign-in and decides what the person may read.
3. **`TAFLUX_EDITOR_BASE_URL` names the editor.** Docker Compose sets it at both agent
   endpoints. Without it, there are no links.
4. **The cloud endpoint gives links too.** `TAFLUX_CLOUD_EDITOR_URL`, left empty, switches
   them off there.
5. **Brackets in a title are escaped.** Anyone who may write can choose a title; it must
   not be able to end the link and lead to another address.

## Considered Options

- **Name the form of the address once per answer,** and let the model put it together.
  Shorter, but small models make mistakes with it.
- **The address only in the data:** some agent apps show the model only the text.

## Consequences

**Good:** An answer can be checked with one click.

**Cost:** A few more characters for each section. The provider of a cloud model learns
the address of the editor.

## References

- The addresses of the editor: `packages/editor/src/lib/route.ts`
- [ADR 0130](0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md)
