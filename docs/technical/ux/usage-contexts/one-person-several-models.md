---
type: Usage Context
title: "One person, several models"
description: "One person uses a trusted model and a cloud model at the same time, each with its own level of access."
tags: [ux, single-person, trust]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T12:30:00Z" }
x-doc-code:
  - compose.yaml
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/knowledge-store/src/derive.ts
  - packages/mcp-server/src/inbox/cloud-endpoint.ts
  - packages/mcp-server/src/server.ts
---

# One person, several models

Reto Brunner works alone. A model on his own computer may read everything. He
also wants to use a cloud model, but it must not see confidential notes. He
uses both at the same time and does not have to decide again for every question.

![One person uses the editor, a trusted model and a cloud model; the first two read the complete database, the cloud model a filtered one](../../diagrams/svg/single-person-several-models.svg)

## Which app sees what

| App | Endpoint | Finds |
| --- | --- | --- |
| Editor | `taflux-editor` | everything Reto may read, also text in quarantine |
| Agent with the trusted model | `taflux-local` | everything Reto may read, except text in quarantine |
| Agent with the cloud model | `taflux-cloud` | only sections that Reto confirmed and that are classified `internal` or `public` |

Reto expresses his trust in a model by the endpoint he connects it to. It does
not matter who makes the model or where it comes from. If he does not trust a
local model, he connects it to the cloud endpoint as well.

The protection does not depend on what the model does. The index service leaves
the other sections out of the filtered database, so no query can find them.

## What Reto has to set up

By default, the cloud endpoint only writes and finds nothing. To let the cloud
model search, Reto needs all three settings:

| Where | Setting |
| --- | --- |
| `schema/trust-spaces.md`, [trust space](../../glossary/trust-space.md) `cloud` | `cloud_access: read_write` |
| `.env` | `TAFLUX_CLOUD_PROFILE=read-write` |
| `.env` | `TAFLUX_CLOUD_PG_URL`, the address of the filtered database |

What the cloud model writes waits in quarantine in both cases; see
[Ways to write a note](../../runtime/ways-to-write-a-note.md).

## Limits

- In single-person mode, nobody signs in. Whoever reaches the ports works as
  Reto. This mode is meant for a demo or a test.
- `compose.yaml` sets up two trust spaces, `local` and `cloud`. A third one, for
  example for a second cloud model with less access, needs its own endpoint and
  its own database.

## Decisions

- [ADR 0016](../../../adr/0016-einzelperson-ohne-idp.md): single-person mode
- [ADR 0031](../../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint only writes by default

## See also

- [Trust space](../../glossary/trust-space.md)
- [A team, several models](team-several-models.md)
- [Confirm a section](../user-flows/confirm-a-section.md)
- [System context](../../introduction/system-context.md)
- [A team, one model](team-one-model.md)
