# ADR 0112 — The audit log records no searches, and nothing that Git already holds

## Status

Accepted and decided by the user, 2026-12-26. Changes the logging parts of
[ADR 0007](0007-indexdienst-ein-schreiber-endpunkte-lesen.md) (the index
service writes the IDs of left-out sections into the log),
[ADR 0015](0015-gesperrte-bundles-unsichtbar.md) (list of deliveries, admins
only), [ADR 0087](0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md)
(point 8) and [ADR 0088](0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md)
(point 8).

## Context

taflux wrote every search of an agent into the audit log
(`.taflux/audit/`), with the text of the query. In addition it wrote which
sections it had left out of the answer. The log is not in Git, but it is
never deleted and is part of every backup.

What shapes the choice:

- **Queries can be personal.** «How long is Ms Smith on sick leave?» says
  something about two people. The log named nobody, but in a small team the
  time and the text often tell who asked.
- **Employees could be watched with it.** In Switzerland (Art. 26 ArGV 3)
  and in Germany (works council) this raises legal questions that every
  company would have to settle first. A lawyer has not been asked.
- **The log did not reach its own goals:**
  - *Evidence of every delivery:* it did not say which sections an agent had
    received, and it did not record the direct reading of a note.
  - *Noticing an attack:* nobody was warned. Someone who asks slowly and
    inconspicuously stays below every limit.
  - *Finding levels that are too strict:* the number mixed sections with too
    high a level and sections that are only unconfirmed.
- **Much of the rest was in Git already:** quarantine, moved notes, renamed
  and deleted bundles, bundles excluded from edge suggestions. Git holds who,
  when and what, in more detail.
- **What protects closed knowledge is not the log:** the database of the
  cloud endpoint does not contain it (ADR 0031).

### Out of Scope

- What people see of an incident at a provider or in a chat app is not part
  of this decision.
- How the encrypted log for incidents is built. That it comes, and soon, is
  decided; the design is in
  [`further_dev/audit-verschluesselt-protokollieren.md`](../further_dev/audit-verschluesselt-protokollieren.md).
- The person log (`audit_person`, off by default, deleted after 12 months)
  stays as it is.

## Decision

1. **The rule:** the audit log gets only what Git does not hold *and* what
   answers a concrete question somebody will ask.
2. **What stays:**

   | Entry | Question it answers |
   | --- | --- |
   | `refusal` | Why can this person or agent not do it? |
   | `export` | When did a copy of a bundle leave taflux? |
   | `exception_shown` | When was a section shown to somebody who may not read its bundle (ADR 0047)? |
   | `review_cycle` | Did the review cycle run, and with which limit? |

3. **No search is recorded**, at no endpoint: neither the query nor the
   sections found, nor what was left out. This includes exceptions and
   contradictions that a trust space hides; the comparison for them existed
   only for the log and is removed.
4. **The answer to a search still says that something may be missing**, as
   the disclosure level of the trust space allows. That is where it helps:
   with the person who asked. The answer has no `delivery_id` any more, as
   nothing can be looked up with it.
5. **The request file of the cloud endpoint** (`count-requests.jsonl`) needs
   the query, because the index service counts what was left out. It now
   holds only the requests somebody still waits for, at most 2 seconds. The
   endpoint takes its line out as soon as it has the number or gives up, and
   it empties the file when it starts.
6. **The list «Deliveries» in the editor and the tools `list_deliveries` and
   `get_delivery_status` are removed.**
7. **No period for the audit log.** What is left contains neither queries nor
   people.

## Considered Options

- **Record more: query, bundle, reason and session for every search.**
  Rejected: it collects even more about people and still finds no careful
  attacker.
- **Only count left-out sections, per section and day.** Rejected for now.
  Whoever misses something asks the maintainers, and that says more than a
  number. Counting can be added later without a query.
- **Delete the queries after some time.** Rejected: what nobody uses should
  not be collected in the first place.
- **An encrypted log that is opened only after an incident.** Not instead of
  this decision but after it: it needs a design of its own (see Out of
  Scope).

## Consequences

- **After an incident, taflux cannot say what an agent searched for or
  read.** For the search this is accepted knowingly and stays so. What an
  agent received, and when, will be recorded by the encrypted log
  ([`further_dev/audit-verschluesselt-protokollieren.md`](../further_dev/audit-verschluesselt-protokollieren.md)):
  the sections that went out, without the query. Until it is built, this
  answer is missing too.
- The [concept](../taflux-konzept_verbessert.md) is changed with this
  decision: it no longer promises evidence of every delivery and omission, a
  view «Auslieferungen», or that probing is visible.
- With `L0`, nobody learns that something is missing, not even a person in
  the editor.
- The table `delivery_omissions` still holds one row for each counted
  search: a random number, the count and the time. It contains no query, no
  person and no section.

## References

- Code: `packages/mcp-server/src/audit.ts`,
  `packages/mcp-server/src/indexer/deferred-counts.ts`,
  `packages/mcp-server/src/delivery.ts`.
- Tests: `packages/mcp-server/test/count-requests.test.ts`,
  `test/m4b-delivery.test.ts`, `test/quarantine-audit.test.ts`.
- [Audit log](../technical/crosscutting/audit-log.md)
- ADR 0007, ADR 0015, ADR 0021, ADR 0031, ADR 0047, ADR 0087, ADR 0088.
