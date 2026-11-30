import { mkdtemp, writeFile, mkdir, rm, readFile, cp } from "node:fs/promises";
import { inject } from "vitest";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import {
  bodyHash,
  composeHeader,
  deriveSection,
  noteStateOf,
  parseDocument,
  serializeDocument,
  withHeader,
  type NoteState,
  type SectionState,
  type Person,
  personForActor,
} from "@taflux/knowledge-store";

import { buildServer } from "../src/server.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { loadRoleRegistry } from "../src/bundle-registry.js";
import { runAttributed } from "../src/attribution.js";
import { KGI_GROUPS } from "../src/demo/fixture-ingenieurbuero.js";

/**
 * A note in the taflux-okf/1 format, composed exactly as the write path does
 * (canonical header, derived fields recomputed). Tests that seed a repository
 * by hand use it, so their fixtures pass the gate like written ones.
 */
export function noteText(args: {
  type?: string;
  title?: string;
  /** Markdown with `{#sec-…}` headings. */
  body: string;
  sections: (Partial<SectionState> & { id: string })[];
  defaults?: NoteState["defaults"];
  sources?: NoteState["sources"];
  proposed_location?: string;
  generated?: { by: string; at: string };
}): string {
  const front = [
    `type: ${args.type ?? "guideline"}`,
    ...(args.title ? [`title: ${JSON.stringify(args.title)}`] : []),
  ].join("\n");
  const base = parseDocument(`---\n${front}\n---\n\n${args.body.trim()}\n`);
  const note: NoteState = {
    sections: args.sections.map((s) => ({
      validity: "current",
      tier: "recommended",
      classification: "internal",
      curation: "human_only",
      ...s,
    })) as SectionState[],
    ...(args.defaults ? { defaults: args.defaults } : {}),
    ...(args.sources ? { sources: args.sources } : {}),
    ...(args.proposed_location
      ? { proposed_location: args.proposed_location }
      : {}),
  };
  return serializeDocument(
    withHeader(
      base,
      composeHeader(
        base,
        note,
        undefined,
        args.generated ?? { by: "human:seed", at: "2026-07-01T00:00:00Z" },
      ),
    ),
  );
}

/** A human confirmation entry for `body` (a seeded, already-made review). */
export function confirmedBy(
  body: string,
  at = "2026-07-13T00:00:00Z",
  by = "human:mmuster",
): { by: string; at: string; hash: string } {
  return { by, at, hash: bodyHash(body) };
}

const run = promisify(execFile);

export interface Bundle {
  root: string;
  git: (args: string[]) => Promise<string>;
  read: (rel: string) => Promise<string>;
  write: (rel: string, text: string) => Promise<void>;
  cleanup: () => Promise<void>;
}

/** Create a temp directory initialized as a git repo with a couple of notes. */
export async function makeBundle(): Promise<Bundle> {
  const root = await mkdtemp(join(tmpdir(), "taflux-"));
  const git = async (args: string[]): Promise<string> => {
    const { stdout } = await run("git", ["-C", root, ...args], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return stdout;
  };

  await git(["init", "-q"]);
  // Local (repo-scoped) identity for the initial commit only; the server
  // supplies its own author via -c and must not depend on this.
  await git(["config", "user.name", "Seed"]);
  await git(["config", "user.email", "seed@example.test"]);
  // git's housekeeping in the background (`git maintenance run --auto`,
  // started after a commit since ADR 0062, not awaited) may still write
  // into .git/objects while the test deletes the folder: «ENOTEMPTY» in
  // the cleanup (m4-namespaces.test.ts, 2026-11-30). Off, as in
  // `copyKgiRepo` below.
  await git(["config", "gc.auto", "0"]);
  await git(["config", "maintenance.auto", "false"]);

  await mkdir(join(root, "internal", "guidelines"), { recursive: true });
  await writeFile(
    join(root, "internal", "guidelines", "auth-service.md"),
    AUTH_MD,
    "utf8",
  );
  // A reserved file that list_notes must skip. Without frontmatter, since OKF
  // §8 only allows `okf_version` in a bundle-root index.md.
  await writeFile(join(root, "index.md"), "# Bundle\n", "utf8");
  await mkdir(join(root, "schema"), { recursive: true });
  await writeFile(join(root, "schema", "vocabulary.md"), VOCAB_MD, "utf8");
  // Every known person is admin here. Until ADR 0051 the tests ran without
  // a person, and then no roles applied, the admin's included; since then
  // every server has a person (actorAsPerson), and an admin tool needs her
  // in `admins`. A test about the admin role writes its own repo.md.
  // Not REPO_MD itself: several tests write REPO_MD and commit it, which
  // needs a change to commit.
  await writeFile(
    join(root, "schema", "repo.md"),
    `${REPO_MD}\nSeeded by makeBundle: every known person is admin (ADR 0051).\n`,
    "utf8",
  );

  await git(["add", "-A"]);
  await git(["commit", "-q", "-m", "seed"]);

  return {
    root,
    git,
    read: (rel: string) => readFile(join(root, rel), "utf8"),
    write: async (rel: string, text: string) => {
      await mkdir(dirname(join(root, rel)), { recursive: true });
      await writeFile(join(root, rel), text, "utf8");
    },
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

/**
 * The actor as a person, with the groups `schema/roles.md` lists it in, read
 * now. Since ADR 0051 every server runs with a known person; a test that is
 * not about who asks gets this one, so it reads exactly what the endpoint
 * read without a person before. Roles apply to her, which they did not
 * without a person (ADR 0014, point 7, until ADR 0051).
 */
export async function actorAsPerson(
  root: string,
  actor: "agent" | "human",
): Promise<Person> {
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
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/**
 * The seeded note. The overview is confirmed by a human (an entry for its
 * exact text); the timeout is unconfirmed and loosened to human_on_doubt, so
 * the agent may maintain it — sec-a01f22 stays human_only and untouchable.
 *
 * Formerly two files (AUTH_MD + AUTH_META sidecar); one file now.
 */
export const AUTH_OVERVIEW = "The auth service issues short-lived tokens.";
export const AUTH_TIMEOUT = "The client timeout is 30 seconds.";
export const AUTH_MD = noteText({
  type: "guideline",
  title: "Auth Service",
  body:
    `## Overview {#sec-a01f22}\n\n${AUTH_OVERVIEW}\n\n` +
    `## Timeout configuration {#sec-b1e8d4}\n\n${AUTH_TIMEOUT}`,
  defaults: { owner: "team-platform", review_interval: "3M" },
  sections: [
    {
      id: "sec-a01f22",
      tier: "informational",
      verified: [confirmedBy(AUTH_OVERVIEW)],
    },
    { id: "sec-b1e8d4", tier: "binding", curation: "human_on_doubt" },
  ],
});

export const VOCAB_MD = `---
type: schema
vocabulary:
  types:
    - type: guideline
      default_tier: recommended
      default_review_interval: 3M
      curation_cap: human_on_doubt
    - type: principle
      default_tier: binding
      description: A binding rule everything else follows from.
      synonyms: [grundsatz]
  tags: [security, onboarding]
  relations:
    - term: see_also
      reverse: see also
      description: Worth reading alongside this one.
      synonyms: [related]
---

## Terms
`;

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
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/**
 * `schema/repo.md` for tests. Until 2026-11-18 it named an operator, under
 * whose name confirmations went without sign-in; that is gone (ADR 0014).
 * Confirming tests sign in as CONFIRMER instead.
 */
export const REPO_MD = `---
type: schema
company: Test AG
admins: [everyone]
---

## Repository
`;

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
  const d =
    state && body !== undefined ? deriveSection(state, body) : undefined;
  return { state, trust: d?.trust, okf: d?.okf, text };
}

const KUENDIGUNG_STANDARD =
  "Die ordentliche Kündigungsfrist beträgt drei Monate zum Quartalsende.";
const KUENDIGUNG_SPECIAL =
  "Für diese Person gilt abweichend eine Kündigungsfrist von zwölf Monaten.";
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
 * (kgi-tree.global-setup.ts). Since 2026-11-22; until then each of these
 * test files built it itself, about 15 s each. A test that checks the
 * generator itself still runs it (demo-ingenieurbuero.test.ts,
 * okf-native.test.ts).
 */
export async function copyKgiRepo(root: string): Promise<void> {
  await cp(inject("kgiRepo"), root, { recursive: true });
  // The tests commit into this copy through the server; git may then start
  // `gc --auto` in the background, which still writes into .git/objects
  // while the test deletes the folder: «ENOTEMPTY» in the cleanup
  // (test:demo 2026-11-27, edge-confirmation.test.ts in test:leak the same
  // day). Off for the copy only, as in test/demo/gross.demo.ts.
  await run("git", ["-C", root, "config", "gc.auto", "0"]);
  await run("git", ["-C", root, "config", "maintenance.auto", "false"]);
}
