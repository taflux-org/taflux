import { describe, it, expect, afterEach } from "vitest";

import { makeBundle, connectAs, noteText, type Bundle } from "./helpers.js";

/**
 * `create_section` places a new section relative to its anchor by intent
 * (`sibling` / `child`); the server derives the heading level.
 *
 * What held before: every insert used level 2, whatever the anchor's level.
 * Behind an h1 that made the "next" section a child of the h1, and behind an
 * h3 the new section jumped a level up. A caller without `placement` now gets
 * a sibling — the reading of "after this section" that a person has in mind.
 */

const FILE = "internal/guidelines/levels.md";

const LEVELS_MD = noteText({
  type: "guideline",
  title: "Levels",
  body: [
    "# A {#sec-aaaaa1}",
    "",
    "a",
    "",
    "## A1 {#sec-aaaaa2}",
    "",
    "a1",
    "",
    "### A1x {#sec-aaaaa3}",
    "",
    "x",
    "",
    "# B {#sec-bbbbb1}",
    "",
    "b",
  ].join("\n"),
  sections: ["sec-aaaaa1", "sec-aaaaa2", "sec-aaaaa3", "sec-bbbbb1"].map(
    (id) => ({ id, type: "guideline", tier: "binding" as const }),
  ),
});

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

let bundle: Bundle;
afterEach(async () => {
  await bundle?.cleanup();
});

async function seeded(): Promise<Bundle> {
  const b = await makeBundle();
  await b.write(FILE, LEVELS_MD);
  await b.git(["add", "-A"]);
  await b.git(["commit", "-q", "-m", "levels"]);
  return b;
}

/** The headings of the file in order, as `h<level> <title>`. */
async function outline(b: Bundle): Promise<string[]> {
  const md = await b.read(FILE);
  return [...md.matchAll(/^(#{1,6}) (.+?) \{#/gm)].map(
    (m) => `h${m[1]!.length} ${m[2]}`,
  );
}

async function create(
  b: Bundle,
  extra: Record<string, unknown>,
): Promise<Result> {
  const { client, close } = await connectAs(b.root, "human");
  try {
    return (await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file: FILE,
        title: "NEW",
        body: "Text.",
        classification: "internal",
        type: "guideline",
        ...extra,
      },
    })) as Result;
  } finally {
    await close();
  }
}

describe("create_section placement", () => {
  it("behind an h1 without placement: a sibling h1 after the whole subtree", async () => {
    bundle = await seeded();
    const r = await create(bundle, { after_section_id: "sec-aaaaa1" });
    expect(r.isError).not.toBe(true);
    expect(await outline(bundle)).toEqual([
      "h1 A",
      "h2 A1",
      "h3 A1x",
      "h1 NEW",
      "h1 B",
    ]);
  });

  it("behind an h3 as sibling: stays on level 3 under the same parent", async () => {
    bundle = await seeded();
    const r = await create(bundle, {
      after_section_id: "sec-aaaaa3",
      placement: "sibling",
    });
    expect(r.isError).not.toBe(true);
    expect(await outline(bundle)).toEqual([
      "h1 A",
      "h2 A1",
      "h3 A1x",
      "h3 NEW",
      "h1 B",
    ]);
  });

  it("as child of an h1: one level deeper, behind the existing subsections", async () => {
    bundle = await seeded();
    const r = await create(bundle, {
      after_section_id: "sec-aaaaa1",
      placement: "child",
    });
    expect(r.isError).not.toBe(true);
    expect(await outline(bundle)).toEqual([
      "h1 A",
      "h2 A1",
      "h3 A1x",
      "h2 NEW",
      "h1 B",
    ]);
  });

  it("refuses an unknown anchor instead of appending at the end", async () => {
    bundle = await seeded();
    const before = await bundle.read(FILE);
    const r = await create(bundle, { after_section_id: "sec-zzzzzz" });
    expect(r.isError).toBe(true);
    const error = r.structuredContent?.["error"] as
      { reason?: string } | undefined;
    expect(error?.reason).toBe("section_not_found");
    // Both halves: refused, and nothing written.
    expect(await bundle.read(FILE)).toBe(before);
  });

  it("refuses a child without an anchor", async () => {
    bundle = await seeded();
    const before = await bundle.read(FILE);
    const r = await create(bundle, { placement: "child" });
    expect(r.isError).toBe(true);
    expect(await bundle.read(FILE)).toBe(before);
  });

  it("refuses a child below an h6, naming the level", async () => {
    bundle = await seeded();
    await bundle.write(
      FILE,
      LEVELS_MD.replace("### A1x {#sec-aaaaa3}", "###### A1x {#sec-aaaaa3}"),
    );
    await bundle.git(["commit", "-qam", "deep"]);
    const before = await bundle.read(FILE);
    const r = await create(bundle, {
      after_section_id: "sec-aaaaa3",
      placement: "child",
    });
    expect(r.isError).toBe(true);
    const error = r.structuredContent?.["error"] as
      { reason?: string; params?: Record<string, string> } | undefined;
    expect(error?.reason).toBe("heading_level_range");
    expect(error?.params?.["level"]).toBe("7");
    expect(await bundle.read(FILE)).toBe(before);
  });
});
