import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import type { NoteJob, NoteResult, NoteWorkContext } from "./note-work.js";

/**
 * Worker threads for the work of the index service per note (ADR 0056).
 * The pool starts its workers on the first `run` and keeps them until
 * `close`; they do not keep the process alive. Results come back in the
 * order of the jobs.
 */
export class NotePool {
  private workers: Worker[] = [];

  constructor(
    private readonly script: URL,
    private readonly size: number,
  ) {}

  /**
   * The jobs, in parts of `chunk`, on every worker at once. A worker that
   * fails or ends (out of memory, a bug) fails the run, and the pool drops
   * every worker: the next run starts them anew. Without that a later run
   * would post to a thread that is gone and wait for ever.
   */
  async run(jobs: readonly NoteJob[], ctx: NoteWorkContext, chunk = 100): Promise<NoteResult[]> {
    if (this.workers.length === 0) {
      for (let i = 0; i < this.size; i++) {
        const w = new Worker(fileURLToPath(this.script));
        w.unref();
        this.workers.push(w);
      }
    }
    const out: NoteResult[] = new Array(jobs.length);
    let next = 0;
    const work = (w: Worker): Promise<void> =>
      new Promise((resolve, reject) => {
        let from = 0;
        const done = (err?: Error): void => {
          w.off("message", onMessage);
          w.off("error", onError);
          w.off("exit", onExit);
          if (err) reject(err);
          else resolve();
        };
        const step = (): void => {
          if (next >= jobs.length) {
            done();
            return;
          }
          from = next;
          next += chunk;
          w.postMessage({ jobs: jobs.slice(from, from + chunk), ctx });
        };
        const onMessage = (results: NoteResult[]): void => {
          for (let i = 0; i < results.length; i++) out[from + i] = results[i]!;
          step();
        };
        const onError = (err: Error): void => done(err);
        const onExit = (code: number): void => done(new Error(`a note worker ended (exit code ${code})`));
        w.on("message", onMessage);
        w.on("error", onError);
        w.on("exit", onExit);
        step();
      });
    try {
      await Promise.all(this.workers.map(work));
    } catch (err) {
      await this.close();
      throw err;
    }
    return out;
  }

  async close(): Promise<void> {
    const ws = this.workers;
    this.workers = [];
    await Promise.all(ws.map((w) => w.terminate()));
  }
}

/** Below this many notes a pass works them out itself (ADR 0056). */
export const NOTE_WORKER_THRESHOLD = 500;

/**
 * How many workers (ADR 0056): `TAFLUX_INDEX_WORKERS` if set (0: none),
 * else the cores but one, at most 8 — each worker loads the libraries
 * itself.
 */
export function noteWorkerCount(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env["TAFLUX_INDEX_WORKERS"];
  if (raw !== undefined && raw.trim() !== "") {
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : 0;
  }
  return Math.max(0, Math.min(8, availableParallelism() - 1));
}

/**
 * The built worker file beside the bundle this code runs from
 * (`dist/server.js`, `dist/bin/indexer.js`; ADR 0056), or undefined —
 * under vitest there is only TypeScript, and the pass works the notes out
 * itself.
 */
export function noteWorkerScript(): URL | undefined {
  for (const rel of ["./indexer/note-worker.js", "../indexer/note-worker.js", "./note-worker.js"]) {
    const url = new URL(rel, import.meta.url);
    if (url.pathname.endsWith(".js") && existsSync(fileURLToPath(url))) return url;
  }
  return undefined;
}
