import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { prepareTestTemplate } from "@taflux/retrieval/testing";
import { afterAll, describe, expect, it } from "vitest";
import { installTestIndexHarness } from "../../src/indexer/test-harness.js";
import { buildServer } from "../../src/server.js";

/**
 * Time to the editor's first display, before and after Schritt 10
 * (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-3aff65d).
 *
 * Before: the editor read every note at start (`list_notes`, then
 * `read_note` per file, eight at a time) and showed the list only then.
 * After: one page of the list (`find_sections`) and the counts
 * (`directory_overview`), from the directory. Both are run here on the
 * same stock, against the same server in this process, as a person
 * without sign-in. Numbers are printed, not asserted (they depend on the
 * machine); what carries meaning is how each grows with the stock.
 *
 * Stocks: the demo plus N generated notes of three addressed sections each
 * (`TAFLUX_MEASURE_NOTES`, default 2000; measured at 200, 1000 and 2000).
 * `TAFLUX_MEASURE_SKIP_BEFORE=1` leaves out the old way (a minute at 2000).
 * Each step after it three times: the first answer may be slower.
 */

const N = Number(process.env.TAFLUX_MEASURE_NOTES ?? 2000);
const report: string[] = [];
let root = "";
let harness: { closeAll: () => Promise<void> } | undefined;

afterAll(async () => {
  console.log(`\nfirst display, ${N} generated notes\n${report.join("\n")}\n`);
  await harness?.closeAll();
  if (root) rmSync(join(root, ".."), { recursive: true, force: true });
});

function note(n: number): string {
  const ids = [0, 1, 2].map((k) => `sec-${(0x100000 + n * 3 + k).toString(16)}`);
  const states = ids
    .map(
      (id) =>
        `    - { id: ${id}, type: guideline, validity: current, tier: recommended, classification: internal, curation: human_only }`,
    )
    .join("\n");
  const body = ids
    .map((id, k) => `## Teil ${k} der Notiz ${n} {#${id}}\n\nText ${n} ${k}: Regel, Frist, Beleg.\n`)
    .join("\n");
  return `---\ntitle: Notiz ${n}\ntype: guideline\nx-taflux-state:\n  sections:\n${states}\n---\n\n${body}`;
}

async function time<T>(label: string, f: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  const out = await f();
  report.push(`${label.padEnd(48)} ${Math.round(performance.now() - t0)} ms`);
  return out;
}

describe(`the editor's first display (${N} notes)`, () => {
  it("before (every note read) and after (one page from the directory)", async () => {
    process.env.TAFLUX_EMBEDDER = "hashing";
    await prepareTestTemplate();
    harness = installTestIndexHarness();
    const { generateDemo } = await import("../../src/demo/generate.js");
    const { KGI_SCENARIO } = await import("../../src/demo/fixture-ingenieurbuero.js");
    root = join(mkdtempSync(join(tmpdir(), "taflux-measure-")), "repo");
    await generateDemo(root, KGI_SCENARIO);
    const dir = join(root, "grundlagen", "gen");
    mkdirSync(dir, { recursive: true });
    for (let n = 0; n < N; n++) {
      writeFileSync(join(dir, `notiz-${String(n).padStart(5, "0")}.md`), note(n));
    }
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    execFileSync("git", ["-C", root, "add", "-A"], { env });
    execFileSync(
      "git",
      [
        "-C",
        root,
        "-c",
        "user.name=m",
        "-c",
        "user.email=m@example.test",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "generated",
      ],
      { env },
    );
    const server = buildServer({
      bundleRoot: root,
      author: { name: "m", email: "m@example.test" },
      actor: "human",
      // Since ADR 0051 no server runs without a known person.
      currentPerson: () => ({ id: "messung", name: "Messung", groups: ["everyone"] }),
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "measure", version: "0" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      // No client timeout: the first pass over a large stock takes minutes.
      const res = (await client.callTool({ name, arguments: args }, undefined, {
        timeout: 7_200_000,
      })) as {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
      };
      expect(res.isError, `${name} ${JSON.stringify(res.structuredContent).slice(0, 300)}`).not.toBe(true);
      return res.structuredContent ?? {};
    };
    try {
      // The index service's first pass (search index and directory).
      await time("first pass of the index service", () => call("directory_overview"));

      // Before: what loadCorpus did.
      if (!process.env.TAFLUX_MEASURE_SKIP_BEFORE)
        await time("before: list_notes + read_note per note", async () => {
          const listed = (await call("list_notes")).notes as { file: string }[];
          for (let i = 0; i < listed.length; i += 8) {
            await Promise.all(
              listed.slice(i, i + 8).map((l) => call("read_note", { file: l.file, precedence_hidden: true })),
            );
          }
          return listed.length;
        });

      // A small pass: one note changed and committed (by hand, past the
      // write path), read by the index service.
      {
        const one = join(dir, "notiz-00000.md");
        const { readFileSync } = await import("node:fs");
        writeFileSync(one, readFileSync(one, "utf8").replace("Regel, Frist, Beleg.", "Regel, Frist, Beleg, neu."));
        execFileSync("git", ["-C", root, "add", "-A"], { env });
        execFileSync(
          "git",
          ["-C", root, "-c", "user.name=m", "-c", "user.email=m@example.test", "commit", "-q", "-m", "one"],
          { env },
        );
        const service = (
          harness as unknown as { serviceFor(r: string): { changed(): void; settled(): Promise<void> } }
        ).serviceFor(root);
        await time("small pass: one note changed", async () => {
          service.changed();
          await service.settled();
        });
        // A change to the vocabulary (ADR 0028): the directory
        // and the metadata copy again, not the search index.
        const vocabPath = join(root, "schema", "vocabulary.md");
        writeFileSync(
          vocabPath,
          readFileSync(vocabPath, "utf8").replace("default_review_interval: 6M", "default_review_interval: 3M"),
        );
        execFileSync("git", ["-C", root, "add", "-A"], { env });
        execFileSync(
          "git",
          ["-C", root, "-c", "user.name=m", "-c", "user.email=m@example.test", "commit", "-q", "-m", "vocab"],
          { env },
        );
        await time("pass after a vocabulary change", async () => {
          service.changed();
          await service.settled();
        });
      }

      // After: what the editor asks for, each three times (Schritt 10).
      const since = "2026-01-01T00:00:00Z";
      const steps: [string, () => Promise<unknown>][] = [
        [
          "start page: find_sections + directory_overview",
          () => Promise.all([call("find_sections", { view: "all" }), call("directory_overview", { since })]),
        ],
        ["find_sections, a word («Frist»)", () => call("find_sections", { view: "all", words: ["frist"] })],
        ["find_sections, review view", () => call("find_sections", { view: "review", since })],
        [
          "find_sections, review page, then its 100 entries checked",
          async () => {
            const page = (await call("find_sections", { view: "review", since })).rows as {
              file: string;
              id: string;
            }[];
            return call("find_sections", {
              view: "review",
              since,
              sections: page.map((r) => ({ file: r.file, section_id: r.id })),
            });
          },
        ],
        ["browse_notes, a folder of every generated note", () => call("browse_notes", { folder: "grundlagen/gen" })],
        ["browse_notes, a name", () => call("browse_notes", { words: ["notiz-001"], limit: 25 })],
        ["browse_notes, a word no name holds", () => call("browse_notes", { words: ["gibtesnicht"], limit: 25 })],
        ["note_context of one note", () => call("note_context", { file: "brandschutz/fluchtwege.md", since })],
        ["list_review_queue (inbox window, agents)", () => call("list_review_queue", { since })],
      ];
      for (const [label, step] of steps) {
        for (let round = 1; round <= 3; round++) await time(`after: ${label} (${round})`, step);
      }
      const total = (await call("find_sections", { view: "all", limit: 1 })).total as number;
      report.push(`sections in the list: ${total}`);
      expect(total).toBeGreaterThanOrEqual(N * 3);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
