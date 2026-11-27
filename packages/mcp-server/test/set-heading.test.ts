import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  makeBundle,
  connect,
  connectAs,
  REPO_MD,
  type Bundle,
  sectionOf,
} from "./helpers.js";

/**
 * set_heading: title and level of a heading, preview first, then one commit.
 * Fixture: two h2 sections; sec-a01f22 is confirmed and human_only,
 * sec-b1e8d4 unconfirmed and human_on_doubt.
 */

const AUTH = "internal/guidelines/auth-service.md";

type S = Record<string, unknown>;
const structured = (res: unknown): S =>
  (res as { structuredContent: S }).structuredContent;
const isError = (res: unknown): boolean =>
  (res as { isError?: boolean }).isError === true;

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("set_heading — preview, then write", () => {
  it("without confirm it only previews: nothing written, no commit", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    const before = await bundle.read(AUTH);
    const res = await client.callTool({
      name: "set_heading",
      arguments: { file: AUTH, section_id: "sec-b1e8d4", level: 3 },
    });
    expect(isError(res)).toBe(false);
    const s = structured(res);
    expect(s["preview"]).toBe(true);
    expect(s["levels"]).toEqual([
      {
        section_id: "sec-b1e8d4",
        title: "Timeout configuration",
        from: 2,
        to: 3,
      },
    ]);
    // It becomes a child of the section before it.
    expect(s["parents"]).toEqual([
      {
        section_id: "sec-b1e8d4",
        title: "Timeout configuration",
        from: null,
        to: { section_id: "sec-a01f22", title: "Overview" },
      },
    ]);
    expect(await bundle.read(AUTH)).toBe(before);
    expect((await bundle.git(["rev-parse", "HEAD"])).trim()).toBe(head);
    await close();
  });

  it("with confirm it writes the level and the structure follows (no mirror to keep)", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "set_heading",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        level: 3,
        confirm: true,
      },
    });
    expect(isError(res)).toBe(false);
    expect(structured(res)["preview"]).toBe(false);
    expect(structured(res)["commit"]).toMatch(/^[0-9a-f]{7,}/);

    const md = await bundle.read(AUTH);
    expect(md).toContain("### Timeout configuration {#sec-b1e8d4}");
    // The body is untouched.
    expect(md).toContain("The client timeout is 30 seconds.");
    // Was: the level mirror in the meta file followed. The level lives in
    // the heading only; the header has nothing to follow.
    expect(md).not.toContain("level:");
    const rels = structured(
      await client.callTool({
        name: "list_relations",
        arguments: { file: AUTH, section_id: "sec-b1e8d4" },
      }),
    )["relations"] as { rel: string; target: string }[];
    expect(rels.find((r) => r.rel === "parent")?.target).toContain(
      "sec-a01f22",
    );
    const log = await bundle.git(["log", "-1", "--format=%s"]);
    expect(log).toContain("set_heading");
    await close();
  });

  it("renaming a confirmed section keeps the id and reopens its review", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const preview = structured(
      await client.callTool({
        name: "set_heading",
        arguments: {
          file: AUTH,
          section_id: "sec-a01f22",
          title: "Überblick",
        },
      }),
    );
    expect(preview["title"]).toEqual({ from: "Overview", to: "Überblick" });
    expect(preview["reopens"]).toEqual(["sec-a01f22"]);

    const res = await client.callTool({
      name: "set_heading",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        title: "Überblick",
        confirm: true,
      },
    });
    expect(isError(res)).toBe(false);
    expect(await bundle.read(AUTH)).toContain("## Überblick {#sec-a01f22}");
    // Reopened with its reason: the title is not in the text hash, and the
    // section now claims to be about something else.
    const state = structured(res)["state"] as {
      reopened: { reason: string };
      verified: unknown[];
    };
    expect(state.reopened.reason).toBe("heading");
    expect(state.verified).toHaveLength(1);
    expect((await sectionOf(bundle, AUTH, "sec-a01f22")).trust).toBe(
      "unconfirmed",
    );
    await close();
  });

  it("an agent may not rename a section maintained by humans", async () => {
    const { client, close } = await connect(bundle.root);
    const before = await bundle.read(AUTH);
    const res = await client.callTool({
      name: "set_heading",
      arguments: {
        file: AUTH,
        section_id: "sec-a01f22",
        title: "Machine title",
        confirm: true,
      },
    });
    expect(isError(res)).toBe(true);
    expect(JSON.stringify(structured(res))).toContain("maintained by humans");
    expect(await bundle.read(AUTH)).toBe(before);
    await close();
  });

  it("an agent may rename a section it may maintain", async () => {
    const { client, close } = await connect(bundle.root);
    const res = await client.callTool({
      name: "set_heading",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        title: "Timeouts",
        confirm: true,
      },
    });
    expect(isError(res)).toBe(false);
    expect(await bundle.read(AUTH)).toContain("## Timeouts {#sec-b1e8d4}");
    await close();
  });

  it("refuses when nothing changes, with a stable reason", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "set_heading",
      arguments: {
        file: AUTH,
        section_id: "sec-b1e8d4",
        title: "Timeout configuration",
        level: 2,
      },
    });
    expect(isError(res)).toBe(true);
    const err = structured(res)["error"] as { reason?: string };
    expect(err.reason).toBe("heading_unchanged");
    await close();
  });

  it("refuses a subtree that would leave levels 1–6", async () => {
    await bundle.write(
      AUTH,
      (await bundle.read(AUTH)) +
        "\n#### Deep {#sec-c0ffee}\n\nDeep text.\n\n###### Deepest {#sec-d0d0d0}\n\nx\n",
    );
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "deep"]);
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "set_heading",
      arguments: { file: AUTH, section_id: "sec-c0ffee", level: 5 },
    });
    expect(isError(res)).toBe(true);
    const err = structured(res)["error"] as {
      reason?: string;
      params?: Record<string, unknown>;
    };
    expect(err.reason).toBe("heading_level_subtree");
    expect(err.params?.["section"]).toBe("sec-d0d0d0");
    await close();
  });

  it("is offered to the agent and to the editor", async () => {
    for (const actor of ["agent", "human"] as const) {
      const { client, close } = await connectAs(bundle.root, actor);
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name)).toContain("set_heading");
      await close();
    }
  });
});
