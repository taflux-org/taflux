import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { connectAs, copyKgiRepo, KGI_ALL } from "./helpers.js";

/**
 * `confirm_section` confirms only the title and text the person had on the
 * screen (`seen_hash`, `assertConfirmedAsSeen`). Before, an agent could
 * change a number while she was reading, and she vouched for it unseen.
 */
const FILE = "normen/fluchtwege-norm.md";
const ID = "sec-9581";

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & { error?: { reason?: string } };
};
type Section = { id: string; title: string; body: string; seen_hash?: string };

let dir: string;
let root: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "taflux-as-seen-"));
  root = join(dir, "repo");
  await copyKgiRepo(root);
}, 120_000);

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>, actor: "human" | "agent" = "human"): Promise<Result> {
  const c = await connectAs(root, actor, { person: KGI_ALL });
  try {
    return (await c.client.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
  }
}

/** The section as `read_note` gives it: what the editor shows and holds. */
async function open(): Promise<Section> {
  const r = await call("read_note", { file: FILE });
  expect(r.isError, JSON.stringify(r)).toBeFalsy();
  return (r.structuredContent!.sections as Section[]).find((s) => s.id === ID)!;
}
const confirm = (seen_hash?: string): Promise<Result> =>
  call("confirm_section", { file: FILE, section_id: ID, ...(seen_hash === undefined ? {} : { seen_hash }) });
const head = (): string => execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();
const stateLine = async (): Promise<string> =>
  (await readFile(join(root, FILE), "utf8")).split("\n").find((l) => l.includes(`id: ${ID},`))!;

describe("confirming what was on the screen", () => {
  it("the same title and text: confirmed", async () => {
    const seen = await open();
    const r = await confirm(seen.seen_hash);
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await stateLine()).toContain(`by: human:${KGI_ALL.id}`);
  });

  it.each([
    [
      "the text",
      (s: Section) => call("write_section", { file: FILE, section_id: ID, body: `${s.body}\n\nNeu: 45 m.` }),
    ],
    ["the title", () => call("set_heading", { file: FILE, section_id: ID, title: "Anderer Titel", confirm: true })],
  ])("%s changed since: refused and nothing written; the new version can be confirmed", async (_what, change) => {
    const seen = await open();
    const changed = await change(seen);
    expect(changed.isError, JSON.stringify(changed)).toBeFalsy();
    const [commit, line] = [head(), await stateLine()];

    const refused = await confirm(seen.seen_hash);
    expect(refused.structuredContent?.error?.reason).toBe("confirm_not_as_seen");
    expect(head()).toBe(commit);
    expect(await stateLine()).toBe(line);

    const again = await confirm((await open()).seen_hash);
    expect(again.isError, JSON.stringify(again)).toBeFalsy();
  });

  it("a change of another section is none of this one", async () => {
    const seen = await open();
    const added = await call("create_section", {
      file: FILE,
      title: "Noch ein Abschnitt",
      body: "Text.",
      type: "guideline",
      classification: "internal",
    });
    expect(added.isError, JSON.stringify(added)).toBeFalsy();
    expect((await confirm(seen.seen_hash)).isError).toBeFalsy();
  });

  it("without saying what was seen nothing is confirmed", async () => {
    const commit = head();
    for (const seen of [undefined, "", "sha256:0"]) expect((await confirm(seen)).isError, String(seen)).toBe(true);
    expect(head()).toBe(commit);
  });
});

describe("the checksum is for people", () => {
  it("read_note gives it to a person, and to no agent", async () => {
    expect((await open()).seen_hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    const agent = await call("read_note", { file: FILE }, "agent");
    expect(agent.isError).toBeFalsy();
    expect(JSON.stringify(agent)).toContain(ID);
    expect(JSON.stringify(agent)).not.toContain("seen_hash");
  });
});
