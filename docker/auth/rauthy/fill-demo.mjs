#!/usr/bin/env node
// Fills Rauthy with the demo «Ingenieurbüro»: fifteen groups, eleven persons
// from docker/dev/personen.yaml and two clients for taflux.
// Only Node (20 or newer), no packages.
//
// Run it in the folder taflux:
//   NODE_TLS_REJECT_UNAUTHORIZED=0 node docker/auth/rauthy/fill-demo.mjs
//
// Optional:
//   RAUTHY_URL           default https://localhost:8443/auth/v1
//   RAUTHY_API_KEY       default: the demo key from compose.auth.yaml
//   DEMO_USERS_PASSWORD  a password of your own for all persons
//   TAFLUX_EDITOR_URL    address of the editor, e.g. https://app.example.com:8848
//   --size medium        only the persons and groups the medium demo needs (nine
//                        and six); default: those of every size. What is there
//                        already is never deleted
//   --dry-run            send nothing, only print the requests as JSON
//   --ids <file>         write the ID of every person in Rauthy into this file,
//                        for `taflux demo init --ids <file>`
//                        (docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec)
//
// If Rauthy is not on this computer, RAUTHY_API_KEY, DEMO_USERS_PASSWORD and
// TAFLUX_EDITOR_URL are required, with values of your own: the password and
// the key of the demo stand in this public repository. The client
// `taflux-versuch` is not created there.
//
// Running it several times does no harm: what exists is adjusted, not created
// twice. A password that is already set stays. At the end, the secrets of the
// clients are printed; every run creates new ones.
//
// Field names follow the OpenAPI description of Rauthy 0.37.2
// (NewUserRequest, UpdateUserRequest, GroupRequest, NewClientRequest,
// UpdateClientRequest).

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The key from compose.auth.yaml. It may change every account. */
const DEMO_API_KEY = "taflux_demo$tafluxDemoNurLokalNieImBetrieb0123456789abcdefghijklmnopqrstuvwxyzABCD";
const DRY = process.argv.includes("--dry-run");
const IDS_AT = process.argv.indexOf("--ids");
const IDS_FILE = IDS_AT >= 0 ? process.argv[IDS_AT + 1] : undefined;

/** The groups of the medium demo, `mediumGroups()` in src/demo/fixture-medium.ts; a test compares them. */
const MEDIUM_GROUPS = [
  "administration",
  "geschaeftsleitung",
  "redaktion-fachwissen",
  "sicherheit",
  "team-rietli",
  "team-sonnenhalde",
];

/** The value of `--size`: undefined means every size. */
export function sizeOf(argv) {
  const at = argv.indexOf("--size");
  if (at < 0) return undefined;
  if (argv[at + 1] !== "medium") {
    throw new Error("--size knows only medium; without it, the persons of every size are created");
  }
  return "medium";
}

/** The persons one size of the demo needs, each with the groups it needs. */
export function peopleFor(people, size) {
  if (size !== "medium") return people;
  return people
    .map((p) => ({ ...p, groups: p.groups.filter((g) => MEDIUM_GROUPS.includes(g)) }))
    .filter((p) => p.groups.length > 0);
}

/** Demo password of all persons (meets the rules of Rauthy). */
export const DEMO_PASSWORD = "Test-1234!!!!!";
export const EMAIL_DOMAIN = "ingenieurbuero.test";
export const EDITOR_REDIRECTS = ["http://localhost:5173/auth/callback/idp", "http://localhost:8848/auth/callback/idp"];
export const EDITOR_AFTER_LOGOUT = ["http://localhost:5173/", "http://localhost:8848/"];
/** The local agents' endpoint as the audience (ADR 0012). */
export const AGENT_AUDIENCE = "http://localhost:8849/mcp";
/** A password of your own must be this long: the names of the persons are known. */
const OWN_PASSWORD_MIN = 20;

/**
 * What to fill and with which values, from the environment. Throws if Rauthy
 * is on another computer and a publicly known value would be used: anybody
 * could then sign in there as the admin of the demo.
 */
export function settingsOf(env) {
  const base = (env.RAUTHY_URL?.trim() || "https://localhost:8443/auth/v1").replace(/\/+$/, "");
  const url = new URL(base);
  const host = url.hostname;
  const local = host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]";
  const apiKey = env.RAUTHY_API_KEY || DEMO_API_KEY;
  const password = env.DEMO_USERS_PASSWORD || DEMO_PASSWORD;
  const editorUrl = env.TAFLUX_EDITOR_URL?.trim().replace(/\/+$/, "") || undefined;
  if (!local) {
    const wrong = [];
    if (url.protocol !== "https:") wrong.push("RAUTHY_URL must begin with https://");
    if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
      wrong.push(
        "leave out NODE_TLS_REJECT_UNAUTHORIZED=0: with it, nobody checks who receives the password. " +
          "For a certificate authority of your own, set NODE_EXTRA_CA_CERTS=<ca.pem>",
      );
    }
    // Also as a part: compose.rauthy.yaml takes only the secret behind the $.
    if (apiKey.includes(DEMO_API_KEY.split("$")[1])) {
      wrong.push("RAUTHY_API_KEY is missing or is the known key of the demo");
    }
    if (password === DEMO_PASSWORD) wrong.push("DEMO_USERS_PASSWORD is missing or is the known password of the demo");
    else if (password.length < OWN_PASSWORD_MIN) {
      wrong.push(`DEMO_USERS_PASSWORD needs at least ${OWN_PASSWORD_MIN} characters`);
    }
    if (!editorUrl?.startsWith("https://")) wrong.push("TAFLUX_EDITOR_URL is missing or does not begin with https://");
    if (wrong.length > 0) {
      throw new Error(`${host} is not this computer. Nothing was sent.\n  - ${wrong.join("\n  - ")}`);
    }
  }
  return { base, apiKey, password, local, ...(editorUrl ? { editorUrl } : {}) };
}

const SCOPES = ["openid", "email", "profile", "groups"];

/** Reads docker/dev/personen.yaml (only the simple format of this file). */
export function readPeople(text) {
  const people = [];
  let cur = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trimEnd();
    const id = /^\s*-\s+id:\s*(\S+)\s*$/.exec(line);
    if (id) {
      cur = { id: id[1], name: "", groups: [] };
      people.push(cur);
      continue;
    }
    if (!cur) continue;
    const name = /^\s+name:\s*(.+?)\s*$/.exec(line);
    if (name) {
      cur.name = name[1];
      continue;
    }
    const groups = /^\s+gruppen:\s*\[(.*)\]\s*$/.exec(line);
    if (groups) {
      cur.groups = groups[1]
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
    }
  }
  return people;
}

/**
 * The requests that fill Rauthy; pure, without network (for tests and --dry-run).
 * Without settings: for the local test container.
 */
export function plan(people, { password = DEMO_PASSWORD, editorUrl, local = true } = {}) {
  const groups = [...new Set(people.flatMap((p) => p.groups))].sort();
  const users = people.map((p) => {
    const [given, ...rest] = p.name.split(" ");
    return {
      email: `${p.id}@${EMAIL_DOMAIN}`,
      create: {
        email: `${p.id}@${EMAIL_DOMAIN}`,
        given_name: given,
        family_name: rest.join(" ") || null,
        language: "de",
        roles: ["user"],
        groups: p.groups,
      },
      update: {
        email: `${p.id}@${EMAIL_DOMAIN}`,
        given_name: given,
        family_name: rest.join(" ") || null,
        language: "de",
        roles: ["user"],
        groups: p.groups,
        enabled: true,
        email_verified: true,
        password,
      },
    };
  });
  const client = (id, name, fields) => ({
    id,
    create: {
      id,
      name,
      confidential: true,
      redirect_uris: fields.redirect_uris,
    },
    update: {
      name,
      confidential: true,
      enabled: true,
      access_token_alg: "EdDSA",
      id_token_alg: "EdDSA",
      auth_code_lifetime: 60,
      // 600 s (ADR 0011). In Rauthy, the refresh token is valid only in the
      // last minute; more than the age of the groups + 60 s signs people out
      // (docker/auth/README.md).
      access_token_lifetime: 600,
      scopes: SCOPES,
      default_scopes: SCOPES,
      force_mfa: false,
      ...fields,
    },
  });
  const clients = [
    client("taflux-editor", "taflux Editor", {
      redirect_uris: editorUrl ? [`${editorUrl}/auth/callback/idp`] : EDITOR_REDIRECTS,
      // Back to the editor after signing out at the IdP (RP-initiated logout).
      post_logout_redirect_uris: editorUrl ? [`${editorUrl}/`] : EDITOR_AFTER_LOGOUT,
      flows_enabled: ["authorization_code", "refresh_token"],
      challenges: ["S256"],
    }),
  ];
  // For versuch.mjs: a token for user name and password, as a real app must
  // never do it, therefore only local. `default_aud` writes the agents'
  // endpoint into every token as the audience (ADR 0012, the normal case).
  if (local) {
    clients.push(
      client("taflux-versuch", "taflux Versuch", {
        redirect_uris: ["http://127.0.0.1:33418/callback"],
        flows_enabled: ["password", "refresh_token"],
        default_aud: [AGENT_AUDIENCE],
      }),
    );
  }
  return { groups, users, clients };
}

/** Rauthy refuses a password the person had before. */
export function isPasswordReuse(err) {
  return err?.status === 400 && /last \d+ used passwords/.test(String(err.message));
}

/** The file for `taflux demo init --ids`: one line `<person>: <ID>` each. */
export function idsYaml(ids) {
  const lines = [
    "# IDs of the persons of the demo in Rauthy (sub), written by",
    "# docker/auth/rauthy/fill-demo.mjs. For taflux demo init --ids.",
  ];
  for (const [person, id] of Object.entries(ids)) {
    lines.push(`${person}: ${JSON.stringify(id)}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Set by main(). */
let target;

async function call(method, path, body) {
  if (DRY) {
    // A password of your own does not belong in an output.
    const own = body?.password !== undefined && body.password !== DEMO_PASSWORD;
    console.log(JSON.stringify({ method, path, body: own ? { ...body, password: "(your own)" } : body }));
    return { status: 200, json: method === "GET" ? [] : {} };
  }
  const res = await fetch(`${target.base}${path}`, {
    method,
    headers: {
      authorization: `API-Key ${target.apiKey}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    const err = new Error(
      `${method} ${path}: HTTP ${res.status} ${typeof json === "string" ? json : JSON.stringify(json)}`,
    );
    err.status = res.status;
    throw err;
  }
  return { status: res.status, json };
}

async function main() {
  const file = fileURLToPath(new URL("../../dev/personen.yaml", import.meta.url));
  target = settingsOf(process.env);
  const size = sizeOf(process.argv);
  const p = plan(peopleFor(readPeople(readFileSync(file, "utf8")), size), target);
  const say = (s) => console.error(s);

  say(`Rauthy: ${target.base}${DRY ? " (only shown)" : ""}`);

  const haveGroups = new Set(((await call("GET", "/groups")).json ?? []).map((g) => g.name));
  for (const g of p.groups) {
    if (haveGroups.has(g)) {
      say(`  Group ${g}: exists already`);
      continue;
    }
    await call("POST", "/groups", { group: g });
    say(`  Group ${g}: created`);
  }

  const haveUsers = new Map(((await call("GET", "/users")).json ?? []).map((u) => [u.email, u.id]));
  const ids = {};
  for (const u of p.users) {
    let id = haveUsers.get(u.email);
    if (!id) {
      id = (await call("POST", "/users", u.create)).json?.id ?? "(dry-run)";
      say(`  Person ${u.email}: created`);
    } else {
      say(`  Person ${u.email}: exists already, is adjusted`);
    }
    try {
      await call("PUT", `/users/${id}`, u.update);
    } catch (err) {
      // Second run: Rauthy does not accept a password the person had before.
      // It is set already then; adjust everything else without the password.
      if (!isPasswordReuse(err)) throw err;
      const { password: _same, ...rest } = u.update;
      await call("PUT", `/users/${id}`, rest);
      say(`    The password was set already`);
    }
    ids[u.email.split("@")[0]] = id;
  }

  const haveClients = new Set(((await call("GET", "/clients")).json ?? []).map((c) => c.id));
  const secrets = {};
  for (const c of p.clients) {
    if (!haveClients.has(c.id)) {
      await call("POST", "/clients", c.create);
      say(`  Client ${c.id}: created`);
    } else {
      say(`  Client ${c.id}: exists already, is adjusted`);
    }
    await call("PUT", `/clients/${c.id}`, c.update);
    const s = await call("POST", `/clients/${c.id}/secret`);
    secrets[c.id] = s.json?.secret ?? null;
  }

  if (IDS_FILE) {
    // Rauthy signs a person in with her ID (`sub`), which it assigns at random
    // when it creates her. The demo must be built with exactly this ID;
    // otherwise taflux takes the author of a note and the person signed in for
    // two different people.
    if (!IDS_FILE.trim() || IDS_FILE.startsWith("--")) {
      throw new Error("--ids needs a file name");
    }
    writeFileSync(IDS_FILE, idsYaml(ids), "utf8");
    say(`  IDs of the persons: ${IDS_FILE}`);
  }

  say("");
  say(
    `Done. All persons: <id>@${EMAIL_DOMAIN}, password ${target.password === DEMO_PASSWORD ? DEMO_PASSWORD : "as in DEMO_USERS_PASSWORD"}`,
  );
  for (const [id, secret] of Object.entries(secrets)) {
    console.log(`${id}: ${secret ?? "(received no secret)"}`);
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((e) => {
    console.error(`Error: ${e.message}`);
    if ((e.status === 401 || e.status === 403) && target?.local) {
      console.error(
        "The API key was refused. It is only created at the very first start " +
          "(empty database). What helps: docker compose -f docker/compose/compose.auth.yaml --profile rauthy down -v, " +
          "then up -d, wait 15 s, and run this script again.",
      );
    }
    process.exit(1);
  });
}
