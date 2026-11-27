import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makeBundle, connectAs, REPO_MD, type Bundle } from "./helpers.js";

/**
 * The title of a note (decided 2026-11-13): decided by the caller when a
 * note is created (`create_section` with `note_title`), changed with
 * `set_note_title`, and never the same as the note's first heading. Until
 * then a new file silently took its first heading as its title, and the
 * page said it twice («Stand» above «Stand»).
 *
 * Fixture: internal/guidelines/auth-service.md, titled «Auth Service», first
 * heading «Overview».
 */

const AUTH = "internal/guidelines/auth-service.md";

type S = Record<string, unknown>;
const structured = (res: unknown): S =>
  (res as { structuredContent: S }).structuredContent;
const isError = (res: unknown): boolean =>
  (res as { isError?: boolean }).isError === true;
const reason = (res: unknown): unknown =>
  (structured(res)["error"] as S | undefined)?.["reason"];
const titleLine = (md: string): string | undefined =>
  md
    .split("---")[1]!
    .split("\n")
    .find((l) => l.startsWith("title:"));

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
});
afterEach(async () => {
  await bundle.cleanup();
});

const NEW = {
  file: "internal/tmp/neu.md",
  title: "Stand",
  body: "Die Gespräche laufen.",
  type: "guideline",
  classification: "internal",
};

describe("create_section: a new note's title is decided, not copied", () => {
  it("refuses to create a note without `note_title`, and writes nothing", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await client.callTool({
      name: "create_section",
      arguments: NEW,
    });
    expect(isError(res)).toBe(true);
    expect(reason(res)).toBe("note_title_required");
    expect(JSON.stringify(res)).toContain("note_title");
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    await close();
  });

  it("an empty title is the decision «none»: the header has no title", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: { ...NEW, note_title: "" },
    });
    expect(isError(res)).toBe(false);
    const md = await bundle.read(structured(res)["file"] as string);
    expect(titleLine(md)).toBeUndefined();
    expect(md).toContain("Stand");
    await close();
  });

  it("stores a title of its own", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: { ...NEW, note_title: "Projekt Nordlicht" },
    });
    expect(structured(res)["note_title"]).toEqual({
      stored: "Projekt Nordlicht",
    });
    const md = await bundle.read(structured(res)["file"] as string);
    expect(titleLine(md)).toBe("title: Projekt Nordlicht");
    await close();
  });

  it("does not store a title equal to the heading, and says so", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: { ...NEW, note_title: "  stand " },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["note_title"]).toEqual({
      dropped: "same_as_heading",
    });
    expect(JSON.stringify(res)).toContain("title was NOT stored");
    const md = await bundle.read(structured(res)["file"] as string);
    expect(titleLine(md)).toBeUndefined();
    await close();
  });

  it("on an existing note `note_title` changes nothing", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const res = await client.callTool({
      name: "create_section",
      arguments: { ...NEW, file: AUTH, note_title: "Anderer Titel" },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["note_title"]).toBeUndefined();
    expect(titleLine(await bundle.read(AUTH))).toBe("title: Auth Service");
    await close();
  });
});

describe("set_note_title", () => {
  it("sets a title in one commit, for an agent as for a person", async () => {
    for (const actor of ["agent", "human"] as const) {
      const { client, close } = await connectAs(bundle.root, actor);
      const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
      const res = await client.callTool({
        name: "set_note_title",
        arguments: { file: AUTH, title: `Authentifizierung (${actor})` },
      });
      expect(isError(res)).toBe(false);
      expect(structured(res)["title"]).toBe(`Authentifizierung (${actor})`);
      expect(titleLine(await bundle.read(AUTH))).toBe(
        `title: Authentifizierung (${actor})`,
      );
      expect((await bundle.git(["rev-parse", "HEAD~1"])).trim()).toBe(head);
      await close();
    }
  });

  it("an empty text removes the title", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "set_note_title",
      arguments: { file: AUTH, title: "" },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["title"]).toBeUndefined();
    expect(titleLine(await bundle.read(AUTH))).toBeUndefined();
    await close();
  });

  it("a title equal to the first heading is not stored; the old one goes", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "set_note_title",
      arguments: { file: AUTH, title: "overview" },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["dropped"]).toBe("same_as_heading");
    expect(titleLine(await bundle.read(AUTH))).toBeUndefined();
    await close();
  });

  it("the same title again writes nothing", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const res = await client.callTool({
      name: "set_note_title",
      arguments: { file: AUTH, title: "Auth Service" },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["commit"]).toBeUndefined();
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    await close();
  });

  it("refuses a title of two lines", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "set_note_title",
      arguments: { file: AUTH, title: "Erste\nZweite" },
    });
    expect(isError(res)).toBe(true);
    expect(reason(res)).toBe("note_title_invalid");
    await close();
  });
});
