# ADR 0026 — Ein Schreibvorgang ist alles oder nichts, und er schreibt nicht über eine Datei, die an taflux vorbei geändert und nicht committet ist

## Status

Accepted, 2026-11-21.

## Context

taflux schreibt Notizen nur über seine Werkzeuge, nacheinander (Write Lock
je Repository, Dateien atomar ersetzt; ADR 0006), und committet jeden
Schreibvorgang (ADR 0019). Trotzdem kann eine Datei auf der Platte vom
letzten Commit abweichen: jemand hat sie von Hand geändert oder neu
angelegt und nicht committet.

Bis 2026-11-21 galt dann:

- Die Listen zeigten den letzten Commit, die offene Notiz die Datei auf der
  Platte, ohne Hinweis.
- Speicherte jemand die Notiz in taflux, wurde die fremde Änderung
  ungesehen mitcommittet, unter dem Namen dieser Person.

Ein Schreibvorgang schreibt oft mehrere Dateien (die Notiz, das andere Ende
einer Kante, die erzeugte `index.md` des Bundles). Scheitert er nach der
ersten Datei, darf keine halb geschriebene Änderung liegen bleiben.

### Out of Scope

Wer schreiben darf (ADR 0014, 0021) und wer bestätigen darf (ADR 0020)
regelt dieser Entscheid nicht. Was der Indexdienst schreibt, regelt ADR
0025.

## Decision

1. **Ein Commit oder nichts.** Scheitert der Commit, setzt der
   Schreibvorgang jede Datei zurück, die er geschrieben hat
   (`commitOrRollback`).
2. **Erst prüfen, dann schreiben.** Jeder schreibende Werkzeugaufruf prüft
   vor dem ersten Schreiben oder Löschen jeder Datei mit `git status`, ob
   sie dem letzten Commit entspricht (`withWriteScope`). Weicht sie ab,
   schreibt er nichts (`uncommitted_change`) und setzt die Dateien zurück,
   die er in diesem Aufruf schon geschrieben hat. Eine Datei, die er selbst
   eben geschrieben hat, prüft er nicht noch einmal.
3. **Sagen, was ist.** `note_context` meldet `uncommitted`; der Editor
   zeigt oben in der Notiz, dass sie an taflux vorbei geändert und nicht
   committet ist und dass hier nichts gespeichert wird, bis die Änderung
   committet oder verworfen ist.
4. **Ein Lauf zur Zeit.** Der Indexdienst hält während eines Laufs, eines
   Abgleichs und der Konsistenzprüfung eine Advisory Lock in PostgreSQL;
   Zeilen und Marker schreibt er in einer Transaktion (ADR 0025).

## Considered Options

- **Mitcommitten (bisher).** Verworfen: eine Änderung, die niemand gesehen
  hat, unter fremdem Namen.
- **Nur warnen und trotzdem speichern.** Verworfen: aus demselben Grund.
- **Die Änderung verwerfen und dann speichern.** Verworfen: löscht Arbeit
  eines Menschen ohne Rückfrage.

## Consequences

- Wer an taflux vorbei arbeitet, muss committen oder verwerfen, bevor
  taflux die Datei wieder schreibt. Das gilt auch für «Aufnehmen» von Text
  ohne Kennung, der von Hand geschrieben wurde.
- Jeder Schreibvorgang kostet ein `git status` je Datei (einige
  Millisekunden).
- Ein Schreibvorgang lässt nie eine halbe Änderung auf der Platte, auch
  wenn er erst bei der zweiten Datei abgelehnt wird.
- Neu zu entscheiden, wenn taflux Änderungen von aussen selbst übernehmen
  soll (etwa über Pull Requests, ADR 0019).

## References

- `packages/mcp-server/src/fs-adapter.ts` (`withWriteScope`),
  `src/tools.ts` (`serialised`), `src/operations/write-path.ts`
  (`commitOrRollback`), `src/tools/notes.ts` (`note_context`).
- `packages/editor/src/panels/NotePanel.tsx` (Hinweis `note.uncommitted`).
- Tests: `mcp-server/test/uncommitted-guard.test.ts`,
  `editor/test/note-page.test.tsx`.
