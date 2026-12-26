import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type Person, resetRuntime } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { AUDIT_DIR, PERSON_AUDIT_DIR } from "../src/audit.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { buildServer } from "../src/server.js";
import { seenNow } from "./helpers.js";

/**
 * Every refusal of the decision point lands in the audit log (ADR 0021): only
 * refusals, without content. Both halves in each
 * test: the line is there with tool and reason, AND it holds no text of the
 * knowledge and (in the main log) no person.
 *
 * On the demo «Ingenieurbüro»: Petra (administration) may not read
 * `personal`; Martin (geschaeftsleitung) may.
 */

const person = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
const PETRA = person("petra.schmid");
const THOMAS = person("thomas.wyss");

let root: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-refusal-"));
  await cp(inject("kgiTree"), root, { recursive: true });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
});
afterEach(async () => {
  resetRuntime();
  await rm(root, { recursive: true, force: true });
});

async function call(who: Person, name: string, args: Record<string, unknown>) {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "human",
    currentPerson: () => who,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  try {
    return (await c.callTool({ name, arguments: args })) as {
      isError?: boolean;
    };
  } finally {
    await c.close();
    await server.close();
  }
}

async function lines(dir: string): Promise<Record<string, unknown>[]> {
  const path = join(root, dir);
  const files = await readdir(path).catch(() => [] as string[]);
  const out: Record<string, unknown>[] = [];
  for (const f of files.filter((x) => x.endsWith(".jsonl"))) {
    for (const l of (await readFile(join(path, f), "utf8")).split("\n")) {
      if (l.trim()) out.push(JSON.parse(l) as Record<string, unknown>);
    }
  }
  return out;
}
const refusals = async () => (await lines(AUDIT_DIR)).filter((l) => l.kind === "refusal");

describe("refusals of the decision point are logged", () => {
  it("reader groups: tool, reason and path; no text, no person", async () => {
    const r = await call(PETRA, "read_note", { file: "personal/loehne.md" });
    expect(r.isError).toBe(true);
    const log = await refusals();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      kind: "refusal",
      tool: "read_note",
      actor: "human",
      reason: "bundle_not_readable",
      params: { path: "personal/loehne.md" },
    });
    const raw = JSON.stringify(log);
    expect(raw).not.toContain("Lohn");
    expect(raw).not.toContain("petra");
  });

  it("role: logged as well", async () => {
    const r = await call(PETRA, "set_bundle_roles", {
      bundle: "brandschutz",
      four_eyes: true,
    });
    // Petra is the admin of the demo; Thomas is not.
    expect(r.isError).toBeFalsy();
    const t = await call(THOMAS, "set_bundle_roles", {
      bundle: "brandschutz",
      four_eyes: false,
    });
    expect(t.isError).toBe(true);
    expect(await refusals()).toEqual([
      expect.objectContaining({ tool: "set_bundle_roles", reason: "role_missing_admin" }),
    ]);
  });

  it("a refusal inside a tool (four-eyes) is logged the same way", async () => {
    await call(PETRA, "set_bundle_roles", { bundle: "brandschutz", four_eyes: true });
    const w = await call(THOMAS, "write_section", {
      file: "brandschutz/brandabschnitte.md",
      section_id: "sec-86ae",
      body: "Text von Thomas.",
    });
    expect(w.isError).toBeFalsy();
    const c = await call(THOMAS, "confirm_section", {
      file: "brandschutz/brandabschnitte.md",
      section_id: "sec-86ae",
      seen_hash: await seenNow(root, "brandschutz/brandabschnitte.md", "sec-86ae"),
    });
    expect(c.isError).toBe(true);
    const log = await refusals();
    expect(log).toEqual([
      expect.objectContaining({
        tool: "confirm_section",
        reason: "four_eyes_self",
        params: { section: "sec-86ae", file: "brandschutz/brandabschnitte.md" },
      }),
    ]);
    expect(JSON.stringify(log)).not.toContain("Text von Thomas");
  });

  it("an allowed call and an ordinary error are not logged", async () => {
    await call(PETRA, "read_note", { file: "brandschutz/brandabschnitte.md" });
    await call(PETRA, "read_note", { file: "brandschutz/gibt-es-nicht.md" });
    expect(await refusals()).toEqual([]);
  });
});

describe("the person, only when schema/repo.md asks for it", () => {
  it("audit_person: changes — a line in the person log, with tool and reason only", async () => {
    await call(PETRA, "set_accountability", { audit_person: "changes" });
    await call(PETRA, "read_note", { file: "personal/loehne.md" });
    const mine = (await lines(PERSON_AUDIT_DIR)).filter((l) => l.kind === "refusal");
    expect(mine).toEqual([
      expect.objectContaining({
        person: "petra.schmid",
        tool: "read_note",
        reason: "bundle_not_readable",
      }),
    ]);
    expect(JSON.stringify(mine)).not.toContain("loehne");
  });

  it("default (never): no line in the person log", async () => {
    await call(PETRA, "read_note", { file: "personal/loehne.md" });
    expect((await lines(PERSON_AUDIT_DIR)).filter((l) => l.kind === "refusal")).toEqual([]);
  });
});
