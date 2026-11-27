import {
  open,
  readFile,
  rename,
  stat,
  unlink,
  utimes,
  mkdir,
  link,
} from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

import { TafluxError } from "@taflux/knowledge-store";

/**
 * One writer at a time per repository (Übergabe 2026-11-09, §3.1).
 *
 * A load test showed what happens without it: every write reads the note,
 * writes it back and runs `git add` / `git commit`, and nothing ordered two
 * such writes. git allows one index operation per repository
 * (`.git/index.lock`), so concurrent commits failed; the rollback then wrote
 * back a "previous" text that had been read while another write was
 * changing the file; and two writes to one file read the same text, so the
 * later one silently dropped the earlier one's change although both
 * answered "ok". One note was left empty on disk while git held it intact.
 *
 * The lock has two layers, and a write holds both for its whole
 * read-modify-write-commit:
 *
 *  1. A queue in this process. Several MCP sessions of one HTTP server, or
 *     one agent calling tools in parallel, line up here without touching
 *     the disk.
 *  2. A lock file in the repository (`.taflux/write.lock`, created with
 *     O_EXCL), because the agent endpoint, the editor endpoint and
 *     `taflux-expire-quarantine` are separate processes — in the container
 *     setup separate containers — writing the same working tree.
 *
 * Why one lock per repository and not one per file: a write rarely touches
 * one file. The bundle's `index.md`, the referrer register, the far end of
 * an edge, the vocabulary and the moved note with its rewritten referrers
 * all go into the same commit, and git's index is one file for the whole
 * repository anyway. Per-file locks would have to be taken in a fixed order
 * over a set of paths that is only known halfway through the write; a wrong
 * guess deadlocks or races. Writes take tens of milliseconds, so serialising
 * them costs little. Readers never take the lock: files are replaced
 * atomically (see `BundleFileSystem.writeFile`), so a reader sees either the
 * old or the new text, never a half-written one.
 */

export const WRITE_LOCK_PATH = ".taflux/write.lock";

export interface WriteLockOptions {
  /**
   * How long a write waits for its turn, counted from the call, before it
   * gives up with `write_busy`. Generous, because the queue in front of it
   * may hold several writes of a few hundred milliseconds each.
   */
  timeoutMs?: number;
  /**
   * A lock file whose holder has not refreshed it for this long is taken
   * over. The holder refreshes it every `heartbeatMs`, so only a holder that
   * died (or froze its event loop for this long) loses it.
   */
  staleMs?: number;
  heartbeatMs?: number;
}

const DEFAULTS: Required<WriteLockOptions> = {
  timeoutMs: 30_000,
  staleMs: 30_000,
  heartbeatMs: 5_000,
};

/** What a holder writes into the lock file. */
interface Holder {
  pid: number;
  host: string;
  token: string;
  at: string;
}

/** Raised when the write lock stayed taken for longer than `timeoutMs`. */
export class WriteBusyError extends TafluxError {
  constructor(waitedMs: number, holder: Holder | null) {
    const seconds = Math.round(waitedMs / 1000);
    const who = holder
      ? ` (held by process ${holder.pid} on ${holder.host} since ${holder.at})`
      : "";
    super(
      "write_busy",
      `another write to this repository is still running${who}; waited ` +
        `${seconds} s without getting a turn. Nothing was written. Try again.`,
      { reason: "write_busy", params: { seconds: String(seconds) } },
    );
    this.name = "WriteBusyError";
  }
}

/**
 * Tokens of lock files this process holds right now, across all WriteLock
 * instances: a lock file with our pid but a token not in here was left by an
 * earlier process that had the same pid.
 */
const heldInThisProcess = new Set<string>();

export class WriteLock {
  private readonly opts: Required<WriteLockOptions>;
  private readonly lockPath: string | undefined;
  /** Settles when the last queued write of this process is done. */
  private tail: Promise<void> = Promise.resolve();

  /**
   * `root` undefined means the in-process queue only — for a context
   * without a repository on disk. Every server built by `buildServer` has
   * one.
   */
  constructor(root: string | undefined, opts: WriteLockOptions = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.lockPath =
      root === undefined ? undefined : join(resolve(root), WRITE_LOCK_PATH);
  }

  /**
   * Runs `fn` as the only writer of the repository. Everything `fn` reads
   * to compute its change — including the snapshot a failed commit restores
   * — is read inside the lock, so it is the text no other write is
   * changing.
   */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    const deadline = Date.now() + this.opts.timeoutMs;
    const previous = this.tail;
    let done!: () => void;
    this.tail = new Promise<void>((r) => (done = r));
    try {
      await previous;
      const token = await this.acquire(deadline);
      try {
        return await fn();
      } finally {
        await this.release(token);
      }
    } finally {
      done();
    }
  }

  private async acquire(deadline: number): Promise<string | undefined> {
    const path = this.lockPath;
    if (path === undefined) return undefined;
    const token = randomUUID();
    const holder: Holder = {
      pid: process.pid,
      host: hostname(),
      token,
      at: new Date().toISOString(),
    };
    const started = Date.now();
    let pause = 10;
    for (;;) {
      try {
        const fh = await open(path, "wx");
        try {
          await fh.writeFile(JSON.stringify(holder), "utf8");
        } finally {
          await fh.close();
        }
        heldInThisProcess.add(token);
        this.startHeartbeat(path, token);
        return token;
      } catch (err) {
        const code = errCode(err);
        if (code === "ENOENT") {
          // `.taflux/` does not exist yet in a fresh repository.
          await mkdir(dirname(path), { recursive: true });
          continue;
        }
        if (code !== "EEXIST") throw err;
      }

      const seen = await readLock(path);
      if (seen === null) continue; // released between open and read
      if (this.isStale(seen)) {
        await breakStale(path, seen);
        continue;
      }
      if (Date.now() >= deadline) {
        throw new WriteBusyError(Date.now() - started, seen.holder);
      }
      // Back off with jitter, so several waiting processes do not poll in
      // step; capped low because writes are short.
      await sleep(
        Math.min(pause, deadline - Date.now()) * (0.5 + Math.random()),
      );
      pause = Math.min(pause * 2, 200);
    }
  }

  /**
   * Stale means: not refreshed for `staleMs`, or written by a process on
   * this host that no longer runs. The pid test is a shortcut so a crashed
   * server does not block the next write for `staleMs`; the age test is
   * what works across hosts and containers.
   *
   * The pid test trusts the host name. Two containers sharing one host name
   * but not one pid namespace would see each other's pids as dead and break
   * a live lock; Docker gives every container its own host name unless the
   * compose file sets one, and `compose.yaml` sets none. Should that
   * change, drop the pid shortcut, not the age test.
   */
  private isStale(seen: SeenLock): boolean {
    if (Date.now() - seen.mtimeMs > this.opts.staleMs) return true;
    const h = seen.holder;
    if (h === null || h.host !== hostname()) return false;
    if (h.pid === process.pid) {
      // Our own pid but not a token we hold: left behind by an earlier run
      // of this process slot (a restarted container keeps its host name and
      // often gets pid 1 again).
      return !heldInThisProcess.has(h.token);
    }
    return !pidAlive(h.pid);
  }

  private heartbeats = new Map<string, NodeJS.Timeout>();

  private startHeartbeat(path: string, token: string): void {
    const timer = setInterval(() => {
      const now = new Date();
      utimes(path, now, now).catch(() => undefined);
    }, this.opts.heartbeatMs);
    timer.unref();
    this.heartbeats.set(token, timer);
  }

  private async release(token: string | undefined): Promise<void> {
    if (token === undefined || this.lockPath === undefined) return;
    const timer = this.heartbeats.get(token);
    if (timer) clearInterval(timer);
    this.heartbeats.delete(token);
    heldInThisProcess.delete(token);
    // Remove the file only if it is still ours. If another process broke
    // it as stale, deleting now would remove that process's lock.
    const seen = await readLock(this.lockPath);
    if (seen?.holder?.token !== token) return;
    await unlink(this.lockPath).catch((err) => {
      if (errCode(err) !== "ENOENT") throw err;
    });
  }
}

interface SeenLock {
  /** null when the file is unreadable, e.g. created but not yet written. */
  holder: Holder | null;
  raw: string;
  mtimeMs: number;
}

async function readLock(path: string): Promise<SeenLock | null> {
  try {
    const [raw, st] = await Promise.all([readFile(path, "utf8"), stat(path)]);
    let holder: Holder | null = null;
    try {
      const parsed = JSON.parse(raw) as Partial<Holder>;
      if (
        typeof parsed.pid === "number" &&
        typeof parsed.host === "string" &&
        typeof parsed.token === "string" &&
        typeof parsed.at === "string"
      ) {
        holder = parsed as Holder;
      }
    } catch {
      // A holder between `open` and its first write: fresh, not stale.
    }
    return { holder, raw, mtimeMs: st.mtimeMs };
  } catch (err) {
    if (errCode(err) === "ENOENT") return null;
    throw err;
  }
}

/**
 * Removes a stale lock without removing a fresh one that replaced it in the
 * meantime: the file is first renamed aside (only one of several breakers
 * wins the rename), then compared with what was judged stale. If it is not
 * the same file, it is linked back (`link` fails if a new lock appeared,
 * so nothing is overwritten).
 */
async function breakStale(path: string, judged: SeenLock): Promise<void> {
  const aside = `${path}.stale-${randomUUID()}`;
  try {
    await rename(path, aside);
  } catch (err) {
    if (errCode(err) === "ENOENT") return; // someone else broke or released it
    throw err;
  }
  const moved = await readFile(aside, "utf8").catch(() => null);
  if (moved !== judged.raw) {
    await link(aside, path).catch(() => undefined);
  }
  await unlink(aside).catch(() => undefined);
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: the process exists but belongs to someone else.
    return errCode(err) === "EPERM";
  }
}

function errCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code?: unknown }).code)
    : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, Math.max(0, ms)));
}

/**
 * The lock for a repository root, shared by every server built for that
 * root in this process. An HTTP endpoint builds one McpServer per session;
 * separate locks per session would let two sessions write at once again.
 */
const registry = new Map<string, WriteLock>();

export function writeLockFor(
  root: string,
  /**
   * Only honoured by the call that creates the lock for this root. Tests use
   * it to wait for milliseconds instead of the production half minute.
   */
  opts?: WriteLockOptions,
): WriteLock {
  const key = resolve(root);
  let lock = registry.get(key);
  if (!lock) {
    lock = new WriteLock(key, opts);
    registry.set(key, lock);
  }
  return lock;
}
