# ADR 0095 — `generated` changes only with the content; the file's `verified` names each actor's latest valid confirmation

## Status

Accepted, 2026-12-18, decided by the user (variant A1 of E1; E2 and E4
as recommended). Design:
[`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-aba1027) (package A,
decisions E1, E2 and E4). Changes point 15 of ADR 0068 in one detail: the
time a file-level `verified` entry carries.

## Context

Open Knowledge Format (OKF) v0.3 changes how a reader computes the trust
tier of a file (§5.3 of [`okf/okf-v0.3.md`](../okf/okf-v0.3.md)): a
verification event counts only when it is **current**, that is when its
`at` is equal to or later than `generated.at`. Older events stay as
history. v0.2 said the opposite («`verified` is independent of
`generated.at`»). §5.2 defines `generated.at` as the last meaningful change
of the content; a change of format, whitespace or a repaired link is not
one.

taflux did two things that were allowed under v0.2 and now harm:

- Every write set `generated` to the time of that write: also a
  confirmation, a new edge, a change of classification
  (`write-path.ts`, `finalizeWrite` and `composeExtraNote`). The concept
  says the opposite («`generated.at` bedeutet ‹letzte sinnvolle
  Datei-Änderung›»); the code did not follow it.
- The file-level `verified` named each actor with the **oldest** valid
  `at` over the sections (`derive.ts`, `oldestPerActor`).

Together, nearly every confirmation lies before `generated.at`. A v0.3
reader reads nearly every taflux file as *unverified*, whatever
`okf_version` the bundle declares: the fallback of §12.1 covers paths
only. The direction is safe (less trust, never more), but it takes from
taflux exactly what it is for.

Inside taflux, trust is bound to the hash of the confirmed text, not to a
time (ADR 0068, point 15). That rule stays. The question is only which
times the file-level fields carry, so that a reader with the cheaper rule
of v0.3 never reads more than is covered, and as rarely as possible less.

### Out of Scope

- How a section's trust is derived inside taflux (hash, `reopened`): not
  changed.
- Which entries a section line keeps (ADR 0082).
- The four-eyes rule and `last_change` (ADR 0020).

## Decision

1. **`generated` changes only when the content changes.** A write sets
   `generated: { by, at }` anew only when one of these differs from the
   file as it is in the repository before the write: the note's `title`,
   its `description`, or the text below the header with its headings, in
   their order. The addresses in links to sections (`](…sec-…)`) are left
   out of the comparison, by the same rule as `anchorHash`: a link
   rewritten because its target moved is a repair, not a change of
   content. Otherwise `generated` stays as stored. A new file gets
   `generated` as before.
2. **`generated.by` names who changed the content last**, no longer who
   wrote last.
3. **A removed, added or reordered section is a change of content.**
4. **The file-level `verified` names each actor once, with the latest
   valid `at`** over the sections whose entries carry the file's tier. Which
   entries carry the tier is unchanged: all human and process entries for
   *human-reviewed*, only the process entries for *machine-confirmed*, none
   for *unverified*.
5. **One function decides** (`generatedFor` in the core library), and every
   write path that composes a header of an existing file uses it.
6. **No rewrite of existing repositories.** A file gets the new values the
   next time it is written. A new confirmation alone suffices, because it no
   longer moves `generated`.

Why point 4 suffices: when every live section is confirmed by a person,
then so is the section that changed last, and after that change. Its
confirmer's latest `at` is therefore `≥ generated.at`, and a v0.3 reader
reads *human-reviewed*. A reader can never read more than the weakest
section carries, because the list holds no entry above that tier.

## Considered Options

**Keep `generated` on every write, declare `okf_version: "0.2"`.** Does not
help: a reader that knows v0.3 applies the current-verification rule to
every bundle; §12.1 offers a fallback for paths only.

**Write `verified.at` no earlier than `generated.at`.** That would state a
time at which nobody confirmed anything. Rejected: the export goes to third
parties, and a wrong statement is worse than none
([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).

**Derive `generated.at` from the sections' `last_change`.** `last_change`
is missing where no person is known (an internal run, no sign-in), it also
changes with the classification, and it never leaves the house (ADR 0020).
Rejected.

**A removed section is no change of content.** The file would claim
*human-reviewed* for a combination of sections nobody saw as a whole.
Rejected: §5.2 counts any meaningful change, and removing is rare.

**Keep the oldest time per actor and add the latest.** Two entries per
actor say nothing more to a reader than the latest one; the oldest one
counts for no reader. Rejected.

**A tool that rewrites every existing file once.** taflux is pre-alpha
without data in operation; the demo is generated anew (ADR 0068, point
13). Rejected for now.

## Consequences

- A v0.3 reader reads a confirmed taflux file as *human-reviewed* again.
- A confirmation, an edge or a change of classification no longer changes
  the line `generated:` in the diff; the history of a file shows content
  changes there only.
- In three rare cases a v0.3 reader reads less than is covered: a text set
  back to a formerly confirmed version; a section removed or moved while
  the rest stays confirmed; a *machine-confirmed* file whose section that
  changed last carries only a human confirmation. Accepted: the safe
  direction.
- Until a file is written again, its stored `generated` keeps the old
  meaning, and a v0.3 reader may read it as *unverified*.
- The tripwire test «one entry per human actor with the OLDEST valid at»
  is rewritten to the latest time.
- To revisit if OKF binds verifications to content (a hash) instead of a
  time: then taflux's own rule could be written as it is.

## References

- Design: [`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-aba1027)
- Specification: [`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §5.2, §5.3, §12.1, §13.1
- Code: `packages/knowledge-store/src/derive.ts` (`foldNote`,
  `generatedFor`), `packages/mcp-server/src/operations/write-path.ts`
- Tests: `packages/knowledge-store/test/derive.test.ts`,
  `packages/knowledge-store/test/okf-consumer.ts`
- ADR 0020, ADR 0068, ADR 0082
