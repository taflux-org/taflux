# ADR 0078 — «My area»: a bundle read by one person

## Status

Accepted, 2026-12-11, decided by the user (roadmap 2026-12, step 5);
point 8 changed by [ADR 0124](0124-my-area-is-chosen-among-the-bundles-and-deleted-by-its-person.md). The
change to the check of who may read was presented on its own before
building and approved («Freigeben»), together with a strict `covers`, the
folder `bereiche/<id>/` and the list of unused areas in the same step.

## Context

People want a place for drafts and thoughts that are not meant for others
yet. Until now reader groups were only groups from the identity
provider or from `schema/roles.md`; a bundle for one person needed a group
of one, declared by an admin for each person.

Since ADR 0071 the search table is partitioned by reader groups, so a
bundle for one person costs one small partition and no extra filter in the query.

## Decision

1. **A person stands among the reader groups as `person:<id>`**, with the
   identity provider's immutable id (`sub`), not the e-mail address: an
   address can change, and a new person with an old address would read
   the area. `personMayRead` and `personHasGroupIn` (and through them
   every role check and `readableBundlesFor`) take in a person when the
   entry is `everyone`, one of her groups, or her own `person:<id>`.
2. **No group can stand in for a person.** A group from the IdP or from
   `schema/roles.md` whose name begins with `person:` counts for nobody:
   the reader check compares a `person:` entry only with the person's own
   id, never with her groups, and `RoleRegistry` does not declare such a
   group.
3. **`covers` stays strict.** A `person:` entry has no members, so only the
   same entry or `everyone` covers it. A note moved from the area into a
   team bundle is a move into reader groups that do not cover the area's;
   references inside the area are not rewritten for the team.
4. **The area is made only when the person asks**, with the new tool
   `create_my_area` (no inputs, human-only, not offered to agents): a
   bundle `bereiche/<id>/` whose readers, maintainers and confirmers are
   `[person:<id>]` and whose rules hold only there (`scope: local`,
   ADR 0036). The folder name is the id brought to the rule for new names
   (ADR 0063). A second call is refused (`area_exists`); a folder already
   taken by another bundle is never shared (`area_folder_taken`).
   `create_bundle` and `set_bundle_roles` still refuse every `person:`
   entry as an undeclared group: only `create_my_area` admits one, and
   only the asker's own.
5. **An agent acting for the person sees the area**, through the same
   reader check; it does not make one.
6. **Only visible to her, but not protected.** The editor says so before
   the first click: whoever may clone the zone's repository reads the area,
   history included (the tool-deep boundary of the concept, «Zwei
   Grenzen»). Sharing means moving a note into a bundle with a larger
   reader groups; there is no other way.
7. **Areas without a sign-in.** The sign-in database already notes when a
   person signed in or had her groups refreshed (the account row's
   `updatedAt`). The admin tool `list_unused_areas` lists the areas whose
   only reader has not been there for `area_unused_days` (`schema/repo.md`,
   default 365): path, id and last sign-in, never what is inside. It only
   shows them; the operator decides. Without an IdP (dev sign-in, single
   person) sign-ins are not known, and every area is listed, so the list
   never claims an area is in use.
8. **In the editor:** without an area, the window «New note» offers
   «Create my area…» beside the choice of bundle — where one wants to write
   something only for oneself; the hint comes before the click, and the new
   area is picked at once. With an area, «My area» is a view of its own
   beside the four on the start page and in the view menu: «All notes» in
   the own area, its notes listed at once, nothing written into the search
   field. The admins see the list of unused areas under «Roles per
   bundle».
9. **No ids in the editor.** The folder and the reader groups carry the
   IdP's id; the editor shows the own area as «My area» (also as the start
   of a path, «My area/x.md») and her entry as «only you», another
   person's entry (an admin's view) as «one person». The id stays in the
   files, so no name enters the repository (`git_author: pseudonym`).
   In the search the own area is the folder value `@mine`, written
   `@privat`, `@mine`, `@prive` or `@privato` by language; `find_sections`
   resolves it to the asker's area (nothing without one). A real folder
   name starts with a letter or digit (ADR 0063), so `@` never names one.
   The server does not rewrite the paths of notes: every tool would be
   touched. The editor replaces them where it shows them.
10. **No inbox in the own area.** A new note the person writes herself
    lands where she aimed it in her area: there is nobody to file it for.
    An agent's new note for her still waits in the area's inbox, as in
    every bundle (ADR 0013).
11. **No review in the own area.** Sections in areas are never put before
    anyone in «To review», nor on the note's page (`note_context` lists no
    review entries there), and the start page does not count them. Their
    state stays as it is (mostly unconfirmed): a note moved into a team
    bundle comes up for review there like any other, so the area brings no
    unseen «confirmed» into a team. A review rhythm of one's own for the
    area is open for discussion (roadmap).

## Considered Options

- **A group of one per person in `schema/roles.md`:** works today, but an
  admin must declare one for every person, and a group can gain members
  later — the reader groups would widen without anyone touching the area.
- **The e-mail address as the key:** readable, but it changes and can be
  given to someone else.
- **A `covers` that knows the person is in the team:** would let moves out
  of the area count as not narrowing; rejected as less strict, since a
  person entry is not a group and the team may change.
- **Areas made for everyone up front:** a folder for each person who never
  uses it; rejected for «only when asked».

## Consequences

- Every area has reader groups of its own and therefore its own partition
  of the search table (ADR 0071): many small partitions in a company with
  many areas.
- The admin sees that an area exists (path and id), as with every bundle
  (`list_bundles`), but not what is in it.
- A person's id at the IdP appears in a folder name and in the manifest.
  With `git_author: pseudonym` the id is already in the history; it says
  nothing without access to the IdP.
- Removing an area after it was left unused is the operator's decision and
  a manual step; nothing in taflux deletes it.

## References

- Roadmap 2026-12, step 5
- [ADR 0011](0011-anmeldung-beim-idp-agent-im-auftrag.md), [ADR 0014](0014-rollen-je-bundle.md),
  [ADR 0036](0036-widersprueche-ueber-bundle-grenzen.md), [ADR 0063](0063-regel-fuer-neue-namen.md),
  [ADR 0071](0071-search-table-partitioned-by-reader-groups.md)
- `packages/knowledge-store/src/bundles.ts` (`personEntry`,
  `personMayRead`), `packages/mcp-server/src/operations/bundles.ts`
  (`createMyAreaOp`, `listUnusedAreasOp`), `packages/mcp-server/src/auth/oidc.ts`
  (`lastSignIns`), `packages/editor/src/panels/MyArea.tsx`
