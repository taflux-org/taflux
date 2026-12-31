# ADR 0114 — The cloud agent learns that a rule has an exception or contradiction it cannot see; the index service writes a number next to the rule

## Status

Accepted and decided by the user, 2026-12-27. `read_section` was replaced by `read_sections`, which names
the precedence as well ([ADR 0130](0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md)).

## Context

Example: the rule «Project documents are kept for ten years» is `internal`.
Its exception «Files of law firm Z: deletion after the mandate» is `secret`.
Laura asks an agent at the cloud endpoint. It finds the rule and answers «ten
years». Neither the agent nor Laura learns that there is an exception.

What shapes the choice:

- **The cloud database must not hold the exception.** The index service also
  removes the edge (the stored connection between the two sections), because
  it would carry the ID of the secret section. So the endpoint cannot know
  that something is missing.
- **The general hint does not always help.** After a search, taflux counts
  left-out sections that match the query. «Law firm Z» hardly matches «How
  long do we keep project documents?».
- **The edge belongs to the exception, not to the rule.** If only the
  exception changes, the number at the rule changes, although nobody touched
  the note with the rule.
- **The local endpoint already says it.** If the other side is in a bundle the
  person may not read, a search names the number and the kind of such edges,
  never title, place or ID
  ([ADR 0017](0017-keine-includes-kanten-ueber-bundle-grenzen.md), point 3).
- **Sometimes the existence alone is secret.** For this, a trust space has the
  disclosure level `L0`
  ([Disclosure level](../technical/glossary/disclosure-level.md)).

### Out of Scope

- Which sections the cloud endpoint holds is not changed.
- Contradictions that nobody has marked are not found by this.
- What the editor shows about hidden edges is not changed (ADR 0037).
- `read_note` and `read_section` name no precedence at any endpoint; this
  decision does not change that.

## Decision

1. **The index service writes the number into the cloud database**, in a table
   of its own: file and ID of the rule, kind, number. The endpoint reads it
   together with the hits of a search.
   *Why:* the index service sees both sides. A search does not get slower, and
   the endpoint asks nobody.
2. **What counts:** at a rule, its exceptions; at a section, its open
   contradictions; both by the same rules as at the local endpoint. An exception
   across bundles counts only while its approval holds (ADR 0047). A
   contradiction that applies only in the other bundle does not count (ADR
   0049). Removed edges, superseded
   sections and sections in quarantine never count. Neither does a
   contradiction that is only proposed, unlike at the local endpoint: an agent
   with access to closed knowledge can propose one, and could so pass a signal
   to the cloud without any person deciding. An exception whose rule is missing
   gets no hint: it applies by itself.
3. **It counts when the cloud database may hold the rule but not the other
   side**,
   whether that one is too confidential or only not confirmed yet. The hint
   therefore says «this endpoint does not have it», and not «it is secret».
   The index service decides this in the closed database, by the rule that
   every row for the cloud passes. It never asks the cloud's own database: the
   question would carry the ID of the secret section to that server.
4. **The disclosure level decides what is written, not only what is shown:**

   | Level | In the database | The answer says at the rule |
   | --- | --- | --- |
   | `L0` | nothing | nothing |
   | `L1` | that there is something, without number and kind | «There may be a differing rule that this endpoint does not have. Ask under the local profile.» |
   | `L2` | number and kind | «1 exception to this rule that this endpoint does not have. Ask under the local profile.» |

   *Why:* the database then never holds more than an agent may learn, also for
   somebody who reads the database itself.
5. **Readers: as at the local endpoint.** The hint appears for everybody who may
   read the rule, also if she may not read the bundle of the exception. It
   names neither the bundle nor that she may not read it.
   *Why:* the typical exception is in a bundle with few readers. If the hint
   were limited to rules whose readers may all read the exception, it would be
   missing exactly there, and the cloud agent would say less than the local
   one. Where the existence is secret, the company sets `L0`.
6. **The whole list is worked out anew** at the end of every pass of the index
   service that read a commit, from the directory in the closed database, and
   replaced in one transaction. The commit it belongs to is stored with it, so
   that an interrupted pass is caught up.
   *Why:* there are few exceptions and contradictions compared with sections.
   Working out which rules a changed exception, level, approval or setting
   touches would be the part where mistakes happen, and a mistake would be a
   missing hint nobody notices.

## Considered Options

- **The endpoint asks the index service at every search**, like for the number
  of left-out sections. Rejected: every search would wait up to 2 seconds, and
  without the index service the hint would be missing.
- **A column in the row of the rule** instead of a table of its own. Rejected:
  a change of the exception would have to write the row of the rule anew, with
  its place in the search index.
- **Keep the edge in the cloud database, without a title.** Rejected: the ID of
  the secret section and its file would be there.
- **The hint only if everybody who may read the rule may also read the
  exception.** Rejected for the reason in point 5.
- **Only for exceptions, not for contradictions.** Rejected: with an open
  contradiction the answer is just as wrong.

## Consequences

- Laura learns that «ten years» is not the whole answer, and where to ask.
- Whoever controls the cloud endpoint learns which rules have a hidden
  exception, with `L1` and `L2`. The number stays there until the exception is
  gone.
- For a moment after a commit, the rule can be in the cloud database without
  its new number: the list is written right after the sections.
- The person may ask under the local profile and learn there only that the
  exception is in a bundle she may not read.
- New leak tests: with `L0`, the answers with and without a hidden exception
  are the same, and the database holds nothing about it; with `L1` and `L2`,
  neither the answer nor the database holds title, bundle, file or ID of the
  other side.

## References

- [Note](../further_dev/hinweis-auf-verborgene-ausnahmen.md) with the example (in German)
- [ADR 0017](0017-keine-includes-kanten-ueber-bundle-grenzen.md),
  [ADR 0031](0031-cloud-endpunkt-ohne-geschlossenen-bestand.md),
  [ADR 0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md),
  [ADR 0049](0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)
- `packages/mcp-server/src/operations/precedence.ts`,
  `packages/mcp-server/src/indexer/indexer.ts`
