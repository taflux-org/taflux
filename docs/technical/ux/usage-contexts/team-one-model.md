---
type: Usage Context
title: "A team, one model"
description: "A small team signs in and uses one trusted model; reader groups decide who reads what."
tags: [ux, team, reader-groups]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T22:00:00Z" }
x-doc-code:
  - compose.yaml
  - docker/compose/compose.idp.yaml
  - packages/knowledge-store/src/bundles.ts
  - packages/knowledge-store/src/readable-bundles.ts
  - packages/mcp-server/src/auth/agent-tokens.ts
---

# A team, one model

Petra Schmid, Andrea Keller and Martin Graf run a small company. All three use the
same model and trust it with everything. Petra also has notes that the other two may
not read.

![Three people sign in and use the editor and an agent; both search in one database through endpoints that check the groups](../../diagrams/svg/team-one-model.svg)

## Who reads what

The company has two bundles. Each bundle names its [reader groups](../../glossary/reader-groups.md):

| Person | Groups | Bundle `leitung` (management) | Bundle `team` |
| --- | --- | --- | --- |
| Petra | `admin`, `team` | reads | reads |
| Andrea | `team` | does not see it | reads |
| Martin | `team` | does not see it | reads |

An agent works on behalf of the person who is signed in. Petra's agent finds notes from
both bundles, Andrea's agent only from `team`. Both use the same model and the same
endpoint.

## What the team has to set up

| What | Where |
| --- | --- |
| People and their groups | identity provider, for example Rauthy |
| Who reads, changes and confirms | roles of each bundle, in the settings of the editor |
| [Trust spaces](../../glossary/trust-space.md) | nothing: without `schema/trust-spaces.md` there is one trust space that admits everything |

The endpoint for cloud models is not needed.

## Limits

- Reader groups are checked by taflux. Whoever can open the Git repository directly
  reads everything.
- The endpoint does not know which model is connected to it. If someone connects a model
  the team does not trust to `taflux-local`, that model reads everything this person may
  read.

## Decisions

- [ADR 0010](../../../adr/0010-leserkreis-an-der-werkzeuggrenze.md): reader groups are checked before every tool call
- [ADR 0011](../../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in; an agent acts on behalf of a person
- [ADR 0014](../../../adr/0014-rollen-je-bundle.md): roles per bundle

## See also

- [One person, several models](one-person-several-models.md)
- [A team, several models](team-several-models.md)
