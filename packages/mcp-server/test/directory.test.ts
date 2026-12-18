import { DEFAULT_SPACE_NAME, type FileSystemPort } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { CatalogDirectory, type Directory } from "../src/directory.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { enumerateQuarantined } from "../src/operations/create-section.js";
import { listQuarantineOp } from "../src/operations/quarantine-list.js";
import { listReviewQueueOp } from "../src/operations/review-queue.js";
import { type Bundle, confirmedBy, connectAs, makeBundle, noteText } from "./helpers.js";

/**
 * The server's workflows read the files the directory names (Teil C,
 * Schritt 7; entwurf §3.4, §8 Regel 4):
 *  - only those files are opened, not every file;
 *  - exact even when the index service has not read the newest commit:
 *    the files changed since its marker are added;
 *  - without a usable directory, every file, as before.
 */

const QUARANTINED = (id: string, by: string) =>
  noteText({
    title: "Wartet",
    body: `## Wartet {#${id}}\n\nBlind geschrieben.`,
    sections: [
      {
        id,
        quarantine: {
          by,
          at: "2026-11-21T08:00:00Z",
          token: "qtok-0123456789abcdef01",
        },
      },
    ],
  });

let bundle: Bundle;

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("inbox/a.md", QUARANTINED("sec-e10001", "portal"));
  await bundle.write("inbox/b.md", QUARANTINED("sec-e10002", "cloud"));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
});

afterEach(async () => {
  await bundle.cleanup();
});

/** A file system that counts which files were opened. */
function counting(root: string): { fs: FileSystemPort; opened: string[] } {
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

describe("the directory narrows what a workflow reads", () => {
  it("opens only the files it names (plus metadata)", async () => {
    const dir: Directory = { narrow: async () => ["inbox/b.md"] };
    const { fs, opened } = counting(bundle.root);
    const listed = await listQuarantineOp(fs, {}, dir);
    expect(listed.items.map((i) => i.file)).toEqual(["inbox/b.md"]);
    const notes = opened.filter((p) => p.endsWith(".md") && !p.startsWith("schema/"));
    expect(notes).toEqual(["inbox/b.md"]);
  });

  it("without a usable directory, every file as before", async () => {
    const none: Directory = { narrow: async () => undefined };
    const listed = await listQuarantineOp(new BundleFileSystem(bundle.root), {}, none);
    expect(listed.items.map((i) => i.file)).toEqual(["inbox/a.md", "inbox/b.md"]);
  });

  it("is exact against the index service's real directory, also for a commit it has not read", async () => {
    // A human endpoint makes the harness read the repository once.
    const c = await connectAs(bundle.root, "human");
    try {
      await c.client.callTool({ name: "list_quarantine", arguments: {} });
    } finally {
      await c.close();
    }
    await testIndexHarness()!.settled(bundle.root);
    const url = testIndexHarness()!.databaseUrlFor(bundle.root, DEFAULT_SPACE_NAME);
    const dir = new CatalogDirectory(url, new SystemGit(bundle.root));
    try {
      // By hand, not announced to the index service: its marker stays behind.
      await bundle.write("inbox/c.md", QUARANTINED("sec-e10003", "portal"));
      await bundle.git(["add", "-A"]);
      await bundle.git(["commit", "-q", "-m", "by hand"]);
      await bundle.git(["rm", "-q", "inbox/a.md"]);
      await bundle.git(["commit", "-q", "-m", "removed by hand"]);

      const fs = new BundleFileSystem(bundle.root);
      expect((await listQuarantineOp(fs, {}, dir)).items.map((i) => i.file)).toEqual(["inbox/b.md", "inbox/c.md"]);
      // The quota per sender counts only that sender, exactly.
      expect(
        (await enumerateQuarantined(fs, { directory: dir, by: "portal" }))
          .filter((q) => q.state.quarantine?.by === "portal")
          .map((q) => q.file),
      ).toEqual(["inbox/c.md"]);
    } finally {
      await dir.close();
    }
  });
});

describe("the review list reads only the files the directory names", () => {
  it("same list as reading every file, with far fewer files opened", async () => {
    // A confirmed note that has nothing for the list: not opened.
    const OK = "Alles bestätigt.";
    await bundle.write(
      "internal/ok.md",
      noteText({
        title: "Bestätigt",
        body: `## Ok {#sec-f10001}\n\n${OK}`,
        sections: [
          {
            id: "sec-f10001",
            classification_confirmed_at: "2026-05-01T09:00:00Z",
            verified: [confirmedBy(OK)],
          },
        ],
      }),
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "confirmed note"]);
    const c = await connectAs(bundle.root, "human");
    try {
      await c.client.callTool({ name: "list_quarantine", arguments: {} });
    } finally {
      await c.close();
    }
    await testIndexHarness()!.settled(bundle.root);
    const url = testIndexHarness()!.databaseUrlFor(bundle.root, DEFAULT_SPACE_NAME);
    const dir = new CatalogDirectory(url, new SystemGit(bundle.root));
    try {
      const all = await listReviewQueueOp(new BundleFileSystem(bundle.root));
      const { fs, opened } = counting(bundle.root);
      const narrowed = await listReviewQueueOp(fs, {}, dir);
      expect(narrowed).toEqual(all);
      expect(all.items.length).toBeGreaterThan(0);
      // Nothing of it is for the list: not opened. (Notes in an inbox are
      // opened for their title, and the seeded note has open sections.)
      expect(opened).not.toContain("internal/ok.md");
    } finally {
      await dir.close();
    }
  });
});

describe("term counts come from the directory, exactly", () => {
  it("equal to counting every file, on the demo, also after a commit the directory has not read", async () => {
    const { mkdtemp, cp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { listVocabularyOp } = await import("../src/operations/vocabulary.js");
    const { execFileSync } = await import("node:child_process");
    const dir0 = await mkdtemp(join(tmpdir(), "taflux-terms-"));
    const root = join(dir0, "repo");
    await cp(inject("kgiTree"), root, { recursive: true });
    const git = (...a: string[]) =>
      execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...a]);
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "init");
    const c = await connectAs(root, "human");
    try {
      await c.client.callTool({ name: "list_vocabulary", arguments: {} });
    } finally {
      await c.close();
    }
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const dir = new CatalogDirectory(url, new SystemGit(root));
    try {
      const fs = new BundleFileSystem(root);
      const counts = (r: Awaited<ReturnType<typeof listVocabularyOp>>) =>
        r.terms.map((t) => `${t.kind}:${t.term}=${t.usage}`);
      const all = counts(await listVocabularyOp(fs));
      expect(all.some((x) => !x.endsWith("=0"))).toBe(true);
      expect(counts(await listVocabularyOp(fs, dir))).toEqual(all);
      // A note changed by hand, not announced: the directory is behind.
      const { readFile, writeFile } = await import("node:fs/promises");
      const target = join(root, "vorlagen/plankopf.md");
      await writeFile(target, (await readFile(target, "utf8")).replace(/^type: .*$/m, "type: rule"));
      git("commit", "-qam", "by hand");
      const after = counts(await listVocabularyOp(fs));
      expect(after).not.toEqual(all);
      expect(counts(await listVocabularyOp(fs, dir))).toEqual(after);
    } finally {
      await dir.close();
    }
  });
});

describe("Schritt 7, part 2: the other workflows read what the directory names, exactly", () => {
  it("renames, references and section ids: equal to reading every file, also after a commit the directory has not read", async () => {
    const { mkdtemp, cp, readFile, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { execFileSync } = await import("node:child_process");
    const { listVocabularyOp, renameVocabularyTermOp, mergeVocabularyTermsOp } = await import(
      "../src/operations/vocabulary.js"
    );
    const { registerDirectory, filesToRead } = await import("../src/directory.js");
    const ks = await import("@taflux/knowledge-store");
    const dir0 = await mkdtemp(join(tmpdir(), "taflux-s7b-"));
    const root = join(dir0, "repo");
    await cp(inject("kgiTree"), root, { recursive: true });
    const git = (...a: string[]) =>
      execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...a]);
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "init");
    const c = await connectAs(root, "human");
    try {
      await c.client.callTool({ name: "list_vocabulary", arguments: {} });
    } finally {
      await c.close();
    }
    await testIndexHarness()!.settled(root);
    const url = testIndexHarness()!.databaseUrlFor(root, "local");
    const dir = new CatalogDirectory(url, new SystemGit(root));
    const plain = new BundleFileSystem(root);
    const counted = counting(root);
    registerDirectory(counted.fs, dir);
    const sysgit = new SystemGit(root);
    const author = { name: "t", email: "t@t" };

    // Brute force: every file, parsed.
    const allFiles = async () => (await plain.listFiles(".")).filter((p) => p.endsWith(".md")).sort();
    const idsOf = async (p: string) =>
      ks.listSections(ks.parseDocument((await plain.readFile(p)) ?? "")).flatMap((s) => (s.id ? [s.id] : []));
    // Every section id → the files that point at it, in one pass.
    const pointing = async () => {
      const out = new Map<string, Set<string>>();
      for (const p of await allFiles()) {
        const doc = ks.parseDocument((await plain.readFile(p)) ?? "");
        const state = ks.noteStateOf(doc);
        for (const s of ks.listSections(doc)) {
          if (!s.id) continue;
          const st = state.sections.find((x) => x.id === s.id);
          for (const e of ks.edgesOfSection(doc, st, p, s.id)) {
            if (e.origin === "structure") continue;
            const set = out.get(e.ref.sectionId) ?? new Set<string>();
            set.add(p);
            out.set(e.ref.sectionId, set);
          }
        }
      }
      return out;
    };

    const check = async () => {
      // 1. Rename previews: the same places with and without the directory.
      const vocab = await listVocabularyOp(plain);
      let compared = 0;
      for (const t of vocab.terms) {
        if (t.usage === 0) continue;
        const args = { kind: t.kind, from: t.term, to: `${t.term}-neu` } as const;
        const want = await renameVocabularyTermOp(plain, sysgit, author, undefined, "human", args);
        counted.opened.length = 0;
        const got = await renameVocabularyTermOp(counted.fs, sysgit, author, undefined, "human", args);
        expect(got.sites).toEqual(want.sites);
        // Merging into another term of the same kind: the same places. A
        // relation with a role is never merged away, preview or not (ADR
        // 0086; the refusal: vocabulary-roles.test.ts), so it is only
        // compared as a rename.
        const into =
          t.kind === "relation" && t.role !== undefined
            ? undefined
            : vocab.terms.find((x) => x.kind === t.kind && x.term !== t.term);
        if (into) {
          const m = { kind: t.kind, from: t.term, into: into.term } as const;
          const mWant = await mergeVocabularyTermsOp(plain, sysgit, author, undefined, "human", m);
          const mGot = await mergeVocabularyTermsOp(counted.fs, sysgit, author, undefined, "human", m);
          expect(mGot.sites).toEqual(mWant.sites);
        }
        compared++;
      }
      expect(compared).toBeGreaterThan(3);
      // 2. References: every file that points at a section is read.
      const map = await pointing();
      expect(map.size).toBeGreaterThan(0);
      for (const [id, want] of map) {
        const got = await filesToRead(counted.fs, (st) => st.pathsLinkingTo([id]));
        for (const w of want) expect(got).toContain(w);
      }
      // 3. Section ids (ADR 0099): of candidates, the same ones taken as
      // reading every file finds; one nobody has is free.
      const all = new Set<string>();
      for (const p of await allFiles()) for (const id of await idsOf(p)) all.add(id);
      const got = await dir.takenIds([...all, "sec-fffff0"], (p) => idsOf(p));
      expect(got && [...got].sort()).toEqual([...all].sort());
    };

    try {
      await check();
      // By hand, not announced: a new section with a link, and a new tag.
      const target = join(root, "vorlagen/plankopf.md");
      const text = await readFile(target, "utf8");
      const firstId = (await idsOf("vorlagen/plankopf.md"))[0]!;
      await writeFile(
        target,
        `${text.replace(/^tags: \[/m, "tags: [vonhand, ")}\n## Von Hand {#sec-abc999}\n\nSiehe [oben](#${firstId}).\n`,
      );
      git("commit", "-qam", "by hand");
      await check();
      const ids = await dir.takenIds(["sec-abc999", "sec-fffff0"], (p) => idsOf(p));
      expect(ids && [...ids]).toEqual(["sec-abc999"]);
    } finally {
      await dir.close();
    }
  });
});
