import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { parseDocument, resetRuntime } from "@taflux/knowledge-store";
import { Decrypter, generateX25519Identity, identityToRecipient } from "age-encryption";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import {
  assertDeliveryLogFolder,
  type DeliveryEntry,
  deliveryLogCutoff,
  FileDeliveryLog,
  readDeliveryLogSettings,
} from "../src/delivery-log.js";
import { buildServer, openDeliveryLog, readConfig } from "../src/server.js";
import { offers, PROFILES, TOOL_CAPABILITIES } from "../src/tool-registry.js";
import { connectAs, hasJustRead, KGI_ALL, noteText, STARTER } from "./helpers.js";

/**
 * The encrypted log of the sections an agent received (ADR 0113). Both sides
 * throughout: what is recorded and what is not, who can open it and who
 * cannot, what is deleted and what stays.
 */

const cleanups: string[] = [];
const temp = async (name: string): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), `taflux-${name}-`));
  cleanups.push(dir);
  return dir;
};
afterEach(async () => {
  for (const d of cleanups.splice(0)) await rm(d, { recursive: true, force: true });
});

let secret = "";
let key = "";
beforeAll(async () => {
  secret = await generateX25519Identity();
  key = await identityToRecipient(secret);
});

async function open(dir: string, identity = secret): Promise<DeliveryEntry[]> {
  const out: DeliveryEntry[] = [];
  for (const f of readdirSync(dir).sort()) {
    for (const line of readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean)) {
      const d = new Decrypter();
      d.addIdentity(identity);
      out.push(JSON.parse(await d.decrypt(Buffer.from(line, "base64"), "text")) as DeliveryEntry);
    }
  }
  return out;
}

const AT = "2026-05-01T09:00:00.000Z";
const entry = (over: Partial<DeliveryEntry> = {}): DeliveryEntry => ({
  at: AT,
  endpoint: "local",
  client: "test-client",
  client_by: "self",
  person: "mmuster",
  text: ["sec-1111"],
  title: ["sec-2222"],
  ...over,
});
const noted: { reason: string; params: unknown }[] = [];
const notices = { note: (reason: string, params?: unknown) => void noted.push({ reason, params }) };
const reported: string[] = [];
const logIn = (dir: string, over: { keys?: string[]; days?: number; now?: () => number } = {}) =>
  new FileDeliveryLog(
    { dir, keys: over.keys ?? [key], days: over.days ?? 90 },
    notices,
    over.now ?? (() => Date.parse(AT)),
    (l) => reported.push(l),
  );
afterEach(() => {
  noted.length = 0;
  reported.length = 0;
});

describe("the settings", () => {
  const DIR = { TAFLUX_DELIVERY_LOG_DIR: "/log" };

  it("off by default; the period is 90 days unless set", () => {
    expect(readDeliveryLogSettings({})).toBeUndefined();
    expect(readDeliveryLogSettings({ ...DIR, TAFLUX_DELIVERY_LOG_KEYS: key })).toEqual({
      dir: "/log",
      keys: [key],
      days: 90,
    });
    expect(readDeliveryLogSettings({ ...DIR, TAFLUX_DELIVERY_LOG_DAYS: "30" })).toEqual({
      dir: "/log",
      keys: [],
      days: 30,
    });
  });

  it("refuses to start with anything half or wrong", () => {
    const read = (env: Record<string, string>) => () => readDeliveryLogSettings(env);
    expect(read({ TAFLUX_DELIVERY_LOG_KEYS: key })).toThrow(/needs TAFLUX_DELIVERY_LOG_DIR/);
    expect(read({ TAFLUX_DELIVERY_LOG_DIR: "log" })).toThrow(/absolute/);
    expect(read({ ...DIR, TAFLUX_DELIVERY_LOG_KEYS: `${key} age1xyz` })).toThrow(/number 2 is no public key/);
    for (const days of ["0", "-1", "1.5", "abc", "99999"]) {
      expect(read({ ...DIR, TAFLUX_DELIVERY_LOG_DAYS: days }), days).toThrow(/whole number/);
    }
  });

  it("refuses a private key, and never repeats it in the message", () => {
    let message = "";
    try {
      readDeliveryLogSettings({ ...DIR, TAFLUX_DELIVERY_LOG_KEYS: secret });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/private key/);
    expect(message).not.toContain(secret.slice(20, 40));
  });

  it("refuses a missing folder, a file, and a folder in the knowledge base, also through a link", async () => {
    const root = await temp("kb");
    const outside = await temp("log");
    await expect(assertDeliveryLogFolder(outside, root)).resolves.toBeUndefined();
    await expect(assertDeliveryLogFolder(join(outside, "missing"), root)).rejects.toThrow(/no folder/);
    await writeFile(join(outside, "file"), "x");
    await expect(assertDeliveryLogFolder(join(outside, "file"), root)).rejects.toThrow(/no folder/);
    await mkdir(join(root, "log"));
    await expect(assertDeliveryLogFolder(join(root, "log"), root)).rejects.toThrow(/lies in the knowledge base/);
    await expect(assertDeliveryLogFolder(root, root)).rejects.toThrow(/lies in the knowledge base/);
    await symlink(join(root, "log"), join(outside, "link"));
    await expect(assertDeliveryLogFolder(join(outside, "link"), root)).rejects.toThrow(/lies in the knowledge base/);
    // A neighbour whose name only begins alike is outside.
    await mkdir(`${root}-log`);
    cleanups.push(`${root}-log`);
    await expect(assertDeliveryLogFolder(`${root}-log`, root)).resolves.toBeUndefined();
  });
});

describe("only the agent endpoint of the most closed trust space", () => {
  it("starts there, and refuses for people, a write-only endpoint and a filtering space", async () => {
    const dir = await temp("log");
    const root = await temp("kb");
    await mkdir(join(root, "schema"));
    await writeFile(
      join(root, "schema", "trust-spaces.md"),
      "---\ntype: schema\ntrust_spaces:\n  - name: local\n    max_classification: secret\n" +
        "  - name: cloud\n    max_classification: internal\n---\n\n# Trust spaces\n",
    );
    const config = (env: Record<string, string> = {}) =>
      readConfig({
        TAFLUX_BUNDLE_ROOT: root,
        TAFLUX_GIT_AUTHOR_NAME: "t",
        TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
        TAFLUX_SINGLE_PERSON_ID: "tester",
        TAFLUX_SINGLE_PERSON_NAME: "Tester",
        TAFLUX_SINGLE_PERSON_GROUPS: "everyone",
        TAFLUX_DELIVERY_LOG_DIR: dir,
        TAFLUX_DELIVERY_LOG_KEYS: key,
        ...env,
      });
    const log = await openDeliveryLog(config());
    expect(log).toBeDefined();
    log?.stop();
    const refused = /only for the agent endpoint/;
    await expect(openDeliveryLog(config({ TAFLUX_ACTOR: "human" }))).rejects.toThrow(refused);
    await expect(openDeliveryLog(config({ TAFLUX_PROFILE: "write-only" }))).rejects.toThrow(refused);
    await expect(openDeliveryLog(config({ TAFLUX_TRUST_SPACE: "cloud" }))).rejects.toThrow(refused);
    // Without a key nothing is recorded.
    expect(await openDeliveryLog(config({ TAFLUX_DELIVERY_LOG_KEYS: "" }))).toBeUndefined();
    // And no caller gets past it by building the server itself.
    expect(() =>
      buildServer({
        bundleRoot: root,
        author: { name: "t", email: "t@t" },
        actor: "human",
        currentPerson: () => STARTER,
        deliveryLog: logIn(dir),
      }),
    ).toThrow(refused);
  });
});

describe("the file", () => {
  it("holds nothing readable; each private key opens it alone, another one does not", async () => {
    const dir = await temp("log");
    const spare = await generateX25519Identity();
    const log = logIn(dir, { keys: [key, await identityToRecipient(spare)] });
    await log.append(entry());
    await log.append(entry({ person: "other" }));
    const raw = await readFile(join(dir, "2026-05-01.log"), "utf8");
    const bytes = Buffer.concat(raw.split("\n").map((l) => Buffer.from(l, "base64"))).toString("latin1");
    for (const word of ["mmuster", "sec-1111", "sec-2222", "test-client", "local", "09:00"]) {
      expect(raw).not.toContain(word);
      expect(bytes).not.toContain(word);
    }
    expect(await open(dir)).toEqual([entry(), entry({ person: "other" })]);
    expect(await open(dir, spare)).toHaveLength(2);
    await expect(open(dir, await generateX25519Identity())).rejects.toThrow();
  });

  it("a line cut off by a crash does not take the next one along", async () => {
    const dir = await temp("log");
    await logIn(dir).append(entry());
    const file = join(dir, "2026-05-01.log");
    const whole = await readFile(file, "utf8");
    await writeFile(file, whole + whole.trim().slice(0, 50));
    await logIn(dir).append(entry({ person: "after" }));
    const last = (await readFile(file, "utf8")).split("\n").filter(Boolean).at(-1) ?? "";
    const d = new Decrypter();
    d.addIdentity(secret);
    expect(JSON.parse(await d.decrypt(Buffer.from(last, "base64"), "text"))).toEqual(entry({ person: "after" }));
  });
});

describe("the period", () => {
  it("deletes only day files that are too old, by their name, also without a key", async () => {
    const dir = await temp("log");
    const now = Date.parse("2026-05-01T12:00:00Z");
    expect(deliveryLogCutoff(now, 30)).toBe("2026-04-01");
    for (const f of ["2026-03-31.log", "2026-04-01.log", "2026-05-01.log", "2020-01-01.txt", "readme"]) {
      await writeFile(join(dir, f), "x");
      // The time of the file does not count: a restored file is not young.
      utimesSync(join(dir, f), new Date(now), new Date(now));
    }
    const log = logIn(dir, { keys: [], days: 30, now: () => now });
    expect(log.records).toBe(false);
    await log.start();
    log.stop();
    expect(readdirSync(dir).sort()).toEqual(["2020-01-01.txt", "2026-04-01.log", "2026-05-01.log", "readme"]);
    await log.append(entry());
    expect(readFileSync(join(dir, "2026-05-01.log"), "utf8")).toBe("x");
  });

  it("says so when it cannot delete", async () => {
    const dir = await temp("log");
    await rm(dir, { recursive: true });
    await logIn(dir).prune();
    expect(noted).toEqual([{ reason: "ops_delivery_log_kept", params: { code: "ENOENT" } }]);
  });
});

describe("a write that fails", () => {
  it("never throws, tells the admins, reports once per outage, and records again afterwards", async () => {
    const dir = await temp("log");
    const log = logIn(dir);
    await rename(dir, `${dir}-away`);
    cleanups.push(`${dir}-away`);
    await expect(log.append(entry())).resolves.toBeUndefined();
    await log.append(entry());
    expect(noted.map((n) => n.reason)).toEqual(["ops_delivery_log_failed", "ops_delivery_log_failed"]);
    expect(noted[0]?.params).toEqual({ code: "ENOENT" });
    expect(reported).toHaveLength(1);
    await rename(`${dir}-away`, dir);
    await log.append(entry({ person: "back" }));
    expect((await open(dir)).map((e) => e.person)).toEqual(["back"]);
    expect(reported.at(-1)).toMatch(/records again/);
  });
});

/**
 * Every tool an agent may call, on the demo «Ingenieurbüro», against its
 * real texts: what the answer holds of a section is found here by its words,
 * without the readers the log uses (delivered-sections.ts).
 */
describe("every tool an agent may call", () => {
  type Res = { isError?: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] };
  let root = "";
  const lines: DeliveryEntry[] = [];
  let client: Client;
  let close: () => Promise<void>;
  const known = new Map<string, { title: string; body: string }>();

  const RULE = "brandschutz/fluchtwege.md";
  const RULE_ID = "sec-99d2";
  const OTHER = "projekte/projekt-b/fluchtwege.md";
  const OTHER_ID = "sec-18d2";
  /** The demo has no note with a subsection; this one is added. */
  const NESTED = { file: "brandschutz/kellerlicht.md", parent: "sec-e0a1", child: "sec-e0a2", last: "sec-e0a3" };
  const QUERY = "Länge Fluchtwege Tiefgarage Entrauchung maschinell Parkfeld";

  const plain = (s: string): string => s.replace(/\s+/g, " ").trim();

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "taflux-delivery-tools-"));
    await cp(inject("kgiTree"), root, { recursive: true });
    const git = (...a: string[]) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
    await writeFile(
      join(root, NESTED.file),
      noteText({
        title: "Kellerlicht",
        body:
          `## Kellerlicht als Rauchabzug {#${NESTED.parent}}\n\nEin Kellerlicht dient als Rauchabzug im Untergeschoss.\n\n` +
          `### Handauslösung mit Kurbel {#${NESTED.child}}\n\nDie Kurbel der Handauslösung hängt neben der Türe.\n\n` +
          `## Reinigung der Gitter {#${NESTED.last}}\n\nDie Gitter werden zweimal im Jahr gereinigt.`,
        sections: [{ id: NESTED.parent }, { id: NESTED.child }, { id: NESTED.last }],
      }),
    );
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
    const files = git("ls-files", "-z", "*.md").split("\0").filter(Boolean);
    for (const f of files) {
      for (const s of parseDocument(readFileSync(join(root, f), "utf8")).sections) {
        if (s.id) known.set(s.id, { title: plain(s.title), body: plain(s.body) });
      }
    }
    ({ client, close } = await connect());
  }, 120_000);
  async function connect(): Promise<{ client: Client; close: () => Promise<void> }> {
    const server = buildServer({
      bundleRoot: root,
      author: { name: "agent", email: "agent@taflux.test" },
      actor: "agent",
      currentPerson: () => KGI_ALL,
      deliveryLog: {
        append: async (e) => {
          lines.push(e);
        },
      },
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "the-program", version: "1" });
    await Promise.all([server.connect(b), c.connect(a)]);
    hasJustRead(c, root);
    return {
      client: c,
      close: async () => {
        await c.close();
        await server.close();
      },
    };
  }
  afterAll(async () => {
    await close?.();
    resetRuntime();
    if (root && existsSync(root)) await rm(root, { recursive: true, force: true });
  });

  /** Calls the tool, checks the line against the words of the answer, returns both. */
  async function call(
    name: string,
    args: Record<string, unknown>,
    expectError = false,
  ): Promise<{ res: Res; line: DeliveryEntry | undefined }> {
    lines.length = 0;
    const res = (await client.callTool({ name, arguments: args })) as Res;
    expect(res.isError === true, `${name}: ${res.content[0]?.text}`).toBe(expectError);
    expect(lines.length, name).toBeLessThanOrEqual(1);
    const line = lines[0];
    const answer = plain(
      [res.content.map((c) => c.text).join(" "), JSON.stringify(res.structuredContent)].join(" ").replace(/\\n/g, " "),
    );
    const sent = plain(JSON.stringify(args).replace(/\\n/g, " "));
    const quoted = (s: string): string => JSON.stringify(s).slice(1, -1);
    for (const [id, s] of known) {
      const start = quoted(s.body.slice(0, 60));
      if (s.body.length > 40 && answer.includes(start) && !sent.includes(start)) {
        expect(line?.text, `${name}: the text of ${id} went out`).toContain(id);
      }
      // A title together with the id: many sections have the same title.
      const title = quoted(s.title);
      if (answer.includes(id) && answer.includes(`"${title}"`) && !sent.includes(title)) {
        expect([...(line?.text ?? []), ...(line?.title ?? [])], `${name}: the title of ${id} went out`).toContain(id);
      }
    }
    for (const id of [...(line?.text ?? []), ...(line?.title ?? [])]) {
      expect(answer, `${name}: ${id} is recorded but not in the answer`).toContain(id);
    }
    return { res, line };
  }

  const called = new Set<string>();
  const run: typeof call = async (name, args, expectError) => {
    called.add(name);
    return call(name, args, expectError);
  };

  it("a search records its hits as text, the titles beside them as titles, and never the query", async () => {
    const { res, line } = await run("search_knowledge", { query: QUERY, limit: 10 });
    const hits = (res.structuredContent?.hits as { section_id: string; precedence?: { other: string }[] }[]) ?? [];
    expect(hits.length).toBeGreaterThan(1);
    // What came along because of an edge went out as text too (ADR 0134).
    const near = (res.structuredContent?.neighbours as { section_id: string }[]) ?? [];
    expect(near.length).toBeGreaterThan(0);
    expect(line?.text.toSorted()).toEqual([...new Set([...hits, ...near].map((h) => h.section_id))].sort());
    for (const id of line?.title ?? []) expect(line?.text).not.toContain(id);
    // The other side of a contradiction is named with its title.
    expect(hits.some((h) => h.precedence?.length)).toBe(true);
    expect(Object.keys(line ?? {}).sort()).toEqual(
      ["at", "client", "client_by", "endpoint", "person", "text", "title"].sort(),
    );
    expect(line).toMatchObject({ client: "the-program", client_by: "self", person: KGI_ALL.id });
    expect(line?.endpoint).not.toBe("");
    expect(JSON.stringify(line)).not.toMatch(/Fluchtweg|Tiefgarage|brandschutz/i);
  });

  /** One search at an endpoint of its own with this setting; recorded and checked like every call. */
  async function searchWith(detail: string, args: Record<string, unknown>) {
    const before = client;
    vi.stubEnv("TAFLUX_SEARCH_DETAIL", detail);
    const own = await connect();
    try {
      client = own.client;
      return await run("search_knowledge", args);
    } finally {
      client = before;
      vi.unstubAllEnvs();
      await own.close();
    }
  }

  it("a search with one hit records the other side of a contradiction: its title, or its text if that came along", async () => {
    type Found = { section_id: string; precedence?: { other: string }[] };
    for (const [detail, where] of [
      ["excerpt", "title"],
      ["edges", "text"],
    ] as const) {
      const { res, line } = await searchWith(detail, { query: QUERY, limit: 1 });
      const hit = (res.structuredContent?.hits as Found[])[0];
      expect(line?.text).toContain(hit?.section_id);
      if (detail === "excerpt") expect(line?.text).toHaveLength(1);
      expect(hit?.precedence?.length).toBeGreaterThan(0);
      for (const p of hit?.precedence ?? []) expect(line?.[where], detail).toContain(p.other.split(/[#/]/).at(-1));
    }
  });

  it("the other sections of the note: recorded as text if they came along, otherwise not named at all", async () => {
    const all = [NESTED.parent, NESTED.child, NESTED.last];
    const args = { query: "Kellerlicht Handauslösung Kurbel", limit: 1 };
    const { line, res } = await searchWith("excerpt", args);
    expect(line?.text).toHaveLength(1);
    expect(all).toContain(line?.text[0]);
    expect(line?.title).toEqual([]);
    for (const id of all.filter((x) => x !== line?.text[0])) expect(JSON.stringify(res)).not.toContain(id);
    const edges = await searchWith("edges", args);
    expect(edges.line?.text.length).toBeGreaterThan(1);
    expect(edges.line?.title).toEqual([]);
  });

  it("reading records the sections read; a refusal and an answer without sections record nothing", async () => {
    const note = await run("read_note", { file: RULE });
    // How a note is built: titles only (ADR 0133).
    expect(note.line?.text).toEqual([]);
    expect(note.line?.title).toContain(RULE_ID);
    const one = await run("read_sections", { sections: [{ file: RULE, section_id: RULE_ID }] });
    expect(one.line?.text).toEqual([RULE_ID]);
    // Whatever stands at the other end of its edges went out as a title.
    const [read] = one.res.structuredContent?.sections as {
      precedence?: { other: string }[];
      edges?: { section_id: string }[];
    }[];
    const ends = [
      ...(read?.precedence ?? []).map((p) => p.other.split("#").at(-1) as string),
      ...(read?.edges ?? []).map((e) => e.section_id),
    ];
    expect(ends.length).toBeGreaterThan(0);
    expect([...(one.line?.title ?? [])].sort()).toEqual([...new Set(ends)].sort());
    const none = await run("read_sections", { sections: [{ file: RULE, section_id: "sec-ffff" }] });
    expect(none.line).toBeUndefined();
    expect((await run("search_knowledge", { query: "x", folders: ["gibt-es-nicht"] })).line).toBeUndefined();
    for (const name of ["list_notes", "list_bundles", "list_vocabulary"]) {
      expect((await run(name, {})).line, name).toBeUndefined();
    }
  });

  it("lists and previews record the titles they name", async () => {
    const rel = await run("list_relations", { file: OTHER, section_id: OTHER_ID });
    expect(rel.line?.text).toEqual([]);
    expect(rel.line?.title).toContain(RULE_ID);
    const queue = await run("list_review_queue", { limit: 200, since: "2099-01-01" });
    expect(queue.line?.title.length).toBeGreaterThan(0);
    const heading = await run("set_heading", { file: RULE, section_id: RULE_ID, title: "Anderer Titel" });
    expect(heading.res.structuredContent?.preview).toBe(true);
    expect(heading.line?.title).toContain(RULE_ID);
  });

  it("writing records nothing, except a title that comes back", async () => {
    const body = "Eine eigene Beobachtung des Agenten zur Baustelle, ohne Bezug.";
    const made = await run("create_section", {
      file: RULE,
      title: "Beobachtung",
      body: known.get(RULE_ID)?.body ?? body,
      type: undefined,
    });
    const id = made.res.structuredContent?.section_id as string;
    const similar = made.res.structuredContent?.staleness_proposal as { candidate_section_id: string } | undefined;
    expect(similar, "the hint at a similar section").toBeDefined();
    expect(made.line).toMatchObject({ text: [], title: [similar?.candidate_section_id] });

    // A person lets the agent maintain it; until then it may not rewrite even its own section.
    const person = await connectAs(root, "human", { person: KGI_ALL });
    const loosened = (await person.client.callTool({
      name: "set_section_state",
      arguments: { file: RULE, section_id: id, patch: { curation: "human_on_doubt" } },
    })) as Res;
    await person.close();
    expect(loosened.isError, loosened.content[0]?.text).toBeFalsy();
    const none = async (name: string, args: Record<string, unknown>) =>
      expect((await run(name, args)).line, name).toBeUndefined();
    await none("write_section", {
      file: RULE,
      section_id: id,
      body: `${body}[^q]`,
      sources: [{ id: "q", title: "Quelle", resource: "https://example.test/q" }],
    });
    await none("set_source", { file: RULE, source_id: "q", title: "Quelle neu" });
    await none("promote_heading", { file: RULE, section_id: id, body: `${body}\n\n### Teil\n\nEin Teil davon.` });
    await none("set_section_state", { file: RULE, section_id: id, patch: { classification: "confidential" } });
    await none("propose_vocabulary_term", { kind: "type", term: "beobachtungsart" });
    const edge = { file: RULE, section_id: id, rel: "beruht_auf", target: `${RULE}#${RULE_ID}` };
    await none("set_relation", { ...edge, note: "zum Vergleich" });
    await none("set_relation_note", { ...edge, note: "anders" });
    await none("delete_relation", edge);
    await none("set_note_title", { file: RULE, title: "Neuer Titel der Notiz" });
    await none("delete_section", { file: RULE, section_id: id });
  });

  it("a refusal that names a title records it", async () => {
    const { res, line } = await run("set_heading", { file: NESTED.file, section_id: NESTED.parent, level: 6 }, true);
    expect((res.structuredContent?.error as { reason: string }).reason).toBe("heading_level_subtree");
    expect(line).toMatchObject({ text: [], title: [NESTED.child] });
  });

  it("and none was forgotten here", () => {
    // `propose_change` is offered in a filtering space only, where nothing is recorded.
    const shape = {
      actor: "agent" as const,
      profile: PROFILES.read_write,
      space: { name: "local", max_classification: "secret" as const },
    };
    const offered = TOOL_CAPABILITIES.filter((t) => offers(shape, t.name)).map((t) => t.name);
    expect([...called].sort()).toEqual(offered.sort());
    for (const t of TOOL_CAPABILITIES) expect(t.delivers !== undefined, t.name).toBe(!t.human_only);
  });
});
