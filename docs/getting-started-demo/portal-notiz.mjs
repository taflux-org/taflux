#!/usr/bin/env node
// Liefert eine Notiz ab, wie es ein Kundenportal täte: an den Endpunkt,
// der nur schreiben kann (compose.portal.yaml, Port 8851). Die Notiz landet
// in Quarantäne im allgemeinen Eingang, bis ein Mensch sie im Editor
// freigibt oder verwirft. Für die Anleitung 04-kmu-keycloak.md.
//
// Nur Node (ab 20), keine Pakete. Aufruf im Projektordner:
//   node docs/getting-started-demo/portal-notiz.mjs
// Wahlweise eine andere Adresse: PORTAL_URL=http://127.0.0.1:8851/mcp
//
// Was es tut, in der Sprache des Model Context Protocol (MCP) über
// Streamable HTTP: `initialize` (der Server nennt eine Sitzungskennung im
// Kopf `mcp-session-id`), dann `notifications/initialized`, dann ein Aufruf
// des Werkzeugs `create_section`.

const URL_ = process.env.PORTAL_URL ?? "http://127.0.0.1:8851/mcp";
const HEADERS = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};

/** Liest die Antwort: als JSON oder als Server-Sent Events (SSE). */
async function body(res) {
  const text = await res.text();
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const data = text
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .pop();
    return data ? JSON.parse(data) : null;
  }
  return text ? JSON.parse(text) : null;
}

async function post(message, session) {
  const res = await fetch(URL_, {
    method: "POST",
    headers: { ...HEADERS, ...(session ? { "mcp-session-id": session } : {}) },
    body: JSON.stringify(message),
  });
  if (!res.ok && res.status !== 202) {
    throw new Error(
      `${message.method}: HTTP ${res.status} ${await res.text()}`,
    );
  }
  return { res, json: res.status === 202 ? null : await body(res) };
}

const init = await post({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "kundenportal-demo", version: "1" },
  },
});
const session = init.res.headers.get("mcp-session-id");
if (!session) throw new Error("Der Server nannte keine Sitzungskennung.");
await post({ jsonrpc: "2.0", method: "notifications/initialized" }, session);

const call = await post(
  {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "create_section",
      arguments: {
        note_title: "Hinweis aus dem Kundenportal",
        file: "hinweis-kundenportal.md",
        title: "Hinweis aus dem Kundenportal",
        body:
          "Die Bauherrschaft fragt, ob die Tiefgarage von Projekt A ohne " +
          "Rauchversuch abgenommen werden kann.",
        type: "guideline",
        classification: "internal",
      },
    },
  },
  session,
);
const result = call.json?.result;
if (!result || result.isError) {
  console.error("Abgelehnt:", JSON.stringify(call.json, null, 2));
  process.exit(1);
}
console.log((result.content ?? []).map((c) => c.text).join("\n"));
