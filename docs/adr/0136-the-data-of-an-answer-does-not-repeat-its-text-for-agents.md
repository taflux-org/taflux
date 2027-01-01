# ADR 0136 — The data of an answer does not repeat its text for agents

## Status

Accepted and decided by the user, 2027-01-01.

## Context

Every answer has two parts: a text for the model, and the same result as data
(`structuredContent`) for programs. Which part a model sees is up to the agent app.
Open WebUI hands over both, one after the other.

For one search with 20 hits, that was 9,800 characters of text and 12,400 characters of
data. The model read every hit twice. And the request at the end of the text, which small
models follow best (ADR 0134), stood in the middle: Qwen named file names as sources
instead of the links (ADR 0135).

### Out of Scope

- The editor gets everything, as before: it reads the data only.
- The other tools. Their answers are short.

## Decision

At the endpoints for agents, the data of `search_knowledge` and `read_sections` leaves out
what stands in the text: the whole texts, the excerpts, the state, the length, the place in
the note and the other connections.

What stays for each section: title, file, section ID, address, checksum, and what decides
whether it applies (`precedence`, `precedence_hidden`, `precedence_not_here`). The fields
that say what is missing stay too.

`TAFLUX_ANSWER_DATA` decides it for each endpoint: `minimal` is the default, `full` brings
everything twice, as before.

## Considered Options

- **No data at all for agents.** Programs could then no longer show what is missing
  without reading it out of the text.
- **Only data, no text.** Models follow the text better, and it was measured with them.
- **No setting.** Simpler, but a program that reads the data only would have had no way out.

## Consequences

**Good:** An app that hands over both costs its model far less time and room.

**Cost:** One more setting. A program of your own that reads the texts from the data needs
`full`, or takes them from the text part.

## References

- [ADR 0134](0134-a-search-follows-the-edges-of-its-first-hits-itself.md): what small models follow
- [ADR 0135](0135-every-section-an-agent-gets-has-a-link-into-the-editor.md): the links that Qwen got wrong
