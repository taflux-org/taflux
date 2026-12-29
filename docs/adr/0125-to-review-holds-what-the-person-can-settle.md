# ADR 0125 — «To review» holds what the person can settle; a waiting section opens for whoever can settle it

## Status

Accepted and decided by the user, 2026-12-29. Changes, for people in the editor,
who sees which section under «To review»; the reader groups
([ADR 0010](0010-leserkreis-an-der-werkzeuggrenze.md)) and the roles
([ADR 0014](0014-rollen-je-bundle.md)) are not changed.

## Context

The number beside «To review» counted every waiting section in the bundles a
person may **read**. Many of them she could not settle: she lacked the role
confirmer, or she had changed the text last in a bundle with the four-eyes
principle ([ADR 0020](0020-vier-augen-prinzip-zuletzt-geaendert-von.md)). A
person saw «273» and had far fewer tasks. In a review run she came to sections
where «Confirm» was greyed out.

In an open note, waiting sections also showed their details at once, up to five of
them, to everyone: a person who may only read saw grey boxes with nothing to do in
them.

### Out of Scope

- What agents see is not changed. The list and the number are for people only.
- Who may confirm or change is not changed. The server still checks every act.
- Imported sections are still held back.

## Decision

1. **Number, list and review run hold what the person can settle:**
   - sections in bundles where she is confirmer, but not those she changed last
     herself in a bundle with four eyes;
   - sections with an agent's proposal in bundles where she is maintainer, because
     only a maintainer can accept or refuse it.
2. **The reader group comes first.** Only bundles she may read are looked at, also
   when a manifest edited by hand gives her a role in another one. So the new list
   is always a part of the old one.
3. **The list says how many more wait for others,** and offers «Show all». The
   number counts readable bundles only. Without it, a short or empty list would read
   as «everything is checked».
4. **The database decides, in the query it ran before.** Role, last author and
   proposal stand in the row of the section. While the directory is behind the
   newest commit, the same rule is applied to the files.
5. **«Confirm» and the details go together.** Where the button is, the details are
   open: who confirms vouches for the section as it stands there, with its level
   and how binding it is. Closing «Details» takes the button away as well.
6. **Only what the person can settle opens by itself:** with the role confirmer the
   waiting sections, as before; as maintainer those with an agent's proposal. The
   others show their label, and «Details» opens them. An open contradiction stands
   open for everyone, as before.
7. **Without the role confirmer there is no «Confirm» button,** instead of a greyed
   one. The line at the top of the note names who may confirm.

## Considered Options

- **Show «>20» instead of the number,** to save work in the database. Rejected: with
  200 000 sections, 60 000 of them waiting, the number took 41 ms before and after.
  An exact number shows progress.
- **Keep all sections and mark those of others.** Rejected: the list would stay
  full of what the person cannot do, and a run would stop there.
- **Only what she can confirm, without proposals for maintainers.** Rejected: a
  confirmer who is no maintainer could not accept them, and the maintainer would
  not know of them.
- **Keep the details closed, with only the level beside «Confirm».** Rejected: one
  would confirm without seeing how binding the section is, or an agent's proposal.

## Consequences

- The first page of the list takes longer: 133 instead of 95 ms at 60 000 waiting
  sections.
- A text changed outside taflux in a four-eyes bundle has no known author. It stays
  in the list, and the server refuses the confirmation as before.
- After correcting a section in a four-eyes bundle, it leaves the person's list.
  In a run that is under way it stays an entry.
- The server records title, text and level with a confirmation, not how binding the
  section is. That it was on screen is up to the editor.

## References

- Code: `packages/retrieval/src/catalog.ts` (`settledBySql`),
  `packages/mcp-server/src/operations/find-sections.ts` (`settlerOf`),
  `packages/editor/src/shell/ResultsPage.tsx`,
  `packages/editor/src/panels/NotePanel.tsx`
- Tests: `packages/mcp-server/test/review-mine.test.ts`,
  `packages/editor/test/review-mine.test.tsx`, `test/review-block.test.tsx`,
  `test/roles-in-note.test.tsx`
