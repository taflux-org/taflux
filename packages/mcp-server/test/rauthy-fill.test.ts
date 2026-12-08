import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, it, expect } from "vitest";

import { loadPeople } from "../src/auth/dev-login.js";

/**
 * docker/auth/rauthy/fill-demo.mjs fills Rauthy with the demo persons. It
 * has its own small reader for docker/dev/personen.yaml (no packages); it
 * must read the same persons as Dev-Login. The requests themselves were
 * checked against Rauthy's OpenAPI description (0.37.2) when written; here
 * the parts that matter for taflux.
 */
const root = (p: string): string =>
  fileURLToPath(new URL(`../../../${p}`, import.meta.url));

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
      readPeople: (
        t: string,
      ) => { id: string; name: string; groups: string[] }[];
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
    // carries both (docs/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 2). Ten
    // persons and Max Mustermann with his group `redaktion-fachwissen`, who
    // writes the articles of the large size (docs/entwurf/demo-ausbau.md#tfx-18da7e3).
    expect(p.groups).toHaveLength(15);
    expect(p.users).toHaveLength(11);
    expect(p.users[0]!.email).toBe("andrea.keller@ingenieurbuero.test");
    expect(p.users[0]!.update.groups).toEqual([
      "geschaeftsleitung",
      "projekt-a",
      "team-sonnenhalde",
    ]);
    const editor = p.clients.find((c) => c.id === "taflux-editor")!;
    // 600 s: Rauthy's refresh token is valid only in the last minute.
    expect(editor.update.access_token_lifetime).toBe(600);
    expect(editor.update.default_scopes).toContain("groups");
    const versuch = p.clients.find((c) => c.id === "taflux-versuch")!;
    // ADR 0012, strict case: taflux itself is the recipient.
    expect(versuch.update.default_aud).toEqual(["http://localhost:8849/mcp"]);
    expect(versuch.update.flows_enabled).toContain("password");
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
    expect(
      m.isPasswordReuse(
        Object.assign(new Error("HTTP 400 other"), { status: 400 }),
      ),
    ).toBe(false);
    expect(
      m.isPasswordReuse(
        Object.assign(new Error(reuse.message), { status: 401 }),
      ),
    ).toBe(false);
  });
});

// The file for `taflux demo init --ids` (docs/entwurf/demo-ausbau.md#tfx-ae346ec):
// what the script writes, the demo reads back, one person per line.
describe("the identifiers Rauthy gave the persons", () => {
  it("are written so that the demo reads them back unchanged", async () => {
    const m = (await import(root("docker/auth/rauthy/fill-demo.mjs"))) as {
      idsYaml(ids: Record<string, string>): string;
    };
    const { readPersonIds } = await import("../src/demo/person-ids.js");
    const { GROSS_PEOPLE } = await import("../src/demo/fixture-gross.js");
    const ids = Object.fromEntries(
      Object.keys(GROSS_PEOPLE).map((p, i) => [p, `Rx${i}abcDEF-123`]),
    );
    expect(readPersonIds(m.idsYaml(ids), GROSS_PEOPLE)).toEqual(ids);
  });
});
