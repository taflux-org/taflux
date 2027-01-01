import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { takenIds, withUniqueIds } from "../src/operations/unique-ids.js";
import { type Bundle, CONFIRMER, connect, connectAs, makeBundle, noteText, REPO_MD } from "./helpers.js";

/**
 * Links by OKF v0.3 on the write path, the address `taflux://…` in the
 * tools, and ids unique in the whole base (ADR 0098, ADR 0099;
 * docs/graveyard/entwurf/okf-links.md#tfx-2a9d4f6). Each test checks both sides of its
 * rule.
 *
 * Two bundles: alpha (with a note in a subfolder) and beta.
 */

const KUNDE = "alpha/projekte/kunde.md";
const REGELN = "alpha/regeln.md";
const NAH = "alpha/projekte/regeln.md";
const FREMD = "beta/fremd.md";

let bundle: Bundle;

// `human_on_doubt`: an agent may rewrite the text (as a proposal).
const note = (title: string, id: string, text: string) =>
  noteText({ title, body: `## ${title} {#${id}}\n\n${text}`, sections: [{ id, curation: "human_on_doubt" }] });

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  for (const [path, id] of [
    ["alpha", "bnd_a1a1a1"],
    ["beta", "bnd_b2b2b2"],
  ] as const) {
    await bundle.write(
      `${path}/.taflux.yaml`,
      `bundle_id: ${id}\nreaders:\n  - everyone\nmaintainers:\n  - everyone\n`,
    );
  }
  await bundle.write(KUNDE, note("Kunde", "sec-a002", "Der Kunde."));
  await bundle.write(REGELN, note("Regel", "sec-a001", "Die Regel."));
  await bundle.write(NAH, note("Nahe Regel", "sec-a003", "Die nahe Regel."));
  await bundle.write(FREMD, note("Fremd", "sec-b001", "Fremd."));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "bundles"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

type Res = { isError?: boolean; structuredContent?: Record<string, unknown> };

async function call(name: string, args: Record<string, unknown>, actor?: "human"): Promise<Res> {
  const { client, close } = await (actor ? connectAs(bundle.root, actor) : connect(bundle.root));
  try {
    return (await client.callTool({ name, arguments: args })) as Res;
  } finally {
    await close();
  }
}

const reason = (r: Res): unknown => (r.structuredContent?.error as { reason?: string } | undefined)?.reason;

describe("write_section makes links unambiguous (E-L4)", () => {
  it("rewrites a path from the repository root, then from the folder, then by id; names each one", async () => {
    const body =
      `Siehe [Regel](${REGELN}#sec-a001), [nah](regeln.md#sec-a003), ` +
      `[fremd](#sec-b001) und [selbst](${KUNDE}#sec-a002).`;
    // By id the index answers where it can; without one, every file is read.
    await call("rebuild_index", {});
    const r = await call("write_section", { file: KUNDE, section_id: "sec-a002", body });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.rewritten_links).toEqual([
      { section_id: "sec-a002", from: `${REGELN}#sec-a001`, to: "/regeln.md#sec-a001" },
      { section_id: "sec-a002", from: "regeln.md#sec-a003", to: "/projekte/regeln.md#sec-a003" },
      { section_id: "sec-a002", from: "#sec-b001", to: "taflux://bnd_b2b2b2/sec-b001" },
      { section_id: "sec-a002", from: `${KUNDE}#sec-a002`, to: "#sec-a002" },
    ]);
    const text = await bundle.read(KUNDE);
    expect(text).toContain(
      "Siehe [Regel](/regeln.md#sec-a001), [nah](/projekte/regeln.md#sec-a003), " +
        "[fremd](taflux://bnd_b2b2b2/sec-b001) und [selbst](#sec-a002).",
    );

    // Read by OKF v0.3, every link points where the writer meant: the
    // mentions name the same sections.
    const rels = (await call("list_relations", { file: KUNDE, section_id: "sec-a002" })).structuredContent
      ?.relations as { rel: string; section_id: string }[];
    expect(
      rels
        .filter((x) => x.rel === "mentions")
        .map((x) => x.section_id)
        .sort(),
    ).toEqual(["sec-a001", "sec-a003", "sec-b001"]);
  });

  it("leaves a link to an unknown target and the former bnd_…:sec-… as they are", async () => {
    const body = "Siehe [weg](nirgends.md#sec-ffff) und [alt](bnd_b2b2b2:sec-b001).";
    const r = await call("write_section", { file: KUNDE, section_id: "sec-a002", body });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.rewritten_links).toEqual([]);
    expect(await bundle.read(KUNDE)).toContain(body);
  });

  // base_body is compared without the addresses of links: a writer that
  // sends its own text back is not told someone else changed it, though
  // taflux rewrote a link (E-L4). Other wording still is.
  it("takes the writer's own text as base_body after a rewrite; refuses other wording", async () => {
    const first = `Siehe [Regel](${REGELN}#sec-a001).`;
    expect(
      (await call("write_section", { file: KUNDE, section_id: "sec-a002", body: first }, "human")).isError,
    ).toBeFalsy();
    const again = await call(
      "write_section",
      { file: KUNDE, section_id: "sec-a002", body: "Neu.", base_body: first },
      "human",
    );
    expect(again.isError, JSON.stringify(again)).toBeFalsy();
    const stale = await call(
      "write_section",
      {
        file: KUNDE,
        section_id: "sec-a002",
        body: "Neuer.",
        base_body: "Siehe [die Regel](/regeln.md#sec-a001).",
      },
      "human",
    );
    expect(stale.isError).toBe(true);
    expect(reason(stale)).toBe("section_changed");
  });

  it("create_section makes the links of the new text unambiguous, too", async () => {
    const r = await call("create_section", {
      file: KUNDE,
      title: "Neu",
      body: `Nach [Regel](${REGELN}#sec-a001).`,
      classification: "internal",
      type: "guideline",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(r.structuredContent?.rewritten_links).toEqual([
      {
        section_id: r.structuredContent?.section_id,
        from: `${REGELN}#sec-a001`,
        to: "/regeln.md#sec-a001",
      },
    ]);
  });
});

describe("the tools take the taflux address, not the former form (E-L3)", () => {
  it("set_relation refuses bnd_…:sec-… with reference_invalid and stores taflux://…", async () => {
    const { client, close } = await connectAs(bundle.root, "human", { person: CONFIRMER });
    try {
      const old = (await client.callTool({
        name: "set_relation",
        arguments: { file: KUNDE, section_id: "sec-a002", rel: "see_also", target: "bnd_b2b2b2:sec-b001" },
      })) as Res;
      expect(old.isError).toBe(true);
      expect(reason(old)).toBe("reference_invalid");
      expect(JSON.stringify(old)).toContain("taflux://bnd_…/sec-…");

      const neu = (await client.callTool({
        name: "set_relation",
        arguments: { file: KUNDE, section_id: "sec-a002", rel: "see_also", target: "taflux://bnd_b2b2b2/sec-b001" },
      })) as Res;
      expect(neu.isError, JSON.stringify(neu)).toBeFalsy();
      expect(await bundle.read(KUNDE)).toMatch(/type: see_also, to: taflux:\/\/bnd_b2b2b2\/sec-b001/);
    } finally {
      await close();
    }
  });
});

describe("ids unique in the whole base (ADR 0099)", () => {
  // The library sees one file; the write path asks which candidates are
  // taken anywhere. Without a directory it reads every file.
  it("an id taken in another file moves on; a free one is kept", async () => {
    const fs = new BundleFileSystem(bundle.root);
    expect([...(await takenIds(fs, ["sec-b001", "sec-ffff"]))]).toEqual(["sec-b001"]);
    const pass = (first: string, second: string) => (ids: { reserved: ReadonlySet<string>; drawn: string[] }) => {
      ids.drawn.push(first, second);
      return ids.reserved.has(first) ? second : first;
    };
    expect(await withUniqueIds(fs, pass("sec-b001", "sec-b00c"))).toBe("sec-b00c");
    expect(await withUniqueIds(fs, pass("sec-ffff", "sec-fffe"))).toBe("sec-ffff");
  });

  it("a section created by a tool gets an id no other file has", async () => {
    const r = await call("create_section", {
      file: FREMD,
      title: "Zweiter",
      body: "Zwei.",
      classification: "internal",
      type: "guideline",
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    const id = String(r.structuredContent?.section_id);
    expect(id).toMatch(/^sec-[0-9a-f]{4,}$/);
    for (const f of [KUNDE, REGELN, NAH]) expect(await bundle.read(f)).not.toContain(`{#${id}}`);
  });
});
