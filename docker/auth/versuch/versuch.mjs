#!/usr/bin/env node
// Versuch Block 4 (docs/entwurf/anmeldung.md): Was liefert ein Identity
// Provider (IdP) einer MCP-App, und kann taflux dessen Tokens selbst
// pruefen? Wegwerf-Werkzeug, kein Produktcode. Nur Node (ab 20), keine
// Pakete.
//
// Aufruf (Werte siehe docker/auth/README.md):
//   ISSUER=http://localhost:8180/realms/taflux \
//   CLIENT_ID=taflux-versuch CLIENT_SECRET=taflux-versuch-dev-secret \
//   PERSON=andrea.keller PASSWORT=taflux \
//     node docker/auth/versuch/versuch.mjs
//
// Wahlweise: RESOURCE (Vorgabe http://localhost:8849/mcp), das ist die
// Adresse des Agenten-Endpunkts, fuer den das Token gelten soll; SCOPE
// (Vorgabe "openid profile email", fuer Rauthy "openid profile email groups").
//
// Ausgabe: ein Bericht in Markdown. Er enthaelt keine Tokens und keine
// Passwoerter, nur was darin steht (Gruppen, Empfaenger, Laufzeit).

import { createPublicKey, verify } from "node:crypto";

const env = (k, d) => (process.env[k] ?? d ?? "").trim();
const ISSUER = env("ISSUER").replace(/\/+$/, "");
const CLIENT_ID = env("CLIENT_ID");
const CLIENT_SECRET = env("CLIENT_SECRET");
const PERSON = env("PERSON");
const PASSWORT = env("PASSWORT");
const RESOURCE = env("RESOURCE", "http://localhost:8849/mcp");
// Rauthy writes `groups` only when the scope `groups` is asked for.
const SCOPE = env("SCOPE", "openid profile email");

if (!ISSUER || !CLIENT_ID || !PERSON || !PASSWORT) {
  console.error(
    "Es fehlen Angaben: ISSUER, CLIENT_ID, PERSON, PASSWORT (CLIENT_SECRET je nach Client).",
  );
  process.exit(2);
}

const lines = [];
const out = (s = "") => lines.push(s);
const answers = [];
const answer = (frage, ergebnis, beleg) =>
  answers.push({ frage, ergebnis, beleg });

async function getJson(url, init) {
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text.slice(0, 300);
    }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: String(e?.cause?.message ?? e?.message ?? e) };
  }
}

const b64 = (s) => Buffer.from(s, "base64url");
function decode(jwt) {
  const [h, p, s] = String(jwt).split(".");
  return {
    header: JSON.parse(b64(h)),
    payload: JSON.parse(b64(p)),
    signed: `${h}.${p}`,
    sig: b64(s),
  };
}

function checkSignature(jwt, jwks) {
  const t = decode(jwt);
  const jwk =
    jwks.keys?.find((k) => k.kid === t.header.kid) ??
    (jwks.keys?.length === 1 ? jwks.keys[0] : undefined);
  if (!jwk) return `kein Schluessel mit kid ${t.header.kid}`;
  const key = createPublicKey({ key: jwk, format: "jwk" });
  const alg = t.header.alg;
  const data = Buffer.from(t.signed);
  let ok;
  if (/^RS(256|384|512)$/.test(alg))
    ok = verify(`sha${alg.slice(2)}`, data, key, t.sig);
  else if (/^PS(256|384|512)$/.test(alg))
    ok = verify(
      `sha${alg.slice(2)}`,
      data,
      { key, padding: 6, saltLength: Number(alg.slice(2)) / 8 },
      t.sig,
    );
  else if (/^ES(256|384|512)$/.test(alg))
    ok = verify(
      `sha${alg === "ES512" ? 512 : alg.slice(2)}`,
      data,
      { key, dsaEncoding: "ieee-p1363" },
      t.sig,
    );
  else if (alg === "EdDSA") ok = verify(null, data, key, t.sig);
  else return `Verfahren ${alg} kennt dieses Skript nicht`;
  return ok ? `gueltig (${alg})` : `UNGUELTIG (${alg})`;
}

function claims(label, jwt) {
  if (!jwt) {
    out(`- ${label}: keines erhalten`);
    return null;
  }
  const { header, payload } = decode(jwt);
  const life =
    payload.exp && payload.iat ? `${payload.exp - payload.iat} s` : "?";
  out(`- ${label}: Verfahren \`${header.alg}\`, gueltig ${life}`);
  out(`  - iss: \`${payload.iss}\``);
  out(
    `  - aud: \`${JSON.stringify(payload.aud)}\`, azp: \`${payload.azp ?? "-"}\``,
  );
  out(
    `  - sub: \`${payload.sub}\`, Name: \`${payload.name ?? payload.preferred_username ?? "-"}\``,
  );
  out(`  - groups: \`${JSON.stringify(payload.groups ?? null)}\``);
  out(`  - scope: \`${payload.scope ?? "-"}\``);
  return payload;
}

out(`# Versuch Block 4: ${ISSUER}`);
out();
out(
  `Stand: ${new Date().toISOString()}, Person \`${PERSON}\`, Client \`${CLIENT_ID}\`, Ressource \`${RESOURCE}\``,
);
out();

// 1. Was der IdP von sich sagt.
out("## 1. Selbstauskunft (Discovery)");
const oidc = await getJson(`${ISSUER}/.well-known/openid-configuration`);
const iss = new URL(ISSUER);
const as8414 = await getJson(
  `${iss.origin}/.well-known/oauth-authorization-server${iss.pathname.replace(/\/+$/, "")}`,
);
const d = typeof oidc.body === "object" ? oidc.body : {};
out(`- openid-configuration: HTTP ${oidc.status}`);
out(
  `- oauth-authorization-server (RFC 8414, Pfad angehaengt): HTTP ${as8414.status}`,
);
out(
  `- registration_endpoint (Selbst-Anmeldung von Apps): \`${d.registration_endpoint ?? "keiner"}\``,
);
out(
  `- client_id_metadata_document_supported: \`${d.client_id_metadata_document_supported ?? "nicht angegeben"}\``,
);
out(
  `- code_challenge_methods_supported: \`${JSON.stringify(d.code_challenge_methods_supported ?? null)}\``,
);
out(
  `- scopes_supported enthaelt groups: \`${(d.scopes_supported ?? []).includes("groups")}\``,
);
out(
  `- id_token_signing_alg_values_supported: \`${JSON.stringify(d.id_token_signing_alg_values_supported ?? null)}\``,
);
out();
if (oidc.status !== 200) {
  out(`Abbruch: Discovery nicht lesbar (${JSON.stringify(oidc.body)}).`);
  console.log(lines.join("\n"));
  process.exit(1);
}

// 2. Kann sich eine MCP-App ohne Administrator selbst anmelden (RFC 7591)?
out(
  "## 2. Selbst-Anmeldung einer App ohne Administrator (Dynamic Client Registration)",
);
if (d.registration_endpoint) {
  const reg = await getJson(d.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "taflux Versuch (Selbst-Anmeldung)",
      redirect_uris: ["http://127.0.0.1:33418/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const ok = reg.status === 201 || reg.status === 200;
  const msg = ok
    ? `angenommen, client_id \`${reg.body.client_id}\``
    : `abgewiesen: \`${JSON.stringify(reg.body).slice(0, 200)}\``;
  out(`- HTTP ${reg.status}: ${msg}`);
  answer(
    "Nimmt der IdP eine MCP-App ohne Administrator auf?",
    ok ? "ja" : "nein (so wie eingestellt)",
    `HTTP ${reg.status}`,
  );
} else {
  out("- Der IdP nennt keinen registration_endpoint.");
  answer(
    "Nimmt der IdP eine MCP-App ohne Administrator auf?",
    "nein, kein registration_endpoint",
    "Discovery",
  );
}
out();

// 3. Ein Token fuer die Person, wie es eine App bekaeme.
out("## 3. Token fuer die Person");
const form = new URLSearchParams({
  grant_type: "password",
  username: PERSON,
  password: PASSWORT,
  scope: SCOPE,
  resource: RESOURCE,
  client_id: CLIENT_ID,
  ...(CLIENT_SECRET ? { client_secret: CLIENT_SECRET } : {}),
});
const tok = await getJson(d.token_endpoint, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: form,
});
if (tok.status !== 200) {
  out(`- HTTP ${tok.status}: \`${JSON.stringify(tok.body).slice(0, 300)}\``);
  out(
    "- Ohne Token keine weiteren Schritte. Ist beim Client das Passwort-Verfahren erlaubt?",
  );
  console.log(lines.join("\n"));
  process.exit(1);
}
const at = claims("Access Token", tok.body.access_token);
const it = claims("ID Token", tok.body.id_token);
out(`- Refresh Token erhalten: ${tok.body.refresh_token ? "ja" : "nein"}`);
// Rauthy: refresh tokens carry `nbf` (not before); refreshing earlier gives
// "Token is not valid yet" (editor test 2026-11-17). Show when it may be used.
if (
  tok.body.refresh_token &&
  String(tok.body.refresh_token).split(".").length === 3
) {
  try {
    const r = decode(tok.body.refresh_token).payload;
    const rel = (t) =>
      typeof t === "number" && typeof r.iat === "number"
        ? `${t - r.iat} s nach Ausstellung`
        : "-";
    out(`  - Refresh Token: nbf ${rel(r.nbf)}, exp ${rel(r.exp)}`);
  } catch {
    out("  - Refresh Token: nicht lesbar (kein JWT)");
  }
} else if (tok.body.refresh_token) {
  out("  - Refresh Token: undurchsichtig (kein JWT)");
}
out();

// 4. Kann taflux das Token selbst pruefen?
out(
  "## 4. Pruefung durch taflux (Signatur mit den oeffentlichen Schluesseln, Empfaenger)",
);
const jwks = await getJson(d.jwks_uri);
let sigAt = "-";
let accessIsJwt = String(tok.body.access_token).split(".").length === 3;
if (jwks.status === 200 && accessIsJwt) {
  sigAt = checkSignature(tok.body.access_token, jwks.body);
  out(`- Access Token: Signatur ${sigAt}`);
} else {
  out(
    `- Access Token ist ${accessIsJwt ? "ein JWT, aber JWKS nicht lesbar" : "kein JWT (undurchsichtig)"}; JWKS HTTP ${jwks.status}`,
  );
}
if (tok.body.id_token && jwks.status === 200) {
  out(`- ID Token: Signatur ${checkSignature(tok.body.id_token, jwks.body)}`);
}
const aud = at ? [].concat(at.aud ?? []) : [];
const audOk = aud.includes(RESOURCE);
out(
  `- Empfaenger (aud) enthaelt die Ressource \`${RESOURCE}\`: ${audOk ? "ja" : "nein"}`,
);
out(
  `- iss stimmt mit Discovery ueberein: ${at?.iss === d.issuer ? "ja" : "nein"}`,
);
answer(
  "Kann taflux die Tokens direkt pruefen?",
  sigAt.startsWith("gueltig") && audOk && at?.iss === d.issuer
    ? "ja: Signatur, Aussteller und Empfaenger stimmen"
    : `nur teilweise: Signatur ${sigAt}, aud passend: ${audOk}`,
  `aud ${JSON.stringify(at?.aud)}`,
);
const groupsIn = (p) => Array.isArray(p?.groups);
answer(
  "Schreibt der IdP Gruppen ins Token?",
  `Access Token: ${groupsIn(at) ? "ja" : "nein"}, ID Token: ${groupsIn(it) ? "ja" : "nein"}`,
  `groups ${JSON.stringify(at?.groups ?? it?.groups ?? null)}`,
);
out();

// 5. Erneuern: kommen die Gruppen frisch?
out("## 5. Erneuern mit dem Refresh Token");
if (tok.body.refresh_token) {
  const ref = await getJson(d.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tok.body.refresh_token,
      client_id: CLIENT_ID,
      resource: RESOURCE,
      ...(CLIENT_SECRET ? { client_secret: CLIENT_SECRET } : {}),
    }),
  });
  out(`- HTTP ${ref.status}`);
  if (ref.status === 200) {
    claims("neues Access Token", ref.body.access_token);
    out(`- neues ID Token: ${ref.body.id_token ? "ja" : "nein"}`);
    out(
      `- Refresh Token gewechselt (Rotation): ${ref.body.refresh_token && ref.body.refresh_token !== tok.body.refresh_token ? "ja" : "nein"}`,
    );
  }
} else {
  out("- kein Refresh Token");
}
out();

out("## Antworten");
out();
out("| Frage | Ergebnis | Beleg |");
out("| --- | --- | --- |");
for (const a of answers)
  out(`| ${a.frage} | ${a.ergebnis} | ${a.beleg.replace(/\|/g, "/")} |`);
console.log(lines.join("\n"));
