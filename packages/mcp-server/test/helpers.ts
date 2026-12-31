import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  deriveSection,
  getSection,
  noteStateOf,
  type Person,
  parseDocument,
  personForActor,
  type SectionState,
  sectionChecksum,
  seenHash,
} from "@taflux/knowledge-store";
import { inject } from "vitest";
import { runAttributed } from "../src/attribution.js";
import { loadRoleRegistry } from "../src/bundle-registry.js";
import { KGI_GROUPS } from "../src/demo/fixture-ingenieurbuero.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";
import { buildServer } from "../src/server.js";
import { confirmedBy, noteText } from "./seed-bundle.js";

export { AUTH_MD, AUTH_OVERVIEW, AUTH_TIMEOUT, confirmedBy, noteText, REPO_MD, VOCAB_MD } from "./seed-bundle.js";

const run = promisify(execFile);

export interface Bundle {
  root: string;
  git: (args: string[]) => Promise<string>;
  read: (rel: string) => Promise<string>;
  write: (rel: string, text: string) => Promise<void>;
  cleanup: () => Promise<void>;
}

/** A temp directory with a git repository of its own: the notes of `seedBundle`, committed. */
export async function makeBundle(): Promise<Bundle> {
  const root = await mkdtemp(join(tmpdir(), "taflux-"));
  const git = async (args: string[]): Promise<string> => {
    const { stdout } = await run("git", ["-C", root, ...args], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return stdout;
  };

  // The repository `seedBundle` made once for this test run
  // (bundle-repo.global-setup.ts), instead of seven git processes per test.
  await cp(inject("bundleRepo"), root, { recursive: true });

  return {
    root,
    git,
    read: (rel: string) => readFile(join(root, rel), "utf8"),
    write: async (rel: string, text: string) => {
      await mkdir(dirname(join(root, rel)), { recursive: true });
      await writeFile(join(root, rel), text, "utf8");
    },
    cleanup: async () => {
      await rm(root, { recursive: true, force: true });
    },
  };
}

/**
 * The actor as a person, with the groups `schema/roles.md` lists it in, read
 * now. Every server runs with a known person (ADR 0051); a test that is
 * not about who asks gets this one. Roles apply to her.
 */
export async function actorAsPerson(root: string, actor: "agent" | "human"): Promise<Person> {
  const roles = await loadRoleRegistry(new BundleFileSystem(root));
  return personForActor(actor, roles);
}

/**
 * A person for a test that builds a server only to see whether it starts
 * (synchronous, no repository read). Without one, buildServer refuses for
 * the missing person (ADR 0051) before the check the test is about.
 */
export const STARTER: Person = { id: "starter", name: "Starter", groups: [] };

/** Connect a real MCP Client to the real server over a linked in-memory pair. */
export async function connect(root: string): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const person = await actorAsPerson(root, "agent");
  const server = buildServer({
    bundleRoot: root,
    author: { name: "taflux-agent", email: "agent@taflux.test" },
    currentPerson: () => person,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  hasJustRead(client, root);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/**
 * Connects a client to a server built with an explicit actor (default "agent").
 * "human" simulates the editor path (§4.3).
 */
export async function connectAs(
  root: string,
  actor: "agent" | "human",
  /**
   * A signed-in person (ADR 0014): needed to confirm. Without it the
   * actor as a person (`actorAsPerson`), who confirms nothing; since
   * ADR 0051 there is no server without a person.
   */
  opts: { person?: Person } = {},
): Promise<{ client: Client; close: () => Promise<void> }> {
  const person = opts.person ?? (await actorAsPerson(root, actor));
  const server = buildServer({
    bundleRoot: root,
    author: {
      name: actor === "human" ? "alice" : "taflux-agent",
      email: actor === "human" ? "alice@taflux.test" : "agent@taflux.test",
    },
    actor,
    currentPerson: () => person,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  if (actor === "agent") hasJustRead(client, root);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const NEEDS_CHECKSUM = new Set(["write_section", "promote_heading", "set_heading", "delete_section"]);

/**
 * An agent's client that sends the checksum of the section as it is on disk
 * with every change that names none, as if it had read it just before (ADR
 * 0132). Most tests are about something else; that a change without a checksum or with
 * an old one is refused is tested in section-checksum.test.ts.
 */
export function hasJustRead(client: Client, root: string): Client {
  const callTool = client.callTool.bind(client);
  client.callTool = (async (call: Parameters<Client["callTool"]>[0], ...rest: []) => {
    const args = (call.arguments ?? {}) as { file?: string; section_id?: string; checksum?: string };
    if (!NEEDS_CHECKSUM.has(call.name) || args.checksum !== undefined || !args.file || !args.section_id) {
      return callTool(call, ...rest);
    }
    const md = await readFile(join(root, args.file), "utf8").catch(() => "");
    const s = getSection(parseDocument(md), args.section_id);
    const checksum = s ? sectionChecksum(s.title, s.body) : "000000000000";
    return callTool({ ...call, arguments: { ...args, checksum } }, ...rest);
  }) as Client["callTool"];
  return client;
}

/**
 * The stored state line of one section and its derived trust, read from the
 * note's header on disk (there is no sidecar to read any more).
 */
export async function sectionOf(
  bundle: Bundle,
  file: string,
  id: string,
): Promise<{
  state: SectionState | undefined;
  trust: string | undefined;
  okf: string | undefined;
  text: string;
}> {
  const text = await bundle.read(file);
  const doc = parseDocument(text);
  const state = noteStateOf(doc).sections.find((s) => s.id === id);
  const body = doc.sections.find((s) => s.id === id)?.body;
  const d = state && body !== undefined ? deriveSection(state, body) : undefined;
  return { state, trust: d?.trust, okf: d?.okf, text };
}

const KUENDIGUNG_STANDARD = "Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.";
const KUENDIGUNG_SPECIAL = "Für diese Person gilt abweichend eine Kündigungsfrist von zwölf Monaten.";
const KUENDIGUNG_AT = "2026-05-01T09:00:00Z";

/**
 * The Kündigungsfristen note of the space tests: one internal and one secret
 * section, both confirmed by a human with a confirmed level. A Markdown file
 * plus `.meta.yaml` sidecar before taflux-okf/1, repeated in three tests.
 */
export const KUENDIGUNG_MD = noteText({
  type: "guideline",
  title: "Kündigungsfristen",
  body:
    `## Standardfrist {#sec-c10001}\n\n${KUENDIGUNG_STANDARD}\n\n` +
    `## Sondervereinbarung {#sec-c10002}\n\n${KUENDIGUNG_SPECIAL}`,
  sections: [
    {
      id: "sec-c10001",
      tier: "binding",
      classification_confirmed_at: KUENDIGUNG_AT,
      verified: [confirmedBy(KUENDIGUNG_STANDARD, KUENDIGUNG_AT)],
    },
    {
      id: "sec-c10002",
      tier: "binding",
      classification: "secret",
      classification_confirmed_at: KUENDIGUNG_AT,
      verified: [confirmedBy(KUENDIGUNG_SPECIAL, KUENDIGUNG_AT)],
    },
  ],
});

/**
 * The person tests confirm as (ADR 0014: confirming needs a signed-in
 * person). Her id keeps the actor the old operator had, `human:mmuster`,
 * so expectations on `verified[].by` stay as they were.
 */
export const CONFIRMER: Person = {
  id: "mmuster",
  name: "Max Muster",
  groups: ["menschen", "everyone"],
};

/**
 * Runs an operation as a signed-in person, as the server does per tool
 * call (attribution.ts), for tests that call operations directly.
 */
export function asPerson<T>(person: Person, fn: () => T): T {
  return runAttributed(
    {
      person,
      gitAuthor: "pseudonym",
      auditPerson: "never",
      auditRetentionMonths: 12,
    },
    fn,
  );
}

/**
 * A person in every group of the demo «Ingenieurbüro»: she reads, changes
 * and confirms in every bundle, and is admin. For tests that use the demo
 * tree as material (kgi-tree.global-setup.ts) and are about something other
 * than the roles.
 */
export const KGI_ALL: Person = {
  id: "test.alle",
  name: "Test Alle",
  groups: [...KGI_GROUPS],
};

/**
 * The demo «Ingenieurbüro» with its whole history, as `generateDemo(root,
 * KGI_SCENARIO)` makes it, copied from the one the test run built once
 * (kgi-tree.global-setup.ts), instead of about 15 s per test file to build
 * it. A test that checks the generator itself still runs it
 * (okf-native.test.ts).
 */
export async function copyKgiRepo(root: string): Promise<void> {
  await cp(inject("kgiRepo"), root, { recursive: true });
}

/**
 * Copies a repository a test file prepared once in `beforeAll`, for one test:
 * for files whose tests all start after the same calls to the server. The copy
 * is a repository of its own; its index is built anew from what is committed.
 * Waits first for the passes the preparing calls started: one still running
 * could write below `.taflux/` while the folder is read.
 */
export async function copyPreparedRepo(from: string, to: string): Promise<void> {
  await testIndexHarness()?.settled(from);
  await cp(from, to, { recursive: true });
}

/**
 * The `seen_hash` of a section as it is on disk now: what the editor holds
 * after opening the note, for a person who confirms right away.
 */
export async function seenNow(root: string, file: string, sectionId: string): Promise<string> {
  const section = getSection(parseDocument(await readFile(join(root, file), "utf8")), sectionId);
  if (!section) throw new Error(`no section ${sectionId} in ${file}`);
  return seenHash(section.title, section.body);
}
