import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { execSync, spawnSync } from "node:child_process";

import { testIndexHarness } from "../src/indexer/test-harness.js";
import { fileURLToPath } from "node:url";

import { buildServer } from "../src/server.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import {
  WriteLock,
  WriteBusyError,
  WRITE_LOCK_PATH,
  writeLockFor,
} from "../src/write-lock.js";
import { main as expireMain } from "../src/bin/expire-quarantine.js";

import { KGI_ALL } from "./helpers.js";
/**
 * Concurrent writes.
 *
 * Unordered, parallel `write_section` calls fail in git, leave files
 * changed but uncommitted, answer "ok" for text that is then missing from
 * the note, and can leave a note with 0 bytes on disk while git holds it
 * intact. So every writing tool runs as the only writer of the repository — a queue in the
 * process plus a lock file for the other processes — and files are replaced
 * atomically.
 *
 * Each test claims both halves together: every write answered "ok" AND its
 * text is in the file AND in git, with the working tree clean. A fix that
 * only made the errors go away (e.g. by swallowing them) fails here.
 *
 * Against a copy of the demo tree «Ingenieurbüro» (built once per run,
 * kgi-tree.global-setup.ts), as the human channel without sign-in (so only the
 * bundles readable by everyone), with the hashing embedder (no network).
 * beforeEach gives the smoke-extraction note two more sections, so it has
 * four.
 */

const EXAMPLE = inject("kgiTree");
/**
 * The server runs in ONE process: node with tsx as loader. The launcher
 * `node_modules/.bin/tsx` starts the server as a second process; stopping
 * the launcher left that one running (a server and its database
 * connections after every load test).
 */
const NODE_TSX = [process.execPath, "--import", "tsx"] as const;
/** The package folder, where `--import tsx` finds tsx. */
const PACKAGE_DIR = fileURLToPath(new URL("../", import.meta.url));
const SERVER_SRC = fileURLToPath(new URL("../src/server.ts", import.meta.url));
const REISEN = "brandschutz/entrauchung.md";
const AUTHOR = { name: "t", email: "t@t" };

let root: string;
const git = (args: string) =>
  execSync(`git ${args}`, { cwd: root, encoding: "utf8" });
const commits = () => Number(git("rev-list --count HEAD").trim());
const read = (file: string) => readFileSync(join(root, file), "utf8");
/** Changes outside the operations log; empty means everything is committed. */
const dirty = () =>
  git("status --porcelain")
    .split("\n")
    .filter((l) => l && !l.includes(".taflux") && !l.endsWith(".gitignore"));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "taflux-concurrent-"));
  cpSync(EXAMPLE, root, { recursive: true });
  // The operations log adds `.taflux/` to .gitignore on first use; commit
  // that up front so it does not read as a dirty tree below.
  const ignore = existsSync(join(root, ".gitignore")) ? read(".gitignore") : "";
  if (!/^\.taflux\/?$/m.test(ignore)) {
    writeFileSync(join(root, ".gitignore"), `${ignore}\n.taflux/\n`);
  }
  execSync(
    "git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init",
    { cwd: root },
  );
});

/** Two more sections in REISEN, so it has four (the demo note has two). */
async function fourSections(): Promise<void> {
  const h = await human();
  for (const title of ["Zuluft", "Abluft"]) {
    const r = await h.call("create_section", {
      file: REISEN,
      title,
      body: `${title}: Angaben folgen.`,
      type: "guideline",
    });
    expect(r.isError).toBeFalsy();
  }
  await h.close();
}
afterEach(() => {
  rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
});

type Res = {
  isError?: boolean;
  content?: { text: string }[];
  structuredContent?: Record<string, unknown>;
};
type Endpoint = {
  call: (name: string, args: Record<string, unknown>) => Promise<Res>;
  close: () => Promise<void>;
};

async function human(): Promise<Endpoint> {
  // The demo tree has roles; since ADR 0051 they apply (a person in every group).
  const asker = KGI_ALL;
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: root,
    author: AUTHOR,
    actor: "human",
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  return {
    call: async (name, args) =>
      (await c.callTool({ name, arguments: args })) as Res,
    close: async () => {
      await c.close();
      await server.close();
    },
  };
}

/**
 * A server in its own process, as the editor and agent endpoints run.
 *
 * It brings its own index service (`TAFLUX_INDEXER=
 * inprocess`) on the same database as the index service of this test
 * process: two writers of one database, as the editor and the local agent
 * without Compose. The lock in the database (Indexer, advisory lock) lets
 * only one pass run at a time.
 */
async function humanInChildProcess(): Promise<Endpoint> {
  const harness = testIndexHarness()!;
  // The database exists once this process's service has made its first pass.
  await harness.serviceFor(root)!.ready();
  // Since ADR 0051 stdio needs a person: the same one as in-process.
  const person = KGI_ALL;
  const transport = new StdioClientTransport({
    command: NODE_TSX[0],
    args: [NODE_TSX[1], NODE_TSX[2], SERVER_SRC],
    cwd: PACKAGE_DIR,
    env: {
      ...(process.env as Record<string, string>),
      TAFLUX_BUNDLE_ROOT: root,
      TAFLUX_GIT_AUTHOR_NAME: AUTHOR.name,
      TAFLUX_GIT_AUTHOR_EMAIL: AUTHOR.email,
      TAFLUX_ACTOR: "human",
      TAFLUX_SINGLE_PERSON_ID: person.id,
      TAFLUX_SINGLE_PERSON_NAME: person.name,
      TAFLUX_SINGLE_PERSON_GROUPS: person.groups.join(","),
      TAFLUX_EMBEDDER: "hashing",
      TAFLUX_PG_URL: harness.databaseUrlFor(root, "local"),
      TAFLUX_INDEXER: "inprocess",
    },
    stderr: "pipe",
  });
  const c = new Client({ name: "child", version: "0" });
  await c.connect(transport);
  return {
    call: async (name, args) =>
      (await c.callTool({ name, arguments: args })) as Res,
    close: () => c.close(),
  };
}

async function sectionIds(h: Endpoint, file: string): Promise<string[]> {
  const note = await h.call("read_note", { file });
  return (note.structuredContent!["sections"] as { id: string }[]).map(
    (s) => s.id,
  );
}

async function bodyOf(h: Endpoint, file: string, id: string): Promise<string> {
  const note = await h.call("read_note", { file });
  return (
    note.structuredContent!["sections"] as { id: string; body: string }[]
  ).find((s) => s.id === id)!.body;
}

const write = (h: Endpoint, file: string, section_id: string, body: string) =>
  h.call("write_section", { file, section_id, body });

describe("concurrent writes through the tools", () => {
  it("several sections of one note at once: all ok, all in the file and in git, one commit each", async () => {
    await fourSections();
    const h = await human();
    const ids = await sectionIds(h, REISEN);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    const before = commits();
    const texts = ids.map((_, i) => `Gleichzeitig geschrieben, Absatz ${i}.`);

    const res = await Promise.all(
      ids.map((id, i) => write(h, REISEN, id, texts[i]!)),
    );

    expect(res.map((r) => r.isError ?? false)).toEqual(ids.map(() => false));
    const onDisk = read(REISEN);
    const inGit = git(`show HEAD:${REISEN}`);
    for (const t of texts) {
      expect(onDisk).toContain(t);
      expect(inGit).toContain(t);
    }
    expect(commits() - before).toBe(ids.length);
    expect(dirty()).toEqual([]);
    await h.close();
  });

  it("one section in each of several notes at once: all ok, all in git, nothing left uncommitted", async () => {
    const h = await human();
    const files = [
      "brandschutz/entrauchung.md",
      "brandschutz/fluchtwege.md",
      "brandschutz/brandabschnitte.md",
      "grundlagen/leitbild.md",
      "grundlagen/projektablauf.md",
      "normen/tragwerk.md",
      "it/ablage.md",
      "vorlagen/plankopf.md",
    ];
    const targets = await Promise.all(
      files.map(async (file, i) => ({
        file,
        id: (await sectionIds(h, file))[0]!,
        text: `Parallel in Datei ${i}.`,
      })),
    );
    const before = commits();

    const res = await Promise.all(
      targets.map((t) => write(h, t.file, t.id, t.text)),
    );

    expect(res.filter((r) => r.isError)).toEqual([]);
    for (const t of targets) {
      expect(read(t.file)).toContain(t.text);
      expect(git(`show HEAD:${t.file}`)).toContain(t.text);
    }
    expect(commits() - before).toBe(files.length);
    expect(dirty()).toEqual([]);
    await h.close();
  });

  it("the same section from several callers at once: each write lands in turn, the last one stands, the note is never empty", async () => {
    const h = await human();
    const id = (await sectionIds(h, REISEN))[1]!;
    const before = commits();
    const texts = Array.from(
      { length: 6 },
      (_, i) => `Version ${i} der Regel.`,
    );

    const res = await Promise.all(texts.map((t) => write(h, REISEN, id, t)));

    expect(res.filter((r) => r.isError)).toEqual([]);
    expect(commits() - before).toBe(texts.length);
    // Which caller came last is up to the scheduler; what stands must be
    // one of them, and disk and git must agree on it.
    const body = await bodyOf(h, REISEN, id);
    expect(texts).toContain(body.trim());
    expect(read(REISEN)).toBe(git(`show HEAD:${REISEN}`));
    // Every other section survived the six rewrites.
    expect(read(REISEN)).toContain(
      "Für Tiefgaragen ab 600 m² planen wir maschinell",
    );
    expect(dirty()).toEqual([]);
    await h.close();
  });

  it("two server instances on one repository write at once: all ok, all in git", async () => {
    // As with the agent and the editor endpoint, which each build their
    // own server for the same root.
    const a = await human();
    const b = await human();
    const ids = await sectionIds(a, REISEN);
    const before = commits();

    const res = await Promise.all(
      ids.map((id, i) =>
        write(
          i % 2 === 0 ? a : b,
          REISEN,
          id,
          `Instanz ${i % 2}, Absatz ${i}.`,
        ),
      ),
    );

    expect(res.filter((r) => r.isError)).toEqual([]);
    const inGit = git(`show HEAD:${REISEN}`);
    ids.forEach((_, i) =>
      expect(inGit).toContain(`Instanz ${i % 2}, Absatz ${i}.`),
    );
    expect(commits() - before).toBe(ids.length);
    expect(dirty()).toEqual([]);
    await a.close();
    await b.close();
  });

  it("a server in another process and one in this process write at once: all ok, all in git", async () => {
    // Only the lock file orders these two: they share no memory.
    const here = await human();
    // Opens this process's index (and its database) before the child needs it.
    await here.call("search_knowledge", { query: "Entrauchung" });
    const there = await humanInChildProcess();
    try {
      const files = [
        "brandschutz/entrauchung.md",
        "grundlagen/leitbild.md",
        "normen/tragwerk.md",
        "it/ablage.md",
      ];
      const targets = await Promise.all(
        files.map(async (file) => ({
          file,
          ids: await sectionIds(here, file),
        })),
      );
      const before = commits();
      const jobs = targets.flatMap((t, i) =>
        t.ids.slice(0, 2).map((id, j) => ({
          ep: (i + j) % 2 === 0 ? here : there,
          file: t.file,
          id,
          text: `Prozess ${(i + j) % 2}, ${t.file} ${j}.`,
        })),
      );

      const res = await Promise.all(
        jobs.map((j) => write(j.ep, j.file, j.id, j.text)),
      );

      expect(res.filter((r) => r.isError)).toEqual([]);
      for (const j of jobs) {
        expect(read(j.file)).toContain(j.text);
        expect(git(`show HEAD:${j.file}`)).toContain(j.text);
      }
      expect(commits() - before).toBe(jobs.length);
      expect(dirty()).toEqual([]);
      expect(existsSync(join(root, WRITE_LOCK_PATH))).toBe(false);
    } finally {
      await there.close();
      await here.close();
    }
  }, 30_000);
});

/** A lock file as another process would have left it. */
function placeLock(holder: { pid: number; host: string }, ageMs = 0): string {
  const path = join(root, WRITE_LOCK_PATH);
  mkdirSync(join(root, ".taflux"), { recursive: true });
  const raw = JSON.stringify({
    ...holder,
    token: "foreign",
    at: new Date(Date.now() - ageMs).toISOString(),
  });
  writeFileSync(path, raw);
  if (ageMs > 0) {
    const t = new Date(Date.now() - ageMs);
    utimesSync(path, t, t);
  }
  return raw;
}

/** The pid of a process that has already exited. */
function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", "process.pid"]);
  return child.pid!;
}

describe("the lock file", () => {
  it("a lock left by a dead process on this host is taken over at once", async () => {
    placeLock({ pid: deadPid(), host: hostname() });
    const lock = new WriteLock(root, { timeoutMs: 5_000, staleMs: 60_000 });
    const started = Date.now();
    let ran = false;
    await lock.run(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
    // Not by waiting out the age limit: the pid told.
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(existsSync(join(root, WRITE_LOCK_PATH))).toBe(false);
  });

  it("a lock nobody refreshed for longer than the limit is taken over, even from another host", async () => {
    placeLock({ pid: 1, host: "some-other-host" }, 10_000);
    const lock = new WriteLock(root, { timeoutMs: 2_000, staleMs: 5_000 });
    let ran = false;
    await lock.run(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });

  it("a fresh lock of another process blocks until the limit, then refuses with write_busy and leaves that lock alone", async () => {
    const raw = placeLock({ pid: 1, host: "some-other-host" });
    const lock = new WriteLock(root, { timeoutMs: 300, staleMs: 60_000 });
    let ran = false;
    const started = Date.now();
    const err = await lock
      .run(async () => {
        ran = true;
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WriteBusyError);
    expect((err as WriteBusyError).detail?.reason).toBe("write_busy");
    expect(Date.now() - started).toBeGreaterThanOrEqual(290);
    expect(ran).toBe(false);
    expect(read(WRITE_LOCK_PATH)).toBe(raw);
  });

  it("a holder keeps its lock fresh while it works, so a waiting process does not take it over", async () => {
    const a = new WriteLock(root, { staleMs: 300, heartbeatMs: 50 });
    const b = new WriteLock(root, { staleMs: 300, timeoutMs: 5_000 });
    const order: string[] = [];
    const first = a.run(async () => {
      order.push("a start");
      await new Promise((r) => setTimeout(r, 900));
      order.push("a end");
    });
    await new Promise((r) => setTimeout(r, 50));
    const second = b.run(async () => {
      order.push("b");
    });
    await Promise.all([first, second]);
    expect(order).toEqual(["a start", "a end", "b"]);
  });

  it("a write tool refuses with write_busy while another process holds the lock, writes nothing — and reads still answer", async () => {
    // Seed this root's lock with a short wait before the server picks it up.
    writeLockFor(root, { timeoutMs: 300 });
    const h = await human();
    const id = (await sectionIds(h, REISEN))[0]!;
    const before = commits();
    const text = read(REISEN);
    placeLock({ pid: 1, host: "some-other-host" });

    const res = await write(h, REISEN, id, "Darf nicht ankommen.");
    expect(res.isError).toBe(true);
    expect(
      (res.structuredContent!["error"] as { reason?: string }).reason,
    ).toBe("write_busy");
    expect(read(REISEN)).toBe(text);
    expect(commits()).toBe(before);
    // Readers take no lock.
    const note = await h.call("read_note", { file: REISEN });
    expect(note.isError).toBeFalsy();

    // Once the other process is done, the same write goes through.
    rmSync(join(root, WRITE_LOCK_PATH));
    const again = await write(h, REISEN, id, "Kommt jetzt an.");
    expect(again.isError).toBeFalsy();
    expect(git(`show HEAD:${REISEN}`)).toContain("Kommt jetzt an.");
    await h.close();
  });

  it("the expiry run waits for the lock like a tool, and runs once it is free", async () => {
    writeLockFor(root, { timeoutMs: 300 });
    placeLock({ pid: 1, host: "some-other-host" });
    const before = commits();
    const errors: string[] = [];
    const origErr = process.stderr.write.bind(process.stderr);
    const origOut = process.stdout.write.bind(process.stdout);
    process.stderr.write = ((s: string) => {
      errors.push(String(s));
      return true;
    }) as typeof process.stderr.write;
    process.stdout.write = (() => true) as typeof process.stdout.write;
    try {
      expect(await expireMain(["--root", root, "--commit"])).toBe(1);
      expect(errors.join("")).toContain("another write to this repository");
      expect(commits()).toBe(before);

      rmSync(join(root, WRITE_LOCK_PATH));
      process.env["TAFLUX_GIT_AUTHOR_NAME"] = AUTHOR.name;
      process.env["TAFLUX_GIT_AUTHOR_EMAIL"] = AUTHOR.email;
      expect(await expireMain(["--root", root, "--commit"])).toBe(0);
      expect(dirty()).toEqual([]);
    } finally {
      process.stderr.write = origErr;
      process.stdout.write = origOut;
      delete process.env["TAFLUX_GIT_AUTHOR_NAME"];
      delete process.env["TAFLUX_GIT_AUTHOR_EMAIL"];
    }
  });
});

describe("another program using git in the same repository", () => {
  // An IDE refreshing its status or a person committing in a terminal holds
  // git's own `index.lock` for a moment. taflux's write lock does not cover
  // them; the git step retries briefly instead (git-adapter.ts).
  it("a write that meets git's index.lock waits it out and lands", async () => {
    const h = await human();
    const id = (await sectionIds(h, REISEN))[0]!;
    const before = commits();
    const gitLock = join(root, ".git", "index.lock");
    writeFileSync(gitLock, "");
    setTimeout(() => rmSync(gitLock, { force: true }), 300);

    const res = await write(h, REISEN, id, "Trotz fremdem git angekommen.");

    expect(res.isError).toBeFalsy();
    expect(git(`show HEAD:${REISEN}`)).toContain(
      "Trotz fremdem git angekommen.",
    );
    expect(commits() - before).toBe(1);
    expect(dirty()).toEqual([]);
    await h.close();
  });

  it("a git lock that stays is not removed: the write fails, is rolled back, and git's lock file is still there", async () => {
    const h = await human();
    const id = (await sectionIds(h, REISEN))[0]!;
    const before = commits();
    const text = read(REISEN);
    const gitLock = join(root, ".git", "index.lock");
    writeFileSync(gitLock, "");
    try {
      const res = await write(h, REISEN, id, "Darf nicht stehen bleiben.");
      expect(res.isError).toBe(true);
      // Rolled back: the note on disk is what it was, nothing committed.
      expect(read(REISEN)).toBe(text);
      expect(commits()).toBe(before);
      // A lock left by a crashed git looks like a live one; removing it
      // could corrupt a running git. It stays for the person to clear.
      expect(existsSync(gitLock)).toBe(true);
    } finally {
      rmSync(gitLock, { force: true });
      await h.close();
    }
  });
});

describe("atomic replacement of a file", () => {
  it("a reader during a write sees the whole old or the whole new text, never an empty or partial one", async () => {
    // Before, writeFile emptied the file and then filled it; a write's
    // rollback snapshot taken in that moment later restored an empty note.
    const fs = new BundleFileSystem(root);
    const file = "grundlagen/gross.md";
    const a = `# A\n\n${"a".repeat(4_000_000)}\n`;
    const b = `# B\n\n${"b".repeat(4_000_000)}\n`;
    await fs.writeFile(file, a);

    let writing = true;
    const seen = new Set<string>();
    const reader = (async () => {
      while (writing) {
        const t = await fs.readFile(file);
        seen.add(t === a ? "a" : t === b ? "b" : `other:${t?.length}`);
      }
    })();
    for (let i = 0; i < 12; i++) await fs.writeFile(file, i % 2 ? a : b);
    writing = false;
    await reader;

    expect([...seen].filter((s) => s.startsWith("other"))).toEqual([]);
    // The reader did run alongside the writes.
    expect(seen.size).toBeGreaterThan(0);
    // No temporary file is left next to the note.
    expect(
      (await fs.listFiles("grundlagen")).filter((p) => p.endsWith(".tmp")),
    ).toEqual([]);
  });
});
