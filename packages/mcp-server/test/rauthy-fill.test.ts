import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { loadPeople } from "../src/auth/dev-login.js";

/**
 * docker/auth/rauthy/fill-demo.mjs fills Rauthy with the demo persons. It
 * has its own small reader for docker/dev/personen.yaml (no packages); it
 * must read the same persons as Dev-Login. The requests themselves were
 * checked against Rauthy's OpenAPI description (0.37.2) when written; here
 * the parts that matter for taflux.
 */
const root = (p: string): string => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

interface Plan {
  groups: string[];
  users: { email: string; update: { groups: string[]; password: string } }[];
  clients: {
    id: string;
    update: {
      access_token_lifetime: number;
      flows_enabled: string[];
      default_aud?: string[];
      default_scopes: string[];
    };
  }[];
}

describe("filling Rauthy with the demo", () => {
  it("reads the same persons as Dev-Login, and plans groups, persons and clients", async () => {
    const script = root("docker/auth/rauthy/fill-demo.mjs");
    const m = (await import(script)) as {
      readPeople: (t: string) => { id: string; name: string; groups: string[] }[];
      plan: (p: unknown) => Plan;
    };
    const file = root("docker/dev/personen.yaml");
    const people = m.readPeople(await readFile(file, "utf8"));
    expect(people).toEqual(
      (await loadPeople(file)).map((p) => ({
        id: p.id,
        name: p.name,
        groups: [...p.groups],
      })),
    );
    const p = m.plan(people);
    // 8 groups of the small demo and 7 more of the large one: every person
    // carries both (docs/graveyard/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 2). Ten
    // persons and Max Mustermann with his group `redaktion-fachwissen`, who
    // writes the articles of the large size (docs/graveyard/entwurf/demo-ausbau.md#tfx-18da7e3).
    expect(p.groups).toHaveLength(15);
    expect(p.users).toHaveLength(11);
    expect(p.users[0]!.email).toBe("andrea.keller@ingenieurbuero.test");
    expect(p.users[0]!.update.groups).toEqual(["geschaeftsleitung", "projekt-a", "team-sonnenhalde"]);
    const editor = p.clients.find((c) => c.id === "taflux-editor")!;
    // 600 s: Rauthy's refresh token is valid only in the last minute.
    expect(editor.update.access_token_lifetime).toBe(600);
    expect(editor.update.default_scopes).toContain("groups");
    const versuch = p.clients.find((c) => c.id === "taflux-versuch")!;
    // ADR 0012, strict case: taflux itself is the recipient.
    expect(versuch.update.default_aud).toEqual(["http://localhost:8849/mcp"]);
    expect(versuch.update.flows_enabled).toContain("password");
  });

  // `demo init --size medium --ids` wants every person of the size and no
  // stranger; one missing here would only show after filling a real server.
  it("with --size medium, plans exactly the persons and groups of the medium demo", async () => {
    const m = (await import(root("docker/auth/rauthy/fill-demo.mjs"))) as {
      readPeople: (t: string) => { id: string; name: string; groups: string[] }[];
      peopleFor: (p: unknown, size?: string) => { id: string; groups: string[] }[];
      sizeOf: (argv: string[]) => string | undefined;
      plan: (p: unknown) => Plan;
    };
    const { mediumGroups, mediumPeople } = await import("../src/demo/fixture-medium.js");
    const all = m.readPeople(await readFile(root("docker/dev/personen.yaml"), "utf8"));
    const medium = m.peopleFor(all, m.sizeOf(["--ids", "x", "--size", "medium"]));
    const expected = mediumPeople();
    expect(Object.fromEntries(medium.map((p) => [p.id, [...p.groups].sort()]))).toEqual(
      Object.fromEntries(Object.entries(expected).map(([id, p]) => [id, [...p.groups].sort()])),
    );
    expect(medium).toHaveLength(9);
    expect(m.plan(medium).groups).toEqual(mediumGroups());
    expect(m.peopleFor(all, m.sizeOf([]))).toHaveLength(11);
    expect(() => m.sizeOf(["--size", "large"])).toThrow(/medium/);
    expect(() => m.sizeOf(["--size"])).toThrow(/medium/);
  });

  it("keeps a password Rauthy already has (second run, Rauthy 0.37.2 answer)", async () => {
    const m = (await import(root("docker/auth/rauthy/fill-demo.mjs"))) as {
      isPasswordReuse: (e: unknown) => boolean;
    };
    const reuse = Object.assign(
      new Error(
        'PUT /users/x: HTTP 400 {"error":"BadRequest","message":"The new password must not be one of the last 3 used passwords"}',
      ),
      { status: 400 },
    );
    expect(m.isPasswordReuse(reuse)).toBe(true);
    expect(m.isPasswordReuse(Object.assign(new Error("HTTP 400 other"), { status: 400 }))).toBe(false);
    expect(m.isPasswordReuse(Object.assign(new Error(reuse.message), { status: 401 }))).toBe(false);
  });
});

// The password and the API key of the demo stand in this public repository. On
// a server others can reach, anybody could sign in as the administrator.
describe("filling a Rauthy on another computer", () => {
  interface Settings {
    base: string;
    password: string;
    local: boolean;
    editorUrl?: string;
  }
  const script = async () =>
    (await import(root("docker/auth/rauthy/fill-demo.mjs"))) as {
      settingsOf: (env: Record<string, string>) => Settings;
      readPeople: (t: string) => unknown;
      plan: (p: unknown, s: Settings) => { clients: { id: string; update: Record<string, unknown> }[] } & Plan;
      DEMO_PASSWORD: string;
    };
  const REMOTE = {
    RAUTHY_URL: "https://idp.example.com/auth/v1",
    RAUTHY_API_KEY: "filling$an-own-secret",
    DEMO_USERS_PASSWORD: "an-own-password-of-24-ch",
    TAFLUX_EDITOR_URL: "https://app.example.com:8848/",
  };

  it("on this computer the known values stay", async () => {
    const m = await script();
    for (const url of [
      "https://localhost:8443/auth/v1",
      "http://rauthy.localhost:8080/auth/v1",
      "http://127.0.0.1:8080",
    ]) {
      expect(m.settingsOf({ RAUTHY_URL: url })).toMatchObject({ local: true, password: m.DEMO_PASSWORD });
    }
  });

  it.each([
    ["the password is missing", { DEMO_USERS_PASSWORD: "" }, /DEMO_USERS_PASSWORD is missing/],
    ["the password is the known one", { DEMO_USERS_PASSWORD: "Test-1234!!!!!" }, /known password/],
    ["the password is short", { DEMO_USERS_PASSWORD: "short" }, /at least 20/],
    ["the API key is missing", { RAUTHY_API_KEY: "" }, /RAUTHY_API_KEY/],
    [
      "the API key is the known one under another name",
      { RAUTHY_API_KEY: "x$tafluxDemoNurLokalNieImBetrieb0123456789abcdefghijklmnopqrstuvwxyzABCD" },
      /RAUTHY_API_KEY/,
    ],
    ["it is not HTTPS", { RAUTHY_URL: "http://idp.example.com/auth/v1" }, /https:\/\//],
    ["the certificate is not checked", { NODE_TLS_REJECT_UNAUTHORIZED: "0" }, /NODE_EXTRA_CA_CERTS/],
    ["the address of the editor is missing", { TAFLUX_EDITOR_URL: "" }, /TAFLUX_EDITOR_URL/],
    // Looks like this computer, but is not.
    [
      "the name only begins with localhost",
      { RAUTHY_URL: "https://localhost.example.com", DEMO_USERS_PASSWORD: "" },
      /DEMO_USERS_PASSWORD/,
    ],
  ])("refuses when %s", async (_what, change, why) => {
    const m = await script();
    expect(() => m.settingsOf({ ...REMOTE, ...change })).toThrow(why);
  });

  it("uses the own values, and creates no client that signs in with name and password", async () => {
    const m = await script();
    const settings = m.settingsOf(REMOTE);
    const p = m.plan(m.readPeople(await readFile(root("docker/dev/personen.yaml"), "utf8")), settings);
    expect(p.users.every((u) => u.update.password === REMOTE.DEMO_USERS_PASSWORD)).toBe(true);
    expect(p.clients.map((c) => c.id)).toEqual(["taflux-editor"]);
    expect(p.clients[0]!.update).toMatchObject({
      redirect_uris: ["https://app.example.com:8848/auth/callback/idp"],
      post_logout_redirect_uris: ["https://app.example.com:8848/"],
    });
  });
});

// The file for `taflux demo init --ids` (docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec):
// what the script writes, the demo reads back, one person per line.
describe("the identifiers Rauthy gave the persons", () => {
  it("are written so that the demo reads them back unchanged", async () => {
    const m = (await import(root("docker/auth/rauthy/fill-demo.mjs"))) as {
      idsYaml(ids: Record<string, string>): string;
    };
    const { readPersonIds } = await import("../src/demo/person-ids.js");
    const { LARGE_PEOPLE } = await import("../src/demo/fixture-large.js");
    const ids = Object.fromEntries(Object.keys(LARGE_PEOPLE).map((p, i) => [p, `Rx${i}abcDEF-123`]));
    expect(readPersonIds(m.idsYaml(ids), LARGE_PEOPLE)).toEqual(ids);

    // Filled for every size, built in the medium one: the others are left out,
    // but a person no size knows is still a mistake.
    const { mediumPeople } = await import("../src/demo/fixture-medium.js");
    const medium = mediumPeople();
    const read = readPersonIds(m.idsYaml(ids), medium, LARGE_PEOPLE);
    expect(Object.keys(read).sort()).toEqual(Object.keys(medium).sort());
    expect(() => readPersonIds(m.idsYaml({ ...ids, nobody: "Rx" }), medium, LARGE_PEOPLE)).toThrow(/nobody/);
    expect(() => readPersonIds(m.idsYaml({ "petra.schmid": "Rx" }), medium, LARGE_PEOPLE)).toThrow(/no identifier for/);
  });
});
