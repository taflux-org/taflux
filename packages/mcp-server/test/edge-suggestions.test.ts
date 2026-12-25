import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  getSectionState,
  type IndexPort,
  listSections,
  noteStateOf,
  type Person,
  parseDocument,
  type QueryHit,
  resetRuntime,
} from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { buildServer } from "../src/server.js";
import { type LlmPort, llmSettingsFromEnv, OpenAiCompatibleLlm } from "../src/suggester/llm.js";
import { FileSuggesterState, FileSuggestionLog, type SettledLine, SUGGESTION_DIR } from "../src/suggester/log.js";
import { MAX_ATTEMPTS, Suggester } from "../src/suggester/run.js";
import { KGI_ALL } from "./helpers.js";

/**
 * Edge suggestions by a language model (ADR 0085), on the demo
 * «Ingenieurbüro». The process `taflux-suggester` finds a changed text,
 * asks the model with candidates from bundles the policy lets take part
 * (check 1), keeps what passes check 2 in its log; the editor's list shows
 * it only to whoever may decide (check 3). The staleness search for people
 * is gone; an agent still gets «POSSIBLE DUPLICATE».
 */

const person = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
const THOMAS = person("thomas.wyss"); // sicherheit: confirms in brandschutz
const PETRA = person("petra.schmid"); // administration: reads brandschutz, confirms nothing there; admin

/** `personal` of the demo (fixture-ingenieurbuero.ts): its texts never go to the model. */
const PERSONAL_ID = "bnd_1c0009";
const POLICY = (extra = "") =>
  "---\ntype: schema\nedge_suggestions:\n  quiet_minutes: 0\n  candidates: 3\n" +
  `  excluded_bundles:\n    - bundle_id: ${PERSONAL_ID}\n      path: personal\n` +
  extra +
  "---\n\nSchlage nur vor, was ein Mensch sofort versteht.\n";

let root: string;
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd: root,
    encoding: "utf8",
  });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-suggest-"));
  await cp(inject("kgiTree"), root, { recursive: true });
  git("init", "-q");
  git("config", "gc.auto", "0");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterEach(async () => {
  resetRuntime();
  await rm(root, { recursive: true, force: true });
});

/** The sections of a file, as the fake index returns them. */
async function sectionsOf(file: string): Promise<{ file: string; id: string; title: string }[]> {
  const md = await readFile(join(root, file), "utf8");
  return listSections(parseDocument(md))
    .filter((s) => s.id)
    .map((s) => ({ file, id: s.id, title: s.title }));
}

/** An index that returns fixed hits, filtered by the bundles it is asked for. */
function fakeIndex(
  hits: { file: string; id: string; title: string }[],
  bundleOf: Map<string, string>,
): Pick<IndexPort, "query"> {
  return {
    query: async (_q, opts) => ({
      hits: hits
        .filter((h) => opts.bundles.ids.includes(bundleOf.get(h.file) ?? "?"))
        .map(
          (h): QueryHit => ({
            file: h.file,
            section_id: h.id,
            title: h.title,
            depth: 2,
            summary: "",
            state: { classification: "internal", validity: "current", trust: "confirmed" },
            score: 1,
          }),
        ),
      toc: [],
    }),
  };
}

/** A model that records what it was given and answers what it is told. */
function fakeLlm(answer: (user: string) => unknown): LlmPort & { users: string[] } {
  const users: string[] = [];
  return {
    users,
    complete: async (_system, user) => {
      users.push(user);
      return answer(user);
    },
  };
}

async function bundleIds(
  files: readonly string[] = ["brandschutz/fluchtwege.md", "brandschutz/entrauchung.md", "personal/loehne.md"],
): Promise<Map<string, string>> {
  const { loadBundleMap } = await import("../src/bundle-registry.js");
  const map = await loadBundleMap(new BundleFileSystem(root));
  const out = new Map<string, string>();
  for (const f of files) {
    const p = map.bundlePathOf(f);
    const b = p === null ? undefined : map.all().find((x) => x.path === p);
    if (b) out.set(f, b.bundle_id);
  }
  return out;
}

function suggester(index: Pick<IndexPort, "query">, llm: LlmPort, at = new Date()) {
  return new Suggester({
    fs: new BundleFileSystem(root),
    git: new SystemGit(root),
    index,
    llm,
    log: new FileSuggestionLog(root),
    state: new FileSuggesterState(root),
    clock: () => at,
    say: () => undefined,
  });
}

/** Changes the text of a section and commits. */
async function changeText(file: string, id: string, add: string): Promise<void> {
  const md = await readFile(join(root, file), "utf8");
  const s = listSections(parseDocument(md)).find((x) => x.id === id)!;
  await writeFile(join(root, file), md.replace(s.body.trim(), `${s.body.trim()} ${add}`));
  git("commit", "-qam", `change ${id}`);
}

async function client(who: Person, actor: "human" | "agent" = "human") {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@t" },
    actor,
    currentPerson: () => who,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await c.callTool({ name, arguments: args })) as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content?: { text?: string }[];
    };
  return {
    call,
    close: async () => {
      await c.close();
      await server.close();
    },
  };
}

describe("the staleness search for people is gone; an agent keeps «POSSIBLE DUPLICATE» (ADR 0085)", () => {
  it("a person gets no proposal and nothing is logged; an agent gets the hint for the same text", async () => {
    const text = "Fluchtwege sind höchstens 35 m lang (BS-1). In Tiefgaragen messen wir ab dem entferntesten Parkfeld.";
    const args = (file: string) => ({
      note_title: "",
      file,
      title: "Länge der Fluchtwege",
      body: text,
      type: "guideline",
      classification: "internal",
      target_bundle: "brandschutz",
    });
    const human = await client(KGI_ALL, "human");
    const h = await human.call("create_section", args("brandschutz/kopie-mensch.md"));
    await human.close();
    expect(h.isError).toBeFalsy();
    expect(h.structuredContent?.staleness_proposal).toBeUndefined();
    expect(existsSync(join(root, ".taflux", "staleness"))).toBe(false);

    const agent = await client(KGI_ALL, "agent");
    const a = await agent.call("create_section", args("brandschutz/kopie-agent.md"));
    await agent.close();
    expect(a.content?.[0]?.text).toContain("POSSIBLE DUPLICATE");
  });
});

describe("the suggestion process (ADR 0085)", () => {
  it("a new text is suggested for; check 1 keeps a bundle that takes no part away from the model; a header change queues nothing", async () => {
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY());
    git("add", "-A");
    git("commit", "-qm", "policy");
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = [...(await sectionsOf("brandschutz/entrauchung.md")), ...(await sectionsOf("personal/loehne.md"))];
    const target = others[0]!;
    const llm = fakeLlm(() => ({
      suggestions: [{ to: target.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }],
    }));
    const s = suggester(fakeIndex([from!, ...others], ids), llm);

    // The first round starts from now: nothing old is suggested for.
    expect((await s.round()).queued).toBe(0);
    await changeText("brandschutz/fluchtwege.md", from!.id, "Ergänzt.");
    const r = await s.round();
    expect(r).toMatchObject({ queued: 1, handled: 1, suggested: 1 });
    // Useful side: a candidate of brandschutz went to the model; protective
    // side: none of personal, which takes no part.
    expect(llm.users[0]).toContain(target.id);
    for (const p of await sectionsOf("personal/loehne.md")) expect(llm.users[0]).not.toContain(p.id);

    const lines = await new FileSuggestionLog(root).read("");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      kind: "suggested",
      rel: "betrifft",
      from: { section_id: from!.id },
      to: { section_id: target.id },
    });

    // A commit that only touches the header (here: the policy file) queues nothing.
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY("  max_open_per_section: 4\n"));
    git("commit", "-qam", "policy again");
    expect((await s.round()).queued).toBe(0);
  });

  it("check 2: an answer naming no candidate, a name not offered, a reason too long or on two lines is dropped; a valid one passes", async () => {
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY());
    git("add", "-A");
    git("commit", "-qm", "policy");
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = await sectionsOf("brandschutz/entrauchung.md");
    const llm = fakeLlm(() => ({
      suggestions: [
        { to: "sec-000000", rel: "betrifft", note: "Nicht unter den Kandidaten." },
        { to: others[0]!.id, rel: "gibtsnicht", note: "Kein Name aus dem Vokabular." },
        { to: others[0]!.id, rel: "betrifft", note: "x".repeat(201) },
        { to: others[0]!.id, rel: "betrifft", note: "zwei\nZeilen" },
        { to: others[0]!.id, rel: "ersetzt", note: "Gültig." },
      ],
    }));
    const s = suggester(fakeIndex([from!, ...others], ids), llm);
    await s.round();
    await changeText("brandschutz/fluchtwege.md", from!.id, "Ergänzt.");
    expect(await s.round()).toMatchObject({ suggested: 1, dropped: 4 });
  });

  it("a rejected pair is not suggested again for the same texts, but again once a text changed", async () => {
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY());
    git("add", "-A");
    git("commit", "-qm", "policy");
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = await sectionsOf("brandschutz/entrauchung.md");
    const llm = fakeLlm(() => ({
      suggestions: [{ to: others[0]!.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }],
    }));
    const s = suggester(fakeIndex([from!, ...others], ids), llm);
    await s.round();
    await changeText("brandschutz/fluchtwege.md", from!.id, "Eins.");
    await s.round();
    const log = new FileSuggestionLog(root);
    const [sug] = await log.read("");
    if (sug?.kind !== "suggested") throw new Error("no suggestion");
    const rejected: SettledLine = {
      kind: "settled",
      at: new Date().toISOString(),
      from_section_id: sug.from.section_id,
      to_section_id: sug.to.section_id,
      rel: sug.rel,
      outcome: "rejected",
      by: "thomas.wyss",
      from_hash: sug.from.hash,
      to_hash: sug.to.hash,
    };
    await log.append(rejected);
    // A change elsewhere in the file leaves both texts as they were.
    const second = (await sectionsOf("brandschutz/fluchtwege.md"))[1];
    if (second) {
      await changeText("brandschutz/fluchtwege.md", second.id, "Anderswo.");
      await s.round();
    }
    expect((await log.read("")).filter((l) => l.kind === "suggested")).toHaveLength(1);
    // The text itself changes: suggested again.
    await changeText("brandschutz/fluchtwege.md", from!.id, "Zwei.");
    await s.round();
    expect((await log.read("")).filter((l) => l.kind === "suggested")).toHaveLength(2);
  });

  it("a failed section is tried again after the quiet time, and given up after the last attempt", async () => {
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY());
    git("add", "-A");
    git("commit", "-qm", "policy");
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = await sectionsOf("brandschutz/entrauchung.md");
    const llm = fakeLlm(() => ({
      suggestions: [{ to: others[0]!.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }],
    }));
    const index = fakeIndex([from!, ...others], ids);
    // A model server that is down answers the search with an error.
    let failures = 0;
    const flaky: Pick<IndexPort, "query"> = {
      query: async (q, opts) => {
        if (failures > 0) {
          failures -= 1;
          throw new Error("Embedding service failed (502)");
        }
        return index.query(q, opts);
      },
    };
    const said: string[] = [];
    const s = new Suggester({
      fs: new BundleFileSystem(root),
      git: new SystemGit(root),
      index: flaky,
      llm,
      log: new FileSuggestionLog(root),
      state: new FileSuggesterState(root),
      clock: () => new Date(),
      say: (l) => said.push(l),
    });
    await s.round();

    // Down for one try: the section stays queued and passes the next round.
    failures = 1;
    await changeText("brandschutz/fluchtwege.md", from!.id, "Eins.");
    expect(await s.round()).toMatchObject({ handled: 1, failed: 1, suggested: 0 });
    expect((await new FileSuggesterState(root).load()).pending[from!.id]?.attempts).toBe(1);
    expect(await s.round()).toMatchObject({ handled: 1, failed: 0, suggested: 1 });
    expect((await new FileSuggesterState(root).load()).pending[from!.id]).toBeUndefined();

    // Down for good: given up after the last attempt, and not asked again.
    failures = Number.POSITIVE_INFINITY;
    await changeText("brandschutz/fluchtwege.md", from!.id, "Zwei.");
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect((await s.round()).failed).toBe(1);
    expect((await new FileSuggesterState(root).load()).pending[from!.id]).toBeUndefined();
    expect(said.filter((l) => l.includes(`gave up after ${MAX_ATTEMPTS} attempts`))).toHaveLength(1);
    expect((await s.round()).handled).toBe(0);
  });

  it("without a policy file nothing is suggested; with an unreadable one neither", async () => {
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = await sectionsOf("brandschutz/entrauchung.md");
    const llm = fakeLlm(() => ({ suggestions: [{ to: others[0]!.id, rel: "betrifft", note: "x" }] }));
    const s = suggester(fakeIndex([from!, ...others], ids), llm);
    await s.round();
    await changeText("brandschutz/fluchtwege.md", from!.id, "Eins.");
    expect((await s.round()).suggested).toBe(0);
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY("  accross_bundles: true\n"));
    git("add", "-A");
    git("commit", "-qm", "typo");
    await changeText("brandschutz/fluchtwege.md", from!.id, "Zwei.");
    expect((await s.round()).suggested).toBe(0);
    expect(llm.users).toHaveLength(0);
  });
});

/** Commits the policy file. */
async function setPolicy(extra = ""): Promise<void> {
  await writeFile(join(root, "schema/edge-suggestions.md"), POLICY(extra));
  git("add", "-A");
  git("commit", "-qm", "policy");
}

/** The first section of each file. */
async function firsts(...files: string[]): Promise<{ file: string; id: string; title: string }[]> {
  return Promise.all(files.map(async (f) => (await sectionsOf(f))[0]!));
}

describe("what the process suggests (ADR 0087)", () => {
  it("a name read from the target turns the edge round; an exception or «both hold» becomes a contradiction to resolve", async () => {
    await setPolicy();
    const files = ["brandschutz/fluchtwege.md", "brandschutz/entrauchung.md", "brandschutz/brandabschnitte.md"];
    const [from, a, b] = await firsts(...files);
    const llm = fakeLlm(() => ({
      suggestions: [
        { to: a!.id, rel: "verfeinert durch", note: "Die Entrauchung sagt es für Tiefgaragen genauer." },
        { to: b!.id, rel: "ausnahme_von", note: "Hier gilt für Fluchtwege anderes." },
      ],
    }));
    const s = suggester(fakeIndex([from!, a!, b!], await bundleIds(files)), llm);
    await s.round();
    await changeText(from!.file, from!.id, "Ergänzt.");
    expect(await s.round()).toMatchObject({ suggested: 2, dropped: 0 });
    // Both directions were offered to the model.
    const lines = await new FileSuggestionLog(root).read("");
    // The edge belongs to the section it speaks about, not to the one that
    // changed: «A verfeinert durch B» is stored as «B verfeinert A».
    expect(lines[0]).toMatchObject({
      kind: "suggested",
      rel: "verfeinert",
      from: { section_id: a!.id },
      to: { section_id: from!.id },
    });
    // An exception arises only from resolving (ADR 0018): logged as the
    // contradiction, with what the model named and the outcome it advises.
    expect(lines[1]).toMatchObject({
      kind: "suggested",
      rel: "widerspricht",
      from: { section_id: from!.id },
      to: { section_id: b!.id },
      resolve_as: { rel: "ausnahme_von", outcome: "exception" },
    });
  });

  it("between two bundles that each hold only for themselves only «betrifft» reaches the log; within one of them every type", async () => {
    for (const p of ["projekte/projekt-a", "projekte/projekt-b"]) {
      const m = join(root, p, ".taflux.yaml");
      await writeFile(m, `${await readFile(m, "utf8")}scope: local\n`);
    }
    git("commit", "-qam", "local");
    await setPolicy();
    const files = ["projekte/projekt-a/statik.md", "projekte/projekt-b/baugrund.md", "projekte/projekt-a/plaene.md"];
    const [from, other, same] = await firsts(...files);
    const llm = fakeLlm(() => ({
      suggestions: [
        { to: other!.id, rel: "beruht_auf", note: "Die Statik stützt sich auf den Baugrund." },
        { to: other!.id, rel: "widerspricht", note: "Zwei Annahmen zum Baugrund." },
        { to: other!.id, rel: "betrifft", note: "Beide handeln vom Baugrund." },
        { to: same!.id, rel: "beruht_auf", note: "Die Pläne zeigen die Statik." },
      ],
    }));
    const s = suggester(fakeIndex([from!, other!, same!], await bundleIds(files)), llm);
    await s.round();
    await changeText(from!.file, from!.id, "Ergänzt.");
    expect(await s.round()).toMatchObject({ suggested: 2, dropped: 2 });
    const lines = await new FileSuggestionLog(root).read("");
    expect(lines.map((l) => (l.kind === "suggested" ? `${l.rel}→${l.to.section_id}` : l.kind))).toEqual([
      `betrifft→${other!.id}`,
      `beruht_auf→${same!.id}`,
    ]);
  });

  it("«only within its own bundle» keeps the other bundles away from the model, in both directions", async () => {
    await setPolicy("  within_bundle_only:\n    - bundle_id: bnd_1c00a1\n");
    const files = ["projekte/projekt-a/statik.md", "projekte/projekt-b/baugrund.md", "projekte/projekt-a/plaene.md"];
    const [from, other, same] = await firsts(...files);
    const llm = fakeLlm(() => ({ suggestions: [] }));
    const s = suggester(fakeIndex([from!, other!, same!], await bundleIds(files)), llm);
    await s.round();
    await changeText(from!.file, from!.id, "Ergänzt.");
    await s.round();
    expect(llm.users[0]).toContain(same!.id);
    expect(llm.users[0]).not.toContain(other!.id);
    // The other direction: a change in projekt-b gets no candidate of projekt-a.
    await changeText(other!.file, other!.id, "Ergänzt.");
    await s.round();
    expect(llm.users.slice(1).join("")).not.toContain(from!.id);
  });

  it("the best five win: over the limit the model ranks old and new; what loses is withdrawn, and «Accept» on it says so", async () => {
    await setPolicy("  max_open_per_section: 1\n");
    const files = ["brandschutz/fluchtwege.md", "brandschutz/entrauchung.md", "brandschutz/brandabschnitte.md"];
    const [from, a, b] = await firsts(...files);
    let target = a!;
    const llm = fakeLlm((user) =>
      user.includes('"number"')
        ? { keep: [1] }
        : { suggestions: [{ to: target.id, rel: "betrifft", note: "Gehört zusammen." }] },
    );
    const s = suggester(fakeIndex([from!, a!, b!], await bundleIds(files)), llm);
    await s.round();
    await changeText(from!.file, from!.id, "Eins.");
    expect(await s.round()).toMatchObject({ suggested: 1, withdrawn: 0 });
    // Below the limit nothing was ranked: one call only.
    expect(llm.users).toHaveLength(1);
    target = b!;
    await changeText(from!.file, from!.id, "Zwei.");
    expect(await s.round()).toMatchObject({ suggested: 1, withdrawn: 1 });
    // The ranking saw the text of the open suggestion's other end.
    expect(llm.users[2]).toContain(a!.id);
    const lines = await new FileSuggestionLog(root).read("");
    expect(lines.map((l) => l.kind)).toEqual(["suggested", "withdrawn", "suggested"]);

    const thomas = await client(THOMAS);
    const late = await thomas.call("settle_edge_suggestion", {
      from_section_id: from!.id,
      to_section_id: a!.id,
      rel: "betrifft",
      decision: "accept",
    });
    const list = await thomas.call("list_edge_suggestions");
    await thomas.close();
    expect(late.isError).toBe(true);
    expect((late.structuredContent?.error as { reason?: string }).reason).toBe("suggestion_withdrawn");
    expect((list.structuredContent?.items as { to: { section_id: string } }[]).map((i) => i.to.section_id)).toEqual([
      b!.id,
    ]);
  });

  it("a ranking that cannot be read keeps the open ones and writes no new one", async () => {
    await setPolicy("  max_open_per_section: 1\n");
    const files = ["brandschutz/fluchtwege.md", "brandschutz/entrauchung.md", "brandschutz/brandabschnitte.md"];
    const [from, a, b] = await firsts(...files);
    let target = a!;
    const llm = fakeLlm((user) =>
      user.includes('"number"')
        ? { keep: [0, 1, 7] }
        : { suggestions: [{ to: target.id, rel: "betrifft", note: "Gehört zusammen." }] },
    );
    const s = suggester(fakeIndex([from!, a!, b!], await bundleIds(files)), llm);
    await s.round();
    await changeText(from!.file, from!.id, "Eins.");
    await s.round();
    target = b!;
    await changeText(from!.file, from!.id, "Zwei.");
    expect(await s.round()).toMatchObject({ suggested: 0, withdrawn: 0, dropped: 1 });
    expect((await new FileSuggestionLog(root).read("")).map((l) => l.kind)).toEqual(["suggested"]);
  });
});

describe("«accept all» and the switch when a bundle is made (ADR 0087)", () => {
  async function twoSuggestions(): Promise<{
    from: { file: string; id: string };
    a: { id: string };
    b: { id: string };
  }> {
    await setPolicy();
    const files = ["brandschutz/fluchtwege.md", "brandschutz/entrauchung.md", "brandschutz/brandabschnitte.md"];
    const [from, a, b] = await firsts(...files);
    const llm = fakeLlm(() => ({
      suggestions: [
        { to: a!.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." },
        { to: b!.id, rel: "betrifft", note: "Fluchtwege enden an Brandabschnitten." },
        { to: b!.id, rel: "verfeinert", note: "Sagt es genauer." },
      ],
    }));
    const s = suggester(fakeIndex([from!, a!, b!], await bundleIds(files)), llm);
    await s.round();
    await changeText(from!.file, from!.id, "Ergänzt.");
    expect((await s.round()).suggested).toBe(3);
    return { from: from!, a: a!, b: b! };
  }

  it("sets and confirms every edge in one commit, and takes the suggestions off the list", async () => {
    const { from, a, b } = await twoSuggestions();
    const before = git("rev-list", "--count", "HEAD").trim();
    const thomas = await client(THOMAS);
    const r = await thomas.call("accept_edge_suggestions", {
      suggestions: [
        { from_section_id: from.id, to_section_id: a.id, rel: "betrifft" },
        { from_section_id: from.id, to_section_id: b.id, rel: "betrifft" },
      ],
    });
    const list = await thomas.call("list_edge_suggestions");
    await thomas.close();
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(Number(git("rev-list", "--count", "HEAD").trim())).toBe(Number(before) + 1);
    const edges = getSectionState(
      noteStateOf(parseDocument(await readFile(join(root, from.file), "utf8"))),
      from.id,
    )!.edges!.filter((e) => e.type === "betrifft");
    expect(edges.map((e) => e.state)).toEqual(["confirmed", "confirmed"]);
    // The «verfeinert» suggestion stays: an edge with a role is decided alone.
    expect((list.structuredContent?.items as { rel: string }[]).map((i) => i.rel)).toEqual(["verfeinert"]);
    expect(list.structuredContent?.counts).toEqual({ betrifft: { accepted: 2, rejected: 0 } });
  });

  it("all or nothing: one edge with a role refuses the whole call, names it, and writes nothing", async () => {
    const { from, a, b } = await twoSuggestions();
    const head = git("rev-parse", "HEAD").trim();
    const thomas = await client(THOMAS);
    const r = await thomas.call("accept_edge_suggestions", {
      suggestions: [
        { from_section_id: from.id, to_section_id: a.id, rel: "betrifft" },
        { from_section_id: from.id, to_section_id: b.id, rel: "verfeinert" },
      ],
    });
    const list = await thomas.call("list_edge_suggestions");
    await thomas.close();
    expect(r.isError).toBe(true);
    expect((r.structuredContent?.error as { reason?: string }).reason).toBe("suggestion_accept_failed");
    expect(r.structuredContent?.failed).toEqual([
      expect.objectContaining({ to_section_id: b.id, rel: "verfeinert", reason: "suggestion_accept_role" }),
    ]);
    expect(git("rev-parse", "HEAD").trim()).toBe(head);
    expect(list.structuredContent?.items).toHaveLength(3);
  });

  it("a bundle made with the switch off is excluded in the same commit, with a line in the audit log; without a policy nothing changes", async () => {
    const petra = await client(PETRA);
    const none = await petra.call("create_bundle", {
      path: "ohne-policy",
      maintainers: ["administration"],
      edge_suggestions: false,
    });
    expect(none.isError, JSON.stringify(none.structuredContent)).toBeFalsy();
    expect(existsSync(join(root, "schema/edge-suggestions.md"))).toBe(false);

    await setPolicy();
    const made = await petra.call("create_bundle", {
      path: "vertraulich",
      maintainers: ["administration"],
      edge_suggestions: false,
    });
    const view = await petra.call("get_edge_suggestion_policy");
    await petra.close();
    expect(made.isError, JSON.stringify(made.structuredContent)).toBeFalsy();
    const id = made.structuredContent?.bundle_id as string;
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n")).toEqual(
      expect.arrayContaining(["vertraulich/.taflux.yaml", "schema/edge-suggestions.md"]),
    );
    expect((view.structuredContent?.policy as { excluded_bundles: unknown[] }).excluded_bundles).toContainEqual({
      bundle_id: id,
      path: "vertraulich",
    });
    expect((await auditLines()).filter((l) => l.kind === "suggestion_policy_list")).toEqual([
      expect.objectContaining({
        list: "excluded_bundles",
        bundle_id: id,
        change: "added",
        commit: made.structuredContent?.commit,
      }),
    ]);
  });
});

describe("the editor's list and the policy (ADR 0085)", () => {
  it("check 3: shown to whoever may confirm at the owning section, not to a reader without that role; accepted or rejected once, counted per type", async () => {
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY());
    git("add", "-A");
    git("commit", "-qm", "policy");
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = await sectionsOf("brandschutz/entrauchung.md");
    const llm = fakeLlm(() => ({
      suggestions: [{ to: others[0]!.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }],
    }));
    const s = suggester(fakeIndex([from!, ...others], ids), llm);
    await s.round();
    await changeText("brandschutz/fluchtwege.md", from!.id, "Ergänzt.");
    await s.round();

    const petra = await client(PETRA);
    const p = await petra.call("list_edge_suggestions");
    await petra.close();
    expect(p.isError).toBeFalsy();
    expect(p.structuredContent?.items).toEqual([]);

    const thomas = await client(THOMAS);
    const t = await thomas.call("list_edge_suggestions");
    expect(t.structuredContent?.items).toHaveLength(1);
    const settle = { from_section_id: from!.id, to_section_id: others[0]!.id, rel: "betrifft" };
    expect((await thomas.call("settle_edge_suggestion", { ...settle, decision: "reject" })).isError).toBeFalsy();
    const again = await thomas.call("settle_edge_suggestion", { ...settle, decision: "reject" });
    expect(again.isError).toBe(true);
    const after = await thomas.call("list_edge_suggestions");
    await thomas.close();
    expect(after.structuredContent?.items).toEqual([]);
    expect(after.structuredContent?.counts).toEqual({ betrifft: { accepted: 0, rejected: 1 } });
    expect(existsSync(join(root, SUGGESTION_DIR))).toBe(true);
  });

  it("the policy: read by everyone, changed by an admin as a commit, a value out of range refused; each list change in the audit log", async () => {
    const thomas = await client(THOMAS);
    const view = await thomas.call("get_edge_suggestion_policy");
    expect(view.structuredContent?.configured).toBe(false);
    const choices = view.structuredContent?.bundles as { bundle_id: string; path: string }[];
    expect(choices).toContainEqual({ bundle_id: PERSONAL_ID, path: "personal" });
    const policy = {
      list_days: 30,
      quiet_minutes: 5,
      candidates: 5,
      across_bundles: true,
      max_per_run_per_bundle: 20,
      max_open_per_section: 5,
      visible_to_groups: [],
      my_areas: true,
      excluded_bundles: [{ bundle_id: PERSONAL_ID }],
      within_bundle_only: [{ bundle_id: "bnd_1c0003" }],
      instructions: "Nur Offensichtliches.",
    };
    // Not an admin: refused.
    expect((await thomas.call("set_edge_suggestion_policy", policy)).isError).toBe(true);
    await thomas.close();

    const petra = await client(PETRA);
    expect((await petra.call("set_edge_suggestion_policy", { ...policy, candidates: 99 })).isError).toBe(true);
    // An id the map does not know is refused, not dropped: dropped, the
    // bundle the admin meant would take part.
    const unknown = await petra.call("set_edge_suggestion_policy", {
      ...policy,
      excluded_bundles: [{ bundle_id: "bnd_ffffff" }],
    });
    expect(unknown.isError).toBe(true);
    const ok = await petra.call("set_edge_suggestion_policy", policy);
    expect(ok.isError).toBeFalsy();
    const commit = ok.structuredContent?.commit as string;
    expect(commit).toBeTruthy();
    const read = await petra.call("get_edge_suggestion_policy");
    expect(read.structuredContent?.configured).toBe(true);
    // The path comes from the bundle map; the file names it for reading.
    expect((read.structuredContent?.policy as { excluded_bundles: unknown }).excluded_bundles).toEqual([
      { bundle_id: PERSONAL_ID, path: "personal" },
    ]);
    expect(git("log", "-1", "--format=%s").trim()).toContain("set_edge_suggestion_policy");
    // Taking «personal» out of «excluded»: from now on its texts go to the model.
    const again = await petra.call("set_edge_suggestion_policy", { ...policy, excluded_bundles: [] });
    await petra.close();
    const lines = await auditLines();
    expect(lines.filter((l) => l.kind === "suggestion_policy_list")).toEqual([
      expect.objectContaining({
        list: "excluded_bundles",
        bundle_id: PERSONAL_ID,
        bundle: "personal",
        change: "added",
        commit,
      }),
      expect.objectContaining({
        list: "within_bundle_only",
        bundle_id: "bnd_1c0003",
        bundle: "vorlagen",
        change: "added",
        commit,
      }),
      expect.objectContaining({
        list: "excluded_bundles",
        bundle_id: PERSONAL_ID,
        change: "removed",
        commit: again.structuredContent?.commit,
      }),
    ]);
  });

  it("a policy of the old format is refused as a whole and names the migration script", async () => {
    await writeFile(
      join(root, "schema/edge-suggestions.md"),
      "---\ntype: schema\nedge_suggestions:\n  relations: [betrifft]\n  bundles:\n    - path: personal\n      enabled: false\n---\n\nx\n",
    );
    git("add", "-A");
    git("commit", "-qm", "old policy");
    const thomas = await client(THOMAS);
    const view = await thomas.call("get_edge_suggestion_policy");
    const list = await thomas.call("list_edge_suggestions");
    await thomas.close();
    expect(view.structuredContent?.configured).toBe(false);
    expect(String(view.structuredContent?.error)).toContain("scripts/kantenvorschlaege-policy-migrieren.mjs");
    expect(list.isError).toBe(true);
  });
});

/** Every line of the audit log of the repository. */
async function auditLines(): Promise<Record<string, unknown>[]> {
  const { readdir } = await import("node:fs/promises");
  const dir = join(root, ".taflux", "audit");
  const out: Record<string, unknown>[] = [];
  for (const name of (await readdir(dir)).filter((n) => n.endsWith(".jsonl")).sort()) {
    for (const line of (await readFile(join(dir, name), "utf8")).split("\n")) {
      if (line.trim()) out.push(JSON.parse(line) as Record<string, unknown>);
    }
  }
  return out;
}

describe("the language model (ADR 0085, ADR 0111)", () => {
  it("local or external, nothing else; both need address and model", () => {
    expect(() =>
      llmSettingsFromEnv({ TAFLUX_LLM: "extern", TAFLUX_LLM_URL: "https://x", TAFLUX_LLM_MODEL: "m" }),
    ).toThrow(/"external"/);
    expect(() => llmSettingsFromEnv({ TAFLUX_LLM: "external", TAFLUX_LLM_MODEL: "m" })).toThrow(/TAFLUX_LLM_URL/);
    expect(
      llmSettingsFromEnv({ TAFLUX_LLM: "external", TAFLUX_LLM_URL: "https://x", TAFLUX_LLM_MODEL: "m" }).location,
    ).toBe("external");
    expect(() => llmSettingsFromEnv({ TAFLUX_LLM: "local", TAFLUX_LLM_MODEL: "m" })).toThrow(/TAFLUX_LLM_URL/);
    expect(() => llmSettingsFromEnv({})).toThrow(/"local"/);
    expect(
      llmSettingsFromEnv({
        TAFLUX_LLM: "local",
        TAFLUX_LLM_URL: "http://models:8083/v1/chat/completions",
        TAFLUX_LLM_MODEL: "m",
      }),
    ).toEqual({
      location: "local",
      url: "http://models:8083/v1/chat/completions",
      model: "m",
    });
  });

  it("asks with the fixed JSON format and reads the answer", async () => {
    let body: Record<string, unknown> = {};
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        body = JSON.parse(raw) as Record<string, unknown>;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ choices: [{ message: { content: '{"suggestions":[]}' } }] }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const llm = new OpenAiCompatibleLlm({
        location: "local",
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/chat/completions`,
        model: "m",
      });
      expect(await llm.complete("sys", "user", { type: "object" })).toEqual({ suggestions: [] });
      expect(body.model).toBe("m");
      expect((body.response_format as { type: string }).type).toBe("json_schema");
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
