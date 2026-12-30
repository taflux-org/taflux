---
type: Interface
title: "Note format"
description: "How a note looks as a file: names, header, sections, links and sources. For everyone who reads or creates notes without taflux."
tags: [interface, file-format, okf, markdown]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T00:30:00Z" }
x-doc-code:
  - packages/knowledge-store/src/header.ts
  - packages/knowledge-store/src/header-keys.ts
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/markdown.ts
  - packages/knowledge-store/src/ids.ts
  - packages/knowledge-store/src/names.ts
  - packages/knowledge-store/src/footnotes.ts
  - packages/knowledge-store/src/gate.ts
  - packages/mcp-server/test/fixtures/okf-example/knowledge/glossary.md
---

# Note format

A note is one Markdown file with a header in YAML. It follows the Open Knowledge Format
(OKF) v0.3. Every program that reads OKF can use it.

[knowledge-store](../building-blocks/knowledge-store.md) explains the ideas behind the format.
This page describes the file.

## Example

```markdown
---
type: guideline
title: Escape routes
tags: [brandschutz]
status: draft
generated: { by: human:lmeier, at: 2026-10-30T08:12:00Z }
sources:
  - { id: src-7f2a, resource: https://example.com/bs-1, title: Fire safety standard BS-1 }
x-taflux-state:
  profile: taflux-okf/2
  classification: internal
  sections:
    - { id: sec-b1e8, validity: current, tier: binding, classification: internal, curation: human_only, sources: [src-7f2a] }
    - { id: sec-c2f9, validity: current, tier: recommended, classification: internal, curation: human_only, edges: [{ type: verfeinert, to: sec-b1e8, state: confirmed }] }
---

# Length of escape routes {#sec-b1e8}

An escape route is at most 35 metres long.[^src-7f2a]

[^src-7f2a]: Fire safety standard BS-1, <https://example.com/bs-1>

## In the basement {#sec-c2f9}

There, [the general rule](#sec-b1e8) applies without exception.
```

## Names

New files and folders use only `a-z`, `0-9`, `-` and `_`, with at most 60 characters. A file
ends in `.md`. Existing files keep their names.

Some names are reserved: `index.md` and `log.md`, and the folders `schema/`, `_views/` and
`inbox/`. taflux refuses a new note that would be called `index.md` or `log.md`.

## Header

The keys at the top belong to OKF. Everything that only taflux needs is under
`x-taflux-state`. Other keys are not allowed.

| Key | Content |
| --- | --- |
| `type` | the kind of the note; required |
| `title`, `description`, `tags`, `resource` | what the note is about |
| `status` | `draft`, `stable` or `deprecated`, for the whole file |
| `generated`, `verified`, `stale_after` | who wrote and confirmed the file, and until when it counts as fresh |
| `sources` | documents the note is based on |
| `x-taflux-state` | the state of each section |

taflux works out the values for the whole file from the sections. For example, `classification`
is the highest level of all sections.

## A section

Every heading starts a section and ends with its ID, for example `{#sec-b1e8}`. For every
heading, the header has one line with the same ID.

| Key | Content |
| --- | --- |
| `id` | `sec-` and at least four digits or letters from `a` to `f`; unique in the whole knowledge base |
| `validity` | `current`, `superseded` or `retired` |
| `superseded_by` | the newer section; required if `superseded` |
| `tier` | bindingness: `binding`, `recommended` or `informational` |
| `classification` | `public`, `internal`, `confidential` or `secret` |
| `classification_confirmed_at` | when a person confirmed the level |
| `curation` | maintenance: `human_only`, `human_on_doubt` or `ai_curated` |
| `verified` | confirmations: who, when, and a hash of the text |
| `last_change` | who last changed the content, for the four-eyes principle |
| `reopened` | since when and why the section waits for a new review |
| `quarantine` | who delivered the text, and when |
| `edges` | connections to other sections |
| `sources` | which entries of `sources` the section uses |

There are more keys for rare cases. The complete list is in `header.ts`.

## Links and sources

| Target | Written as |
| --- | --- |
| section in the same file | `[Text](#sec-b1e8)` |
| section in the same bundle | `[Text](/folder/note.md#sec-b1e8)` |
| section in another bundle | `[Text](taflux://bnd_7f3a91/sec-b1e8)` |
| source | `[^src-7f2a]`, with an explanation at the end of the section |

taflux writes the explanation of a source itself, from the entry in `sources`. If a source
changes, the confirmation of every section that cites it no longer counts.

## Creating files without taflux

taflux accepts a header only in exactly the form it writes itself: the same order of keys
and one line per section. Comments are not allowed. It is therefore easier to import a
Markdown file in the editor than to write the header by hand.

If someone adds a section to a file without an ID, no search finds it. In the editor, a person
can take it into quarantine.

## Decisions

- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): the header is the only place for the state
- [ADR 0096](../../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md): OKF v0.3
- [ADR 0098](../../adr/0098-links-follow-okf-v0-3-taflux-uri-unique-section-ids-export-for-in-house-use.md): links and addresses
- [ADR 0099](../../adr/0099-section-ids-start-with-four-hex-digits-and-are-checked-against-the-whole-base.md): section IDs
- [ADR 0100](../../adr/0100-a-footnote-cites-a-source-entry-and-taflux-writes-its-definition-in-the-section.md): sources and footnotes

## See also

- [Settings in the knowledge base](settings-files.md)
- [Export](export.md)
- [MCP tools](mcp-tools.md)
- [Section](../glossary/section.md)
- [Import existing documents](../guides/import-existing-documents.md)
- [knowledge-store](../building-blocks/knowledge-store.md)
