import { parentPort } from "node:worker_threads";

import { computeNote, type NoteJob, type NoteWorkContext } from "./note-work.js";

// One worker thread of the index service (ADR 0056): works out each note it
// is given and sends the results back in the same order. Built as its own
// entry (`dist/indexer/note-worker.js`).
const port = parentPort;
if (port) {
  port.on("message", (m: { jobs: NoteJob[]; ctx: NoteWorkContext }) => {
    port.postMessage(m.jobs.map((j) => computeNote(j, m.ctx)));
  });
}
