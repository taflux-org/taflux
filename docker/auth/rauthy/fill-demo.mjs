#!/usr/bin/env node
// Füllt Rauthy mit der Demo «Ingenieurbüro» (Block 7): vierzehn Gruppen, zehn
// Personen aus docker/dev/personen.yaml, zwei Clients für taflux. Nur für
// den lokalen Testcontainer aus compose.auth.yaml (Profil rauthy).
// Nur Node (ab 20), keine Pakete.
//
// Aufruf, im Ordner taflux:
//   NODE_TLS_REJECT_UNAUTHORIZED=0 node docker/auth/rauthy/fill-demo.mjs
//
// Wahlweise:
//   RAUTHY_URL      Vorgabe https://localhost:8443/auth/v1
//   RAUTHY_API_KEY  Vorgabe der Demo-Schlüssel aus compose.auth.yaml
//   --dry-run       nichts senden, nur die Anfragen als JSON ausgeben
//   --ids <datei>   die Kennung jeder Person in Rauthy in diese Datei
//                   schreiben, für `taflux demo init --ids <datei>`
//                   (docs/entwurf/demo-ausbau.md#tfx-ae346ec)
//
// Mehrmals aufrufen schadet nicht: Was es schon gibt, wird angepasst, nicht
// doppelt angelegt. Ein schon gesetztes Passwort bleibt. Am Ende stehen
// die Geheimnisse der beiden Clients da.
//
// Feldnamen nach der OpenAPI-Beschreibung von Rauthy 0.37.2
// (NewUserRequest, UpdateUserRequest, GroupRequest, NewClientRequest,
// UpdateClientRequest).

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE = (
  process.env.RAUTHY_URL ?? "https://localhost:8443/auth/v1"
).replace(/\/+$/, "");
const API_KEY =
  process.env.RAUTHY_API_KEY ??
  "taflux_demo$tafluxDemoNurLokalNieImBetrieb0123456789abcdefghijklmnopqrstuvwxyzABCD";
const DRY = process.argv.includes("--dry-run");
const IDS_AT = process.argv.indexOf("--ids");
const IDS_FILE = IDS_AT >= 0 ? process.argv[IDS_AT + 1] : undefined;

/** Demo-Passwort aller Personen (erfüllt die Vorgaben von Rauthy). */
export const DEMO_PASSWORD = "Test-1234!!!!!";
export const EMAIL_DOMAIN = "ingenieurbuero.test";
export const EDITOR_REDIRECTS = [
  "http://localhost:5173/auth/callback/idp",
  "http://localhost:8848/auth/callback/idp",
];
export const EDITOR_AFTER_LOGOUT = [
  "http://localhost:5173/",
  "http://localhost:8848/",
];
/** Der lokale Agenten-Endpunkt als Empfänger (ADR 0012). */
export const AGENT_AUDIENCE = "http://localhost:8849/mcp";
const SCOPES = ["openid", "email", "profile", "groups"];

/** Liest docker/dev/personen.yaml (nur das einfache Format dieser Datei). */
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

/** Die Anfragen, die Rauthy füllen; rein, ohne Netz (für Tests und --dry-run). */
export function plan(people) {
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
        password: DEMO_PASSWORD,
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
      // 600 s (ADR 0011). Rauthy lässt das Refresh Token erst in der letzten
      // Minute gelten; mehr als Gruppenalter + 60 s meldet Personen ab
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
      redirect_uris: EDITOR_REDIRECTS,
      // Zurück zum Editor nach dem Abmelden beim IdP (RP-Initiated Logout).
      post_logout_redirect_uris: EDITOR_AFTER_LOGOUT,
      flows_enabled: ["authorization_code", "refresh_token"],
      challenges: ["S256"],
    }),
    // Für versuch.mjs: Token mit Benutzername und Passwort, wie es eine echte
    // App nie tun soll. `default_aud` setzt den Agenten-Endpunkt als
    // Empfänger in jedes Token (ADR 0012, Regelfall).
    client("taflux-versuch", "taflux Versuch", {
      redirect_uris: ["http://127.0.0.1:33418/callback"],
      flows_enabled: ["password", "refresh_token"],
      default_aud: [AGENT_AUDIENCE],
    }),
  ];
  return { groups, users, clients };
}

/** Rauthy lehnt ein Passwort ab, das die Person schon einmal hatte. */
export function isPasswordReuse(err) {
  return (
    err?.status === 400 && /last \d+ used passwords/.test(String(err.message))
  );
}

/** Die Datei für `taflux demo init --ids`: je Zeile `<person>: <Kennung>`. */
export function idsYaml(ids) {
  const lines = [
    "# Kennungen der Personen der Demo in Rauthy (sub), geschrieben von",
    "# docker/auth/rauthy/fill-demo.mjs. Für taflux demo init --ids.",
  ];
  for (const [person, id] of Object.entries(ids)) {
    lines.push(`${person}: ${JSON.stringify(id)}`);
  }
  return `${lines.join("\n")}\n`;
}

async function call(method, path, body) {
  if (DRY) {
    console.log(JSON.stringify({ method, path, body }));
    return { status: 200, json: method === "GET" ? [] : {} };
  }
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      authorization: `API-Key ${API_KEY}`,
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
  const file = fileURLToPath(
    new URL("../../dev/personen.yaml", import.meta.url),
  );
  const p = plan(readPeople(readFileSync(file, "utf8")));
  const say = (s) => console.error(s);

  say(`Rauthy: ${BASE}${DRY ? " (nur anzeigen)" : ""}`);

  const haveGroups = new Set(
    ((await call("GET", "/groups")).json ?? []).map((g) => g.name),
  );
  for (const g of p.groups) {
    if (haveGroups.has(g)) {
      say(`  Gruppe ${g}: gibt es schon`);
      continue;
    }
    await call("POST", "/groups", { group: g });
    say(`  Gruppe ${g}: angelegt`);
  }

  const haveUsers = new Map(
    ((await call("GET", "/users")).json ?? []).map((u) => [u.email, u.id]),
  );
  const ids = {};
  for (const u of p.users) {
    let id = haveUsers.get(u.email);
    if (!id) {
      id = (await call("POST", "/users", u.create)).json?.id ?? "(dry-run)";
      say(`  Person ${u.email}: angelegt`);
    } else {
      say(`  Person ${u.email}: gibt es schon, wird angepasst`);
    }
    try {
      await call("PUT", `/users/${id}`, u.update);
    } catch (err) {
      // Zweiter Aufruf: Rauthy nimmt kein Passwort an, das die Person schon
      // hatte. Dann ist es ja gesetzt; alles andere ohne Passwort anpassen.
      if (!isPasswordReuse(err)) throw err;
      const { password: _same, ...rest } = u.update;
      await call("PUT", `/users/${id}`, rest);
      say(`    Passwort war schon gesetzt`);
    }
    ids[u.email.split("@")[0]] = id;
  }

  const haveClients = new Set(
    ((await call("GET", "/clients")).json ?? []).map((c) => c.id),
  );
  const secrets = {};
  for (const c of p.clients) {
    if (!haveClients.has(c.id)) {
      await call("POST", "/clients", c.create);
      say(`  Client ${c.id}: angelegt`);
    } else {
      say(`  Client ${c.id}: gibt es schon, wird angepasst`);
    }
    await call("PUT", `/clients/${c.id}`, c.update);
    const s = await call("POST", `/clients/${c.id}/secret`);
    secrets[c.id] = s.json?.secret ?? null;
  }

  if (IDS_FILE) {
    // Rauthy meldet eine Person mit ihrer Kennung (`sub`) an, die es beim
    // Anlegen zufällig vergibt. Die Demo muss mit genau dieser Kennung
    // gebaut werden, sonst sieht taflux in der Autorin einer Notiz und in
    // der angemeldeten Person zwei verschiedene Menschen.
    if (!IDS_FILE.trim() || IDS_FILE.startsWith("--")) {
      throw new Error("--ids braucht einen Dateinamen");
    }
    writeFileSync(IDS_FILE, idsYaml(ids), "utf8");
    say(`  Kennungen der Personen: ${IDS_FILE}`);
  }

  say("");
  say(`Fertig. Alle Personen: <id>@${EMAIL_DOMAIN}, Passwort ${DEMO_PASSWORD}`);
  for (const [id, secret] of Object.entries(secrets)) {
    console.log(`${id}: ${secret ?? "(kein Geheimnis erhalten)"}`);
  }
}

const isMain =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((e) => {
    console.error(`Fehler: ${e.message}`);
    if (e.status === 401 || e.status === 403) {
      console.error(
        "Der API-Schlüssel wurde abgelehnt. Er entsteht nur beim allerersten Start " +
          "(leere Datenbank). Hilft: docker compose -f compose.auth.yaml --profile rauthy down -v, " +
          "dann up -d, 15 s warten, dieses Skript noch einmal.",
      );
    }
    process.exit(1);
  });
}
