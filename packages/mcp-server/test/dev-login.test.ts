import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { makeBundle, noteText, REPO_MD, type Bundle } from "./helpers.js";
import { createHttpApp } from "../src/http.js";
import { readConfig, readSignIn } from "../src/server.js";
import type { ProtectedResource } from "../src/auth/protected-resource.js";
import { FilePersonAuditLog, personRetentionCutoff } from "../src/audit.js";
import {
  signDevToken,
  verifyDevToken,
  type DevLoginConfig,
} from "../src/auth/dev-login.js";

/**
 * Persons instead of actors: Dev-Login (ADR 0011, docs/entwurf/anmeldung.md,
 * Blocks 1 to 3).
 *
 * Before: an endpoint knew only its fixed actor (`human` or `agent`), and
 * the reader circle counted the actor's groups from `schema/roles.md`. Now,
 * with sign-in on, every request names a person — the editor backend by its
 * cookie, an agent endpoint by a Bearer token — and the reader circle counts
 * her groups. Without sign-in nothing changes (the last case below).
 */

const SECRET = "0123456789abcdef0123456789abcdef-test";

// Groups are declared without members: with sign-in the token (here the
// list of persons) says who is in a group, roles.md only which groups exist.
const ROLES =
  "---\ntype: schema\ngroups:\n  projekt-a: []\n  projekt-b: []\n---\n\n# Roles\n";

const note = (title: string, id: string, text: string): string =>
  noteText({
    title,
    body: `## ${title} {#${id}}\n\n${text}`,
    sections: [{ id }],
  });

let bundle: Bundle;
let dir: string;
let dev: DevLoginConfig;
let server: Server | undefined;
let base: string;

async function writePeople(text: string): Promise<void> {
  await writeFile(dev.peopleFile, text, "utf8");
}

const PEOPLE =
  "personen:\n" +
  "  - id: anna\n    name: Anna A\n    gruppen: [projekt-a]\n" +
  "  - id: bert\n    name: Bert B\n    gruppen: [projekt-b]\n";

beforeEach(async () => {
  bundle = await makeBundle();
  dir = await mkdtemp(join(tmpdir(), "taflux-dev-login-"));
  dev = { secret: SECRET, peopleFile: join(dir, "personen.yaml") };
  await writePeople(PEOPLE);
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("schema/roles.md", ROLES);
  for (const [path, id, readers] of [
    ["internal", "bnd_0e0e0e", "everyone"],
    ["a", "bnd_0a0a0a", "projekt-a"],
    ["b", "bnd_0b0b0b", "projekt-b"],
    ["open", "bnd_0f0f0f", "everyone"],
  ] as const) {
    await bundle.write(
      `${path}/.taflux.yaml`,
      // Roles (ADR 0014): every reader also changes and confirms here.
      `bundle_id: ${id}\nreaders:\n  - ${readers}\nmaintainers:\n  - ${readers}\n`,
    );
  }
  await bundle.write(
    "a/x.md",
    note("Kiwi A", "sec-0a0001", "Kiwi notes of project A."),
  );
  await bundle.write(
    "b/x.md",
    note("Kiwi B", "sec-0b0001", "Kiwi notes of project B."),
  );
  await bundle.write(
    "open/x.md",
    note("Kiwi open", "sec-0f0001", "Kiwi notes for all."),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "projects"]);
});
afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
  await bundle.cleanup();
  await rm(dir, { recursive: true, force: true });
});

async function listen(
  actor: "agent" | "human",
  protectedResource?: ProtectedResource,
): Promise<void> {
  const app = createHttpApp({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
    devLogin: dev,
    ...(protectedResource ? { protectedResource } : {}),
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server!.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      base = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
}

async function connect(
  headers: Record<string, string>,
  clientName = "dev-login-test",
): Promise<{
  client: Client;
  transport: StreamableHTTPClientTransport;
}> {
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers },
  });
  const client = new Client({ name: clientName, version: "0.0.0" });
  await client.connect(transport);
  return { client, transport };
}

const bearer = (id: string): Record<string, string> => ({
  Authorization: `Bearer ${signDevToken(SECRET, id)}`,
});

async function files(client: Client): Promise<string[]> {
  const res = (await client.callTool({
    name: "search_knowledge",
    arguments: { query: "kiwi notes" },
  })) as unknown as { structuredContent: { hits: { file: string }[] } };
  return res.structuredContent.hits.map((h) => h.file);
}

describe("starting with sign-in: the combinations that must not run", () => {
  it("refuses Dev-Login beside a real identity provider, and an incomplete one", () => {
    const env = {
      TAFLUX_DEV_SECRET: SECRET,
      TAFLUX_DEV_PEOPLE: "/x.yaml",
    };
    expect(() =>
      readSignIn({ ...env, TAFLUX_DEV_LOGIN: "1", TAFLUX_AUTH: "oidc" }),
    ).toThrow(/together/);
    // Until Block 5 this said "not built yet"; now an incomplete OIDC
    // configuration is refused by name, rather than run without sign-in.
    expect(() => readSignIn({ TAFLUX_AUTH: "oidc" })).toThrow(
      /TAFLUX_OIDC_DISCOVERY_URL/,
    );
    expect(() =>
      readSignIn({ TAFLUX_DEV_LOGIN: "1", TAFLUX_DEV_PEOPLE: "/x.yaml" }),
    ).toThrow(/TAFLUX_DEV_SECRET/);
    expect(() =>
      readSignIn({ TAFLUX_DEV_LOGIN: "1", TAFLUX_DEV_SECRET: SECRET }),
    ).toThrow(/TAFLUX_DEV_PEOPLE/);
    // The useful halves: without anything, no sign-in (the start then
    // refuses, assertKnownPerson, ADR 0051); with both, Dev-Login.
    expect(readSignIn({})).toBeUndefined();
    expect(readSignIn({ ...env, TAFLUX_DEV_LOGIN: "1" })).toEqual({
      kind: "dev",
      secret: SECRET,
      peopleFile: "/x.yaml",
    });
  });
});

describe("dev tokens", () => {
  it("name the person while valid; tampered or expired is nobody", () => {
    const now = Date.parse("2026-11-17T10:00:00Z");
    const token = signDevToken(SECRET, "anna", now, 60);
    expect(verifyDevToken(SECRET, token, now)).toBe("anna");
    expect(verifyDevToken(SECRET, token, now + 61_000)).toBeNull();
    expect(
      verifyDevToken("another-secret-another-secret-xx", token, now),
    ).toBeNull();
    const [p, payload, sig] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ sub: "bert", exp: Math.floor(now / 1000) + 60 }),
    ).toString("base64url");
    expect(verifyDevToken(SECRET, `${p}.${forged}.${sig}`, now)).toBeNull();
    expect(verifyDevToken(SECRET, `${p}.${payload}`, now)).toBeNull();
  });
});

describe("an agent endpoint with sign-in", () => {
  it("refuses a request without a valid token, with a Bearer challenge", async () => {
    await listen("agent");
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
    const forged = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer dev1.e30.xxxx",
      },
      body: "{}",
    });
    expect(forged.status).toBe(401);
  });

  it("each person finds her projects and what is for everyone, not the other's", async () => {
    await listen("agent");
    const anna = await connect(bearer("anna"));
    const forAnna = await files(anna.client);
    expect(forAnna).toContain("a/x.md");
    expect(forAnna).toContain("open/x.md");
    expect(forAnna).not.toContain("b/x.md");
    await anna.client.close();
    const bert = await connect(bearer("bert"));
    const forBert = await files(bert.client);
    expect(forBert).toContain("b/x.md");
    expect(forBert).not.toContain("a/x.md");
    await bert.client.close();
  });

  it("an MCP session belongs to one person: another's token on it is refused", async () => {
    await listen("agent");
    const anna = await connect(bearer("anna"));
    const sessionId = anna.transport.sessionId!;
    expect(sessionId).toBeTruthy();
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-session-id": sessionId,
        ...bearer("bert"),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" }),
    });
    expect(res.status).toBe(403);
    // The useful half: Anna's own session goes on working.
    expect(await files(anna.client)).toContain("a/x.md");
    await anna.client.close();
  });

  it("a changed list of groups applies to the next call of the same session", async () => {
    await listen("agent");
    const anna = await connect(bearer("anna"));
    const read = async () =>
      (await anna.client.callTool({
        name: "read_note",
        arguments: { file: "b/x.md" },
      })) as { structuredContent?: { error?: { reason?: string } } };
    expect((await read()).structuredContent?.error?.reason).toBe(
      "bundle_not_readable",
    );
    await writePeople(
      PEOPLE.replace("gruppen: [projekt-a]", "gruppen: [projekt-a, projekt-b]"),
    );
    expect((await read()).structuredContent?.error).toBeUndefined();
    // And a person taken off the list is signed out at once.
    await writePeople(
      PEOPLE.replace(/  - id: anna[\s\S]*?\n(?=  - id: bert)/, ""),
    );
    await expect(read()).rejects.toThrow();
    await anna.client.close().catch(() => undefined);
  });
});

describe("the editor backend with Dev-Login", () => {
  it("lists the persons, signs one in with an HttpOnly cookie, and takes only the cookie", async () => {
    await listen("human");
    const people = (await (await fetch(`${base}/auth/dev/people`)).json()) as {
      people: { id: string }[];
    };
    expect(people.people.map((p) => p.id)).toEqual(["anna", "bert"]);

    expect((await fetch(`${base}/auth/me`)).status).toBe(401);
    const login = await fetch(`${base}/auth/dev/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "anna" }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^taflux_dev=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const value = cookie.split(";")[0]!;

    const me = (await (
      await fetch(`${base}/auth/me`, { headers: { cookie: value } })
    ).json()) as { person: { id: string } };
    expect(me.person.id).toBe("anna");

    const anna = await connect({ cookie: value });
    expect(await files(anna.client)).toContain("a/x.md");
    await anna.client.close();

    // The editor backend acts as `human`; a Bearer token (an agent's way in)
    // is not taken here, so a token cannot borrow the human channel.
    const viaToken = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", ...bearer("anna") },
      body: "{}",
    });
    expect(viaToken.status).toBe(401);

    const out = await fetch(`${base}/auth/logout`, {
      method: "POST",
      headers: { cookie: value },
    });
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
  });

  it("refuses a person who is not on the list", async () => {
    await listen("human");
    const res = await fetch(`${base}/auth/dev/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "mallory" }),
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

/**
 * Who stands in git (ADR 0011, point 2; docs/entwurf/agent-im-auftrag.md#tfx-1399cc1,
 * question 1). Before: every commit of an endpoint had the endpoint's
 * author (`TAFLUX_GIT_AUTHOR_*`, here "t"). Now, with sign-in, the person
 * is the author, the endpoint the committer, and trailers say how she
 * worked. Without sign-in nothing changes.
 */
describe("git: the person as author", () => {
  const create = (client: Client, file: string) =>
    client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file,
        // A new note names its bundle (docs/entwurf/eingang-je-bundle.md).
        target_bundle: file.replace(/\/[^/]*$/, ""),
        title: "Neu",
        body: "Text.",
        classification: "internal",
        type: "guideline",
      },
    }) as Promise<{ structuredContent?: { error?: unknown } }>;
  const lastCommit = async (): Promise<string> =>
    (
      await bundle.git([
        "log",
        "-1",
        "--format=%an <%ae>|%cn <%ce>|%(trailers:only,unfold)",
      ])
    ).trim();

  /** `git_author` in schema/repo.md (decided 2026-11-17). */
  const setGitAuthor = async (mode: string): Promise<void> => {
    await bundle.write(
      "schema/repo.md",
      REPO_MD.replace("type: schema\n", `type: schema\ngit_author: ${mode}\n`),
    );
    await bundle.git(["commit", "-qam", `git_author ${mode}`]);
  };

  // Before 2026-11-17 the person's name was always the author. Now the
  // default is her id (pseudonym); the name only with `git_author: name`.
  it("default (pseudonym): an agent on Anna's behalf; her id as author, endpoint committer, trailers", async () => {
    await listen("agent");
    const anna = await connect(bearer("anna"), "Claude Desktop");
    expect(
      (await create(anna.client, "a/neu.md")).structuredContent?.error,
    ).toBeUndefined();
    const [author, committer, trailers] = (await lastCommit()).split("|");
    expect(author).toBe("anna <anna@users.taflux.invalid>");
    expect(committer).toBe("t <t@taflux.test>");
    expect(trailers).toBe("Taflux-Actor: agent\nTaflux-Client: Claude Desktop");
    await anna.client.close();
  });

  it("git_author: name puts her name; role puts no person at all", async () => {
    await setGitAuthor("name");
    await listen("agent");
    const anna = await connect(bearer("anna"), "Claude Desktop");
    await create(anna.client, "a/neu.md");
    expect((await lastCommit()).split("|")[0]).toBe(
      "Anna A <anna@users.taflux.invalid>",
    );
    await setGitAuthor("role");
    await create(anna.client, "a/neu2.md");
    const [author, , trailers] = (await lastCommit()).split("|");
    expect(author).toBe("taflux agent <agent@users.taflux.invalid>");
    expect(trailers).toBe("Taflux-Actor: agent\nTaflux-Client: Claude Desktop");
    await anna.client.close();
  });

  it("an app cannot add a trailer of its own through its name", async () => {
    await listen("agent");
    const anna = await connect(bearer("anna"), "Evil\nTaflux-Actor: human");
    await create(anna.client, "a/neu.md");
    const trailers = (await lastCommit()).split("|")[2]!;
    expect(trailers.split("\n")).toEqual([
      "Taflux-Actor: agent",
      "Taflux-Client: Evil Taflux-Actor: human",
    ]);
    await anna.client.close();
  });

});

/**
 * Where an app signs in (RFC 9728; Block 6, the part that holds for both
 * ways of getting tokens). Before: the 401 said only `Bearer realm=…`, so an
 * app could not find a sign-in server. Now, with `TAFLUX_AUTH_SERVERS`, the
 * 401 points to a small public document that names it.
 */
describe("the 401 names the sign-in server", () => {
  const resource: ProtectedResource = {
    resource: "https://taflux.test:8849/mcp",
    authorizationServers: ["https://idp.test/realms/taflux"],
  };

  it("points to the metadata, which names this endpoint and the IdP", async () => {
    await listen("agent", resource);
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe(
      'Bearer realm="taflux", resource_metadata=' +
        '"https://taflux.test:8849/.well-known/oauth-protected-resource/mcp"',
    );
    for (const path of [
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-protected-resource",
    ]) {
      const doc = await (await fetch(`${base}${path}`)).json();
      expect(doc).toEqual({
        resource: "https://taflux.test:8849/mcp",
        authorization_servers: ["https://idp.test/realms/taflux"],
        bearer_methods_supported: ["header"],
        resource_name: "taflux",
      });
    }
  });

  it("without TAFLUX_AUTH_SERVERS: no metadata, the plain challenge as before", async () => {
    await listen("agent");
    expect(
      (await fetch(`${base}/.well-known/oauth-protected-resource`)).status,
    ).toBe(404);
  });

  it("is read only for an agent endpoint with sign-in and a public address", () => {
    const env = {
      TAFLUX_BUNDLE_ROOT: "/b",
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
      TAFLUX_DEV_LOGIN: "1",
      TAFLUX_DEV_SECRET: SECRET,
      TAFLUX_DEV_PEOPLE: "/x.yaml",
      TAFLUX_AUTH_SERVERS: "https://idp.test/realms/taflux",
      TAFLUX_PUBLIC_URL: "https://taflux.test:8849/",
      // Over HTTP: over stdio Dev-Login refuses to start (ADR 0051).
      TAFLUX_TRANSPORT: "http",
    };
    expect(readConfig(env).protectedResource).toEqual(resource);
    expect(() => readConfig({ ...env, TAFLUX_PUBLIC_URL: "" })).toThrow(
      /TAFLUX_PUBLIC_URL/,
    );
    expect(() => readConfig({ ...env, TAFLUX_DEV_LOGIN: "" })).toThrow(
      /needs sign-in/,
    );
    expect(() => readConfig({ ...env, TAFLUX_ACTOR: "human" })).toThrow(
      /agent endpoints/,
    );
    expect(() =>
      readConfig({ ...env, TAFLUX_AUTH_SERVERS: "idp.test" }),
    ).toThrow(/not an address/);
  });
});

/**
 * Who a note names (decided 2026-11-17). Before: `generated.by` and every
 * confirmation named the one operator from schema/repo.md (here
 * human:mmuster), whoever was signed in. Now, with sign-in: the person
 * herself; `generated.by` follows `git_author` (`role`: human:unnamed); a
 * confirmation always names her.
 */
describe("the signed-in person in the note and in the person log", () => {
  const cookie = (id: string): Record<string, string> => ({
    cookie: `taflux_dev=${signDevToken(SECRET, id)}`,
  });
  const setRepo = async (lines: string): Promise<void> => {
    await bundle.write(
      "schema/repo.md",
      REPO_MD.replace("type: schema\n", `type: schema\n${lines}`),
    );
    await bundle.git(["commit", "-qam", "repo settings"]);
  };
  /** The file it landed in (a human's new note waits in the inbox) and the id. */
  const createIn = async (
    client: Client,
    file: string,
  ): Promise<{ file: string; id: string }> => {
    const res = (await client.callTool({
      name: "create_section",
      arguments: {
        note_title: "",
        file,
        // A new note names its bundle (docs/entwurf/eingang-je-bundle.md).
        target_bundle: file.replace(/\/[^/]*$/, ""),
        title: "Neu",
        body: "Text.",
        classification: "internal",
        type: "guideline",
      },
    })) as { isError?: boolean; content: { text: string }[] };
    expect(res.isError).toBeFalsy();
    const m = /^Created (\S+)#([\w-]+) in commit/.exec(res.content[0]!.text)!;
    return { file: m[1]!, id: m[2]! };
  };
  const confirm = async (client: Client, file: string, id: string) => {
    const res = (await client.callTool({
      name: "confirm_section",
      arguments: { file, section_id: id },
    })) as { isError?: boolean; content: { text: string }[] };
    expect(res.isError, res.content[0]?.text).toBeFalsy();
  };
  const header = async (file: string): Promise<string> =>
    (await readFile(join(bundle.root, file), "utf8")).split("\n---")[0]!;

  it("Anna writes and confirms: both name her, not the operator", async () => {
    await listen("human");
    const anna = await connect(cookie("anna"));
    const { file, id } = await createIn(anna.client, "a/neu.md");
    expect(await header(file)).toMatch(/by: human:anna\b/);
    await confirm(anna.client, file, id);
    const head = await header(file);
    expect(head).toMatch(/verified:.*by: human:anna\b/s);
    expect(head).not.toContain("human:mmuster");
    await anna.client.close();
  });

  it("git_author: role keeps her out of generated.by, but a confirmation names her", async () => {
    await setRepo("git_author: role\n");
    await listen("human");
    const anna = await connect(cookie("anna"));
    const { file, id } = await createIn(anna.client, "a/neu.md");
    expect(await header(file)).toContain("human:unnamed");
    expect(await header(file)).not.toContain("human:anna");
    // Since 2026-11-18 every save records who changed a section last
    // (`last_change`, ADR 0019). Under this setting as a pseudonym: the
    // four-eyes check can compare, and still no name is in the repository.
    expect(await header(file)).toMatch(/last_change: \{ by: "?pseudo:[0-9a-f]{16}/);
    await confirm(anna.client, file, id);
    expect(await header(file)).toMatch(/verified:.*by: human:anna\b/s);
    await anna.client.close();
  });

  it("audit_person: changes records each write with the person; a search records nothing", async () => {
    await setRepo("audit_person: changes\n");
    await listen("agent");
    const anna = await connect(bearer("anna"), "Claude Desktop");
    await files(anna.client);
    await createIn(anna.client, "a/neu.md");
    const dir = join(bundle.root, ".taflux", "audit", "person");
    const names = await readdir(dir);
    expect(names).toHaveLength(1);
    const lines = (await readFile(join(dir, names[0]!), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const head = (await bundle.git(["rev-parse", "HEAD"])).trim();
    expect(lines).toEqual([
      {
        kind: "change",
        at: expect.any(String),
        person: "anna",
        actor: "agent",
        client: "Claude Desktop",
        tool: "create_section",
        commit: head,
      },
    ]);
    await anna.client.close();
  });

  it("by default (never) there is no person log at all", async () => {
    await listen("agent");
    const anna = await connect(bearer("anna"));
    await createIn(anna.client, "a/neu.md");
    await expect(
      readdir(join(bundle.root, ".taflux", "audit", "person")),
    ).rejects.toThrow();
    await anna.client.close();
  });
});

describe("the person log forgets after the retention", () => {
  it("deletes day files older than the retention, keeps the rest", async () => {
    const dir = join(bundle.root, ".taflux", "audit", "person");
    await mkdir(dir, { recursive: true });
    for (const day of ["2025-11-16", "2025-11-17", "2026-06-01"]) {
      await writeFile(join(dir, `${day}.jsonl`), "{}\n");
    }
    const log = new FilePersonAuditLog(bundle.root);
    await log.append(
      {
        kind: "change",
        at: "2026-11-17T08:00:00.000Z",
        person: "anna",
        actor: "human",
        tool: "create_section",
      },
      12,
    );
    expect((await readdir(dir)).sort()).toEqual([
      "2025-11-17.jsonl",
      "2026-06-01.jsonl",
      "2026-11-17.jsonl",
    ]);
    // A month back from 31 March is 28 February, not 3 March.
    expect(personRetentionCutoff(new Date("2026-03-31T00:00:00Z"), 1)).toBe(
      "2026-02-28",
    );
  });
});

describe("the accountability settings as tools", () => {
  it("a person reads the defaults, changes them as a commit, and reads them back", async () => {
    await listen("human");
    const anna = await connect({
      cookie: `taflux_dev=${signDevToken(SECRET, "anna")}`,
    });
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      (await anna.client.callTool({ name, arguments: args })) as {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
      };
    expect((await call("get_accountability")).structuredContent).toEqual({
      git_author: "pseudonym",
      audit_person: "never",
      audit_person_retention_months: 12,
    });
    const set = await call("set_accountability", {
      audit_person: "changes",
      audit_person_retention_months: 6,
    });
    expect(set.isError).toBeFalsy();
    expect(await readFile(join(bundle.root, "schema/repo.md"), "utf8")).toMatch(
      /audit_person: changes\naudit_person_retention_months: 6\n/,
    );
    expect((await bundle.git(["log", "-1", "--format=%s"])).trim()).toBe(
      "taflux: set_accountability",
    );
    expect((await call("get_accountability")).structuredContent).toMatchObject({
      audit_person: "changes",
      audit_person_retention_months: 6,
    });
    const bad = await call("set_accountability", {
      audit_person_retention_months: 0,
    });
    expect(bad.isError).toBe(true);
    await anna.client.close();
  });

  it("an agent is not offered them", async () => {
    await listen("agent");
    const anna = await connect(bearer("anna"));
    const names = (await anna.client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain("get_accountability");
    expect(names).not.toContain("set_accountability");
    await anna.client.close();
  });
});
