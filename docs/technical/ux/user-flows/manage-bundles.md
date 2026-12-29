---
type: User Flow
title: "Manage bundles"
description: "How an administrator creates, renames and deletes a bundle, and decides who may do what in it."
tags: [ux, bundles, permissions, roles]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:24:00Z" }
x-doc-code:
  - packages/editor/src/panels/BundleTable.tsx
  - packages/editor/src/panels/BundleForms.tsx
  - packages/editor/src/panels/BundleRoles.tsx
  - packages/editor/src/panels/BundleMaintenance.tsx
  - packages/editor/src/panels/SettingsModal.tsx
  - packages/mcp-server/src/operations/bundles.ts
  - packages/mcp-server/src/operations/bundle-folders.ts
---

# Manage bundles

**Goal:** Every team has a [bundle](../../glossary/bundle.md) for its notes, and the right groups may read, change
and confirm in it.

**Requirement:** The person is an administrator (`admins` in `schema/repo.md`). Everyone else sees the bundles
they may read, but cannot change them. The only exception is her own «[My area](../../glossary/my-area.md)», which every person
deletes herself.

Everything happens in «Settings» → «Bundles and roles». The table shows one row per bundle. An
administrator also sees bundles she may not read, but not how many notes they hold. The menu at the end of
each row contains the actions.

## Create a bundle

A new bundle is needed where **other people** may read or change. To put notes in order, a folder inside a
bundle is enough.

1. **Choose «+ New bundle».** To create it inside a folder that holds bundles, she chooses «New bundle here…»
   in the menu of that folder.
2. **Enter the folder name.** Only `a-z`, `0-9`, `-` and `_` are allowed.
3. **Enter the [reader groups](../../glossary/reader-groups.md),** separated by commas. If the field stays empty,
   everyone who can sign in may read the bundle.
4. **Enter the groups that may change it.** At least one is required.
5. **Choose «Create».** The other roles can be set afterwards.

If edge suggestions are set up, a checkbox decides whether the language model may read this bundle.

## Set the roles

The administrator chooses «Roles…» in the menu of the bundle.

| Field | Meaning |
| --- | --- |
| readers | who may find and read |
| maintainers | who may write, change and file |
| confirmers | who may confirm; if empty, the maintainers |
| Four-eyes principle | whoever changed a section last may not confirm it; this needs at least two people who may confirm |
| The rules hold only in this bundle | a rule here does not contradict the rule of another bundle that also holds only there |

Three rules avoid mistakes:

- Every group must be listed in `schema/roles.md`. Otherwise a typing error could give rights to nobody
  without anyone noticing.
- Whoever changes or confirms must also be able to read. taflux refuses a maintainer or confirmer that is not
  among the readers.
- A bundle without maintainers is not possible.

> [!CAUTION]
> An administrator who may not read a bundle cannot open «Roles…» there. If she leaves herself out of the
> readers, she can only change the roles by hand, in the file `.taflux.yaml` of the bundle.

## Rename a bundle

1. She chooses «Rename…» and enters the new path.
2. «Preview» shows which bundles get a new path.
3. «Rename» carries it out.

The bundle keeps its ID, so edges and links stay valid. Notes that wait in an inbox and are meant for this
bundle get the new path. A folder that holds bundles can be renamed in the same way.

This is not possible for the general inbox and for the folders of «[My area](../../glossary/my-area.md)», nor if the
new path already exists or lies inside another bundle.

## Delete a bundle

Only an empty bundle can be deleted. Notes in its inbox count, too, so all of them have to be moved to another
bundle first. A note that stays behind as superseded still counts. Once the bundle is empty, the administrator
chooses «Delete» in the menu and confirms.

The history stays in Git. The general inbox cannot be deleted.

### Delete «My area»

Every person can delete her own area, also with notes in it. She chooses «Delete» in the menu of the row «My area».
taflux says how many notes go, and she confirms. If a section outside the area points to one of these notes, taflux
refuses and names the places she may read.

## Good to know

- Every change is a commit. It is visible who changed which role, and when.
- Being an administrator gives no right to read, change or confirm. She needs a role in the bundle for that.
- The rights apply only through taflux. Whoever can read the files of the repository can read all bundles.
- «Check…» in the same menu compares the search index of a bundle with Git and can read the bundle again.

## Decisions

- [ADR 0014](../../../adr/0014-rollen-je-bundle.md): roles per bundle
- [ADR 0063](../../../adr/0063-regel-fuer-neue-namen.md): the rule for new names
- [ADR 0088](../../../adr/0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md): renaming and deleting bundles
- [ADR 0102](../../../adr/0102-explorer-with-favourites-and-a-list-view-bundles-and-roles-in-one-table.md): bundles and roles in one table
- [ADR 0124](../../../adr/0124-my-area-is-chosen-among-the-bundles-and-deleted-by-its-person.md): deleting «My area»

## See also

- [Bundle](../../glossary/bundle.md)
- [Reader groups](../../glossary/reader-groups.md)
- [Permissions](../../crosscutting/permissions.md)
- [Settings in the knowledge base](../../interfaces/settings-files.md)
- [Connect an identity provider](../../guides/connect-an-identity-provider.md): where the groups come from
- [Manage the vocabulary](manage-the-vocabulary.md)
- [Move a note](move-a-note.md)
