import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { assertRemoteSource } from "./transfer.js";

const run = promisify(execFile);

/**
 * The index service's half of a takeover (Schritt 8; Entscheid 23 as
 * changed, variant 1): it reads the main repository anyway,
 * finds the commits with `Taflux-Inbox: <name>:<path> <blob>`, and asks
 * the endpoint of that trust space to remove the file from its inbox
 * repository (POST /inbox/remove). Connections go from inside out only
 * (§2.12): the editor backend never calls the cloud endpoint.
 *
 * What it trusts of the answer: the status code, nothing else. The body is
 * not read; after 5 s the call is given up and tried again next round.
 * Removal is idempotent at the endpoint, so asking twice does no harm.
 */
export interface RemoverTarget {
  /** The trust space (as in the trailer). */
  name: string;
  /** TAFLUX_INBOX_REMOVE_<NAME>, e.g. http://taflux-cloud:8848/inbox/remove */
  url: string;
  /** TAFLUX_INBOX_TOKEN_<NAME> */
  token: string;
}

interface Pending {
  name: string;
  path: string;
  blob: string;
  commit: string;
}

const TRAILER_RE = /^Taflux-Inbox: ([a-z0-9][a-z0-9_-]{0,31}):(.+) ([0-9a-f]{40,64})$/gm;

/**
 * Reads TAFLUX_INBOX_REMOVE_<NAME> with TAFLUX_INBOX_TOKEN_<NAME>. The token
 * travels with every request, so an address without TLS to another host
 * refuses the start.
 */
export function removerTargetsFromEnv(env: NodeJS.ProcessEnv): RemoverTarget[] {
  const out: RemoverTarget[] = [];
  for (const [key, value] of Object.entries(env)) {
    const m = /^TAFLUX_INBOX_REMOVE_([A-Z0-9_]+)$/.exec(key);
    if (!m || !value?.trim()) continue;
    // biome-ignore lint/style/noNonNullAssertion: group 1 of the pattern is not optional, so a match always has it.
    const name = m[1]!.toLowerCase();
    const token = env[`TAFLUX_INBOX_TOKEN_${m[1]}`]?.trim() ?? "";
    if (token.length < 16) {
      throw new Error(`${key} needs TAFLUX_INBOX_TOKEN_${m[1]} (at least 16 characters). Refusing to start.`);
    }
    const url = value.trim();
    assertRemoteSource(url, key, { serviceNames: true });
    out.push({ name, url, token });
  }
  return out;
}

export class InboxRemover {
  private last: string | undefined;
  private readonly pending = new Map<string, Pending>();
  private readonly told = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly root: string,
    private readonly targets: RemoverTarget[],
    private readonly log: (line: string) => void = (l) => console.error(`taflux-indexer: ${l}`),
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  start(everyMs = 10_000): void {
    const tick = (): void => {
      void this.once().catch((err) => this.log(`inbox removal failed: ${(err as Error).message}`));
    };
    tick();
    this.timer = setInterval(tick, everyMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One round: new commits, then every request still open. */
  once(): Promise<void> {
    this.running ??= this.round().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** Requests not yet answered with 200 (for tests). */
  open(): number {
    return this.pending.size;
  }

  private async round(): Promise<void> {
    await this.collect();
    for (const [key, p] of [...this.pending]) {
      const target = this.targets.find((t) => t.name === p.name);
      if (!target) continue;
      const status = await this.ask(target, p);
      if (status === 200) {
        this.pending.delete(key);
      } else {
        const told = `${key}|${status}`;
        if (!this.told.has(told)) {
          this.told.add(told);
          this.log(`inbox ${p.name}: removing ${p.path} answered ${status}; asking again next round`);
        }
      }
    }
  }

  private async collect(): Promise<void> {
    let head: string;
    try {
      head = (
        await run("git", ["-C", this.root, "rev-parse", "--verify", "-q", "HEAD"], {
          encoding: "utf8",
        })
      ).stdout.trim();
    } catch {
      return; // no commit yet
    }
    if (head === this.last) return;
    const range = this.last ? [`${this.last}..${head}`] : [head];
    const { stdout } = await run(
      "git",
      ["-C", this.root, "log", "--format=%H%x1f%B%x1e", "-F", "--grep=Taflux-Inbox: ", ...range],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    for (const record of stdout.split("\x1e")) {
      const [commit, body] = record.trim().split("\x1f");
      if (!commit || !body) continue;
      for (const m of body.matchAll(TRAILER_RE)) {
        // biome-ignore lint/style/noNonNullAssertion: groups 1 to 3 of TRAILER_RE are not optional, so a match always has them.
        const p: Pending = { name: m[1]!, path: m[2]!, blob: m[3]!, commit };
        if (!this.targets.some((t) => t.name === p.name)) continue;
        this.pending.set(`${p.name}:${p.path} ${p.blob}`, p);
      }
    }
    this.last = head;
  }

  private async ask(target: RemoverTarget, p: Pending): Promise<number> {
    try {
      const res = await this.fetchFn(target.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${target.token}`,
        },
        body: JSON.stringify({
          path: p.path,
          blob: p.blob,
          main_commit: p.commit,
        }),
        signal: AbortSignal.timeout(5_000),
        redirect: "error",
      });
      // Only the status counts; the body is not read.
      await res.body?.cancel().catch(() => undefined);
      return res.status;
    } catch {
      return 0;
    }
  }
}
