# ADR 0118 — A note from a cloud endpoint waits in the inbox of its target bundle; the takeover chooses the place, not the endpoint

## Status

Accepted and decided by the user, 2026-12-28.

## Context

[ADR 0013](0013-eingang-je-bundle.md) says where a new note waits until a
person files it: in the inbox of its target bundle, so that exactly those read
it who will read it afterwards. Only a note without a target goes to the
general inbox, the bundle `inbox`, which few people read.

An agent with a cloud model writes at the cloud endpoint. This endpoint has no
main repository, only a small Git repository for new notes
([ADR 0083](0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md)).
The editor backend takes the notes over from there.

What shapes the choice:

- **The endpoint sees no bundles in its repository.** It stores every new note
  as `inbox/<name>` and adds the target only as a proposal.
- **The editor backend used this path unchanged.** With a bundle `inbox`, a note
  for a project waited where the people of the project could not see it.
  Without one, it was refused, although the agent had been told that it was
  stored.
- **The endpoint is easier to attack than the inside.** What it says about a
  note is not to be trusted.

### Out of Scope

- Where an import or a note at another endpoint goes when there is no bundle
  `inbox` is not part of this decision.
- A proposal to change an existing section names no target. This decision does
  not give it one.

## Decision

1. **The editor backend chooses the place when it takes a note over.** It knows
   the bundles of the main repository. A note with a target waits in the inbox
   of the bundle that holds the target.
2. **A note without a target, or with one that does not exist, waits in the
   general inbox.**
3. **Without a bundle `inbox`, such a note is refused** and keeps waiting at the
   endpoint. It is taken over as soon as the bundle exists. taflux does not put
   it into another bundle, because nobody chose the readers of that bundle.
4. **A new empty knowledge base has a bundle `inbox`**, read and maintained by
   the group of the administrators.

Every note stays in quarantine until a person releases it, wherever it waits.

## Considered Options

- **Only add the bundle `inbox` to every knowledge base.** Rejected: notes for a
  project would still wait where its people do not see them.
- **The endpoint chooses the place.** Rejected: an endpoint that only writes has
  no list of bundles, and the inside would have to check the place anyway.
- **Without a bundle `inbox`, use the inbox of the first bundle.** Rejected: its
  readers may be everyone.

## Consequences

- The readers of the target bundle see the waiting note, not only those of the
  general inbox.
- Somebody who has broken into a cloud endpoint can choose in which inbox a note
  waits. This was already possible through the path. The note stays in
  quarantine, and no agent finds it.
- An existing knowledge base without a bundle `inbox` needs one to receive notes
  without a target.

## References

- `packages/mcp-server/src/operations/inbox.ts` (`takeoverPath`),
  `packages/mcp-server/src/inbox/takeover.ts`,
  `docs/getting-started-demo/neue-wissensbasis.sh`
- Tests: `packages/mcp-server/test/inbox-repo.test.ts`
