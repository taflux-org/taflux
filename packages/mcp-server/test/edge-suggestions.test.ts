import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  listSections,
  parseDocument,
  resetRuntime,
  type IndexPort,
  type Person,
  type QueryHit,
} from "@taflux/knowledge-store";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "../src/server.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { MAX_ATTEMPTS, Suggester } from "../src/suggester/run.js";
import {
  FileSuggesterState,
  FileSuggestionLog,
  SUGGESTION_DIR,
  type SettledLine,
} from "../src/suggester/log.js";
import { OpenAiCompatibleLlm, llmSettingsFromEnv, type LlmPort } from "../src/suggester/llm.js";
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

const POLICY = (extra = "") =>
  "---\ntype: schema\nedge_suggestions:\n  quiet_minutes: 0\n  candidates: 3\n" +
  "  relations: [betrifft, ersetzt]\n" +
  "  bundles:\n    - path: personal\n      enabled: false\n" +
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
function fakeIndex(hits: { file: string; id: string; title: string }[], bundleOf: Map<string, string>): Pick<IndexPort, "query"> {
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

async function bundleIds(): Promise<Map<string, string>> {
  const { loadBundleMap } = await import("../src/bundle-registry.js");
  const map = await loadBundleMap(new BundleFileSystem(root));
  const out = new Map<string, string>();
  for (const f of ["brandschutz/fluchtwege.md", "brandschutz/entrauchung.md", "personal/loehne.md"]) {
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
  return { call, close: async () => { await c.close(); await server.close(); } };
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
    expect(h.structuredContent?.["staleness_proposal"]).toBeUndefined();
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
    const llm = fakeLlm(() => ({ suggestions: [{ to: target.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }] }));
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
    expect(lines[0]).toMatchObject({ kind: "suggested", rel: "betrifft", from: { section_id: from!.id }, to: { section_id: target.id } });

    // A commit that only touches the header (here: the policy file) queues nothing.
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY("  max_open_per_section: 4\n"));
    git("commit", "-qam", "policy again");
    expect((await s.round()).queued).toBe(0);
  });

  it("check 2: an answer naming no candidate, a type not allowed, a reason too long or on two lines is dropped; a valid one passes", async () => {
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY());
    git("add", "-A");
    git("commit", "-qm", "policy");
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = await sectionsOf("brandschutz/entrauchung.md");
    const llm = fakeLlm(() => ({
      suggestions: [
        { to: "sec-000000", rel: "betrifft", note: "Nicht unter den Kandidaten." },
        { to: others[0]!.id, rel: "widerspricht", note: "Nicht erlaubt in dieser Policy." },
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
    const llm = fakeLlm(() => ({ suggestions: [{ to: others[0]!.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }] }));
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
    const llm = fakeLlm(() => ({ suggestions: [{ to: others[0]!.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }] }));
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

describe("the editor's list and the policy (ADR 0085)", () => {
  it("check 3: shown to whoever may confirm at the owning section, not to a reader without that role; accepted or rejected once, counted per type", async () => {
    await writeFile(join(root, "schema/edge-suggestions.md"), POLICY());
    git("add", "-A");
    git("commit", "-qm", "policy");
    const ids = await bundleIds();
    const [from] = await sectionsOf("brandschutz/fluchtwege.md");
    const others = await sectionsOf("brandschutz/entrauchung.md");
    const llm = fakeLlm(() => ({ suggestions: [{ to: others[0]!.id, rel: "betrifft", note: "Beide regeln die Tiefgarage." }] }));
    const s = suggester(fakeIndex([from!, ...others], ids), llm);
    await s.round();
    await changeText("brandschutz/fluchtwege.md", from!.id, "Ergänzt.");
    await s.round();

    const petra = await client(PETRA);
    const p = await petra.call("list_edge_suggestions");
    await petra.close();
    expect(p.isError).toBeFalsy();
    expect(p.structuredContent?.["items"]).toEqual([]);

    const thomas = await client(THOMAS);
    const t = await thomas.call("list_edge_suggestions");
    expect(t.structuredContent?.["items"]).toHaveLength(1);
    const settle = { from_section_id: from!.id, to_section_id: others[0]!.id, rel: "betrifft" };
    expect((await thomas.call("settle_edge_suggestion", { ...settle, decision: "reject" })).isError).toBeFalsy();
    const again = await thomas.call("settle_edge_suggestion", { ...settle, decision: "reject" });
    expect(again.isError).toBe(true);
    const after = await thomas.call("list_edge_suggestions");
    await thomas.close();
    expect(after.structuredContent?.["items"]).toEqual([]);
    expect(after.structuredContent?.["counts"]).toEqual({ betrifft: { accepted: 0, rejected: 1 } });
    expect(existsSync(join(root, SUGGESTION_DIR))).toBe(true);
  });

  it("the policy: read by everyone, changed by an admin as a commit, a value out of range refused", async () => {
    const thomas = await client(THOMAS);
    const view = await thomas.call("get_edge_suggestion_policy");
    expect(view.structuredContent?.["configured"]).toBe(false);
    expect(view.structuredContent?.["relations"]).toContain("betrifft");
    expect(view.structuredContent?.["relations"]).not.toContain("ausnahme_von");
    const policy = {
      list_days: 30,
      quiet_minutes: 5,
      candidates: 5,
      across_bundles: false,
      max_per_run_per_bundle: 20,
      max_open_per_section: 5,
      visible_to_groups: [],
      relations: ["betrifft"],
      bundles: [{ path: "personal", enabled: false }],
      instructions: "Nur Offensichtliches.",
    };
    // Not an admin: refused.
    expect((await thomas.call("set_edge_suggestion_policy", policy)).isError).toBe(true);
    await thomas.close();

    const petra = await client(PETRA);
    expect((await petra.call("set_edge_suggestion_policy", { ...policy, candidates: 99 })).isError).toBe(true);
    const ok = await petra.call("set_edge_suggestion_policy", policy);
    expect(ok.isError).toBeFalsy();
    expect(ok.structuredContent?.["commit"]).toBeTruthy();
    const read = await petra.call("get_edge_suggestion_policy");
    await petra.close();
    expect(read.structuredContent?.["configured"]).toBe(true);
    expect(git("log", "-1", "--format=%s").trim()).toContain("set_edge_suggestion_policy");
  });
});

describe("the language model (ADR 0085, variant A)", () => {
  it("only a model through the model bridge: external refuses the start, local needs address and model", () => {
    expect(() => llmSettingsFromEnv({ TAFLUX_LLM: "external", TAFLUX_LLM_URL: "https://x", TAFLUX_LLM_MODEL: "m" })).toThrow(/not built/);
    expect(() => llmSettingsFromEnv({ TAFLUX_LLM: "local", TAFLUX_LLM_MODEL: "m" })).toThrow(/TAFLUX_LLM_URL/);
    expect(() => llmSettingsFromEnv({})).toThrow(/"local"/);
    expect(llmSettingsFromEnv({ TAFLUX_LLM: "local", TAFLUX_LLM_URL: "http://models:8083/v1/chat/completions", TAFLUX_LLM_MODEL: "m" })).toEqual({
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
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/chat/completions`,
        model: "m",
      });
      expect(await llm.complete("sys", "user", { type: "object" })).toEqual({ suggestions: [] });
      expect(body["model"]).toBe("m");
      expect((body["response_format"] as { type: string }).type).toBe("json_schema");
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
