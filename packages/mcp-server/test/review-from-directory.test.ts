import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type FileSystemPort, readableBundlesFor, termForRole } from "@taflux/knowledge-store";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadBundleMap } from "../src/bundle-registry.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { CatalogDirectory } from "../src/directory.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { listInboxOp, listReviewQueueOp, type ReviewQueueResult } from "../src/operations/review-queue.js";
import { loadVocabulary } from "../src/operations/write-path.js";
import { buildServer } from "../src/server.js";
import { confirmedBy, copyKgiRepo, KGI_ALL, noteText } from "./helpers.js";

/**
 * The review list from the directory (Schritt 10):
 * the index service stores per section what the list shows
 * (`catalog.sections.review`), so the list reads no file but the inbox
 * notes and the files changed since the directory's marker. It must give
 * the list that reading every file gives: on the demo «Ingenieurbüro»,
 * with hand-written cases for every reason, with and without `since`, for
 * every person's readable bundles, and after commits the directory has
 * not read.
 */

let dir: string;
let root: string;
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const git = (...a: string[]) =>
  execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@taflux.test", ...a], { env });

/** Every reason the list knows, one section each. */
async function handNotes(withProposal = true): Promise<void> {
  const vocab = await loadVocabulary(new BundleFileSystem(root));
  const exc = termForRole(vocab, "exception")!;
  const body = (id: string, t: string) => `## ${t} {#${id}}\n\n${t}.`;
  const ids = [
    "sec-7a0001",
    "sec-7a0002",
    "sec-7a0003",
    "sec-7a0004",
    "sec-7a0005",
    "sec-7a0006",
    "sec-7a0007",
    "sec-7a0008",
  ];
  await writeFile(
    join(root, "grundlagen", "pruefgruende.md"),
    noteText({
      title: "Prüfgründe",
      body: [
        body(ids[0]!, "Nie bestätigt"),
        body(ids[1]!, "Vorschlag"),
        body(ids[2]!, "Import"),
        body(ids[3]!, "Wieder geöffnet"),
        body(ids[4]!, "Anderer Text"),
        body(ids[5]!, "Wartende Kante"),
        body(ids[6]!, "Alt bestätigt"),
        body(ids[7]!, "Archiviert"),
      ].join("\n\n"),
      sections: [
        { id: ids[0]! },
        {
          id: ids[1]!,
          classification_confirmed_at: "2026-10-01T09:00:00Z",
          verified: [confirmedBy("Vorschlag.")],
          ...(withProposal
            ? {
                proposed_changes: [
                  {
                    key: "classification" as const,
                    from: "internal",
                    to: "confidential",
                    reason: "Löhne",
                    at: "2026-10-02T09:00:00Z",
                  },
                ],
              }
            : {}),
        },
        { id: ids[2]!, origin: "import" },
        {
          id: ids[3]!,
          verified: [confirmedBy("Wieder geöffnet.", "2026-07-13T00:00:00Z")],
          reopened: { at: "2026-08-01T00:00:00Z", reason: "interval" },
        },
        { id: ids[4]!, verified: [confirmedBy("Früherer Text.")] },
        {
          id: ids[5]!,
          edges: [{ type: exc, to: ids[0]!, state: "proposed" }],
        },
        {
          id: ids[6]!,
          classification_confirmed_at: "2026-03-01T09:00:00Z",
          verified: [confirmedBy("Alt bestätigt.")],
        },
        { id: ids[7]!, validity: "retired" },
      ],
    }),
  );
  // File names whose order differs between byte order and the ICU root
  // order (upper case, umlaut, hyphen, underscore): the database cuts the
  // list in its order, the list sorts with localeCompare (Aufgabe C).
  for (const [i, name] of ["Zeta", "ärger", "a-b", "a_b", "ab", "Ab", "Äb"].entries()) {
    const id = `sec-7c000${i}`;
    await writeFile(
      join(root, "grundlagen", `${name}.md`),
      noteText({ title: name, body: body(id, name), sections: [{ id }] }),
    );
  }
  await mkdir(join(root, "grundlagen", "inbox"), { recursive: true });
  await writeFile(
    join(root, "grundlagen", "inbox", "eingang.md"),
    noteText({
      title: "Eingang",
      body: body("sec-7a0009", "Im Eingang"),
      sections: [{ id: "sec-7a0009" }],
      proposed_location: "grundlagen/normen.md",
    }),
  );
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-review-dir-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
  await handNotes();
  git("add", "-A");
  git("commit", "-q", "-m", "hand");
  // The demo tree has roles; since ADR 0051 they apply (a person in every group).
  const asker = KGI_ALL;
  const server = buildServer({
    currentPerson: () => asker,
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "review-dir-test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  await client.callTool({ name: "directory_overview", arguments: {} });
  await client.close();
  await server.close();
}, 300_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function counting(): { fs: FileSystemPort; opened: string[] } {
  const inner = new BundleFileSystem(root);
  const opened: string[] = [];
  return {
    opened,
    fs: {
      readFile: (p) => {
        opened.push(p);
        return inner.readFile(p);
      },
      writeFile: (p, c) => inner.writeFile(p, c),
      listFiles: (g) => inner.listFiles(g),
    },
  };
}

/** The directory, counting the pages it gives (Aufgabe C). */
function paging(directory: CatalogDirectory): { directory: CatalogDirectory; pages: () => number } {
  let n = 0;
  const wrapped = Object.create(directory) as CatalogDirectory;
  wrapped.reviewQueue = async (q) => {
    const page = await directory.reviewQueue(q);
    if (page) n++;
    return page;
  };
  return { directory: wrapped, pages: () => n };
}

const LIMITS = [1, 2, 3, 5, 8, 13, 40, 200];

/** Only what lies in these bundles ('' outside every bundle). */
async function within(r: ReviewQueueResult, ids: readonly string[]): Promise<ReviewQueueResult> {
  const map = await loadBundleMap(new BundleFileSystem(root));
  const may = new Set(ids);
  const ok = (f: string) => may.has(map.bundleOf(f)?.bundle_id ?? "");
  return { ...r, items: r.items.filter((i) => ok(i.file)), inbox: r.inbox.filter((i) => ok(i.file)) };
}

describe("the review list from the directory", () => {
  it("equals reading every file, for every reason, with and without since, for every person", async () => {
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const directory = new CatalogDirectory(url, new SystemGit(root));
    const fs = new BundleFileSystem(root);
    const map = await loadBundleMap(fs);
    const all = [...map.all().map((b) => b.bundle_id), ""];
    try {
      for (const since of [undefined, "2026-09-01T00:00:00Z"]) {
        const base = since ? { since } : {};
        const old = await listReviewQueueOp(fs, base);
        const { fs: cfs, opened } = counting();
        const now = await listReviewQueueOp(cfs, { ...base, readable: all }, directory);
        expect(now).toEqual(old);
        // It means something: every reason is there, and the hand note
        // was not opened (its items came from the directory).
        const reasons = new Set(old.items.map((i) => i.reason_code));
        for (const r of ["never", "proposal", "reopened", "outdated", "pending_edges"]) expect(reasons, r).toContain(r);
        expect(old.withheld_imports).toBeGreaterThan(0);
        expect(old.inbox.some((i) => i.proposed_location === "grundlagen/normen.md")).toBe(true);
        expect(opened).not.toContain("grundlagen/pruefgruende.md");
        expect(opened).toContain("grundlagen/inbox/eingang.md");
        const stale = old.items.find((i) => i.section_id === "sec-7a0007");
        expect(stale?.stale_confirmation ?? false, String(since)).toBe(since !== undefined);
        // Surfaced import: in the list, not held back.
        const surfaced = await listReviewQueueOp(fs, { ...base, surfaced: ["sec-7a0003"] });
        expect(await listReviewQueueOp(fs, { ...base, surfaced: ["sec-7a0003"], readable: all }, directory)).toEqual(
          surfaced,
        );
        expect(surfaced.items.some((i) => i.reason_code === "import")).toBe(true);
        // With a limit, the page from the database (Aufgabe C): the same
        // first items as the whole list cut there, the same count of
        // held-back imports; and the page did come from the database.
        const { directory: counted, pages } = paging(directory);
        for (const limit of LIMITS) {
          for (const sf of [[], ["sec-7a0003"]]) {
            const whole = sf.length ? surfaced : old;
            const cut = await listReviewQueueOp(cfs, { ...base, surfaced: sf, readable: all, limit }, counted);
            expect(cut, `limit ${limit}`).toEqual({ ...whole, items: whole.items.slice(0, limit) });
          }
        }
        expect(pages()).toBe(LIMITS.length * 2);
        expect(opened).not.toContain("grundlagen/pruefgruende.md");
        // The order is not trivially the same: byte order would differ.
        const files = old.items.map((i) => i.file);
        expect(files).not.toEqual([...files].sort());
      }
      let narrowed = 0;
      for (const [id, p] of Object.entries(KGI_PEOPLE!)) {
        const ids = [...readableBundlesFor(map, { id, name: p.name, groups: p.groups }).ids, ""];
        const old = await within(await listReviewQueueOp(fs), ids);
        const now = await listReviewQueueOp(fs, { readable: ids }, directory);
        expect(await within(now, ids), id).toEqual(old);
        // Nothing outside the readable bundles comes from the directory.
        expect(now.withheld_imports, id).toBe(old.withheld_imports);
        // A page of what the person may read: the limit counts readable
        // items only, the held-back imports stay
        // counted over every bundle (`readable`), as the tool counts them.
        const everyone = await listReviewQueueOp(fs, {});
        for (const limit of LIMITS) {
          const cut = await listReviewQueueOp(fs, { readable: all, readableItems: ids, limit }, directory);
          expect(cut.items, `${id} limit ${limit}`).toEqual(old.items.slice(0, limit));
          expect(cut.withheld_imports, id).toBe(everyone.withheld_imports);
          // The same without the directory (reading every file).
          const files = await listReviewQueueOp(fs, { readable: all, readableItems: ids, limit });
          expect(files.items, `${id} files, limit ${limit}`).toEqual(old.items.slice(0, limit));
        }
        // list_inbox (Aufgabe C): the same inbox, from the directory and
        // without it, and with the directory no note outside an inbox is
        // opened.
        const { fs: ifs, opened: iopened } = counting();
        expect(await listInboxOp(ifs, ids, directory), id).toEqual(old.inbox);
        expect(await listInboxOp(fs, ids), id).toEqual(old.inbox);
        // (Manifests and schema/ are read for the bundles and roles.)
        const notes = iopened.filter((f) => !f.endsWith(".taflux.yaml") && !f.startsWith("schema/"));
        expect(notes.length, id).toBeGreaterThan(0);
        expect(
          notes.every((f) => f.includes("/inbox/") || f.startsWith("inbox/")),
          notes.join(),
        ).toBe(true);
        if (ids.length < all.length) narrowed++;
      }
      expect(narrowed).toBeGreaterThan(0);
    } finally {
      await directory.close();
    }
  }, 300_000);

  it("is exact after commits the directory has not read", async () => {
    // By hand, past the index service: one reason settled, one new note,
    // one note removed.
    await handNotes(false);
    await writeFile(
      join(root, "grundlagen", "neu.md"),
      noteText({ title: "Neu", body: "## Neu {#sec-7b0001}\n\nNeu.", sections: [{ id: "sec-7b0001" }] }),
    );
    git("add", "-A");
    git("commit", "-q", "-m", "by hand");
    git("rm", "-q", "grundlagen/inbox/eingang.md");
    git("commit", "-q", "-m", "removed by hand");
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const directory = new CatalogDirectory(url, new SystemGit(root));
    const fs = new BundleFileSystem(root);
    const all = [...(await loadBundleMap(fs)).all().map((b) => b.bundle_id), ""];
    try {
      const old = await listReviewQueueOp(fs, {});
      const now = await listReviewQueueOp(fs, { readable: all }, directory);
      expect(now).toEqual(old);
      // A page: the database leaves out the files changed since its
      // marker, they are read from disk and sorted in (Aufgabe C).
      const { directory: counted, pages } = paging(directory);
      for (const limit of LIMITS) {
        const cut = await listReviewQueueOp(fs, { readable: all, limit }, counted);
        expect(cut, `limit ${limit}`).toEqual({ ...old, items: old.items.slice(0, limit) });
      }
      expect(pages()).toBe(LIMITS.length);
      expect(old.items.some((i) => i.section_id === "sec-7b0001")).toBe(true);
      expect(old.items.some((i) => i.section_id === "sec-7a0002" && i.reason_code === "proposal")).toBe(false);
      expect(old.inbox.some((i) => i.file === "grundlagen/inbox/eingang.md")).toBe(false);
    } finally {
      await directory.close();
    }
  }, 300_000);

  it("«neu einlesen» makes wrong rows right again, which the comparison with git does not", async () => {
    // Rows wrong for files that did not change (as review facts worked out
    // by older code would be): the comparison with git sees equal files.
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const db = new pg.Client({ connectionString: url });
    await db.connect();
    const fs = new BundleFileSystem(root);
    const all = [...(await loadBundleMap(fs)).all().map((b) => b.bundle_id), ""];
    const directory = new CatalogDirectory(url, new SystemGit(root));
    const service = testIndexHarness()!.serviceFor(root)! as unknown as {
      changed(): void;
      settled(): Promise<void>;
      reindex(): Promise<unknown>;
    };
    try {
      // Up to date first (the commits of the test before).
      service.changed();
      await service.settled();
      const truth = await listReviewQueueOp(fs, {});
      expect(await listReviewQueueOp(fs, { readable: all }, directory)).toEqual(truth);
      await db.query("UPDATE catalog.sections SET review = NULL WHERE section_id = 'sec-7a0001'");
      service.changed();
      await service.settled();
      const wrong = await listReviewQueueOp(fs, { readable: all }, directory);
      expect(wrong.items.some((i) => i.section_id === "sec-7a0001")).toBe(false);
      await service.reindex();
      expect(await listReviewQueueOp(fs, { readable: all }, directory)).toEqual(truth);
    } finally {
      await db.end();
      await directory.close();
    }
  }, 300_000);
});
