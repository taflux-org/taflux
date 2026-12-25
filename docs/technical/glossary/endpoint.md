---
type: Term
title: "Endpoint"
description: "A running taflux server that offers tools to people or agents."
tags: [glossary, endpoint]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/tool-registry.ts
---

# Endpoint

An endpoint is a running taflux server with fixed settings. The editor and the agents only reach
taflux through an endpoint.

**Example:** `taflux-local` offers 20 tools to agents with a trusted model. By default,
`taflux-cloud` offers only two, because it may only write.

| | |
| --- | --- |
| German | Endpunkt |
| In the code | `server.ts`, started several times with different settings |
| Defined by | `TAFLUX_ACTOR`, `TAFLUX_TRUST_SPACE`, `TAFLUX_PROFILE` |

## Good to know

- An endpoint belongs to exactly one [trust space](trust-space.md).
- What it offers is a setting. No caller can change it.
- How many endpoints there are is up to the company.

## Decisions

- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint
- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): an endpoint needs a known person

## See also

- [mcp-server](../building-blocks/mcp-server.md)
- [MCP tools](../interfaces/mcp-tools.md)
