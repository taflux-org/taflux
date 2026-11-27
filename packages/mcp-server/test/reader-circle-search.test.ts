import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  makeBundle,
  connectAs,
  noteText,
  REPO_MD,
  type Bundle,
} from "./helpers.js";

/**
 * The reader circle reaches the search (Meilenstein 5, 2026-11-16).
 *
 * Before: `readers` in a bundle manifest was checked when an inclusion or a
 * reference was committed, but `search_knowledge` returned sections from
 * every bundle — an agent found what a bundle declared readable by people
 * only. The demo promised the opposite ("Was ein Bundle nur dieser Gruppe
 * zeigt, liest kein Agent", in the roles of the older demo, removed
 * 2026-11-18).
 *
 * The principal is the server-set actor (`agent` / `human`) until people
 * sign in; the groups come from `schema/roles.md`.
 */

function structured(res: unknown): Record<string, unknown> {
  return (res as { structuredContent: Record<string, unknown> })
    .structuredContent;
}

const ROLES = `---\ntype: schema\ngroups:\n  menschen: [human]\n---\n\n# Roles\n`;

const PERSONAL = noteText({
  title: "Zebra personal",
  body: "## Zebra handbook {#sec-0a0b01}\n\nZebra crossing notes for people only.",
  sections: [{ id: "sec-0a0b01" }],
});
const OPEN = noteText({
  title: "Zebra open",
  body: "## Zebra guide {#sec-0a0b02}\n\nZebra crossing notes for everyone.",
  sections: [{ id: "sec-0a0b02" }],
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
    ["internal", ["everyone"]],
    ["personal", ["menschen"]],
    ["open", ["everyone"]],
  ] as const) {
    const res = await client.callTool({
      name: "create_bundle",
      arguments: { path, readers: [...readers], maintainers: [...readers] },
    });
    expect((res as { isError?: boolean }).isError).not.toBe(true);
  }
  await close();
  await bundle.write("personal/zebra.md", PERSONAL);
  await bundle.write("open/zebra.md", OPEN);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "zebra notes"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

async function search(actor: "agent" | "human"): Promise<string[]> {
  const { client, close } = await connectAs(bundle.root, actor);
  const res = await client.callTool({
    name: "search_knowledge",
    arguments: { query: "zebra crossing notes" },
  });
  await close();
  const hits = structured(res)["hits"] as { file: string }[];
  return hits.map((h) => h.file);
}

describe("search_knowledge keeps to the reader circle", () => {
  it("an agent does not find a bundle readable by people only, but finds the open one", async () => {
    const files = await search("agent");
    // The safe half.
    expect(files).not.toContain("personal/zebra.md");
    // The useful half: the open bundle is still there.
    expect(files).toContain("open/zebra.md");
  });

  it("the editor's human, a member of `menschen`, finds both", async () => {
    const files = await search("human");
    expect(files).toContain("personal/zebra.md");
    expect(files).toContain("open/zebra.md");
  });

  it("a changed reader circle applies to the next search, without rebuilding", async () => {
    // One connection throughout, so the agent's index is built once and
    // reused. Widen `personal` to everyone by editing the manifest, as the
    // settings page will; the next search sees it, because the list of
    // readable bundles is resolved per request, not stored in the index.
    const { client, close } = await connectAs(bundle.root, "agent");
    const files = async (): Promise<string[]> =>
      (
        structured(
          await client.callTool({
            name: "search_knowledge",
            arguments: { query: "zebra crossing notes" },
          }),
        )["hits"] as { file: string }[]
      ).map((h) => h.file);
    expect(await files()).not.toContain("personal/zebra.md");
    const manifest = await bundle.read("personal/.taflux.yaml");
    const widened = manifest.replace(
      /readers:\n(\s+)- menschen/,
      "readers:\n$1- everyone",
    );
    expect(widened).not.toBe(manifest);
    await bundle.write("personal/.taflux.yaml", widened);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "widen"]);
    expect(await files()).toContain("personal/zebra.md");
    await close();
  });
});

// Until 2026-11-18: «an included bundle the asker may not read is shown,
// not hidden (2026-11-17)». `projc` included `projd`; after `projd` was
// narrowed, the agent's search named the gap (`unreadable_includes`).
// Inclusions are retired (ADR 0017): `create_bundle` takes no `includes`,
// and a search has no gap of that kind to name. Asserted the other way
// round: the field is never written, and an `includes` argument creates
// nothing that would reach another bundle. Edges into unreadable bundles
// are counted instead (precedence.test.ts).
describe("inclusions are retired: no `unreadable_includes`, and `create_bundle` ignores `includes` (ADR 0017)", () => {
  it("after narrowing a bundle another one once included, the agent's search names no gap and reaches nothing there", async () => {
    const { client, close } = await connectAs(bundle.root, "human");
    for (const path of ["projd", "projc"]) {
      const res = await client.callTool({
        name: "create_bundle",
        arguments: {
          path,
          readers: ["everyone"],
          maintainers: ["everyone"],
          // Sent as a client written before 2026-11-18 would.
          ...(path === "projc" ? { includes: ["projd"] } : {}),
        },
      });
      expect((res as { isError?: boolean }).isError).not.toBe(true);
    }
    await close();
    expect(await bundle.read("projc/.taflux.yaml")).not.toContain("includes");
    const manifest = await bundle.read("projd/.taflux.yaml");
    const narrowed = manifest.replace(
      /readers:\n(\s+)- everyone/,
      "readers:\n$1- menschen",
    );
    expect(narrowed).not.toBe(manifest);
    await bundle.write("projd/.taflux.yaml", narrowed);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "narrow projd"]);

    for (const actor of ["agent", "human"] as const) {
      const c = await connectAs(bundle.root, actor);
      const res = (await c.client.callTool({
        name: "search_knowledge",
        arguments: { query: "zebra crossing notes" },
      })) as {
        structuredContent: Record<string, unknown>;
        content: { text: string }[];
      };
      await c.close();
      expect(res.structuredContent).not.toHaveProperty("unreadable_includes");
      expect(res.content[0]!.text).not.toContain("included by");
      if (actor === "agent") {
        const files = (res.structuredContent["hits"] as { file: string }[]).map(
          (h) => h.file,
        );
        expect(files.filter((f) => f.startsWith("projd/"))).toEqual([]);
      }
    }
  });
});
