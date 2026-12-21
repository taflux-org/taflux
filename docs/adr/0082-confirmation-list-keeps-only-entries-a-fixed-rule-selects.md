# ADR 0082 — The confirmation list of a section keeps only the entries a fixed rule selects

## Status

Accepted and decided by the user, 2026-12-12

## Context

Every section of a note has a line in the file header. That line holds the
list `verified`: who confirmed the section, when, and a fingerprint (hash)
of the text that was confirmed. There are two kinds of entries:

- `human:<id>`: a person pressed «Confirm» in the editor;
- `process:<name>`: an internal check run of the server confirmed the text.

**The check before each commit.** Before the server commits a write, it
runs a series of checks (the commit gate, `runCommitGate` in
`packages/knowledge-store/src/gate.ts`). One of them is
`assertAuthorship`. It does not check whether the text is right. It checks
**who may enter what into the header**. It compares, section by section,
the header before the write with the header after it, and refuses the
write if:

1. a new `human:` entry appears and the write is not a confirmation by a
   person in the editor;
2. a new `process:` entry appears and the write is not an internal check
   run;
3. an entry is by anyone other than `human:` or `process:`;
4. `last_change` (who last changed the text) names someone other than the
   person this write is for;
5. an existing entry of `verified` is missing;
6. `classification_confirmed_at` (when a person confirmed the
   classification) is set or changed by anyone but a person.

An example. The section «Salary payment» has this list (the fingerprints
are left out here):

```
verified: [ human:reto 2024-01-22, human:reto 2025-01-20 ]
```

- An agent changes the text and adds `human:anna 2026-12-12`. Refused by
  rule 1: Anna confirmed nothing, and an agent may not claim that a person
  did.
- An agent writes the section and leaves out `human:reto 2024-01-22`.
  Refused by rule 5: otherwise anyone who can write could change, after
  the fact, who vouched for which text.
- Anna presses «Confirm» in the editor. Allowed: `human:anna 2026-12-12`
  is added, the old entries stay.

**The problem.** Because of rule 5 the list only ever grows. Whoever
confirms a section again every year adds one entry per year. With 100
people over five years this makes hundreds of entries per section, and a
header of hundreds of lines (`docs/entwurf/datenbank-und-skalierung.md`,
section «Dateiköpfe begrenzen»). The full list is not needed to decide
whether a section counts as confirmed: `deriveSection`
(`packages/knowledge-store/src/derive.ts`) needs only an entry by a person
for exactly the current text, made after the section was last reopened.

### Out of Scope

- Who may confirm a section, and when, is not changed by this decision.
- Rules 1 to 4 and 6 of `assertAuthorship` are not changed by this
  decision.
- Whether existing files are compacted in one maintenance commit per
  repository is not decided here.

## Decision

1. **The rule.** After every write, the list `verified` of a section keeps
   exactly these entries:
   - of the `human:` entries: the **newest entry of each person**, the
     **newest five** entries and the **oldest** entry (one entry, the
     oldest of the whole section);
   - of the `process:` entries: only the **newest** one.

   An entry selected for several reasons is kept once. «Newest» and
   «oldest» go by the time `at`. So the list holds at most the number of
   people who ever confirmed the section, plus six.

2. **Rule 5 of `assertAuthorship` becomes:** the list after the write
   contains **exactly** the entries the rule selects from the list before
   the write plus the new entries of this write. The check computes this
   result itself and compares it entry by entry. A writer that drops other
   entries than the rule, or keeps an entry the rule drops, is refused.
   An entry that was dropped cannot come back: it would be a new `human:`
   or `process:` entry and fall under rule 1 or 2.

3. **No time limit.** The newest entry of each person is kept however old
   it is.

4. **The full list stays in the git history.** Every dropped entry can be
   read there (`git log -p` on the file).

**Example of the rule.** A section has these human entries, oldest first:

```
reto 2021-03-01, anna 2022-05-10, reto 2023-01-15, beat 2023-06-20,
reto 2024-01-22, carla 2024-09-02, reto 2025-01-20
```

and two process entries, of 2025-02-01 and 2025-08-01. Anna now confirms
the section on 2026-12-12. The rule selects:

- newest entry of each person: anna 2026-12-12, reto 2025-01-20,
  carla 2024-09-02, beat 2023-06-20;
- newest five: anna 2026-12-12, reto 2025-01-20, carla 2024-09-02,
  reto 2024-01-22, beat 2023-06-20;
- oldest: reto 2021-03-01;
- process: only 2025-08-01.

The list after the write:

```
reto 2021-03-01, beat 2023-06-20, reto 2024-01-22, carla 2024-09-02,
reto 2025-01-20, anna 2026-12-12, process 2025-08-01
```

Dropped: anna 2022-05-10, reto 2023-01-15 and process 2025-02-01. If the
write had also dropped reto 2024-01-22, the check would have refused it,
because the rule keeps that entry (it is among the newest five).

**Why the parts of the rule.**

- The newest entry of each person is what `deriveSection` needs. A person
  who confirmed the current text did so with their newest entry, so
  «confirmed» does not change when older entries are dropped.
- The newest five show a reader of the header what happened last, without
  git.
- The oldest shows who first confirmed the section.
- `deriveSection` needs only the newest process entry.

## Considered Options

- **Keep the list append-only (rule 5 unchanged).** Rejected: the header
  grows without limit, and the growth is of no use to `deriveSection`.
- **Keep the newest entry of each person only for people who confirmed in
  the last two years.** Rejected for now. The result would depend on
  today's date: the same list would give a different result next month,
  and a check that later recomputes the same file would fail although
  nothing in the file changed. The gain is presumably small: a section
  is likely confirmed by few different people (not measured). To be decided again if sections
  confirmed by very many different people make headers too long.
- **Keep the oldest entry of each person** (the plural «oldest human
  entries» read that way). Rejected: up to twice as many entries, and
  `deriveSection` does not need them.

## Consequences

- A header grows with the number of people who confirm a section, no
  longer with the number of confirmations.
- The check stays exact and does not depend on the date: the same list and
  the same new entries always give the same result.
- Every write of a file brings all its sections to the list the rule
  selects, not only the section that was changed, because the check
  compares every section. A file written before this decision is
  compacted at its next write.
- **Rare loss, accepted:** if a text is set back to an older version, the
  confirmation of that older version may already be dropped. The section
  then counts as unconfirmed and must be confirmed again.
- **The date in the OKF export can move forward.** The export names, per
  person, the time they first confirmed the current text
  (`oldestPerActor` in `derive.ts`). If Reto confirmed the same text in
  2024 and in 2025 and the 2024 entry is dropped, the export names 2025.
  This is still true (Reto did confirm in 2025), only less far back.
- Whoever wants to know every confirmation reads the git history, not the
  header.

## References

- `packages/knowledge-store/src/gate.ts` (`assertAuthorship`, rule 5:
  «loses a verified entry; the list is append-only»)
- `packages/knowledge-store/src/derive.ts` (`deriveSection`,
  `oldestPerActor`)
- `packages/knowledge-store/test/gate.test.ts` (test «authorship: process
  entries only in an internal run; verified is append-only»)
- [`entwurf/datenbank-und-skalierung.md`](../entwurf/datenbank-und-skalierung.md),
  section «Dateiköpfe begrenzen»
- [ADR 0068](0068-okf-header-einzige-wahrheit.md) (the OKF header, one line
  per section)
