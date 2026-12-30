import { type ChildProcess, execSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { freshTestDatabase, prepareTestTemplate, type TestDatabase } from "@taflux/retrieval/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Load test against a server in its own process over HTTP, as the agent and
 * editor endpoints run.
 *
 * Run with `pnpm --filter @taflux/mcp-server test:load`; `pnpm test` does
 * not include it. Two stocks:
 *  - small: the demo «Ingenieurbüro» (`taflux demo init`, about 50 notes) and
 *    one note of 8 sections, written to by 8 callers at once;
 *  - large: the demo plus 300 generated notes of 5 sections each
 *    (about 1 500 sections), each with a taflux header and section ids.
 *
 * The read numbers are printed, not asserted: they depend on the machine.
 * What carries meaning is the ratio — small against large, 1 against 8
 * against 32 callers at once — measured before and after a change.
 *
 * The writes ARE asserted, with both halves together: every concurrent
 * write answered "ok" AND its text is in the file AND in the last commit,
 * with nothing left uncommitted.
 */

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
const FILE = "brandschutz/fluchtwege.md";
/**
 * A note with several sections, for writes at once into the same note. The
 * demo has none with more than two, and with one section nothing is at once.
 */
const SHARED_FILE = "brandschutz/lasttest.md";
const SHARED_SECTIONS = 8;

/** The demo tree, generated once per run. */
let demoTree: string | undefined;
async function demo(): Promise<string> {
  if (!demoTree) {
    const { generateDemo } = await import("../../src/demo/generate.js");
    const { KGI_SCENARIO } = await import("../../src/demo/fixture-ingenieurbuero.js");
    const dir = await mkdtemp(join(tmpdir(), "taflux-load-demo-"));
    await generateDemo(join(dir, "repo"), KGI_SCENARIO);
    demoTree = join(dir, "repo");
  }
  return demoTree;
}

/** One line per measurement, collected and printed at the end. */
const report: string[] = [];

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor((p / 100) * (xs.length - 1))] ?? 0;

const WORDS =
  "Regel Ausnahme Beleg Fluchtweg Tiefgarage Brandabschnitt Frist Antrag " +
  "Freigabe Kosten Plan Statik Norm Kunde Projekt Vertrag Ansatz Grenze " +
  "Stunde Tag";

/**
 * A note with a taflux header and an id per section: without them the
 * sections were text written outside taflux, in no index and no list.
 */
function noteText(title: string, ids: readonly string[], para: (k: number) => string): string {
  const states = ids
    .map(
      (id) =>
        `    - { id: ${id}, type: guideline, validity: current, tier: recommended, classification: internal, curation: human_only }`,
    )
    .join("\n");
  return (
    `---\ntitle: ${title}\ntype: guideline\nx-taflux-state:\n  sections:\n${states}\n---\n\n` +
    `# ${title} {#${ids[0]}}\n\n${para(0)}\n\n` +
    ids
      .slice(1)
      .map((id, k) => `## Teil ${k + 1} {#${id}}\n\n${para(k + 1)}\n`)
      .join("\n")
  );
}

function makeShared(root: string): void {
  const ids = Array.from({ length: SHARED_SECTIONS }, (_, k) => `sec-${(0x100000 + k).toString(16)}`);
  writeFileSync(
    join(root, SHARED_FILE),
    noteText("Lasttest", ids, (k) => `Anfangstext ${k}.`),
  );
}

function makeLarge(root: string): void {
  const words = WORDS.split(" ");
  const dir = join(root, "grundlagen", "gen");
  mkdirSync(dir, { recursive: true });
  for (let n = 0; n < 300; n++) {
    const para = (k: number) =>
      `${Array.from({ length: 60 }, (_, i) => words[(n * 7 + k * 13 + i * 3) % words.length]).join(" ")}.`;
    const ids = [0, 1, 2, 3, 4].map((k) => `sec-${(0x200000 + n * 5 + k).toString(16)}`);
    writeFileSync(join(dir, `notiz-${String(n).padStart(3, "0")}.md`), noteText(`Notiz ${n}`, ids, para));
  }
}

const databases: TestDatabase[] = [];
afterAll(async () => {
  for (const db of databases.splice(0)) await db.drop().catch(() => undefined);
});

interface Stock {
  root: string;
  url: URL;
  child: ChildProcess;
}

async function startStock(size: "small" | "large"): Promise<Stock> {
  const root = mkdtempSync(join(tmpdir(), `taflux-load-${size}-`));
  cpSync(await demo(), root, {
    recursive: true,
    filter: (src) => !src.includes(`${join("repo", ".git")}`),
  });
  makeShared(root);
  if (size === "large") makeLarge(root);
  execSync("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init", { cwd: root });
  const port = 9100 + Math.floor(Math.random() * 800);
  // The server needs PostgreSQL and an index service: the
  // one in its own process, as the local agent without Compose. Every write
  // then waits for the pass of the index service before it answers, so the
  // write numbers include it.
  await prepareTestTemplate();
  const db = await freshTestDatabase(`load_${size}`);
  databases.push(db);
  const child = spawn(NODE_TSX[0], [NODE_TSX[1], NODE_TSX[2], SERVER_SRC], {
    cwd: PACKAGE_DIR,
    env: {
      ...process.env,
      TAFLUX_TRANSPORT: "http",
      TAFLUX_HTTP_PORT: String(port),
      TAFLUX_ACTOR: "human",
      // Since ADR 0051 no endpoint starts without a known person.
      TAFLUX_SINGLE_PERSON_ID: "messung",
      TAFLUX_SINGLE_PERSON_NAME: "Messung",
      // The maintainers of every bundle the test writes into: a write needs
      // that role (ADR 0014).
      TAFLUX_SINGLE_PERSON_GROUPS: "everyone,geschaeftsleitung,administration,sicherheit",
      TAFLUX_EMBEDDER: "hashing",
      TAFLUX_BUNDLE_ROOT: root,
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
      TAFLUX_PG_URL: db.url,
      TAFLUX_INDEXER: "inprocess",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const url = new URL(`http://127.0.0.1:${port}/mcp`);
  const started = Date.now();
  for (;;) {
    try {
      const c = await connect(url);
      await c.close();
      break;
    } catch {
      if (Date.now() - started > 60_000) {
        child.kill("SIGKILL");
        throw new Error(`load server on :${port} did not come up`);
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return { root, url, child };
}

async function connect(url: URL): Promise<Client> {
  const c = new Client({ name: "load", version: "0" });
  await c.connect(new StreamableHTTPClientTransport(url));
  return c;
}

/** `total` calls, `conc` clients at once; returns the error count. */
async function load(
  stock: Stock,
  label: string,
  make: (i: number) => [string, Record<string, unknown>],
  total: number,
  conc: number,
): Promise<number> {
  const cs = await Promise.all(Array.from({ length: conc }, () => connect(stock.url)));
  const lat: number[] = [];
  let next = 0;
  let errors = 0;
  const t0 = performance.now();
  await Promise.all(
    cs.map(async (c) => {
      while (next < total) {
        const [tool, args] = make(next++);
        const s = performance.now();
        try {
          if ((await c.callTool({ name: tool, arguments: args })).isError) {
            errors++;
          }
        } catch {
          errors++;
        }
        lat.push(performance.now() - s);
      }
    }),
  );
  const secs = (performance.now() - t0) / 1000;
  await Promise.all(cs.map((c) => c.close()));
  report.push(
    `${label.padEnd(36)} x${String(conc).padEnd(3)} ` +
      `${(total / secs).toFixed(1).padStart(6)}/s  ` +
      `p50 ${pct(lat, 50).toFixed(0).padStart(6)} ms  ` +
      `p95 ${pct(lat, 95).toFixed(0).padStart(6)} ms  errors ${errors}`,
  );
  return errors;
}

/**
 * All targets written at once, each from its own client. Asserts that each
 * answered ok, is in the file, is in HEAD, and that the tree is clean.
 */
async function race(
  stock: Stock,
  label: string,
  targets: { file: string; section_id: string; body: string }[],
): Promise<void> {
  const git = (a: string) => execSync(`git ${a}`, { cwd: stock.root, encoding: "utf8" });
  const before = Number(git("rev-list --count HEAD"));
  const cs = await Promise.all(targets.map(() => connect(stock.url)));
  const t0 = performance.now();
  const res = await Promise.all(
    targets.map((t, i) =>
      cs[i]!.callTool({ name: "write_section", arguments: t }).then(
        (r) => (r.isError ? JSON.stringify(r.content).slice(0, 200) : ("ok" as string)),
        (e: unknown) => String(e),
      ),
    ),
  );
  const ms = performance.now() - t0;
  await Promise.all(cs.map((c) => c.close()));

  const r = await connect(stock.url);
  const inFile: string[] = [];
  for (const t of targets) {
    const note = (await r.callTool({
      name: "read_note",
      arguments: { file: t.file },
    })) as {
      structuredContent?: { sections: { id: string; body: string }[] };
    };
    const body = note.structuredContent?.sections.find((s) => s.id === t.section_id)?.body;
    if (body?.includes(t.body)) inFile.push(t.body);
  }
  await r.close();
  const inGit = targets.filter((t) => git(`show HEAD:${t.file}`).includes(t.body));
  const dirty = git("status --porcelain")
    .split("\n")
    .filter((l) => l && !l.includes(".taflux") && !l.endsWith(".gitignore"));
  const commits = Number(git("rev-list --count HEAD")) - before;
  report.push(
    `${label.padEnd(36)} ok ${res.filter((x) => x === "ok").length}/${targets.length}, ` +
      `in file ${inFile.length}, in commit ${inGit.length}, ` +
      `new commits ${commits}, dirty ${dirty.length}, ${ms.toFixed(0)} ms`,
  );

  expect(res).toEqual(targets.map(() => "ok"));
  expect(inFile.length).toBe(targets.length);
  expect(inGit.length).toBe(targets.length);
  expect(commits).toBe(targets.length);
  expect(dirty).toEqual([]);
}

afterAll(() => {
  // Printed so the numbers can go straight into a report.
  console.log(`\nLoad test, ${cpus().length} cores, node ${process.version}\n${report.join("\n")}`);
});

for (const size of ["small", "large"] as const) {
  describe(`load, ${size} stock`, () => {
    let stock: Stock;
    beforeAll(async () => {
      stock = await startStock(size);
    });
    afterAll(() => {
      // Nothing to clear when the start failed: that error should stand alone.
      if (!stock) return;
      stock.child.kill("SIGKILL");
      rmSync(stock.root, { recursive: true, force: true });
    });

    it("reads", async () => {
      let errors = 0;
      for (const c of [1, 8, 32]) {
        errors += await load(stock, `read_note (${size})`, () => ["read_note", { file: FILE }], c * 20, c);
      }
      for (const c of [1, 8, 32]) {
        errors += await load(stock, `list_notes (${size})`, () => ["list_notes", {}], c * 5, c);
      }
      for (const c of [1, 8]) {
        errors += await load(
          stock,
          `search_knowledge (${size})`,
          (i) => [
            "search_knowledge",
            {
              query: ["Fluchtwege Tiefgarage", "Entrauchung maschinell"][i % 2],
            },
          ],
          c * 10,
          c,
        );
      }
      for (const c of [1, 8]) {
        errors += await load(stock, `list_review_queue (${size})`, () => ["list_review_queue", {}], c * 3, c);
      }
      expect(errors).toBe(0);
    });

    it("concurrent writes land, all of them", async () => {
      const r = await connect(stock.url);
      const ids = async (file: string) =>
        (
          (await r.callTool({
            name: "read_note",
            arguments: { file },
          })) as unknown as {
            structuredContent: { sections: { id: string }[] };
          }
        ).structuredContent.sections.map((s) => s.id);
      const stamp = Date.now().toString(36);

      const own = await ids(SHARED_FILE);
      expect(own).toHaveLength(SHARED_SECTIONS);
      await race(
        stock,
        `write, one note (${size})`,
        own.map((id, i) => ({
          file: SHARED_FILE,
          section_id: id,
          body: `Absatz ${i} ${stamp}.`,
        })),
      );

      const files = [
        "brandschutz/fluchtwege.md",
        "brandschutz/entrauchung.md",
        "grundlagen/leitbild.md",
        "grundlagen/qualitaet.md",
        "normen/tragwerk.md",
        "vorlagen/plankopf.md",
        "arbeitssicherheit/notfall.md",
        "it/ablage.md",
      ];
      const targets = [];
      for (const [i, file] of files.entries()) {
        targets.push({
          file,
          section_id: (await ids(file))[0]!,
          body: `Datei ${i} ${stamp}.`,
        });
      }
      await r.close();
      await race(stock, `write, eight notes (${size})`, targets);
    });
  });
}
