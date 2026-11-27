import { describe, it, expect, afterEach } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { connectAs, makeBundle, noteText, type Bundle, copyKgiRepo, KGI_ALL } from "./helpers.js";

/**
 * A file changed past taflux and not committed (decided 2026-11-21).
 * Until then a write through taflux committed such a change with it,
 * under the asker's name, without anyone having seen it; and the editor
 * showed the file from disk while its lists showed the last commit,
 * without saying so. Now:
 *  - `note_context` says `uncommitted` (the editor shows a note);
 *  - every write that would overwrite or delete the file is refused
 *    (`uncommitted_change`), the file stays as it is, no commit;
 *  - once the change is committed by hand, writing works again.
 */

let bundle: Bundle | undefined;
afterEach(async () => {
  await bundle?.cleanup();
  bundle = undefined;
});

const FILE = "internal/guidelines/auth-service.md";

type Res = { isError?: boolean; structuredContent?: Record<string, unknown> };

describe("a file changed past taflux, not committed", () => {
  it("is named in note_context, and no write touches it until it is committed", async () => {
    bundle = await makeBundle();
    const abs = join(bundle.root, FILE);
    const byHand = `${await readFile(abs, "utf8")}\nVon Hand angefügt, nicht committet.\n`;
    await writeFile(abs, byHand, "utf8");
    const head = await bundle.git(["rev-parse", "HEAD"]);
    const c = await connectAs(bundle.root, "human");
    try {
      const ctx = (await c.client.callTool({ name: "note_context", arguments: { file: FILE } })) as Res;
      expect(ctx.isError, JSON.stringify(ctx)).not.toBe(true);
      expect(ctx.structuredContent?.["uncommitted"]).toBe(true);

      const write = (await c.client.callTool({
        name: "create_section",
        arguments: { file: FILE, title: "Neu", body: "Text." },
      })) as Res;
      expect(write.isError).toBe(true);
      expect(JSON.stringify(write.structuredContent)).toContain("uncommitted_change");
      expect(await readFile(abs, "utf8")).toBe(byHand);
      expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);

      // Settled by hand: committed. Writing works again, and the note is
      // no longer named.
      await bundle.git(["add", FILE]);
      await bundle.git(["commit", "-q", "-m", "by hand"]);
      const again = (await c.client.callTool({
        name: "create_section",
        arguments: { file: FILE, title: "Neu", body: "Text." },
      })) as Res;
      expect(again.isError, JSON.stringify(again)).not.toBe(true);
      const after = (await c.client.callTool({ name: "note_context", arguments: { file: FILE } })) as Res;
      expect(after.structuredContent?.["uncommitted"]).toBeUndefined();
    } finally {
      await c.close();
    }
  });

  it("a new file put there by hand and not committed is not written over either", async () => {
    bundle = await makeBundle();
    const rel = "internal/guidelines/von-hand.md";
    const text = noteText({
      title: "Von Hand",
      body: "## Von Hand {#sec-9c0001}\n\nNicht committet.",
      sections: [{ id: "sec-9c0001" }],
    });
    await writeFile(join(bundle.root, rel), text, "utf8");
    const c = await connectAs(bundle.root, "human");
    try {
      const write = (await c.client.callTool({
        name: "create_section",
        arguments: { file: rel, title: "Neu", body: "Text." },
      })) as Res;
      expect(write.isError).toBe(true);
      expect(JSON.stringify(write.structuredContent)).toContain("uncommitted_change");
      expect(await readFile(join(bundle.root, rel), "utf8")).toBe(text);
    } finally {
      await c.close();
    }
  });

  // Since ADR 0042 a write regenerates index.md only when it changes a
  // note's title, description or edges; a new title does. Both halves:
  // a write that would rewrite the hand-changed index is refused as a
  // whole, and one that would not leaves that index as it is.
  it("refused at the second file, the first one is put back: all or nothing", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { execFileSync } = await import("node:child_process");
    const dir = await mkdtemp(join(tmpdir(), "taflux-uncommitted-"));
    const root = join(dir, "repo");
    try {
      await copyKgiRepo(root);
      const note = join(root, "grundlagen", "leitbild.md");
      const index = join(root, "grundlagen", "index.md");
      const noteBefore = await readFile(note, "utf8");
      const indexByHand = `${await readFile(index, "utf8")}\nVon Hand.\n`;
      await writeFile(index, indexByHand, "utf8");
      const head = execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString();
      // The demo tree has roles; since ADR 0051 they apply.
      const c = await connectAs(root, "human", { person: KGI_ALL });
      try {
        // A new title changes the line of the note in index.md.
        const write = (await c.client.callTool({
          name: "set_note_title",
          arguments: { file: "grundlagen/leitbild.md", title: "Unser Leitbild" },
        })) as Res;
        expect(write.isError, JSON.stringify(write)).toBe(true);
        expect(JSON.stringify(write.structuredContent)).toContain("uncommitted_change");
        expect(JSON.stringify(write.structuredContent)).toContain("grundlagen/index.md");
        expect(await readFile(note, "utf8")).toBe(noteBefore);
        expect(await readFile(index, "utf8")).toBe(indexByHand);
        expect(execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString()).toBe(head);

        // A new section leaves title, description and edges: index.md is
        // not rewritten, the write goes through, the hand change stays
        // where it was, uncommitted.
        const other = (await c.client.callTool({
          name: "create_section",
          arguments: { file: "grundlagen/leitbild.md", title: "Neu", body: "Text." },
        })) as Res;
        expect(other.isError, JSON.stringify(other)).not.toBe(true);
        expect(await readFile(index, "utf8")).toBe(indexByHand);
        expect(
          execFileSync("git", ["-C", root, "status", "--porcelain", "--", "grundlagen/index.md"]).toString(),
        ).toContain("grundlagen/index.md");
      } finally {
        await c.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
