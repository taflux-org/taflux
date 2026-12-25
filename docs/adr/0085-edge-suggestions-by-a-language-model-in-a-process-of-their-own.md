# ADR 0085 — Edges are suggested by a language model, in a process of their own, into a log; people accept or reject them

## Status

Accepted and decided by the user, 2026-12-12. Supersedes
[ADR 0080](0080-list-recently-created-and-maybe-outdated.md) and, for
people, [ADR 0079](0079-staleness-search-after-the-answer-for-people.md)
(points 1, 2, 4, 5 and 6); its point 3 (an agent gets the hint in the
answer of `create_section`) stays. Points 5, 6, 8 and 10 supplemented by
[ADR 0087](0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md)
(2026-12-14): no relation types in the policy, bundles excluded by id,
suggestions in either direction and only where `set_relation` takes them,
the best five per section, several accepted in one commit.
Point 4 supplemented by
[ADR 0111](0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md) (2026-12-25): a model at a provider is possible.

## Context

An edge links two sections with a type: supersedes, refines, concerns,
contradicts and others from the vocabulary. Until now taflux proposed
edges in one way of its own: after a person created a section, the
staleness search looked for an older section with a similar text and
proposed «supersedes» (ADR 0079, 0080). Similarity says that two texts are
close, not how they relate; the search could not tell a section that
replaces another from one that refines it, contradicts it or only concerns
it.

A language model (LLM) can tell these apart, given the two texts. The
user's own AI client was considered first and dropped: a scheduled run in
LibreChat may not write (its unattended authorisation never permits
writes), and the access tokens of the identity provider live only minutes.

Where the proposals are kept matters because many of them will be
rejected:

- As a proposed edge in the file header (`set_relation`), every proposal
  and every rejection would be a commit on the note; a rejection stays in
  the header (`rejected_edges`) so that it is not proposed again, and the
  header would grow with every rejected proposal; open proposals go out
  with the OKF export (`okf-export.ts`); and a note would change under a
  person writing in it.
- In a log beside the audit log (`.taflux/`), like the staleness proposals,
  a rejection is one line and nothing else.

The services of taflux in Docker Compose have no way out of the internal
network; they reach models only through the model bridge
([`run-in-containers.md`](../run-in-containers.md), «7. Kein Weg nach
draussen, für keinen der Dienste»).

### Out of Scope

- An LLM outside the internal network is not part of this decision; it is
  decided in [ADR 0111](0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md).
- How an accepted edge is set and checked is not changed by this decision:
  it is `set_relation` and `settle_relation` as before (ADR 0048).

## Decision

1. **A process of its own, `taflux-suggester`**, in the same code and
   image. It reads the repository and the closed database with a role that
   may only read; it writes only its log. It is not the index service,
   which writes every database and should not talk to a model.
2. **Triggered by a new text.** The process remembers the last commit it
   handled, asks git for the newer ones and compares the fingerprints of
   the section texts. A new section or a changed text starts a suggestion
   after a quiet time (default 5 minutes, `quiet_minutes`), so that several
   saves give one call. A change of the header alone (a confirmation, an
   edge, an axis) starts nothing. Sections in quarantine are neither
   triggers nor candidates.
3. **Candidates by meaning (retrieval).** The process searches the closed
   database for the sections whose meaning is closest to the changed text,
   at most `candidates` of them, and gives the model their texts and their
   own typed edges.
4. **An LLM over an OpenAI-compatible interface, reachable through the
   model bridge only** (`TAFLUX_LLM=local`, `TAFLUX_LLM_URL`,
   `TAFLUX_LLM_MODEL`, optional `TAFLUX_LLM_API_KEY`). `TAFLUX_LLM=external`
   refuses the start.
5. **A policy in `schema/edge-suggestions.md`**, in git like the
   vocabulary. A block the code reads and enforces, fail-closed: which
   bundles take part, which relation types per bundle (contradicts among
   them, if the bundle allows it), whether suggestions may cross bundle
   boundaries, at most how many per run and bundle, at most how many open
   per section, how many days an open suggestion stays listed, the quiet
   time, the number of candidates, and which groups see the suggestions.
   Below it the task for the model in plain language. Without the file
   nothing is suggested. Admins change the policy in the editor's
   settings; each change is a commit.
6. **The policy is checked at three places, each a step of its own before
   the step it guards:** before the model (only sections of bundles taking
   part, across bundles only if allowed); before the log (the answer must
   be the fixed JSON format, both sections among the candidates given, the
   type allowed for the bundle, a reason of at most 200 characters, no
   edge or open suggestion for the pair yet, not rejected for these two
   texts, within the limits); before showing (only to whoever may confirm
   at the section that would own the edge and may read both, and, if the
   policy names groups, belongs to one of them).
7. **The log** `.taflux/edge-suggestions/<yyyy-mm>.jsonl`, never in git: a
   suggestion with both sections, the fingerprints of both texts, the type
   and the reason; a decision with its outcome. A rejected pair with the
   same type is not suggested again until one of the two texts changes.
   An open suggestion leaves the list after `list_days` (default 30).
8. **Accepting** sets the edge as before: the editor calls `set_relation`
   and `settle_relation` (confirm), then marks the suggestion accepted.
   Only accepted edges reach git. **Rejecting** writes one line.
9. **The staleness search for people is removed:** no background search,
   no list «maybe outdated», no `staleness_list_days`. An agent still gets
   the hint «POSSIBLE DUPLICATE» in the answer of `create_section`.
10. **The editor** shows the suggestions in a window opened from the start
    page and as a hint at the section that would own the edge, with type,
    reason, «Accept» and «Reject»; and per relation type how many were
    accepted and rejected.

## Considered Options

- **The user's AI client, at night:** a scheduled run in LibreChat may not
  write; a report read in the morning would add a step for one person
  before the people who decide. Rejected.
- **A process outside taflux (Rust, as an MCP client):** needs an account
  for machines at the identity provider and an agent acting for nobody,
  against ADR 0051; a second language. Rejected.
- **Proposals in the file header:** see Context. Rejected.
- **In the index service:** it sees every commit, but it writes every
  database; a model call, and later a way out, does not belong there.
  Rejected.
- **At night only:** fewer calls, but suggestions a day late. The quiet
  time keeps the calls per section to one per burst of saves. Rejected as
  default.

## Consequences

- A clone of the repository carries no suggestions; a lost `.taflux/`
  loses the open ones, and the next text change suggests again.
- Suggestions need a model reachable through the bridge; without
  `TAFLUX_LLM_URL` the process does not start, and without the policy file
  it suggests nothing.
- A text in a note that tries to instruct the model can at most produce a
  wrong suggestion, which a person rejects.
- The open staleness proposals of ADR 0079 under `.taflux/staleness/` are
  no longer read.

## References

- [`entwurf/kantenvorschlaege-durch-ki.md`](../graveyard/entwurf/kantenvorschlaege-durch-ki.md)
- [ADR 0048](0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md)
- `packages/mcp-server/src/suggester/`, `packages/mcp-server/src/bin/suggester.ts`,
  `packages/knowledge-store/src/edge-suggestion-policy.ts`,
  `packages/editor/src/panels/EdgeSuggestions.tsx`
