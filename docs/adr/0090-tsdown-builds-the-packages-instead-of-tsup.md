# ADR 0090 — tsdown builds knowledge-store, retrieval and mcp-server instead of tsup

## Status

Accepted and decided by the user, 2026-12-15.

## Context

tsup built the three packages knowledge-store, retrieval and mcp-server
into `dist/`, with flags in each `build` script. The README of tsup warns
that the project is no longer actively maintained and points to tsdown. A
tsup 9 was still released; it fixes a known hole in esbuild by moving to
esbuild 0.28.

- tsup writes the type files (`.d.ts`) of knowledge-store and retrieval
  through the JavaScript interface of TypeScript, which TypeScript 7 no
  longer offers. With tsup, `typescript` would have to stay an alias of
  TypeScript 6.
- tsdown builds with rolldown, as Vite 8 does for the editor, and writes the
  type files with TypeScript 5, 6 or 7. It needs no esbuild. Its version is
  0.23, not yet 1.0.
- Others depend on the names in `dist/`: `exports` of knowledge-store and
  retrieval, `bin` of mcp-server, the `Dockerfile` and compose, and the
  note pool, which looks for `dist/indexer/note-worker.js` beside the
  entries (`note-pool.ts`, `noteWorkerScript`).
- tsdown always moves code that several entries share into chunk files; it
  has no equivalent to `--no-splitting`, which mcp-server used. Moved into
  a chunk, the start check of `server.ts` (it compares `process.argv[1]`
  with its own file) would no longer find itself, and the server would exit
  without a word.

### Out of Scope

- Which TypeScript version writes the type files.
- How the editor is built (Vite).

## Decision

1. The three packages build with **tsdown**, each from a
   `tsdown.config.ts`; the `build` script is `tsdown`.
2. The configuration keeps the names in `dist/` as they were:
   `fixedExtension: false` (`.js` and `.d.ts`, not `.mjs` and `.d.mts`),
   entries named with their folder (`bin/taflux`, `indexer/note-worker`).
3. Chunk files beside the entries are accepted. `test/smoke-dist.test.ts`,
   which starts the built `dist/server.js`, guards the start check.

## Considered Options

- **tsup 9.** Rejected: no longer maintained, so future holes would stay
  open, and it ties the type files to TypeScript 6.
- **`npx tsdown-migrate`.** Not used: it does not know the three points
  above, and its result would need the same review as a configuration
  written by hand.

## Consequences

- `dist/` of mcp-server holds chunk files besides the entries; everything
  that copies or ships `dist/` takes the whole folder.
- A new entry of mcp-server goes into `tsdown.config.ts` with its folder
  in the key, not only into `bin`.
- tsdown is younger than 1.0; an update can change its output. The names
  in `dist/` and the smoke test are what to check after one.
- Revisit when tsdown can no longer keep these names, or when a start check
  of an entry depends on not being split.

## References

- `packages/*/tsdown.config.ts`, `packages/*/package.json` (`build`,
  `exports`, `bin`), `packages/mcp-server/src/indexer/note-pool.ts`,
  `packages/mcp-server/src/server.ts` (start check),
  `packages/mcp-server/test/smoke-dist.test.ts`.
- tsup README on npm; tsdown, «Migrate from tsup»:
  <https://tsdown.dev/guide/migrate-from-tsup>.
