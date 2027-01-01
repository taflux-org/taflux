---
type: Interface
title: "MCP tools"
description: "Which tools an endpoint offers to agents, what a call looks like, and how taflux answers and refuses."
tags: [interface, mcp, tools]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T00:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/tool-registry.ts
  - packages/mcp-server/src/tools.ts
  - packages/mcp-server/src/quarantine-guard.ts
  - packages/mcp-server/src/tools/notes.ts
  - packages/mcp-server/src/tools/read-sections.ts
  - packages/mcp-server/src/tools/sections.ts
  - packages/mcp-server/src/tools/result.ts
  - packages/knowledge-store/src/policy.ts
  - packages/knowledge-store/src/reasons.ts
---

# MCP tools

Agents and the editor use taflux only through tools. A tool is a function that an
endpoint offers over the Model Context Protocol (MCP). The app asks the endpoint for the
list of tools. The list contains the exact description of every input.

This page explains which tools there are. It does not repeat every input, because the
endpoint itself names them.

## Which endpoint offers what

There are 77 tools. The [profile and the trust space](../building-blocks/mcp-server.md) of
the endpoint decide which of them it offers:

| Endpoint for agents | Number | Tools |
| --- | --- | --- |
| most closed [trust space](../glossary/trust-space.md), `read-write` | 20 | all tools in the next section, except `propose_change` |
| most closed trust space, `read-only` | 9 | only those that change nothing |
| filtering trust space, `read-write` | 7 | search, read sections, vocabulary, bundles, new notes, proposals |
| filtering trust space, `read-only` | 5 | search, read sections, vocabulary, bundles |
| filtering trust space, `write-only` | 2 | `create_section`, `propose_change` |
| most closed trust space, `write-only` | 2 | `create_section`, `propose_vocabulary_term` |

A tool that is not offered does not exist for the agent: it is not in the list and cannot
be called. The editor is offered 76 tools, for example to confirm, to resolve contradictions and to
manage bundles.

## Tools for agents

| Tool | Task |
| --- | --- |
| **Find and read** | |
| `search_knowledge` | searches by words and by meaning |
| `list_notes` | lists notes with file and title |
| `read_sections` | reads up to 20 sections with their edges in one call |
| `read_note` | shows how a note is built: sections with state and length, sources, fingerprint; no texts |
| `list_relations` | shows the edges of a section |
| `list_review_queue` | shows what waits for a person |
| `list_bundles`, `list_vocabulary` | show the bundles, and the allowed types, tags and kinds of edges |
| **Write** | |
| `create_section` | creates a section and, if needed, a new note |
| `write_section` | replaces the text of a section |
| `promote_heading`, `set_heading`, `set_note_title` | change headings and titles |
| `set_section_state` | sets the state of a section, or proposes it |
| `set_source` | changes a source |
| `delete_section` | deletes a section |
| **Connect** | |
| `set_relation`, `delete_relation`, `set_relation_note` | propose an edge, ask to remove one, change its remark |
| **Propose** | |
| `propose_change` | proposes a new text for a section; only at a filtering endpoint |
| `propose_vocabulary_term` | checks a word against the vocabulary before the agent uses it |

An offered tool can still be refused. For example, `write_section` changes a section only if
its maintenance allows an agent to do so.

A section in [quarantine](../glossary/quarantine.md) does not exist for an agent. Every tool answers as for an
unknown ID (`section_not_found`), and `read_note` leaves it out.

## What a call looks like

An agent searches in one folder:

```json
{
  "name": "search_knowledge",
  "arguments": { "query": "How long may an escape route be?", "folders": ["brandschutz"], "limit": 5 }
}
```

If something is still missing, it reads those sections, all in one call:

```json
{
  "name": "read_sections",
  "arguments": {
    "sections": [
      { "file": "brandschutz/fluchtwege.md", "section_id": "sec-4f2a" },
      { "file": "brandschutz/tiefgarage.md", "section_id": "sec-91c0" }
    ]
  }
}
```

To change a section, the agent sends back the checksum that came with its text:

```json
{
  "name": "write_section",
  "arguments": {
    "file": "brandschutz/fluchtwege.md",
    "section_id": "sec-4f2a",
    "body": "An escape route is at most 35 metres long.",
    "checksum": "9c41e07ab2d5"
  }
}
```

If someone has changed the section since, nothing is written. The same holds for `promote_heading`, `set_heading`,
`delete_section` and `propose_change`. Every change returns the new checksum. An endpoint that only writes has no
checksums; there, `propose_change` takes the old text (`base_body`).

An agent writes down a result as a new note:

```json
{
  "name": "create_section",
  "arguments": {
    "file": "escape-routes-basement.md",
    "target_bundle": "brandschutz",
    "note_title": "Escape routes in the basement",
    "title": "Maximum length",
    "body": "In the basement, an escape route is at most 35 metres long.",
    "type": "guideline"
  }
}
```

The agent does not say who it is. The endpoint knows this from the sign-in. An agent cannot
set that a text is confirmed: there is no input for it.

## What comes back

Every answer has two parts:

- `content`: a text for the model.
- `structuredContent`: the same result as data, for programs.

Some agent apps give the model both parts. So at the endpoints for agents, the data of `search_knowledge` and
`read_sections` leaves out what stands in the text: texts, excerpts, state, length and edges. A
[setting](../deployment/settings.md#what-an-agent-gets-at-once) brings them back.

The answer of a search contains:

| Field | Content |
| --- | --- |
| `hits` | the sections found, each with its whole text (`body`) or an excerpt |
| `neighbours` | whole texts of sections connected to the first hits; `rel` and `of` say how, and to which hit |
| `left_out` | connected sections that did not fit into the answer |
| `words_nowhere` | words of the query that stand in no section searched |
| `trust_signal` | a warning if no hit fits well |

Each section in `hits`, `neighbours` and `sections` has a `url`: the address where a person opens it in the editor.
In the text, the title is a link to it. The [settings](../deployment/settings.md) name this address;
without it, both are missing.

Other fields say that [something may be missing](../guides/connect-an-agent-app.md#show-what-is-missing).
[One search, step by step](../runtime/search.md) explains a hit and which texts come along.

The answer of `read_sections` contains:

| Field | Content |
| --- | --- |
| `sections` | text, state and checksum of each section; `precedence` with exceptions, contradictions and refinements; `edges` with the other connections: kind, remark, title and address of the other side |
| `left_out` | sections that did not fit into the answer, with their length. The agent asks for them in another call |
| `not_found` | what this endpoint does not have. It does not say why |
| `not_readable` | sections in a bundle the person may not read |

A section that is longer than the whole answer comes with its beginning only. It is marked with `truncated`
and has no checksum. `max_chars` asks for a longer answer. The [settings](../deployment/settings.md#values-without-docker-compose) limit
all of this for each endpoint.

## Errors

If a call fails, `isError` is `true`, and `structuredContent.error` contains:

| Field | Content |
| --- | --- |
| `code` | the kind of error, for example `write_rule_violation` or `not_found` |
| `message` | an explanation in English, written for the model |
| `reason` | a fixed name for exactly this case, for example `role_missing_maintainer` |
| `params` | the values for the message, for example the bundle |

A program should react to `reason`, never to the text of `message`. The editor uses `reason`
to show the message in the language of the person.

Often it helps to react to these:

| `reason` | What to do |
| --- | --- |
| `section_changed` | Someone else has saved the section, or the checksum was copied wrong. Read the section again and repeat the change. If the old text comes back, wait a few seconds. |
| `file_name_invalid` | Use the name in `params.suggestion`. |
| `quarantine_quota` | Too many texts of this program are waiting. A person has to decide first. |
| `write_busy` | Another write takes too long. Try again later. |

## Decisions

- [ADR 0010](../../adr/0010-leserkreis-an-der-werkzeuggrenze.md): every tool names the inputs that lead to knowledge
- [ADR 0014](../../adr/0014-rollen-je-bundle.md): which role a tool needs
- [ADR 0063](../../adr/0063-regel-fuer-neue-namen.md): names of new files and folders
- [ADR 0130](../../adr/0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md): several sections in one call
- [ADR 0131](../../adr/0131-a-search-returns-excerpts-and-at-most-one-whole-text.md): what a search returns
- [ADR 0132](../../adr/0132-an-agent-changes-a-section-only-with-the-checksum-of-the-text-it-read.md): the checksum when changing a section
- [ADR 0133](../../adr/0133-agents-learn-about-notes-and-edges-from-the-database.md): what an agent learns about notes and edges
- [ADR 0136](../../adr/0136-the-data-of-an-answer-does-not-repeat-its-text-for-agents.md): the data does not repeat the text
- [ADR 0135](../../adr/0135-every-section-an-agent-gets-has-a-link-into-the-editor.md): every section has a link into the editor
- [ADR 0134](../../adr/0134-a-search-follows-the-edges-of-its-first-hits-itself.md): the search follows the edges of its first hits
- [ADR 0128](../../adr/0128-for-an-agent-a-section-in-quarantine-does-not-exist.md): an agent gets nothing from quarantine

## See also

- [mcp-server](../building-blocks/mcp-server.md): the checks before every tool
- [Note format](note-format.md)
- [HTTP](http.md): connection and sign-in
- [Endpoint](../glossary/endpoint.md)
- [Connect an agent app safely](../guides/connect-an-agent-app.md)
