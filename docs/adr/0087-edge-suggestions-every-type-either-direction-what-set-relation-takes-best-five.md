# ADR 0087 — Edge suggestions: every type, in either direction, only what `set_relation` takes, the best five per section, bundles excluded by id, several accepted in one commit

## Status

Accepted and decided by the user, 2026-12-14. Supplements
[ADR 0085](0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md)
(points 5, 6, 8 and 10 changed as below). Point 8 superseded by
[ADR 0112](0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md). Design:
[`graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md`](../graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md).

## Context

After the first weeks with edge suggestions (ADR 0085), the settings and
the code showed (design, «Ausgangslage»):

- the admin chose relation types for all bundles and per bundle without
  any numbers to go by;
- some suggestions could only fail when a person clicked «Accept»: «both
  hold, each for itself» is never set directly, and between two bundles
  with `scope: local` `set_relation` refuses most types (ADR 0086);
- the model could only name an edge from the changed section to a
  candidate, so a project rule that refines a changed company rule could
  not be suggested;
- at five open suggestions the model was no longer asked at all;
- an exception was never suggested, so a correct observation was lost;
- the settings listed every bundle, personal areas by their id
  (ADR 0078, point 9), lost a draft on a click beside the dialog, and
  accepting twenty suggestions took forty commits.

### Out of Scope

- Weights per type and thresholds on the model's own certainty are not
  part of this decision
  ([`further_dev/kantenvorschlaege-laerm-und-gewichte.md`](../further_dev/kantenvorschlaege-laerm-und-gewichte.md)).
- Which types are allowed between two bundles with `scope: local` is
  ADR 0086.

## Decision

1. **No relation types in the policy.** The keys `relations` and
   `bundles[].relations` are gone. The model is offered every type of the
   vocabulary except the computed ones (structure, `mentions`).
2. **Only what `set_relation` takes reaches the log.** Before a suggestion
   is written, the suggester asks the same functions as `set_relation`
   (`scopeAdmits`, `contradictionInForce`), as a step of its own before
   the other checks (`acceptableAs`). What fails counts as dropped.
3. **An exception or «both hold, each for itself» becomes a contradiction
   to resolve.** The log holds the contradiction with what the model named
   and the outcome it recommends (`resolve_as`). The editor shows the
   named type and offers «Resolve…» with that outcome chosen; the
   contradiction is set only when the person resolves, so a cancelled form
   leaves none. Across bundles an exception becomes a request (ADR 0047).
   Resolved as «no contradiction, the edge was wrong», nothing is set and
   the suggestion counts as rejected, like ✕: setting the contradiction
   only to remove it would record a person stating a contradiction she
   denied, and an accepted suggestion is not barred for the same two
   texts.
4. **Either direction.** The model may also use the names read from the
   target («verfeinert durch»). Such a suggestion is written turned round:
   the candidate owns the edge, the type is the term itself. A name of the
   other direction that is also another term, a synonym or another
   reverse is not offered (fail-closed). Every check sees the turned edge.
5. **The best five win.** When the open and the new suggestions at the
   changed section together exceed `max_open_per_section`, the model ranks
   them, with the texts of every other end read from the repository, and
   keeps at most that many. An open suggestion not kept gets a line
   `withdrawn` in the log (no rejection: it may come again). Deciding one
   is refused with `suggestion_withdrawn`. Counted are the open
   suggestions with the changed section at either end; the limit is
   checked there only. An answer of the ranking that cannot be read keeps
   every open suggestion and writes no new one.
6. **Who takes part:** a switch «also across bundles», now on by default;
   a list «excluded entirely» (no trigger, no candidate, no text to the
   model); a list «only within its own bundle» (no edge to or from another
   bundle); one switch for all personal areas together (`my_areas`,
   default on). The lists name a bundle by its id, with its path for
   reading: a renamed folder stays excluded. A bundle in both lists is
   excluded. Personal areas are never offered for a list. An id the bundle
   map does not know is refused, not dropped.
7. **The old format is refused as a whole**, with the name of the
   migration script `scripts/kantenvorschlaege-policy-migrieren.mjs`, which
   turns `bundles[]` with `enabled: false` into `excluded_bundles` by id in
   one commit, and writes nothing where it cannot tell the bundle.
8. **The audit log** gets one line for each bundle added to or removed from
   a list (`suggestion_policy_list`), from the settings and from
   `create_bundle`.
9. **`create_bundle` gets the field `edge_suggestions`**: `false` writes
   the bundle and its entry in «excluded» in one commit; there is no moment
   in which the new bundle takes part. Only this direction: taking a bundle
   back in is the admin's, in the settings.
10. **`accept_edge_suggestions`** (people only): the edges of several
    suggestions of the asker's own list, only types without a role or with
    the role `related`, each through the checks of `set_relation`, set and
    confirmed in one commit; all or nothing (ADR 0026): if one would fail,
    none is written and each failing one is named. Who accepts and when is
    the server's; it is in no input schema.
11. **The editor:** the list grouped by the owning bundle, with «accept
    all without a role» per group; in the block «Confirm» of a section the
    edges that still need a decision, each decided at once («Confirm», ✕,
    «Resolve…»), edges without a role in the note marked «confirmed with
    the section»; under «Context» the structural edges behind a click; a
    category «Operations › Edge suggestions» of its own in a larger
    settings dialog that does not lose a draft (a click beside does
    nothing; Escape, ✕ and another category ask; a bar «Save» /
    «Discard» stays at the bottom).

## Considered Options

- **Keep the types in the settings:** there are no numbers to set them by;
  the decisions per type are counted, and a setting can come back when
  they show the need. Rejected for now.
- **Learn from rejections** (stop suggesting a type a bundle only
  rejects): the block would never lift, since without suggestions there
  are no accepted ones either. Rejected.
- **A second edge in the other direction:** two confirmations that can
  drift apart, and a write into the other bundle's file, where the person
  usually has no role `maintainer` (ADR 0046). Rejected.
- **Choose the owner of an edge across bundles by the reader groups:**
  replaced by the direction the model names (point 4). Rejected.
- **Check the limit at both ends of a new suggestion:** a section with many
  suggestions would block those of all its neighbours without any
  ranking. Rejected.
- **Accept all: write the rest and name the failures:** a click would then
  do something else than it says. Rejected.
- **The editor calls `set_edge_suggestion_policy` after `create_bundle`:**
  only admins could do it, and if the second call failed the bundle would
  take part. Rejected.
- **Ignore the old keys:** read as «no longer meant», `enabled: false`
  would let an excluded bundle take part again. Rejected.

## Consequences

- A repository with a policy of the old format suggests nothing until the
  script has run, and the settings show why.
- A suggestion can disappear while someone looks at it, and come back in a
  later run; whether the model ranks well shows in the decisions.
- The ranking costs a second call to the model, only when the limit is
  exceeded.
- Revisit when the counted decisions show a type that is almost always
  rejected, or when the ranking keeps withdrawing what people accept.

## References

- `packages/knowledge-store/src/edge-suggestion-policy.ts`
- `packages/mcp-server/src/suggester/run.ts` (`acceptableAs`,
  `admitAnswer`, `Suggester.rank`), `packages/mcp-server/src/suggester/log.ts`
- `packages/mcp-server/src/operations/edge-suggestions.ts`,
  `packages/mcp-server/src/operations/relations.ts` (`planSetRelation`,
  `acceptEdgesOp`), `packages/mcp-server/src/operations/bundles.ts`
  (`createBundleOp`)
- `scripts/kantenvorschlaege-policy-migrieren.mjs`
- `packages/editor/src/panels/EdgeSuggestions.tsx`,
  `packages/editor/src/panels/EdgesToDecide.tsx`,
  `packages/editor/src/panels/SettingsModal.tsx`
- Tests: `packages/mcp-server/test/edge-suggestions.test.ts`,
  `packages/mcp-server/test/policy-migration.test.ts`,
  `packages/knowledge-store/test/edge-suggestion-policy.test.ts`,
  `packages/editor/test/edge-suggestions-ui.test.tsx`
