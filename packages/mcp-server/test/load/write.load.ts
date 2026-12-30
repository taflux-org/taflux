import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { bodyHash } from "@taflux/knowledge-store";
import { freshTestDatabase, prepareTestTemplate, type TestDatabase } from "@taflux/retrieval/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadBundleMap, regenerateBundleIndexes, regenerateReferrerRegisters } from "../../src/bundle-registry.js";
import { BundleFileSystem } from "../../src/fs-adapter.js";
import { SystemGit } from "../../src/git-adapter.js";
import { noteText } from "../helpers.js";

/**
 * How long a write takes, on a small stock and on a large one
 * (the same writes, once beside a bundle of a few
 * notes, once beside a bundle of 10 000 notes; ADR 0042 asks that writing
 * still works with 10 000 files in one bundle).
 *
 * Run only with `TAFLUX_LOAD_WRITE_NOTES` set (the number of notes in the
 * large bundle, e.g. 10000); without it this file is skipped, so
 * `test:load` stays as it was.
 *
 * Two stocks, each in its own server process over HTTP, with its own
 * index service (`TAFLUX_INDEXER=inprocess`), as in server.load.ts:
 *  - small: the demo «Ingenieurbüro» plus the bundle `bestand/` with
 *    `TAFLUX_LOAD_WRITE_SMALL` notes (default 20);
 *  - large: the same demo plus `bestand/` with `TAFLUX_LOAD_WRITE_NOTES`
 *    notes.
 * Each note in `bestand/` has four sections of Lorem ipsum, all confirmed
 * by a person. The notes are written as files and committed once, not
 * through the write path: 10 000 single writes would take hours. Then
 * `index.md` and the referrer register of `bestand/` are generated and
 * committed, so the first measured write does not build them from nothing.
 *
 * The server runs in single-person mode (ADR 0016): confirming needs a
 * signed-in person. Her groups make her maintainer and confirmer of
 * `brandschutz/` (a bundle of the demo) and of `bestand/`.
 *
 * Measured, in both bundles of both stocks, the same sequence per round:
 * create a section, change its text, confirm it, link it to another note,
 * change the note's title, create a new note (it waits in the bundle's
 * inbox), file that note into the bundle.
 *
 * Three numbers per write, each from the end of the previous step:
 *  - answer: until the write call answers (the commit is made);
 *  - directory: from the answer until `find_sections` no longer reports
 *    `behind`, that is until the index service has read the new commit
 *    into the directory;
 *  - search: from the answer until `search_knowledge` finds the new word
 *    (only for the writes that put text: create, change, new note).
 * The next write starts only when both are done, so no write waits for the
 * index service's run of the write before it.
 *
 * Numbers are printed, not asserted: they depend on the machine. Asserted
 * is only that every call succeeded. The first round is shown apart: it
 * includes what a freshly started server does once.
 */

const LARGE = Number(process.env.TAFLUX_LOAD_WRITE_NOTES ?? 0);
const SMALL = Number(process.env.TAFLUX_LOAD_WRITE_SMALL ?? 20);
const ROUNDS = Number(process.env.TAFLUX_LOAD_WRITE_ROUNDS ?? 6);

/**
 * The server runs in ONE process: node with tsx as loader. The launcher
 * `node_modules/.bin/tsx` starts the server as a second process; stopping
 * the launcher left that one running (a server and its database
 * connections after every load test).
 */
const NODE_TSX = [process.execPath, "--import", "tsx"] as const;
/** The package folder, where `--import tsx` finds tsx. */
const PACKAGE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const SERVER_SRC = fileURLToPath(new URL("../../src/server.ts", import.meta.url));

const BULK = "bestand";
const BULK_ID = "bnd_10ad01";
const DEMO_BUNDLE = "brandschutz";
/** The bundle ids, for the far end of an edge (`taflux://bnd_…/sec-…`). */
const BUNDLE_IDS: Record<string, string> = {
  [DEMO_BUNDLE]: "bnd_1c0004",
  [BULK]: BULK_ID,
};
const PERSON = {
  id: "messung",
  name: "Mess Person",
  groups: "sicherheit,geschaeftsleitung",
};
/** Long enough for the first write on a large stock. */
const CALL_TIMEOUT_MS = 1_800_000;
/** How long to wait for the directory or the search to show a write. */
const SEEN_TIMEOUT_MS = 600_000;

const LOREM = (
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod " +
  "tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam " +
  "quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo " +
  "consequat duis aute irure in reprehenderit voluptate velit esse cillum " +
  "eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident " +
  "sunt culpa qui officia deserunt mollit anim id est laborum"
).split(" ");

function lorem(seed: number, words: number): string {
  const out: string[] = [];
  for (let i = 0; i < words; i++) {
    out.push(LOREM[(seed * 7 + i * 3 + (seed >> 3)) % LOREM.length]!);
  }
  const s = out.join(" ");
  return `${s.charAt(0).toUpperCase() + s.slice(1)}.`;
}

/** Eight hex digits: the demo's ids have six, so none can be the same. */
const bulkId = (n: number, k: number) => `sec-b1${(n * 4 + k).toString(16).padStart(6, "0")}`;

/** One note of `bestand/`: four sections, each confirmed by a person. */
function bulkNote(n: number, at: string): string {
  const bodies = [0, 1, 2, 3].map((k) => lorem(n * 4 + k, 60));
  const body = bodies.map((b, k) => `## Teil ${k + 1} {#${bulkId(n, k)}}\n\n${b}\n`).join("\n");
  return noteText({
    type: "guideline",
    title: `Bestand ${n}`,
    body,
    sections: bodies.map((b, k) => ({
      id: bulkId(n, k),
      classification_confirmed_at: at,
      verified: [{ by: `human:${PERSON.id}`, at, hash: bodyHash(b) }],
    })),
  });
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });

/** The demo tree, generated once per run (with its history). */
let demoTree: string | undefined;
async function demo(): Promise<string> {
  if (!demoTree) {
    const { generateDemo } = await import("../../src/demo/generate.js");
    const { KGI_SCENARIO } = await import("../../src/demo/fixture-ingenieurbuero.js");
    const dir = mkdtempSync(join(tmpdir(), "taflux-wload-demo-"));
    await generateDemo(join(dir, "repo"), KGI_SCENARIO);
    demoTree = join(dir, "repo");
  }
  return demoTree;
}

/** The demo plus `bestand/` with `notes` notes, committed, derived files too. */
async function buildStock(notes: number, label: string): Promise<string> {
  const root = join(mkdtempSync(join(tmpdir(), `taflux-wload-${label}-`)), "repo");
  cpSync(await demo(), root, { recursive: true });
  mkdirSync(join(root, BULK));
  writeFileSync(
    join(root, BULK, ".taflux.yaml"),
    `bundle_id: ${BULK_ID}\nreaders:\n  - everyone\nmaintainers:\n  - sicherheit\nconfirmers:\n  - sicherheit\n`,
    { flag: "wx" },
  );
  // Whole seconds: the header schema takes an instant like
  // 2026-09-12T10:00:00Z, without milliseconds; with them every write into
  // such a note is refused (header_schema).
  const at = new Date(Date.now() - 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  for (let n = 0; n < notes; n++) {
    writeFileSync(join(root, BULK, `notiz-${String(n).padStart(5, "0")}.md`), bulkNote(n, at));
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", `bestand: ${notes} notes`);

  // index.md and the referrer register of bestand/, from the commit.
  const fs = new BundleFileSystem(root);
  const bundles = await loadBundleMap(fs);
  const opts = { git: new SystemGit(root) };
  const derived = [
    ...(await regenerateBundleIndexes(fs, bundles, [BULK], opts)),
    ...(await regenerateReferrerRegisters(fs, bundles, [BULK], opts)),
  ];
  for (const w of derived) writeFileSync(join(root, w.path), w.text);
  git(root, "add", "-A");
  git(root, "commit", "-q", "--allow-empty", "-m", "bestand: derived files");
  return root;
}

interface Stock {
  root: string;
  url: URL;
  child: ChildProcess;
}

const databases: TestDatabase[] = [];

async function startServer(root: string, label: string): Promise<Stock> {
  await prepareTestTemplate();
  const db = await freshTestDatabase(`wload_${label}`);
  databases.push(db);
  const port = 9100 + Math.floor(Math.random() * 800);
  const child = spawn(NODE_TSX[0], [NODE_TSX[1], NODE_TSX[2], SERVER_SRC], {
    cwd: PACKAGE_DIR,
    env: {
      ...process.env,
      TAFLUX_TRANSPORT: "http",
      TAFLUX_HTTP_PORT: String(port),
      TAFLUX_ACTOR: "human",
      TAFLUX_EMBEDDER: "hashing",
      TAFLUX_BUNDLE_ROOT: root,
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
      TAFLUX_PG_URL: db.url,
      TAFLUX_INDEXER: "inprocess",
      TAFLUX_SINGLE_PERSON_ID: PERSON.id,
      TAFLUX_SINGLE_PERSON_NAME: PERSON.name,
      TAFLUX_SINGLE_PERSON_GROUPS: PERSON.groups,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr?.on("data", (d: Buffer) => {
    stderr = (stderr + d.toString()).slice(-4000);
  });
  const url = new URL(`http://127.0.0.1:${port}/mcp`);
  const started = Date.now();
  for (;;) {
    try {
      const c = await connect(url);
      await c.close();
      break;
    } catch {
      if (Date.now() - started > 120_000 || child.exitCode !== null) {
        child.kill("SIGKILL");
        throw new Error(`write-load server on :${port} did not come up\n${stderr}`);
      }
      await sleep(300);
    }
  }
  return { root, url, child };
}

async function connect(url: URL): Promise<Client> {
  const c = new Client({ name: "write-load", version: "0" });
  await c.connect(new StreamableHTTPClientTransport(url));
  return c;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Called {
  ok: boolean;
  ms: number;
  sc: Record<string, unknown>;
  error: string;
}

async function call(c: Client, name: string, args: Record<string, unknown>): Promise<Called> {
  const t0 = performance.now();
  try {
    const r = (await c.callTool({ name, arguments: args }, undefined, {
      timeout: CALL_TIMEOUT_MS,
    })) as { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
    const ms = performance.now() - t0;
    const sc = r.structuredContent ?? {};
    return {
      ok: r.isError !== true,
      ms,
      sc,
      error: r.isError ? `${name}: ${JSON.stringify(r.structuredContent ?? r.content).slice(0, 400)}` : "",
    };
  } catch (e) {
    return { ok: false, ms: performance.now() - t0, sc: {}, error: `${name}: ${String(e)}` };
  }
}

/** Until the directory holds the newest commit (no `behind`); ms. */
async function untilDirectory(c: Client): Promise<number> {
  const t0 = performance.now();
  for (;;) {
    const r = await call(c, "find_sections", { view: "all", limit: 1 });
    if (r.ok && r.sc.behind !== true) return performance.now() - t0;
    if (performance.now() - t0 > SEEN_TIMEOUT_MS) {
      throw new Error(`directory did not reach the newest commit: ${r.error}`);
    }
    await sleep(25);
  }
}

/** Until the search finds `word` in `section_id`; ms. */
async function untilSearch(c: Client, word: string, sectionId: string): Promise<number> {
  const t0 = performance.now();
  for (;;) {
    // 50, the most the tool gives: among 40 000 sections of nearly the same
    // Lorem ipsum, five other hits could rank as high as the one with the
    // word (not found in 10 minutes with 5).
    const r = await call(c, "search_knowledge", { query: word, limit: 50 });
    const hits = (r.sc.hits ?? []) as { section_id: string }[];
    if (r.ok && hits.some((h) => h.section_id === sectionId)) {
      return performance.now() - t0;
    }
    if (performance.now() - t0 > SEEN_TIMEOUT_MS) {
      throw new Error(`search did not find ${word} in ${sectionId}: ${r.error}`);
    }
    await sleep(25);
  }
}

/** Until the first pass is done: the directory answers and is not behind. */
async function untilFirstPass(c: Client, sections: number): Promise<number> {
  const t0 = performance.now();
  for (;;) {
    const r = await call(c, "find_sections", { view: "all", limit: 1 });
    if (r.ok && r.sc.behind !== true && Number(r.sc.total) >= sections) {
      return performance.now() - t0;
    }
    if (performance.now() - t0 > CALL_TIMEOUT_MS) {
      throw new Error(`the first pass did not finish: ${r.error}`);
    }
    await sleep(500);
  }
}

/** One measured write: bundle, kind, three numbers (search may be absent). */
interface Sample {
  stock: string;
  bundle: string;
  kind: string;
  round: number;
  answer: number;
  directory: number;
  search?: number;
}

const samples: Sample[] = [];
const errors: string[] = [];
const report: string[] = [];

/** The notes of a bundle that a round may use, with their sections. */
async function notesOf(c: Client, bundle: string): Promise<{ file: string; ids: string[] }[]> {
  const listed = await call(c, "list_notes", {});
  const files = ((listed.sc.notes ?? []) as { file: string }[])
    .map((n) => n.file)
    .filter(
      (f) =>
        f.startsWith(`${bundle}/`) && !f.includes("/inbox/") && !f.endsWith("/index.md") && !f.includes("/messung-"),
    )
    .sort();
  const out: { file: string; ids: string[] }[] = [];
  // At most as many as the rounds need (one more for the link target).
  for (const file of files.slice(0, ROUNDS + 1)) {
    const r = await call(c, "read_note", { file });
    const ids = ((r.sc.sections ?? []) as { id: string }[]).map((s) => s.id);
    if (ids.length > 0) out.push({ file, ids });
  }
  return out;
}

/** The sequence of writes, one round, in one bundle. */
async function round(
  c: Client,
  stock: string,
  bundle: string,
  notes: { file: string; ids: string[] }[],
  r: number,
  stamp: string,
): Promise<void> {
  const note = notes[r % notes.length]!;
  const other = notes[(r + 1) % notes.length]!;
  const word = (what: string) => `messwort${what}${stamp}r${r}`;

  const step = async (
    kind: string,
    tool: string,
    args: Record<string, unknown>,
    search?: (sc: Record<string, unknown>) => { word: string; id: string },
  ): Promise<Record<string, unknown> | undefined> => {
    const res = await call(c, tool, args);
    if (!res.ok) {
      errors.push(`${stock} ${bundle} round ${r} ${kind}: ${res.error}`);
      return undefined;
    }
    const directory = await untilDirectory(c);
    const s = search?.(res.sc);
    const found = s ? await untilSearch(c, s.word, s.id) : undefined;
    samples.push({
      stock,
      bundle,
      kind,
      round: r,
      answer: res.ms,
      directory,
      ...(found !== undefined ? { search: found } : {}),
    });
    return res.sc;
  };

  const created = await step(
    "1 create_section",
    "create_section",
    {
      file: note.file,
      title: `Messung ${r}`,
      body: `${lorem(r, 30)} ${word("neu")}.`,
      type: "guideline",
      after_section_id: note.ids[note.ids.length - 1],
    },
    (sc) => ({ word: word("neu"), id: String(sc.section_id) }),
  );
  if (!created) return;
  const sectionId = String(created.section_id);

  await step(
    "2 write_section",
    "write_section",
    {
      file: note.file,
      section_id: sectionId,
      body: `${lorem(r + 1, 30)} ${word("text")}.`,
    },
    () => ({ word: word("text"), id: sectionId }),
  );

  // As the editor: what the person saw comes from opening the note. Not a
  // step of its own, so the times stay comparable.
  const opened = (await call(c, "read_note", { file: note.file })).sc.sections as { id: string; seen_hash?: string }[];
  await step("3 confirm_section", "confirm_section", {
    file: note.file,
    section_id: sectionId,
    seen_hash: opened.find((s) => s.id === sectionId)?.seen_hash,
  });

  // A bare section id would mean a section of the same note
  // (`parseRef`); the bundle id names the other note's section.
  await step("4 set_relation", "set_relation", {
    file: note.file,
    section_id: sectionId,
    rel: "betrifft",
    target: `taflux://${BUNDLE_IDS[bundle]}/${other.ids[0]!}`,
  });

  await step("5 set_note_title", "set_note_title", {
    file: note.file,
    title: `Messtitel ${stamp} ${r}`,
  });

  const fresh = await step(
    "6 create_section, new note",
    "create_section",
    {
      file: `${bundle}/messung-${stamp}-${r}.md`,
      note_title: `Messnotiz ${r}`,
      title: `Neue Notiz ${r}`,
      body: `${lorem(r + 2, 30)} ${word("notiz")}.`,
      type: "guideline",
      target_bundle: bundle,
    },
    (sc) => ({ word: word("notiz"), id: String(sc.section_id) }),
  );
  if (!fresh) return;

  await step("7 file_note", "file_note", {
    from: String(fresh.file),
    to: bundle,
  });
}

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor((p / 100) * (xs.length - 1))] ?? 0;
const fmt = (x: number | undefined) => (x === undefined ? "     –" : x.toFixed(0).padStart(6));

function table(): string {
  const lines: string[] = [];
  lines.push(
    "stock  bundle       write                        | first round: answer directory search | later rounds (p50 / max): answer directory search",
  );
  const keys = [...new Set(samples.map((s) => `${s.stock}|${s.bundle}|${s.kind}`))];
  for (const key of keys) {
    const [stock, bundle, kind] = key.split("|") as [string, string, string];
    const all = samples.filter((s) => `${s.stock}|${s.bundle}|${s.kind}` === key);
    const first = all.find((s) => s.round === 0);
    const later = all.filter((s) => s.round > 0);
    const col = (f: (s: Sample) => number | undefined) => {
      const xs = later.map(f).filter((x): x is number => x !== undefined);
      return xs.length === 0 ? "     – /      –" : `${fmt(pct(xs, 50))} / ${fmt(Math.max(...xs))}`;
    };
    lines.push(
      `${stock.padEnd(6)} ${bundle.padEnd(12)} ${kind.padEnd(28)} | ` +
        `${fmt(first?.answer)} ${fmt(first?.directory)} ${fmt(first?.search)} ms | ` +
        `${col((s) => s.answer)}  ${col((s) => s.directory)}  ${col((s) => s.search)} ms`,
    );
  }
  return lines.join("\n");
}

afterAll(async () => {
  for (const db of databases.splice(0)) await db.drop().catch(() => undefined);
  if (samples.length > 0 || report.length > 0) {
    console.log(
      `\nWrite load test, ${cpus().length} cores, node ${process.version}, ` +
        `small ${SMALL} / large ${LARGE} notes in ${BULK}/, ${ROUNDS} rounds\n` +
        report.join("\n") +
        "\n\n" +
        table() +
        (errors.length > 0 ? `\n\nerrors:\n${errors.join("\n")}` : "") +
        "\n",
    );
  }
});

const sizes = [
  ["small", SMALL],
  ["large", LARGE],
] as const;

describe.skipIf(!(LARGE > 0))("write load", () => {
  for (const [label, notes] of sizes) {
    describe(`${label} stock (${notes} notes in ${BULK}/)`, () => {
      let stock: Stock | undefined;
      let client: Client | undefined;

      beforeAll(async () => {
        const t0 = performance.now();
        const root = await buildStock(notes, label);
        report.push(`${label}: stock built in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
        stock = await startServer(root, label);
        client = await connect(stock.url);
        const pass = await untilFirstPass(client, notes * 4);
        report.push(`${label}: first pass of the index service ${(pass / 1000).toFixed(1)} s`);
      }, CALL_TIMEOUT_MS + 600_000);

      afterAll(async () => {
        await client?.close().catch(() => undefined);
        stock?.child.kill("SIGKILL");
        if (stock) rmSync(join(stock.root, ".."), { recursive: true, force: true });
      });

      it(
        "the same writes in the demo bundle and in the large bundle",
        async () => {
          const c = client!;
          const stamp = Date.now().toString(36);
          for (const bundle of [DEMO_BUNDLE, BULK]) {
            const notesHere = await notesOf(c, bundle);
            expect(notesHere.length, `notes in ${bundle}`).toBeGreaterThan(1);
            for (let r = 0; r < ROUNDS; r++) {
              await round(c, label, bundle, notesHere, r, stamp);
            }
          }
          expect(errors).toEqual([]);
        },
        4 * CALL_TIMEOUT_MS,
      );
    });
  }
});
