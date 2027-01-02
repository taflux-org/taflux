import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * docker/auth/rauthy/add-agent.mjs adds one agent app to the Rauthy of a demo.
 * What matters for taflux: a token of this app opens one endpoint and no other.
 */
const script = fileURLToPath(new URL("../../../docker/auth/rauthy/add-agent.mjs", import.meta.url));

interface AddAgent {
  plan: (argv: string[]) => { create: { id: string }; update: Record<string, unknown> };
  settingsOf: (env: Record<string, string>) => { base: string; apiKey: string };
}
const load = async () => (await import(script)) as AddAgent;
const REDIRECT = "http://localhost:3000/callback";

describe("adding an agent app to Rauthy", () => {
  it("gives the app exactly one endpoint, whether it names it or not", async () => {
    const { plan } = await load();
    for (const [endpoint, address] of [
      ["local", "http://localhost:8849/mcp"],
      ["cloud", "http://localhost:8850/mcp"],
    ] as const) {
      const { create, update } = plan(["my-app", REDIRECT, endpoint]);
      expect(create.id).toBe("my-app");
      expect(update.default_aud).toEqual([address]);
      expect(update.allowed_resources).toEqual([address]);
      // A person signs in herself; never with a password the app knows.
      expect(update.flows_enabled).toEqual(["authorization_code", "refresh_token"]);
      expect(update.challenges).toEqual(["S256"]);
    }
  });

  it("refuses both endpoints, a missing argument, and the clients that are no agents", async () => {
    const { plan } = await load();
    for (const argv of [
      ["my-app", REDIRECT],
      ["my-app", REDIRECT, "both"],
      ["my-app", REDIRECT, "local", "cloud"],
      ["my-app", "localhost:3000", "local"],
      ["taflux-editor", REDIRECT, "local"],
    ]) {
      expect(() => plan(argv), argv.join(" ")).toThrow();
    }
  });

  it("only talks to a Rauthy on this computer, and only with a key", async () => {
    const { settingsOf } = await load();
    expect(settingsOf({ RAUTHY_API_KEY_SECRET: "x" })).toEqual({
      base: "http://localhost:8080/auth/v1",
      apiKey: "taflux_demo$x",
    });
    expect(() => settingsOf({})).toThrow(/--env-file/);
    expect(() => settingsOf({ RAUTHY_API_KEY_SECRET: "x", RAUTHY_URL: "https://idp.example.com/auth/v1" })).toThrow(
      /not this computer/,
    );
  });
});
