import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { numberedName } from "../src/operations/names.js";
import { type Bundle, connectAs, makeBundle, noteText } from "./helpers.js";

/**
 * The rule for new names (ADR 0063): a new file or folder name uses only
 * a-z, 0-9, - and _, starts and ends with a letter or digit, and is at most
 * 60 characters long. Existing names stay usable. Each test checks both
 * sides: the name that is refused and the one that passes.
 */

type Res = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content?: { text?: string }[];
};

/** The identifier and its values; `code` and the English text left out. */
function errorOf(res: Res): { reason?: string; params?: Record<string, unknown> } {
  const error = (res.structuredContent?.error ?? {}) as {
    reason?: string;
    params?: Record<string, unknown>;
  };
  return {
    reason: error.reason,
    ...(error.params ? { params: error.params } : {}),
  };
}

const BUNDLE_ROOT = "internal";

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  // A folder and a note from before the rule, with names outside it.
  await bundle.write(
    `${BUNDLE_ROOT}/Alt Ordner/Alte Notiz.md`,
    noteText({
      title: "Alt",
      body: "## Alt {#sec-a17a01}\n\nVon früher.",
      sections: [{ id: "sec-a17a01" }],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
  const { client, close } = await connectAs(bundle.root, "human");
  const res = (await client.callTool({
    name: "create_bundle",
    arguments: {
      path: BUNDLE_ROOT,
      readers: ["everyone"],
      maintainers: ["everyone"],
    },
  })) as Res;
  await close();
  expect(res.isError).toBeFalsy();
});
afterEach(async () => {
  await bundle.cleanup();
});

async function call(actor: "agent" | "human", name: string, args: Record<string, unknown>): Promise<Res> {
  const { client, close } = await connectAs(bundle.root, actor);
  try {
    return (await client.callTool({ name, arguments: args })) as Res;
  } finally {
    await close();
  }
}

const create = (file: string, title = "Inhalt") =>
  call("agent", "create_section", {
    file,
    target_bundle: BUNDLE_ROOT,
    note_title: "",
    title,
    body: "Text.",
    type: "guideline",
    classification: "internal",
  });

async function exists(rel: string): Promise<boolean> {
  try {
    await bundle.read(rel);
    return true;
  } catch {
    return false;
  }
}

describe("a new note's name follows the rule (ADR 0063)", () => {
  it("refuses a name outside it, names an allowed one, and takes - and _", async () => {
    const head = await bundle.git(["rev-parse", "HEAD"]);
    const refused = await create("Chat Summary.md");
    expect(refused.isError).toBe(true);
    expect(errorOf(refused)).toEqual({
      reason: "file_name_invalid",
      params: { name: "Chat Summary.md", suggestion: "chat-summary.md" },
    });
    // Nothing written, nothing committed.
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
    expect(await exists(`${BUNDLE_ROOT}/inbox/Chat Summary.md`)).toBe(false);

    for (const bad of ["Gross.md", "_hidden.md", "-dash.md", "x.MD", "über.md", `${"a".repeat(61)}.md`]) {
      expect(errorOf(await create(bad)).reason, bad).toBe("file_name_invalid");
    }

    const ok = await create("chat_summary-2026-08-19.md");
    expect(ok.isError).toBeFalsy();
    expect(ok.structuredContent?.file).toBe(`${BUNDLE_ROOT}/inbox/chat_summary-2026-08-19.md`);
    expect((await create(`${"a".repeat(60)}.md`)).isError).toBeFalsy();
  });

  it("leaves an existing note's name alone: a section is added to it", async () => {
    const res = await create(`${BUNDLE_ROOT}/Alt Ordner/Alte Notiz.md`, "Neu");
    expect(res.isError).toBeFalsy();
    expect(await bundle.read(`${BUNDLE_ROOT}/Alt Ordner/Alte Notiz.md`)).toContain("## Neu");
  });

  it("refuses a name taken in the inbox instead of writing into the waiting note", async () => {
    const first = await create("summary.md", "Erster");
    expect(first.isError).toBeFalsy();
    const waiting = `${BUNDLE_ROOT}/inbox/summary.md`;
    const before = await bundle.read(waiting);

    // This section must not go into the first agent's note.
    const second = await create("internal/tmp/summary.md", "Zweiter");
    expect(second.isError).toBe(true);
    expect(errorOf(second)).toEqual({
      reason: "inbox_name_taken",
      params: { file: waiting, suggestion: "summary-2.md" },
    });
    expect(await bundle.read(waiting)).toBe(before);

    // The other side: the waiting note named by its own path takes the
    // section, and the suggested name makes a new note.
    expect((await create(waiting, "Dritter")).isError).toBeFalsy();
    expect(await bundle.read(waiting)).toContain("## Dritter");
    const third = await create("summary-2.md", "Zweiter");
    expect(third.structuredContent?.file).toBe(`${BUNDLE_ROOT}/inbox/summary-2.md`);
  });

  it("an import follows the rule, also onto a path that exists", async () => {
    const md = "# Über uns\n\nText.\n";
    const refused = await call("human", "import_note", {
      file: `${BUNDLE_ROOT}/Alt Ordner/Alte Notiz.md`,
      markdown: md,
      classification: "internal",
      target_bundle: BUNDLE_ROOT,
    });
    expect(errorOf(refused)).toEqual({
      reason: "file_name_invalid",
      params: { name: "Alte Notiz.md", suggestion: "alte-notiz.md" },
    });
    const ok = await call("human", "import_note", {
      file: "ueber_uns.md",
      markdown: md,
      classification: "internal",
      target_bundle: BUNDLE_ROOT,
    });
    expect(ok.isError).toBeFalsy();
  });
});

/**
 * `index.md` and `log.md` are reserved (OKF): no list and no search shows
 * them, so a note under such a name disappeared although the write reported
 * success.
 */
describe("a reserved name is refused for a new note", () => {
  const importAs = (file: string) =>
    call("human", "import_note", {
      file,
      markdown: "# Changes\n\nText.\n",
      classification: "internal",
      target_bundle: BUNDLE_ROOT,
    });

  // The test repository holds an `index.md` at the root and one in the
  // bundle: adding a section to it is refused with the same reason.
  it("at the import and for a new note, with another name; nothing is written", async () => {
    const head = await bundle.git(["rev-parse", "HEAD"]);
    for (const [name, suggestion] of [
      ["log.md", "log-note.md"],
      ["index.md", "index-note.md"],
    ] as const) {
      const expected = { reason: "file_name_reserved", params: { name, suggestion } };
      expect(errorOf(await importAs(`some/folder/${name}`))).toEqual(expected);
      expect(errorOf(await create(name))).toEqual(expected);
      expect(errorOf(await create(`${BUNDLE_ROOT}/${name}`))).toEqual(expected);
    }
    expect(await bundle.git(["rev-parse", "HEAD"])).toBe(head);
    // The other side: the suggested name works.
    const ok = await importAs("log-note.md");
    expect(ok.isError).toBeFalsy();
    expect(ok.structuredContent?.file).toBe(`${BUNDLE_ROOT}/inbox/log-note.md`);
  });
});

describe("a new folder's name follows the rule (ADR 0063)", () => {
  async function waiting(): Promise<string> {
    const res = await create("ablegen.md");
    expect(res.isError).toBeFalsy();
    return String(res.structuredContent?.file);
  }

  it("file_note refuses a new folder outside the rule and takes an existing one as it is spelled", async () => {
    const from = await waiting();
    const refused = await call("human", "file_note", {
      from,
      to: `${BUNDLE_ROOT}/Neue Ablage`,
    });
    expect(errorOf(refused)).toEqual({
      reason: "folder_name_invalid",
      params: { name: "Neue Ablage", suggestion: "neue-ablage" },
    });
    expect(await exists(from)).toBe(true);

    // Exactly as spelled on disk: on macOS «ALT ORDNER» would reach the
    // same folder, and git would record a second spelling.
    const variant = await call("human", "file_note", {
      from,
      to: `${BUNDLE_ROOT}/ALT ORDNER`,
    });
    expect(errorOf(variant).reason).toBe("folder_name_invalid");

    const old = await call("human", "file_note", {
      from,
      to: `${BUNDLE_ROOT}/Alt Ordner`,
    });
    expect(old.isError).toBeFalsy();
    expect(await exists(`${BUNDLE_ROOT}/Alt Ordner/ablegen.md`)).toBe(true);
  });

  it("file_note takes a new folder inside the rule", async () => {
    const from = await waiting();
    const res = await call("human", "file_note", {
      from,
      to: `${BUNDLE_ROOT}/neue_ablage/2026`,
    });
    expect(res.isError).toBeFalsy();
    expect(await exists(`${BUNDLE_ROOT}/neue_ablage/2026/ablegen.md`)).toBe(true);
  });

  it("supersede_note refuses a new folder outside the rule", async () => {
    const from = await waiting();
    const refused = await call("human", "supersede_note", {
      from,
      to: `${BUNDLE_ROOT}/Neue Ablage`,
      dry_run: true,
    });
    expect(errorOf(refused).reason).toBe("folder_name_invalid");
    const ok = await call("human", "supersede_note", {
      from,
      to: `${BUNDLE_ROOT}/neue-ablage`,
      dry_run: true,
    });
    expect(errorOf(ok).reason).not.toBe("folder_name_invalid");
  });

  it("create_bundle refuses a new folder outside the rule", async () => {
    const refused = await call("human", "create_bundle", {
      path: "Neue Projekte",
      maintainers: ["everyone"],
    });
    expect(errorOf(refused)).toEqual({
      reason: "folder_name_invalid",
      params: { name: "Neue Projekte", suggestion: "neue-projekte" },
    });
    const ok = await call("human", "create_bundle", {
      path: "neue_projekte",
      maintainers: ["everyone"],
    });
    expect(ok.isError).toBeFalsy();
  });
});

describe("the helpers of the rule", () => {
  it("a numbered name stays within 60 characters", () => {
    const long = `a/${"x".repeat(60)}.md`;
    expect(numberedName(long, 2)).toBe(`a/${"x".repeat(58)}-2.md`);
    expect(numberedName("a/b.md", 10)).toBe("a/b-10.md");
    // A separator left at the cut is dropped.
    expect(numberedName(`${"x".repeat(57)}_yy.md`, 2)).toBe(`${"x".repeat(57)}-2.md`);
  });

  it("listDirs names the folders as they are spelled, and [] for none", async () => {
    const dir = await mkdtemp(join(tmpdir(), "taflux-dirs-"));
    try {
      await mkdir(join(dir, "Alt Ordner"));
      await mkdir(join(dir, "neu"));
      await mkdir(join(dir, ".git"));
      await writeFile(join(dir, "datei.md"), "x", "utf8");
      const fs = new BundleFileSystem(dir);
      expect(await fs.listDirs("")).toEqual(["Alt Ordner", "neu"]);
      expect(await fs.listDirs("fehlt")).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
