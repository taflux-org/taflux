import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * An agent signs in at a running deployment and reads: the demo «Mini-Firma»
 * with Rauthy (docs/getting-started-demo/03-mini-firma-rauthy.md).
 *
 * It shows two things:
 *  - how a program gets a token from the identity provider and calls taflux
 *    with it on behalf of a person (ADR 0011, ADR 0012);
 *  - which sections went out. With the encrypted log switched on (ADR 0113),
 *    these are the ones it must contain: one line for each step that says
 *    «one line».
 *
 * It changes nothing in the knowledge base and prints no token, no password
 * and no secret.
 *
 * Not how a real app signs in: it uses the client `taflux-versuch`, which may
 * send the password of a person. A real app opens the sign-in page.
 */

const RAUTHY = process.env.TAFLUX_LIVE_RAUTHY_URL ?? "http://localhost:8080/auth/v1";
const ENDPOINT = process.env.TAFLUX_LIVE_ENDPOINT ?? "http://localhost:8849/mcp";
const ENV_FILE = process.env.TAFLUX_LIVE_ENV_FILE ?? fileURLToPath(new URL("../../../../.env.mini", import.meta.url));
const PERSON = "reto.brunner@ingenieurbuero.test";
/** The password of all people of the demo (docker/auth/README.md). */
const PASSWORD = "Test-1234!!!!!";
const NOTE = "brandschutz/fluchtwege.md";

const say = (text: string): void => console.log(`  ${text}`);

/** The answer as JSON; anything but 2xx fails with what was asked, never with the secret. */
async function json(what: string, res: Response): Promise<Record<string, unknown>> {
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as Record<string, unknown>;
}

/** The secret of the client `taflux-versuch`, read with the API key of the demo. */
async function clientSecret(): Promise<string> {
  if (!existsSync(ENV_FILE)) throw new Error(`${ENV_FILE} is missing: set up the demo «Mini-Firma» first`);
  const key = /^RAUTHY_API_KEY_SECRET=(.+)$/m.exec(readFileSync(ENV_FILE, "utf8"))?.[1]?.trim();
  if (!key) throw new Error(`RAUTHY_API_KEY_SECRET is missing in ${ENV_FILE}`);
  const answer = await json(
    "Rauthy, secret of taflux-versuch",
    await fetch(`${RAUTHY}/clients/taflux-versuch/secret`, {
      method: "POST",
      headers: { authorization: `API-Key taflux_demo$${key}` },
    }),
  );
  return String(answer.secret ?? "");
}

/** An access token for the person, valid for taflux-local. */
async function signIn(): Promise<string> {
  const answer = await json(
    "Rauthy, sign-in",
    await fetch(`${RAUTHY}/oidc/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "password",
        username: PERSON,
        password: PASSWORD,
        // Rauthy puts the groups into the token only when asked for them.
        scope: "openid profile email groups",
        client_id: "taflux-versuch",
        client_secret: await clientSecret(),
      }),
    }),
  );
  return String(answer.access_token ?? "");
}

describe("an agent at taflux-local", () => {
  let token = "";
  beforeAll(async () => {
    token = await signIn();
  });

  it("is refused without a token, and told where to sign in", async () => {
    const res = await fetch(ENDPOINT, { method: "POST" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
  });

  it("gets a token that names the person and this endpoint", () => {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as Record<
      string,
      unknown
    >;
    expect([claims.aud].flat()).toContain(ENDPOINT);
    say(`signed in: person ${claims.sub}, program ${claims.azp ?? "(not named)"}`);
  });

  it("searches and reads on behalf of the person", async () => {
    const client = new Client({ name: "taflux-live-test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(ENDPOINT), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    const call = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
      const r = await client.callTool({ name, arguments: args });
      expect(r.isError, `${name}: ${JSON.stringify(r.content)}`).toBeFalsy();
      return r.structuredContent as T;
    };
    try {
      const { hits } = await call<{ hits: { file: string; section_id: string }[] }>("search_knowledge", {
        query: "Fluchtwege Tiefgarage",
        limit: 3,
      });
      const first = hits[0];
      if (!first) throw new Error("the search found nothing: has the index service read the knowledge base?");
      say(`search_knowledge, one line, text of: ${hits.map((h) => h.section_id).join(" ")}`);

      const { sections: read } = await call<{ sections: { section_id: string }[] }>("read_sections", {
        sections: hits.map((h) => ({ file: h.file, section_id: h.section_id })),
      });
      expect(read[0]?.section_id).toBe(first.section_id);
      say(`read_sections, one line, text of: ${read.map((s) => s.section_id).join(" ")}`);

      const { sections } = await call<{ sections: { section_id: string }[] }>("read_note", { file: NOTE });
      expect(sections.length).toBeGreaterThan(0);
      say(`read_note, one line, titles of: ${sections.map((s) => s.section_id).join(" ")}`);

      const { notes } = await call<{ notes: unknown[] }>("list_notes", { prefix: "brandschutz" });
      expect(notes.length).toBeGreaterThan(0);
      say(`list_notes, no line: ${notes.length} notes, no section`);
    } finally {
      await client.close();
    }
  });
});
