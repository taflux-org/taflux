---
type: Usage Context
title: "A team, several models"
description: "A company with several teams uses trusted models and cloud models; trust spaces and reader groups apply together."
tags: [ux, team, trust, reader-groups]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T22:00:00Z" }
x-doc-code:
  - compose.yaml
  - docker/compose/compose.idp.yaml
  - docker/compose/compose.portal.yaml
  - packages/mcp-server/src/tool-registry.ts
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/knowledge-store/src/readable-bundles.ts
  - packages/mcp-server/src/demo/fixture-large.ts
---

# A team, several models

An engineering company has ten people who work in several project teams. They use a
trusted model for confidential work and a cloud model for everything else. The company
also wants to connect other programs, such as a customer portal.

## Two checks for every section

![A section passes the check of the trust space and then the check of the reader groups before a model finds it](../../diagrams/svg/team-several-models.svg)

- The **[trust space](../../glossary/trust-space.md)** answers: May this model see the section? The index service checks
  this when it fills the databases.
- The **[reader groups](../../glossary/reader-groups.md)** answer: May this person read the bundle? The endpoint checks
  this at every call.

An example with a confirmed section of the class `internal` in the project Rietli, which
only the group `team-rietli` may read. The cloud endpoint is allowed to search:

| Person | With the trusted model | With the cloud model |
| --- | --- | --- |
| Lukas Meier, team Rietli | finds it | finds it |
| Reto Brunner, other teams | does not find it | does not find it |

If the section is `confidential`, Lukas finds it only with the trusted model.

## Connect other programs

Every program gets an endpoint, and the company decides what this endpoint may do. A
customer portal can be connected in different ways:

| The portal | Profile | What else it needs |
| --- | --- | --- |
| passes on questions from customers | `write-only` | a name for the program (`TAFLUX_CLIENT_ID`); its notes wait in quarantine |
| shows answers | `read-only` | a user of its own, with groups that read only the bundles for customers, and a filtered trust space |
| does both | `read-write` | a user of its own, as for reading |

`compose.portal.yaml` contains the first variant as an example.

## What the company has to set up

| What | Where |
| --- | --- |
| People and their groups | identity provider, for example Keycloak |
| Who reads, changes and confirms | roles of each bundle |
| Which trust spaces exist, and how far each one goes | `schema/trust-spaces.md` |
| Which model uses which endpoint | the agent app |

## Limits

- The agent app must make sure that a model cannot be used with the wrong endpoint.
  taflux cannot check this.
- The setups with Keycloak and with the customer portal are written, but have not been
  started yet.

## Decisions

- [ADR 0009](../../../adr/0009-suche-nur-in-lesbaren-bundles.md): search only in readable bundles
- [ADR 0011](../../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in; an agent acts on behalf of a person
- [ADR 0031](../../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint and its filtered database

## See also

- [Trust space](../../glossary/trust-space.md)
- [A team, one model](team-one-model.md)
- [Company divisions with several zones](corporate-divisions-several-zones.md)
- [Personas](../personas.md)
- [One person, several models](one-person-several-models.md)
- [Connect an agent app safely](../../guides/connect-an-agent-app.md)
