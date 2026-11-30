import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectAs, makeBundle, type Bundle } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { loadBundleMap, withBundleMapOnce } from "../src/bundle-registry.js";

/**
 * The bundle map. Since ADR 0060 (decided 2026-11-29) the map of a
 * repository is its last commit's: a manifest (or `schema/roles.md`)
 * changed by hand takes effect with its commit. It is kept per commit, and
 * a commit without a manifest or the roles among its changes keeps it; the
 * disk is not searched for manifests. A folder that is not the top of a
 * repository with a commit is read from disk, once per call of a read-only
 * tool (Schritt 10, decided 2026-11-21), anew on every other call.
 */
let bundle: Bundle | undefined;
let plain: string | undefined;
afterEach(async () => {
  await bundle?.cleanup();
  bundle = undefined;
  if (plain) await rm(plain, { recursive: true, force: true });
  plain = undefined;
});

/** Counts the searches of the disk for manifests (`listNamed`). */
function countListings(): { count: () => number; undo: () => void } {
  const proto = BundleFileSystem.prototype as unknown as {
    listNamed: (name: string) => Promise<string[]>;
  };
  const orig = proto.listNamed;
  let n = 0;
  proto.listNamed = function (this: unknown, name: string) {
    if (name === ".taflux.yaml") n++;
    return orig.call(this, name);
  };
  return { count: () => n, undo: () => { proto.listNamed = orig; } };
}

const manifest = (reader: string) => `bundle_id: bnd_c0ffee\nreaders:\n  - ${reader}\n`;

describe("the bundle map", () => {
  it("of a repository: the last commit's, kept per commit; a manifest changed by hand counts from its commit", async () => {
    bundle = await makeBundle();
    const fs = new BundleFileSystem(bundle.root);
    const c = countListings();
    try {
      await bundle.write("neu/.taflux.yaml", manifest("everyone"));
      // Not committed: not a bundle yet.
      expect((await loadBundleMap(fs)).byPath("neu")).toBeUndefined();
      await bundle.git(["add", "-A"]);
      await bundle.git(["commit", "-q", "-m", "neu"]);
      const first = await loadBundleMap(fs);
      expect(first.readersOf("neu")).toEqual(["everyone"]);
      // The same commit: the kept map.
      expect(await loadBundleMap(fs)).toBe(first);

      // A commit without a manifest among its changes keeps it.
      await bundle.write("neu/notiz.md", "# Notiz\n");
      await bundle.git(["add", "-A"]);
      await bundle.git(["commit", "-q", "-m", "notiz"]);
      expect(await loadBundleMap(fs)).toBe(first);

      // Changed by hand: the committed readers until it is committed.
      await bundle.write("neu/.taflux.yaml", manifest("human"));
      expect((await loadBundleMap(fs)).readersOf("neu")).toEqual(["everyone"]);
      await bundle.git(["commit", "-q", "-am", "readers"]);
      expect((await loadBundleMap(fs)).readersOf("neu")).toEqual(["human"]);
      // The disk was never searched.
      expect(c.count()).toBe(0);
    } finally {
      c.undo();
    }
  });

  it("of a plain folder: from disk, once inside a read-only call, anew outside", async () => {
    plain = await mkdtemp(join(tmpdir(), "taflux-plain-"));
    const fs = new BundleFileSystem(plain);
    await mkdir(join(plain, "deep", "er"), { recursive: true });
    // The search for manifests finds what the listing of every file does
    // (two names, one in a folder; a look-alike name is not one).
    await writeFile(join(plain, ".taflux.yaml"), "x");
    await writeFile(join(plain, "deep", "er", ".taflux.yaml"), "x");
    await writeFile(join(plain, "deep", "x.taflux.yaml"), "x");
    const named = await fs.listNamed(".taflux.yaml");
    expect(named).toEqual([".taflux.yaml", "deep/er/.taflux.yaml"]);
    expect(named).toEqual((await fs.listFiles(".")).filter((f) => /(^|\/)\.taflux\.yaml$/.test(f)));
    const c = countListings();
    try {
      await withBundleMapOnce(async () => {
        await loadBundleMap(fs);
        await loadBundleMap(fs);
        await loadBundleMap(fs);
      });
      expect(c.count()).toBe(1);
      await loadBundleMap(fs);
      await loadBundleMap(fs);
      expect(c.count()).toBe(3);
    } finally {
      c.undo();
    }
  });

  it("note_context in a repository searches the disk for no manifest", async () => {
    bundle = await makeBundle();
    const s = await connectAs(bundle.root, "human");
    try {
      const notes = (await s.client.callTool({ name: "list_notes", arguments: {} })).structuredContent as {
        notes: { file: string }[];
      };
      const file = notes.notes[0]!.file;
      await s.client.callTool({ name: "note_context", arguments: { file } }); // first pass
      const c = countListings();
      try {
        await s.client.callTool({ name: "note_context", arguments: { file } });
        await s.client.callTool({ name: "note_context", arguments: { file } });
        expect(c.count()).toBe(0);
      } finally {
        c.undo();
      }
    } finally {
      await s.close();
    }
  });
});
