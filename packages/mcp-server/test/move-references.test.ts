import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { cpSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

import { buildServer } from "../src/server.js";
import { KGI_ALL } from "./helpers.js";

/**
 * Moving a note takes its references along (decided 2026-11-09). Before, any
 * edge or link pointing at a note refused the move. Now every one in another
 * file gets the new address in the same commit; the move is refused only
 * where a rewritten referring file would not pass its gate. Until
 * 2026-11-18 also where its bundle did not include the new place;
 * inclusions are retired (ADR 0017), a reference may point into any bundle.
 *
 * Against the demo tree «Ingenieurbüro» (built once per run,
 * kgi-tree.global-setup.ts; until 2026-11-18 the older demo,
 * `docs/example-repo`).
 *
 * Added for these tests (beforeEach): a note `normen/querverweis.md` with a
 * bundle-relative link to the fire norm (`/brandschutznorm.md#…`), and an
 * edge «betrifft» from project A's state to it.
 */

const EXAMPLE = inject("kgiTree");
/** The note that moves (added in beforeEach). */
const SPESEN = "normen/querverweis.md";
/** Project A's state: holds the edge to it. */
const KUNDE = "projekte/projekt-a/stand.md";
/** The fire norm: linked from SPESEN, pointed at from `brandschutz`. */
const REISEN = "normen/brandschutznorm.md";
const REISEN_SECTION = "sec-3495c2";
const NORMEN_ID = "bnd_1c0002";
const BRANDSCHUTZ_ID = "bnd_1c0004";
let SPESEN_SECTION = "";

let root: string;
const read = (file: string) => readFileSync(join(root, file), "utf8");
const head = () =>
  execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "taflux-move-"));
  cpSync(EXAMPLE, root, { recursive: true });
  execSync(
    "git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init",
    { cwd: root },
  );
  // The note that moves: in `normen`, with a bundle-relative link to the
  // fire norm, and pointed at from project A.
  const h = await human();
  const made = await h.call("create_section", {
    file: "querverweis.md",
    target_bundle: "normen",
    note_title: "Querverweis",
    title: "Verweis",
    body: `Siehe [Rauchabzug](/brandschutznorm.md#${REISEN_SECTION}).`,
    type: "guideline",
    classification: "internal",
  });
  expect(made.isError).toBeFalsy();
  SPESEN_SECTION = made.structuredContent!["section_id"] as string;
  const filed = await h.call("file_note", {
    from: made.structuredContent!["file"],
    to: "normen",
  });
  expect(filed.structuredContent!["to"]).toBe(SPESEN);
  const edge = await h.call("set_relation", {
    file: KUNDE,
    section_id: "sec-62ede7",
    rel: "betrifft",
    target: `${NORMEN_ID}:${SPESEN_SECTION}`,
    note: "Ansatz im Projekt vereinbart.",
  });
  expect(edge.isError, JSON.stringify(edge.structuredContent)).toBeFalsy();
  await h.close();
});
afterEach(() => {
  rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
});

async function human() {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor: "human",
    // The demo needs sign-in: a person who reads and changes everywhere.
    currentPerson: () => KGI_ALL,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  return {
    call: async (name: string, args: Record<string, unknown>) =>
      (await c.callTool({ name, arguments: args })) as {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
      },
    close: async () => {
      await c.close();
      await server.close();
    },
  };
}

const trustOf = async (
  h: Awaited<ReturnType<typeof human>>,
  file: string,
  id: string,
): Promise<string> => {
  const note = await h.call("read_note", { file });
  const sec = (
    note.structuredContent!["sections"] as {
      id: string;
      derived: { trust: string };
    }[]
  ).find((s) => s.id === id)!;
  return sec.derived.trust;
};

describe("a move takes the references along", () => {
  it("rewrites the edge in another bundle and the note's own bundle-relative link, in one commit", async () => {
    const h = await human();
    expect(read(KUNDE)).toContain(`to: ${NORMEN_ID}:${SPESEN_SECTION}`);
    const commits = Number(
      execSync("git rev-list --count HEAD", { cwd: root, encoding: "utf8" }),
    );

    const res = await h.call("file_note", {
      from: SPESEN,
      to: "brandschutz",
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent!["to"]).toBe("brandschutz/querverweis.md");
    expect(res.structuredContent!["retargeted"]).toBe(1);

    // The far edge now names the new bundle; nothing else of it changed.
    expect(read(KUNDE)).toContain(`to: ${BRANDSCHUTZ_ID}:${SPESEN_SECTION}`);
    expect(read(KUNDE)).toContain("Ansatz im Projekt vereinbart.");
    // The moved note's own `/brandschutznorm.md#…` link would now point
    // into `brandschutz`: it names `normen` by its id instead.
    const moved = read("brandschutz/querverweis.md");
    expect(moved).toContain(`[Rauchabzug](${NORMEN_ID}:${REISEN_SECTION})`);
    expect(existsSync(join(root, SPESEN))).toBe(false);
    // One commit for all of it.
    expect(
      Number(
        execSync("git rev-list --count HEAD", { cwd: root, encoding: "utf8" }),
      ),
    ).toBe(commits + 1);
    const changed = execSync("git show --name-only --format= HEAD", {
      cwd: root,
      encoding: "utf8",
    });
    expect(changed).toContain(KUNDE);
    expect(changed).toContain("brandschutz/querverweis.md");
    await h.close();
  }, 30_000);

  it("a confirmed section stays confirmed: the edge changed address, not meaning", async () => {
    const h = await human();
    const trustBefore = await trustOf(h, KUNDE, "sec-62ede7");
    const res = await h.call("file_note", {
      from: SPESEN,
      to: "brandschutz",
    });
    expect(res.isError).toBeFalsy();
    expect(await trustOf(h, KUNDE, "sec-62ede7")).toBe(trustBefore);
    // The section holding the rewritten edge was not reopened.
    const reopened =
      (res.structuredContent!["reopened"] as string[] | undefined) ?? [];
    expect(reopened).toEqual([]);
    await h.close();
  }, 30_000);

  // Kept from before 2026-11-18, with a new reason. Then: the referring
  // bundles (`brandschutz`, `normen`) did not include project A. Inclusions
  // are retired (ADR 0017), but the move is still refused: project A is
  // narrower than both, and a reference rewritten there would tell their
  // readers where the norm went (everyReaderCanFollow; the same promise as
  // supersede_note's placeholder). A person may still set such an edge on
  // purpose (precedence.test.ts).
  it("refuses when a referring note's readers could not all follow the new place, and writes nothing", async () => {
    const h = await human();
    const was = head();
    const res = await h.call("file_note", {
      from: REISEN,
      to: "projekte/projekt-a",
    });
    expect(res.isError).toBe(true);
    const text = JSON.stringify(res);
    expect(text).toContain("brandschutz/entrauchung.md#");
    expect(text).toContain(`${SPESEN}#`);
    expect(text).toContain("file_referenced");
    // The refusal names the way out: superseding is one tool.
    expect(text).toContain("supersede_note");
    expect(head()).toBe(was);
    expect(existsSync(join(root, REISEN))).toBe(true);
    await h.close();
  }, 30_000);

  // Until 2026-11-18: «refuses when only a LINK may not point at the new
  // place (2026-11-11)» — `normen` did not include `brandschutz`, so its
  // link could not follow. Links are checked like edges, and both may point
  // anywhere now (ADR 0017); the link is rewritten, not left behind.
  it("a LINK follows like an edge (2026-11-11, ADR 0017)", async () => {
    const h = await human();
    const res = await h.call("file_note", {
      from: REISEN,
      to: "brandschutz",
    });
    expect(res.isError, JSON.stringify(res.structuredContent)).toBeFalsy();
    expect(read(SPESEN)).not.toContain(`](/brandschutznorm.md#${REISEN_SECTION})`);
    expect(read(SPESEN)).toContain(`(${BRANDSCHUTZ_ID}:${REISEN_SECTION})`);
    await h.close();
  }, 30_000);
});
