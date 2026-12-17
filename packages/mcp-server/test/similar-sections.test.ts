import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { makeBundle, connectAs, noteText, REPO_MD, type Bundle } from "./helpers.js";

/**
 * `similar_sections` (ADR 0075): the list «Ähnlich» of the editor's panel
 * «Zusammenhang». It keeps to the reader circle as search_knowledge does,
 * leaves the section itself out, writes no line into the log of deliveries
 * (a person reading is no delivery, ADR 0040), and an agent is not offered
 * it.
 */

function structured(res: unknown): Record<string, unknown> {
  return (res as { structuredContent: Record<string, unknown> }).structuredContent;
}

const ROLES = `---\ntype: schema\ngroups:\n  menschen: [human]\n  geschaeftsleitung: [chefin]\n---\n\n# Roles\n`;

const OWN = noteText({
  title: "Zebra own",
  body: "## Zebra crossing {#sec-0c0d01}\n\nZebra crossing rules at the site entrance.",
  sections: [{ id: "sec-0c0d01" }],
});
const NEAR = noteText({
  title: "Zebra near",
  body: "## Zebra crossing paint {#sec-0c0d02}\n\nZebra crossing paint and its rules.",
  sections: [{ id: "sec-0c0d02" }],
});
const HIDDEN = noteText({
  title: "Zebra hidden",
  body: "## Zebra crossing secret {#sec-0c0d03}\n\nZebra crossing rules for the board.",
  sections: [{ id: "sec-0c0d03" }],
});

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "roles"]);
  const { client, close } = await connectAs(bundle.root, "human");
  for (const [path, readers] of [
    ["open", ["everyone"]],
    // Readable by a group the editor's human is not in.
    ["board", ["geschaeftsleitung"]],
  ] as const) {
    const res = await client.callTool({
      name: "create_bundle",
      arguments: { path, readers: [...readers], maintainers: [...readers] },
    });
    expect((res as { isError?: boolean }).isError).not.toBe(true);
  }
  await close();
  await bundle.write("open/own.md", OWN);
  await bundle.write("open/near.md", NEAR);
  await bundle.write("board/hidden.md", HIDDEN);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "zebra notes"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

async function deliveryLines(): Promise<number> {
  const dir = join(bundle.root, ".taflux", "audit");
  let n = 0;
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    const text = await readFile(join(dir, f), "utf8").catch(() => "");
    n += text.split("\n").filter((l) => l.includes('"kind":"delivery"')).length;
  }
  return n;
}

describe("similar_sections (ADR 0075)", () => {
  it("lists similar sections the person may read, without the section itself and without a delivery line", async () => {
    const before = await deliveryLines();
    const { client, close } = await connectAs(bundle.root, "human");
    const res = await client.callTool({
      name: "similar_sections",
      arguments: {
        query: "Zebra crossing rules at the site entrance",
        except: { file: "open/own.md", section_id: "sec-0c0d01" },
      },
    });
    await close();
    const hits = structured(res)["hits"] as { file: string; section_id: string }[];
    const ids = hits.map((h) => h.section_id);
    expect(ids).toContain("sec-0c0d02");
    expect(ids).not.toContain("sec-0c0d01");
    // A bundle the person may not read stays out, as in search_knowledge.
    expect(ids).not.toContain("sec-0c0d03");
    expect(await deliveryLines()).toBe(before);
  });

  it("is not offered to an agent", async () => {
    const { client, close } = await connectAs(bundle.root, "agent");
    const { tools } = await client.listTools();
    await close();
    expect(tools.map((t) => t.name)).not.toContain("similar_sections");
    expect(tools.map((t) => t.name)).toContain("search_knowledge");
  });
});
