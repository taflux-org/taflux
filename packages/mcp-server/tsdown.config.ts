import { defineConfig } from "tsdown";

// The same entry files as before in dist/ (ADR 0090): `bin` in
// package.json, the Dockerfile and compose start dist/server.js and
// dist/bin/*.js, and the note pool looks for dist/indexer/note-worker.js
// beside them (note-pool.ts, noteWorkerScript). The keys keep the folders;
// named by file alone, bin/taflux.ts would land in dist/taflux.js.
//
// tsdown always moves shared code into chunk files beside the entries.
// test/smoke-dist.test.ts starts the built dist/server.js and turns red if
// its start check no longer finds itself.
//
// preserveEntrySignatures "allow-extension": http.ts, loaded on demand,
// imports server.ts. With rolldown's default ("exports-only") the code of
// server.ts then moves into a shared chunk and dist/server.js only
// re-exports it; the start check in server.ts compares process.argv[1]
// with the chunk's path, never matches, and the server exits without a
// word. "allow-extension" lets dist/server.js keep that code and offer the
// extra exports the chunk of http.ts needs.
export default defineConfig({
  inputOptions: { preserveEntrySignatures: "allow-extension" },
  entry: {
    server: "src/server.ts",
    "bin/taflux": "src/bin/taflux.ts",
    "bin/export-okf": "src/bin/export-okf.ts",
    "bin/expire-quarantine": "src/bin/expire-quarantine.ts",
    "bin/indexer": "src/bin/indexer.ts",
    "bin/suggester": "src/bin/suggester.ts",
    "indexer/note-worker": "src/indexer/note-worker.ts",
  },
  format: "esm",
  platform: "node",
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  clean: true,
});
