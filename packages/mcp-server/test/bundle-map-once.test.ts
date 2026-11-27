import { describe, it, expect, afterEach } from "vitest";
import { connectAs, makeBundle, type Bundle } from "./helpers.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { loadBundleMap, withBundleMapOnce } from "../src/bundle-registry.js";

/**
 * The bundle map is read once per call of a read-only tool (Schritt 10,
 * decided 2026-11-21). Reading it searches the disk for the manifests
 * (once a listing of every file); a call did that up to four times. Both halves: once inside a
 * read-only call; and anew on every call (a manifest changed between two
 * calls takes effect at the next one: nothing is kept between calls).
 */
let bundle: Bundle | undefined;
afterEach(async () => {
  await bundle?.cleanup();
  bundle = undefined;
});

/**
 * Counts the searches for manifests: `listNamed(".taflux.yaml")` since it
 * exists (Schritt 10), before `listFiles(".")`.
 */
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

describe("the bundle map, once per call", () => {
  it("inside a scope one listing serves every read; outside, each read lists anew", async () => {
    bundle = await makeBundle();
    const fs = new BundleFileSystem(bundle.root);
    // The search for manifests finds what the listing of every file does
    // (two names, one in a folder; a look-alike name is not one).
    await bundle.write(".taflux.yaml", "x");
    await bundle.write("deep/er/.taflux.yaml", "x");
    await bundle.write("deep/x.taflux.yaml", "x");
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

  it("note_context lists the files once; two calls list them twice", async () => {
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
        expect(c.count()).toBe(1);
        await s.client.callTool({ name: "note_context", arguments: { file } });
        expect(c.count()).toBe(2);
      } finally {
        c.undo();
      }
    } finally {
      await s.close();
    }
  });
});
