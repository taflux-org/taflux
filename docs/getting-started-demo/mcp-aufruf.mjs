#!/usr/bin/env node
// Ruft ein Werkzeug eines taflux-Endpunkts auf, so wie es ein Agent täte.
// Für die Vorführungen: zeigt, was ein Agent (lokal oder in der Cloud)
// von der Wissensbasis sieht.
//
// Nur Node (ab 20), keine Pakete. Aufruf im Projektordner:
//   node docs/getting-started-demo/mcp-aufruf.mjs <url> <werkzeug> ['<json>']
// Beispiele:
//   node docs/getting-started-demo/mcp-aufruf.mjs http://127.0.0.1:8850/mcp list_bundles
//   node docs/getting-started-demo/mcp-aufruf.mjs http://127.0.0.1:8850/mcp \
//     search_knowledge '{"query":"Offerte Aufbau"}'
// Mit Anmeldung (Token des Identity Provider): TOKEN=... davor setzen.
//
// Was es tut, in der Sprache des Model Context Protocol (MCP) über
// Streamable HTTP: `initialize` (der Server nennt eine Sitzungskennung im
// Kopf `mcp-session-id`), dann `notifications/initialized`, dann
// `tools/call`. Gibt den Text der Antwort aus; Exit 1 bei einem Fehler.

const [url, tool, json] = process.argv.slice(2);
if (!url || !tool) {
  console.error("Aufruf: mcp-aufruf.mjs <url> <werkzeug> ['<json>']");
  process.exit(2);
}
const args = json ? JSON.parse(json) : {};
const HEADERS = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  ...(process.env.TOKEN
    ? { authorization: `Bearer ${process.env.TOKEN}` }
    : {}),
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
  const res = await fetch(url, {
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

try {
  const init = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "taflux-vorfuehrung", version: "1" },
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
      params: { name: tool, arguments: args },
    },
    session,
  );
  const result = call.json?.result;
  if (!result) throw new Error(JSON.stringify(call.json?.error ?? call.json));
  console.log((result.content ?? []).map((c) => c.text).join("\n"));
  process.exit(result.isError ? 1 : 0);
} catch (err) {
  console.error(String(err instanceof Error ? err.message : err));
  process.exit(1);
}
