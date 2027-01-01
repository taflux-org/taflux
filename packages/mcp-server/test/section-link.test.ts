import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkedTitle } from "../src/operations/section-link.js";
import { buildServer, readConfig } from "../src/server.js";
import { type Bundle, confirmedBy, makeBundle, noteText } from "./helpers.js";

/**
 * Every section an agent gets carries its address in the editor (ADR 0135),
 * in the data and as a link in the text. That the editor opens this address:
 * packages/editor, the tests of `route.ts`.
 */

const TEXT = "Every ladder is checked once a year.";
const AT = { file: "internal/site.md", section_id: "sec-aa0001" };
const URL_OF_IT = "https://taflux.example.com/#/note/sec-aa0001";

let bundle: Bundle;
const closing: (() => Promise<void>)[] = [];

async function call(editorBaseUrl: string | undefined, name: string, args: Record<string, unknown>) {
  const server = buildServer({
    currentPerson: () => ({ id: "laura", name: "Laura", groups: [] }),
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    shortData: true,
    ...(editorBaseUrl ? { editorBaseUrl } : {}),
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "section-link-test", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  closing.push(async () => {
    await client.close();
    await server.close();
  });
  const res = (await client.callTool({ name, arguments: args })) as unknown as {
    content: { text: string }[];
    structuredContent: Record<string, { section_id: string; url?: string }[]>;
  };
  return { text: res.content.map((c) => c.text).join("\n"), data: res.structuredContent };
}

beforeAll(async () => {
  bundle = await makeBundle();
  await bundle.write("internal/.taflux.yaml", "bundle_id: bnd_a1b2c3\nreaders:\n  - everyone\n");
  await bundle.write(
    AT.file,
    noteText({
      title: "Site",
      body: `## Ladder {#${AT.section_id}}\n\n${TEXT}`,
      sections: [{ id: AT.section_id, verified: [confirmedBy(TEXT, "2026-05-01T09:00:00Z")] }],
    }),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-qm", "seed"]);
}, 60_000);
afterAll(async () => {
  for (const close of closing) await close();
  await bundle.cleanup();
});

describe("the link to a section", () => {
  it("comes with a search and with read_sections, in the data and in the text", async () => {
    const found = await call("https://taflux.example.com/", "search_knowledge", { query: "ladder" });
    expect(found.data.hits?.[0]).toMatchObject({ section_id: AT.section_id, url: URL_OF_IT });
    // The whole way through the server: the text only once (ADR 0136).
    expect(found.text).toContain(TEXT);
    expect(JSON.stringify(found.data)).not.toContain(TEXT);
    expect(found.text).toContain(`[Ladder](${URL_OF_IT}) [${AT.file}#${AT.section_id}]`);
    expect(found.text).toContain("[title](https://taflux.example.com/#/note/sec-…)");

    const read = await call("https://taflux.example.com", "read_sections", { sections: [AT] });
    expect(read.data.sections?.[0]?.url).toBe(URL_OF_IT);
    expect(read.text).toContain(`[Ladder](${URL_OF_IT})`);
    expect(read.text).toContain("[title](https://taflux.example.com/#/note/sec-…)");
  });

  it("is missing everywhere without the address of the editor", async () => {
    for (const [name, args] of [
      ["search_knowledge", { query: "ladder" }],
      ["read_sections", { sections: [AT] }],
    ] as const) {
      const a = await call(undefined, name, args);
      expect(a.text).toContain(TEXT);
      expect(a.text + JSON.stringify(a.data)).not.toMatch(/#\/note\/|"url"|by its link/);
    }
  });

  it("cannot be ended or led elsewhere by a title", () => {
    expect(linkedTitle("A](http://evil.test) [B", "http://e/#/note/sec-aa0001")).toBe(
      "[A\\](http://evil.test) \\[B](http://e/#/note/sec-aa0001)",
    );
  });

  it("is refused at the start with something that is no web address", () => {
    const env = { TAFLUX_BUNDLE_ROOT: "/b", TAFLUX_GIT_AUTHOR_NAME: "t", TAFLUX_GIT_AUTHOR_EMAIL: "t@t" };
    expect(() => readConfig({ ...env, TAFLUX_EDITOR_BASE_URL: "localhost:8848" })).toThrow(/TAFLUX_EDITOR_BASE_URL/);
  });
});
