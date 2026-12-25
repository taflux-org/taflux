---
type: Term
title: "Protection zone"
description: "An installation of taflux of its own, separated from others by servers and passwords; sharing knowledge between zones is planned."
tags: [glossary, zone, deployment, confidentiality]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T21:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/bin/indexer.ts
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/knowledge-store/src/bundles.ts
---

# Protection zone

A protection zone, or «zone» for short, is an installation of taflux of its own: its own Git repository, index service,
databases, [endpoints](endpoint.md) and passwords. It answers the question: **What must stay protected
even if a check in taflux contains an error?**

Example: the notes of the management are in one zone, all other notes in a second one.
If a password from the second zone is stolen, it opens nothing in the management zone.

![Two zones, each with endpoints, databases, index service and Git; planned: the index service of the management zone fetches the Git repository of the other zone](../diagrams/svg/zones.svg)

| | |
| --- | --- |
| German | Schutzzone, short «Zone» |
| In the code | no name, because each zone is an installation of its own |
| Separated by | servers, passwords and network rules, for example network policies in Kubernetes |

## Protection zone, trust space, reader groups

All three limit who sees what. They do it in different places:

| | Question | Separated by | How many |
| --- | --- | --- | --- |
| **Protection zone** | What must stay protected even if a check fails? | servers and passwords | few: 1 to 5 |
| **[Trust space](trust-space.md)** | Which model may see this [section](section.md)? | a database per trust space | often 1 to 3 per zone |
| **[Reader groups](reader-groups.md)** | Which people may read this [bundle](bundle.md)? | a check in the endpoint at every call | as many as needed |

Every zone has trust spaces and reader groups of its own. In the example, a cloud model
of the management finds only a filtered part of the management notes.

## What is built and what is planned

- **Possible today:** several zones that know nothing of each other.
- **Planned:** a zone can also read the notes of another zone. The index service of
  the management zone then fetches the Git repository of the other zone and writes a
  copy into its own databases. The management finds both in one search. The other zone
  cannot connect to the management zone.

These rules are decided for the planned part:

- The copy can only be read. An endpoint writes only into its own zone.
- There are no [edges](edge.md) between two zones.
- Several zones can share one model server outside of them, or each has its own. A shared one
  sees every text and must be as trustworthy as the most closed zone.
- The editor shows only the notes of its own zone.
- An agent app is connected to the endpoints of one zone only. Otherwise it could carry
  text from one zone into another.

The [design](../../entwurf/separate-repositories-joint-queries.md) contains the details.

## Decisions

There is no ADR about protection zones yet. The decisions are in the design.

## See also

- [Trust space](trust-space.md)
- [Reader groups](reader-groups.md)
- [Solution strategy](../introduction/solution-strategy.md)
- [One server or several](../deployment/one-or-several-servers.md)
- [System context](../introduction/system-context.md)
- [Company divisions with several zones](../ux/usage-contexts/corporate-divisions-several-zones.md)
