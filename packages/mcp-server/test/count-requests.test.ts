import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountAnswerer, DeferredCountService } from "../src/indexer/deferred-counts.js";
import type { Indexer } from "../src/indexer/indexer.js";

/**
 * The request file holds the text of a search only as long as somebody waits
 * for the number (ADR 0112).
 */

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-counts-"));
  file = join(dir, "count-requests.jsonl");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** No database answers here, so every request waits its full time. */
const endpoint = (waitMs: number) =>
  new DeferredCountService({ requestFile: file, ownUrl: "postgres://x@127.0.0.1:9/x", waitMs, lookMs: 10 });

const text = () => readFile(file, "utf8").catch(() => "");

describe("the endpoint's side", () => {
  it("writes the search while it waits, and takes it back when nobody answered", async () => {
    const e = endpoint(400);
    const asked = e.withheld("cloud", "Kündigungsfrist", 20, ["bnd_a1b2c3"]);
    await vi.waitFor(async () => expect(await text()).toContain("Kündigungsfrist"));
    // What the person may read goes along, so that only there is counted.
    expect(JSON.parse(await text()).bundles).toEqual(["bnd_a1b2c3"]);
    expect(await asked).toEqual({ withheld: 0, checked: false });
    await vi.waitFor(() => expect(existsSync(file)).toBe(false));
    await e.close();
  });

  it("takes back only its own line: another search still waits", async () => {
    // Two services on one file, as two servers of one process.
    const short = endpoint(150);
    const long = endpoint(1_500);
    const a = short.withheld("cloud", "erste Frage", 20, ["bnd_a1b2c3"]);
    const b = long.withheld("cloud", "zweite Frage", 20, ["bnd_a1b2c3"]);
    await vi.waitFor(async () => {
      const t = await text();
      expect(t).toContain("erste Frage");
      expect(t).toContain("zweite Frage");
    });
    await a;
    await vi.waitFor(async () => expect(await text()).not.toContain("erste Frage"));
    expect(await text()).toContain("zweite Frage");
    await b;
    await vi.waitFor(() => expect(existsSync(file)).toBe(false));
    await short.close();
    await long.close();
  });

  it("removes at its start what an earlier process left behind", async () => {
    await writeFile(file, '{"query":"alte Frage"}\n', "utf8");
    const e = endpoint(10);
    await vi.waitFor(() => expect(existsSync(file)).toBe(false));
    await e.close();
  });
});

describe("the index service's side", () => {
  const line = (id: string, over: Record<string, unknown> = {}) =>
    `${JSON.stringify({ delivery_id: id, kind: "confidentiality", space: "cloud", at: "", query: "Frage", bundles: ["bnd_a1b2c3"], ...over })}\n`;

  function answerer(answeredBefore: string[] = []) {
    const asked: string[] = [];
    const within: (readonly string[])[] = [];
    const written: string[] = [];
    const numbers: (number | undefined)[][] = [];
    const indexer = {
      withheld: async (_space: string, query: string, _limit: number | undefined, bundles: readonly string[]) => {
        asked.push(query);
        within.push(bundles);
        return { withheld: 2, unconfirmed: 1, checked: true };
      },
    } as unknown as Indexer;
    const index = {
      omissionCount: async (id: string) =>
        answeredBefore.includes(id) ? { withheld: 0, unconfirmed: 0, checked: true } : undefined,
      writeOmissionCount: async (row: { delivery_id: string; withheld: number; unconfirmed?: number }) => {
        written.push(row.delivery_id);
        numbers.push([row.withheld, row.unconfirmed]);
      },
    };
    return {
      a: new CountAnswerer(indexer, [{ space: "cloud", requestFile: file, index }]),
      asked,
      within,
      written,
      numbers,
    };
  }

  it("answers a request once, however often it reads the file", async () => {
    const { a, written, numbers } = answerer();
    await writeFile(file, line("d-1"));
    expect(await a.once()).toBe(1);
    expect(await a.once()).toBe(0);
    expect(written).toEqual(["d-1"]);
    // Both numbers reach the endpoint's database.
    expect(numbers).toEqual([[2, 1]]);
  });

  it("finds the next request in a file of the same length", async () => {
    // The file is written anew for every search. Reading on from the place
    // where the last read ended would miss the second one.
    const { a, written } = answerer();
    await writeFile(file, line("d-1"));
    await a.once();
    await writeFile(file, line("d-2"));
    await a.once();
    expect(written).toEqual(["d-1", "d-2"]);
  });

  it("leaves out what another process answered, another space, and what is no request", async () => {
    const { a, asked, written } = answerer(["d-1"]);
    await writeFile(
      file,
      line("d-1") +
        line("d-2", { space: "local" }) +
        line("d-3", { kind: "contradiction" }) +
        "no json\n" +
        line("d-4"),
    );
    expect(await a.once()).toBe(1);
    expect(written).toEqual(["d-4"]);
    expect(asked).toEqual(["Frage"]);
  });
  it("counts in the bundles the request names; a request that names none is no request", async () => {
    // Fail closed: without them the number would be about every bundle.
    const { a, within, written } = answerer();
    await writeFile(
      file,
      line("d-1") +
        line("d-2", { bundles: undefined }) +
        line("d-3", { bundles: "bnd_a1b2c3" }) +
        line("d-4", { bundles: [7] }),
    );
    expect(await a.once()).toBe(1);
    expect(written).toEqual(["d-1"]);
    expect(within).toEqual([["bnd_a1b2c3"]]);
  });
});
