import type { Server } from "node:http";

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Person } from "@taflux/knowledge-store";

import { makeBundle, noteText, type Bundle } from "./helpers.js";
import { createHttpApp } from "../src/http.js";
import { assertKnownPerson, readConfig, readSignIn } from "../src/server.js";

/**
 * Single-person mode (ADR 0016, decided 2026-11-18): one person runs taflux
 * for herself, without an identity provider. Without it she could write
 * but never confirm (ADR 0014: confirming needs a signed-in person), and
 * nothing would reach a filtering space.
 *
 * The safe half: it never runs beside another sign-in, never
 * half-configured — and the roles of the bundles apply to her as to
 * anyone. The useful half: she confirms, under her own name.
 *
 * Since ADR 0051 (docs/adr/0051-immer-eine-bekannte-person.md) an agent
 * endpoint in this mode acts on her behalf: her reader circle, at most her
 * roles, never a confirmation. Until then it refused to start («an agent
 * never acts as a person»); without a person it then had no roles at all.
 */

const ENV = {
  TAFLUX_SINGLE_PERSON_ID: "reto",
  TAFLUX_SINGLE_PERSON_NAME: "Reto Brunner",
  TAFLUX_SINGLE_PERSON_GROUPS: "inhaber",
};
const RETO: Person = { id: "reto", name: "Reto Brunner", groups: ["inhaber"] };

describe("starting in single-person mode: what must not run", () => {
  it("unset is no sign-in; set completely, the person", () => {
    expect(readSignIn({}, "human")).toBeUndefined();
    expect(readSignIn(ENV, "human")).toEqual({ kind: "single", person: RETO });
    expect(
      readSignIn(
        { ...ENV, TAFLUX_SINGLE_PERSON_GROUPS: "inhaber, team" },
        "human",
      ),
    ).toEqual({
      kind: "single",
      person: { ...RETO, groups: ["inhaber", "team"] },
    });
  });

  it("refuses to start half configured, rather than run as nobody", () => {
    for (const key of Object.keys(ENV)) {
      const env: Record<string, string> = { ...ENV };
      delete env[key];
      expect(() => readSignIn(env, "human")).toThrow(new RegExp(key));
    }
    expect(() =>
      readSignIn({ ...ENV, TAFLUX_SINGLE_PERSON_ID: "Reto B" }, "human"),
    ).toThrow(/lowercase/);
  });

  it("refuses to start beside Dev-Login or an identity provider", () => {
    expect(() =>
      readSignIn({ ...ENV, TAFLUX_DEV_LOGIN: "1" }, "human"),
    ).toThrow(/together/);
    expect(() => readSignIn({ ...ENV, TAFLUX_AUTH: "oidc" }, "human")).toThrow(
      /together/,
    );
  });

  // Until ADR 0051: «refuses to start at an agent endpoint: an agent never
  // acts as a person». Now the agent acts on her behalf (see below).
  it("at an agent endpoint, and over stdio, readConfig hands the person over as well", () => {
    expect(readSignIn(ENV, "agent")).toEqual({ kind: "single", person: RETO });
    const env = {
      ...ENV,
      TAFLUX_BUNDLE_ROOT: "/x",
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
    };
    expect(readConfig({ ...env, TAFLUX_TRANSPORT: "http" }).singlePerson).toEqual(RETO);
    expect(readConfig(env).singlePerson).toEqual(RETO);
  });

  it("readConfig hands the person to the editor backend", () => {
    const config = readConfig({
      ...ENV,
      TAFLUX_ACTOR: "human",
      TAFLUX_BUNDLE_ROOT: "/x",
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
    });
    expect(config.singlePerson).toEqual(RETO);
    expect(config.devLogin).toBeUndefined();
    expect(config.oidc).toBeUndefined();
  });

  it("the HTTP app refuses it beside Dev-Login, too, and takes it at an agent endpoint", () => {
    const base = { bundleRoot: "/x", author: { name: "t", email: "t@t" } };
    expect(() =>
      createHttpApp({ ...base, actor: "agent", singlePerson: RETO }),
    ).not.toThrow();
    expect(() =>
      createHttpApp({
        ...base,
        actor: "human",
        singlePerson: RETO,
        devLogin: { secret: "x".repeat(32), peopleFile: "/p.yaml" },
      }),
    ).toThrow(/beside another sign-in/);
  });
});

/**
 * ADR 0051: taflux runs only with a known person. Until then an endpoint
 * without sign-in started and had no roles (ADR 0014, point 7): whoever
 * reached it changed everything. Behaviour without a person is no longer
 * tested; this is the one test that it does not start (decided 2026-11-27).
 */
describe("without a known person taflux does not start", () => {
  const env = {
    TAFLUX_BUNDLE_ROOT: "/x",
    TAFLUX_GIT_AUTHOR_NAME: "t",
    TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
  };

  it("refuses with a message naming what to set; the write-only endpoint is the one exception", () => {
    for (const actor of ["agent", "human"]) {
      for (const transport of ["http", "stdio"]) {
        expect(() =>
          readConfig({ ...env, TAFLUX_ACTOR: actor, TAFLUX_TRANSPORT: transport }),
        ).toThrow(/known person[\s\S]*TAFLUX_AUTH=oidc[\s\S]*TAFLUX_SINGLE_PERSON_ID/);
      }
    }
    // The other side: a write-only endpoint (a program such as a customer
    // portal) reads nothing; what it writes waits in quarantine.
    expect(
      readConfig({ ...env, TAFLUX_PROFILE: "write-only", TAFLUX_TRANSPORT: "http" })
        .profile,
    ).toBe("write-only");
    expect(() =>
      assertKnownPerson(undefined, { writeOnly: true, stdio: false }),
    ).not.toThrow();
  });

  it("over stdio refuses Dev-Login and an identity provider instead of dropping them", () => {
    for (const kind of ["dev", "oidc", "oidc-agent"] as const) {
      expect(() =>
        assertKnownPerson({ kind } as never, { writeOnly: false, stdio: true }),
      ).toThrow(/stdio carries no sign-in/);
      expect(() =>
        assertKnownPerson({ kind } as never, { writeOnly: false, stdio: false }),
      ).not.toThrow();
    }
    expect(() =>
      assertKnownPerson(
        { kind: "single", person: RETO },
        { writeOnly: false, stdio: true },
      ),
    ).not.toThrow();
  });

  it("the HTTP app and buildServer refuse it as well, except for the write-only endpoint", async () => {
    const base = { bundleRoot: "/x", author: { name: "t", email: "t@t" } };
    for (const actor of ["agent", "human"] as const) {
      expect(() => createHttpApp({ ...base, actor })).toThrow(/known person/);
    }
    expect(() =>
      createHttpApp({ ...base, actor: "agent", profile: "write-only", clientId: "portal" }),
    ).not.toThrow();
    const { buildServer } = await import("../src/server.js");
    expect(() => buildServer({ ...base, actor: "agent" })).toThrow(
      /needs currentPerson/,
    );
  });
});

async function seedTwoBundles(bundle: Bundle): Promise<void> {
  await bundle.write(
    "schema/repo.md",
    "---\ntype: schema\ncompany: Test\nadmins: [inhaber]\n---\n\n# Repo\n",
  );
  await bundle.write(
    "schema/roles.md",
    "---\ntype: schema\ngroups:\n  inhaber: []\n  andere: []\n---\n\n# Roles\n",
  );
  // `wissen`: hers. `fremd`: she reads it, but changes and confirms
  // nothing there — the roles apply to her as to anyone.
  await bundle.write(
    "wissen/.taflux.yaml",
    "bundle_id: bnd_0c0c01\nreaders:\n  - everyone\nmaintainers:\n  - inhaber\n",
  );
  await bundle.write(
    "fremd/.taflux.yaml",
    "bundle_id: bnd_0c0c02\nreaders:\n  - everyone\nmaintainers:\n  - andere\n",
  );
  for (const [file, id] of [
    ["wissen/regel.md", "sec-0c0001"],
    ["fremd/regel.md", "sec-0c0002"],
  ] as const) {
    await bundle.write(
      file,
      noteText({
        title: "Regel",
        body: `## Regel {#${id}}\n\nText.`,
        sections: [{ id }],
      }),
    );
  }
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "init"]);
}

/** Starts an endpoint in single-person mode for Reto; resolves to its base URL. */
async function listenAs(
  bundle: Bundle,
  actor: "agent" | "human",
): Promise<{ server: Server; base: string }> {
  const app = createHttpApp({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
    singlePerson: RETO,
  });
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

describe("working in single-person mode", () => {
  let bundle: Bundle;
  let server: Server | undefined;
  let base: string;

  beforeEach(async () => {
    bundle = await makeBundle();
    await seedTwoBundles(bundle);
    ({ server, base } = await listenAs(bundle, "human"));
  });
  afterEach(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
    await bundle.cleanup();
  });

  it("/auth/me names her, without a sign-in step", async () => {
    const res = await fetch(`${base}/auth/me`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mode: "single", person: RETO });
  });

  it("she confirms under her own name where she holds the role, and not elsewhere", async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`));
    const client = new Client({ name: "single-test", version: "0" });
    await client.connect(transport);
    try {
      const ok = (await client.callTool({
        name: "confirm_section",
        arguments: { file: "wissen/regel.md", section_id: "sec-0c0001" },
      })) as { isError?: boolean };
      expect(ok.isError, JSON.stringify(ok)).toBeFalsy();
      expect(await bundle.read("wissen/regel.md")).toMatch(
        /id: sec-0c0001, [^\n]*verified: \[\{ by: human:reto,/,
      );
      const refused = (await client.callTool({
        name: "confirm_section",
        arguments: { file: "fremd/regel.md", section_id: "sec-0c0002" },
      })) as { isError?: boolean; structuredContent?: any };
      expect(refused.isError).toBe(true);
      expect(refused.structuredContent?.error?.reason).toBe(
        "role_missing_confirmer",
      );
    } finally {
      await client.close();
    }
  });
});

describe("an agent endpoint in single-person mode acts on her behalf (ADR 0051)", () => {
  let bundle: Bundle;
  let server: Server | undefined;
  let base: string;

  beforeEach(async () => {
    bundle = await makeBundle();
    await seedTwoBundles(bundle);
    ({ server, base } = await listenAs(bundle, "agent"));
  });
  afterEach(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
    await bundle.cleanup();
  });

  // Both sides in one test (arbeitsweise.md, «Umgang mit Tests»): she
  // reads through her agent; her agent changes nothing where she may not,
  // and confirms nothing, even where she may.
  it("reads what she reads, is refused where she lacks the role, and never confirms", async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`));
    const client = new Client({ name: "single-agent-test", version: "0" });
    await client.connect(transport);
    try {
      const read = (await client.callTool({
        name: "read_note",
        arguments: { file: "wissen/regel.md" },
      })) as { isError?: boolean };
      expect(read.isError, JSON.stringify(read)).toBeFalsy();

      const before = await bundle.read("fremd/regel.md");
      const write = (await client.callTool({
        name: "write_section",
        arguments: {
          file: "fremd/regel.md",
          section_id: "sec-0c0002",
          body: "Geändert.",
        },
      })) as { isError?: boolean; structuredContent?: any };
      expect(write.isError).toBe(true);
      expect(write.structuredContent?.error?.reason).toBe(
        "role_missing_maintainer",
      );
      expect(await bundle.read("fremd/regel.md")).toBe(before);

      const confirm = (await client.callTool({
        name: "confirm_section",
        arguments: { file: "wissen/regel.md", section_id: "sec-0c0001" },
      })) as { isError?: boolean };
      expect(confirm.isError).toBe(true);
      expect(await bundle.read("wissen/regel.md")).not.toMatch(/human:reto/);
    } finally {
      await client.close();
    }
  });
});
