---
type: Usage Context
title: "Company divisions with several zones"
description: "Divisions of a company each run a taflux of their own; reading the notes of another zone is planned."
tags: [ux, company, zone, planned]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T22:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/bin/indexer.ts
  - packages/knowledge-store/src/trust-spaces.ts
---

# Company divisions with several zones

A larger company wants to protect the notes of its management especially well. Even an
error in taflux or a stolen password must not reveal them. At the same time, the
management wants to search the knowledge of the whole company.

The company therefore sets up two [protection zones](../../glossary/protection-zone.md), each with a taflux of
its own.

![Two zones, each with endpoints, databases, index service and Git; planned: the index service of the management zone fetches the Git repository of the other zone](../../diagrams/svg/zones.svg)

## Who works where

| Person | Works in | Finds |
| --- | --- | --- |
| Managing director | management zone | the notes of her zone; planned: also the notes of the other zone |
| Developer, office staff | zone for everyone else | the notes of their zone, as far as their [reader groups](../../glossary/reader-groups.md) allow |

Each person has an account in one zone only. Inside a zone, everything works as
described in [A team, several models](team-several-models.md): each zone has its own
[trust spaces](../../glossary/trust-space.md) and reader groups. The zones can share one model server or have one each. A shared one
sees the texts of both.

## What is possible today

Several zones can run side by side. Each has its own servers, and network rules separate
them. One identity provider can serve all zones. The zones do not know of each other: the
managing director finds only the notes of the management zone.

## What is planned

- The index service of the management zone fetches the Git repository of the other zone
  and writes a copy into its own databases. The managing director's agent then finds both
  in one search.
- The connection goes only in this direction. The other zone cannot reach the management
  zone.
- The copy can only be read. If the managing director finds a mistake in a note of the
  other zone, she tells the people responsible, for example by e-mail.

The [design](../../../entwurf/separate-repositories-joint-queries.md) contains the
details. None of this is built yet.

## When a zone pays off

A zone needs its own servers, backups and maintenance. The design recommends two or
three zones, and at most five. If an error may expose the notes to colleagues without
great harm, reader groups are enough.

## Decisions

There is no ADR about protection zones yet. The decisions are in the design.

## See also

- [Protection zone](../../glossary/protection-zone.md)
- [Solution strategy](../../introduction/solution-strategy.md)
- [A team, several models](team-several-models.md)
