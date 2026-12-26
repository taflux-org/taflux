---
type: Guide
title: "Import existing documents"
description: "How to bring Markdown files into taflux, what is taken over from them, and what is not."
tags: [guide, import, writing]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:24:00Z" }
x-doc-code:
  - packages/editor/src/panels/BundleActions.tsx
  - packages/editor/src/panels/BundlePicker.tsx
  - packages/editor/src/panels/Prose.tsx
  - packages/mcp-server/src/operations/import-note.ts
  - packages/mcp-server/src/operations/inbox.ts
  - packages/mcp-server/src/operations/review-queue.ts
  - packages/mcp-server/src/tools/administration.ts
  - packages/knowledge-store/src/import.ts
  - packages/knowledge-store/src/names.ts
---

# Import existing documents

**Goal:** A Markdown file becomes a note in taflux. Each heading in it becomes a
[section](../glossary/section.md) that can be found, changed and confirmed on its own.

**Requirement:** You have the role maintainer in the bundle the note is meant for. Only people can import,
not agents.

The editor imports one file at a time. There is no import for a whole folder.

## 1. Prepare

1. **Add the types and tags first.** taflux only takes over types and tags that are in the
   [vocabulary](../ux/user-flows/manage-the-vocabulary.md). If the type is unknown, every section gets the type
   `unknown_type`, and you have to correct each section by itself.
2. **Check the file name.** It is stored as the origin of the note and stays in the Git history. Rename the
   file if its name contains the name of a person.
3. **Choose another name for `index.md` and `log.md`.** These names are reserved, and taflux refuses them. The editor
   suggests `index-note.md` and `log-note.md`.
4. **Remove section IDs of taflux** such as `{#sec-b1e8}` if the original is still in the knowledge base.
   taflux keeps the IDs it finds in a file. The same ID would then exist twice.

## 2. Import

1. Open «Settings» → «Import and index» and choose «Import».
2. Choose the file.
3. **Meant for:** choose the bundle. It decides who can read the note. «General inbox — decide later» is
   only for files whose place is still open. It needs the role maintainer there.
4. **File name:** taflux suggests one. Only `a-z`, `0-9`, `-` and `_` are allowed. The folders in front of
   it do not decide where the note goes: it goes to the inbox.
5. **Type:** leave it empty to use the type in the file. A type entered here applies instead.
6. **Classification:** it applies to every section of the file. Choose the highest level that any part of
   it needs. You can change single sections later.
7. Choose «Import».

The message names the file and the number of sections. If something was left out, a list stays on the screen until you
close it: an unknown type, tags, keys of the header, and sources.

An import never overwrites a note. If the name is taken, the new note gets a number, for example
`onboarding-2.md`.

## 3. Afterwards

1. **File the note.** It waits in the [inbox](../glossary/inbox.md) of its bundle, also in «My area». See
   [Write and file a note](../ux/user-flows/write-and-file-a-note.md#file).
2. **Repair the links** that matter (see below).
3. **Confirm the sections people should rely on.** Open the note in the explorer or through the search, and
   confirm there. **Imported sections do not appear under «To review».**

Every section starts like this:

| Property | Value |
| --- | --- |
| Confirmation | none |
| [Maintenance](../glossary/maintenance.md) | only people may change it |
| [Bindingness](../glossary/bindingness.md) | the value of its type; informational if the type has none or is unknown |
| Validity | current |

Agents in the most closed [trust space](../glossary/trust-space.md) find the sections at once, marked as
unconfirmed. Agents with a cloud model do not find them until someone confirms them.

### Why imported sections are not under «To review»

A large import would bury the few notes that people have just written. The list therefore only says how many
imported sections are held back. The intention is that such a section appears there as soon as somebody
uses it. **This does not work yet:** the text in the editor promises it, but the editor never tells the server
which sections were found. How it could work is described in a
[proposal](../../further_dev/importierte-abschnitte-pruefen.md) (in German).

Once a person has confirmed an imported section, it is like any other: if its text changes, it appears under
«To review».

## What is taken over

### From the header

| Key | What happens |
| --- | --- |
| `type` | taken over if it is in the vocabulary; a synonym becomes the main word |
| `title` | taken over if it says something else than the first heading |
| `description`, `resource` | taken over |
| `tags` | only those in the vocabulary |
| `sources` | entries with `id` and `resource`; the same `id` only once |
| `status`, `generated`, `verified`, `stale_after` | left out: nobody here has checked the text yet |
| all other keys | left out |

If the header is not valid YAML, taflux refuses the file.

### From the text

| In the file | In taflux |
| --- | --- |
| Heading | a section; its level stays |
| Text before the first heading | a section of its own, with the title of the document as heading |
| Table, list, code | taken over; taflux may write the signs differently, for example `-` instead of `*` |
| Footnote | becomes a source; every section that cites it gets the explanation |
| Link to a website | stays |
| Link to another file, such as `../glossary/edge.md`, or to a heading, such as `#steps` | stays in the text, but **leads nowhere** |
| Image | not taken over; the editor shows its description in brackets |
| HTML | shown as text |
| Marker of a notice box, such as `[!NOTE]` | shown as text in an ordinary quote |

A link between notes needs the ID of a section, and it only exists after the import. To repair a link, enter the
address of the section, as described in [Note format](../interfaces/note-format.md#links-and-sources).

taflux also stores where the note comes from: the file name without its ending, and a checksum of the text.

## If something does not work

| Problem | Cause and solution |
| --- | --- |
| «Import» is disabled | You are not maintainer in any bundle. |
| The bundle is not in the list | You may not read or not change it. |
| The name is refused | It contains other characters or is longer than 60. The message suggests a name. |
| «… is a reserved name» | A note cannot be called `index.md` or `log.md`. The message suggests another name. |
| «… nine variants of it already exist» | The same name was imported ten times. Choose another one. |
| A very large file fails | One import can hold at most 8 MB. Divide the file. |
| The type is `unknown_type` | It was not in the vocabulary. Add it, then set it on each section. |

## Decisions

- [ADR 0013](../../adr/0013-eingang-je-bundle.md): one inbox per bundle
- [ADR 0063](../../adr/0063-regel-fuer-neue-namen.md): the rule for new names
- [ADR 0096](../../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md): what is taken over from the header
- [ADR 0100](../../adr/0100-a-footnote-cites-a-source-entry-and-taflux-writes-its-definition-in-the-section.md): sources and footnotes

## See also

- [Ways to write a note](../runtime/ways-to-write-a-note.md)
- [Write and file a note](../ux/user-flows/write-and-file-a-note.md)
- [Confirm a section](../ux/user-flows/confirm-a-section.md)
- [Manage the vocabulary](../ux/user-flows/manage-the-vocabulary.md)
- [Note format](../interfaces/note-format.md)
- [Inbox](../glossary/inbox.md)
