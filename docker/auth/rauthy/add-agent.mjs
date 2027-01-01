#!/usr/bin/env node
// Adds one agent app to the Rauthy of a demo on this computer, for exactly one
// endpoint. Nothing else changes: the persons and the other clients stay.
// Only Node (20.6 or newer), no packages.
//
//   node --env-file=<.env of the demo> docker/auth/rauthy/add-agent.mjs <name> <redirect address> local|cloud
//
//   local   taflux-local: only for a model trusted with everything
//   cloud   taflux-cloud: for every other model
//
// Why never both: a token for both would open taflux-local for a cloud model
// (docs/technical/guides/sign-in-with-two-servers.md).
//
// At the end, the secret of the app is printed. Running it again with the same
// name adjusts the app; the secret stays the same.

import { fileURLToPath } from "node:url";

export const ENDPOINTS = { local: "http://localhost:8849/mcp", cloud: "http://localhost:8850/mcp" };
const SCOPES = ["openid", "email", "profile", "groups"];

/** What Rauthy gets, from the arguments; throws with a sentence for the person. Pure, for tests. */
export function plan([name, redirect, endpoint, ...rest]) {
  if (!name || !redirect || !endpoint || rest.length > 0) {
    throw new Error("usage: add-agent.mjs <name> <redirect address> local|cloud");
  }
  if (!Object.hasOwn(ENDPOINTS, endpoint)) throw new Error(`the endpoint is local or cloud, not «${endpoint}»`);
  // Both belong to taflux itself; another audience or flow would break the sign-in of people.
  if (name === "taflux-editor" || name === "rauthy") throw new Error(`«${name}» is not an agent app`);
  if (!/^https?:\/\//.test(redirect)) throw new Error("the redirect address begins with http:// or https://");
  const audience = ENDPOINTS[endpoint];
  const base = { name, confidential: true, redirect_uris: [redirect] };
  return {
    create: { id: name, ...base },
    update: {
      ...base,
      enabled: true,
      flows_enabled: ["authorization_code", "refresh_token"],
      challenges: ["S256"],
      access_token_alg: "EdDSA",
      id_token_alg: "EdDSA",
      auth_code_lifetime: 60,
      access_token_lifetime: 600,
      scopes: SCOPES,
      default_scopes: SCOPES,
      force_mfa: false,
      // In every token, also for apps that do not name the endpoint (ADR 0012).
      default_aud: [audience],
      // Apps that name it (`resource`, RFC 8707) are refused without this entry.
      allowed_resources: [audience],
    },
  };
}

/** Where Rauthy is, and the key for it. Only on this computer: the demo has no HTTPS. */
export function settingsOf(env) {
  const base = (env.RAUTHY_URL?.trim() || "http://localhost:8080/auth/v1").replace(/\/+$/, "");
  const host = new URL(base).hostname;
  if (host !== "localhost" && !host.endsWith(".localhost") && host !== "127.0.0.1" && host !== "[::1]") {
    throw new Error(
      `${host} is not this computer. There, create the client by hand: ` +
        "docs/technical/guides/connect-an-identity-provider.md",
    );
  }
  if (!env.RAUTHY_API_KEY_SECRET) {
    throw new Error("RAUTHY_API_KEY_SECRET is missing: call node with --env-file=<.env of the demo>");
  }
  return { base, apiKey: `taflux_demo$${env.RAUTHY_API_KEY_SECRET}` };
}

async function main() {
  const { create, update } = plan(process.argv.slice(2));
  const { base, apiKey } = settingsOf(process.env);
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `API-Key ${apiKey}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
  const known = (await call("GET", "/clients")).some((c) => c.id === create.id);
  if (!known) await call("POST", "/clients", create);
  await call("PUT", `/clients/${create.id}`, update);
  // Rauthy answers POST with the secret it has; only PUT would make a new one.
  const { secret } = await call("POST", `/clients/${create.id}/secret`);
  console.error(`${known ? "Adjusted" : "Created"}: ${create.id}, only for ${update.default_aud[0]}`);
  console.log(`${create.id}: ${secret}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  });
}
