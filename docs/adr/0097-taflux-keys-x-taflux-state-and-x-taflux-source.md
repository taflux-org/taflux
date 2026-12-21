# ADR 0097 — taflux's own data in a header lives under `x-taflux-state`, and in a source under `x-taflux-source`; the profile is `taflux-okf/2`

## Status

Accepted, 2026-12-18, decided by the user. Design:
[`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-260657c) (decision E3).
Changes the name in point 3 of ADR 0068 («alles taflux-Eigene unter
`taflux:`»); the rule of one key stays.

## Context

Open Knowledge Format (OKF) v0.3 §4.1 says: producers SHOULD name their
own keys `x-<producer>-<name>`, and future OKF versions will not define
keys that start with `x-`. In the example of the specification,
`x-acme-owner`, `acme` is the program that introduces the key and `owner`
is what the key holds.

taflux kept everything of its own under one top-level key `taflux:`
(ADR 0068, point 3), and its pointer inside a `sources` entry under
`taflux`. No data exists in operation yet; demo and test data are
generated anew.

A name taken from the configuration of an installation (an `.env` value)
was considered for the `<name>` part.

### Out of Scope

- Keys with `x-` that other programs write into a note
  ([`further_dev/okf-weitere-moeglichkeiten.md`](../further_dev/okf-weitere-moeglichkeiten.md)).
- The names in the code: the model keeps calling the block `taflux`
  (`NoteHeader.taflux`, `SourceEntry.taflux`); only the reader and the
  serialiser of the header know the names in the file.

## Decision

1. The block with the state of each section is `x-taflux-state:` at the
   top level of the header.
2. taflux's pointer inside one `sources` entry is `x-taflux-source`
   (singular: it describes the one source of its entry).
3. Both names are fixed in the code (`header-keys.ts`), the same in every
   installation.
4. The profile is `taflux-okf/2`. A file with `taflux:` or the profile
   `taflux-okf/1` is not canonical and is refused by the commit gate.

## Considered Options

**Keep `taflux:`.** Conformant (a SHOULD), and the risk of a clash with a
future OKF key is small. Rejected by the user: with no data in operation
the rename costs little, and `x-` is the form OKF protects.

**A name from the configuration (`x-taflux-<owner>`).** Rejected: the same
meaning would have a different key in every installation; a note exported
by one could not be read by another, a foreign reader could not find the
block, the gate and every test would depend on the configuration, and
renaming the organisation would make every file invalid. A name of a
key says what it holds, not who runs the program.

**One key `x-taflux:` without a name part.** Gets the protection of `x-`
too, but does not follow the form OKF names. Rejected.

**Several keys `x-taflux-<name>` at the top level.** Contradicts «one
key» (ADR 0068), which keeps the taflux data in one place. Rejected.

## Consequences

- Every note written before this decision must be generated anew; there
  is no migration (ADR 0095, E4).
- `--plain` in the export drops `x-taflux-state` and `x-taflux-source`.
- To revisit if OKF defines a registry of producer names or changes the
  form of extension keys.

## References

- Specification: [`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §4.1
- Code: `packages/knowledge-store/src/header-keys.ts`, `header.ts`,
  `markdown.ts` (`noteFingerprint`), `gate.ts`
- ADR 0068, point 3; ADR 0095; ADR 0096
