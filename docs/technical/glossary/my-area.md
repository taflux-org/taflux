---
type: Term
title: "My area"
description: "A bundle that only one person reads, changes and confirms."
tags: [glossary, bundle, permissions]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/tools/administration.ts
  - packages/mcp-server/src/operations/bundle-folders.ts
  - packages/knowledge-store/src/repo-config.ts
---

# My area

«My area» is a [bundle](bundle.md) for one single person. She chooses it in «New note», and it is created with
her first note there. Only she finds what is in it, and new notes are stored at once, without the
[inbox](inbox.md).

**Example:** Andrea collects notes for a talk. When they are ready, she moves them into a bundle of her team.
From then on, the team can read them.

| | |
| --- | --- |
| German | Mein Bereich |
| In the code | `create_my_area`, `delete_my_area`; reader `person:<ID>` |
| Folder | `bereiche/<ID>/` |

## Private, but not protected

taflux shows the area to nobody else, but it does not encrypt it. Whoever can read the files on the server, or
clone the repository, can read it too. The text also stays in the Git history after it has been moved or
deleted.

## Delete it

The person deletes her area herself, with all notes in it: «Settings» → «Bundles and roles» → menu at «My
area» → «Delete». She needs no administrator. taflux says first how many notes go. It refuses if a note
outside the area points to one inside. Afterwards she can start a new, empty area.

## If nobody uses it any more

If the person has not signed in for 365 days, administrators see the area in a list, without its content.
`area_unused_days` in `schema/repo.md` changes this number. taflux deletes nothing by itself.

## Decisions

- [ADR 0078](../../adr/0078-my-area-a-bundle-read-by-one-person.md): a bundle read by one person
- [ADR 0124](../../adr/0124-my-area-is-chosen-among-the-bundles-and-deleted-by-its-person.md): how it is offered and deleted

## See also

- [Bundle](bundle.md)
- [Reader groups](reader-groups.md)
- [Ways to write a note](../runtime/ways-to-write-a-note.md)
