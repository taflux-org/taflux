---
type: Constraints
title: "Constraints"
description: "What is fixed for taflux: technology, operation, language and license, what is free to choose, and the known limits."
tags: [introduction, constraints]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T21:30:00Z" }
x-doc-code:
  - package.json
  - Dockerfile
  - compose.yaml
  - docker/postgres/Dockerfile
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/git-adapter.ts
  - packages/editor/src/lib/i18n.tsx
  - SECURITY.md
  - LICENSE
---

# Constraints

These points are fixed. Whoever changes taflux has to work within them.

## Technology

| Constraint | Consequence |
| --- | --- |
| Knowledge is stored as Markdown files in Git. | Git must be installed wherever the endpoints and the index service run. |
| Notes follow the Open Knowledge Format (OKF) v0.3. | Other programs can read a note. Data that only taflux needs has names of its own, such as `x-taflux-state`. |
| Agents connect through the Model Context Protocol (MCP). | Any app that supports MCP can use taflux. taflux has no chat of its own. |
| Every installation needs PostgreSQL with the extensions `pgvector`, `pg_search` and `pg_trgm`. | There is no version without a database, not even for a test. |
| The server runs on Node.js 26. The code is TypeScript. | `package.json` names the exact versions. |

## Operation

| Constraint | Consequence |
| --- | --- |
| Only the taflux server may write to the main repository. | Whoever commits outside taflux bypasses the roles and the four-eyes principle. Write access must therefore be limited. |
| The programs that write to the main repository share its folder. | `taflux-editor`, `taflux-local` and the index service need the same folder. The other parts can run elsewhere. |
| Each search database has exactly one index service that writes it. | Several installations can run side by side, each with an index service and databases of its own. [Protection zones](../glossary/protection-zone.md) build on this. |
| Every endpoint needs a known person. | In a team, people sign in at an identity provider. Without sign-in, taflux runs for one person only, for a demo or a test. An endpoint that only writes is the exception. |
| Models run outside taflux. | taflux calls them over HTTP. They can run in-house or at a provider the company trusts. The provider then sees the texts taflux sends. |

## Free to choose

These points are not fixed:

- **How taflux is started.** The repository contains files for Docker Compose, the
  quickest way to a running system. taflux can also run on Kubernetes or as single
  services on your own computers, in-house or in a private cloud. Ready-made files
  for this do not exist yet.
- **How many parts of taflux there are,** and what each may do. See
  [Solution strategy](solution-strategy.md#7-everything-is-a-setting).

## Language and license

- **User interface:** Swiss German (`de-CH`), Swiss French (`fr-CH`), Swiss Italian
  (`it-CH`) and US English (`en-US`). This is the minimum: every new text needs these
  four. Romansh, the fourth national language of Switzerland, is still missing; help
  is welcome. More languages can be added.
- **Documentation:** This architecture documentation is in English. Many other
  documents are in German.
- **License:** taflux is under the Apache License 2.0. The PostgreSQL image also
  contains `pg_search`, which is under the AGPL 3.0. Whoever passes this image on must
  provide its source code.

## Known limits

- taflux is in an early state ([alpha](../guides/release-a-version.md#stages)) and is not yet used in production.
- taflux does not encrypt the notes. Whoever can read the files on the server can
  read all the knowledge.
- taflux cannot check which model an agent app uses. The person who sets up the
  agent app must connect a model only to an endpoint whose [trust space](../glossary/trust-space.md) fits it.
- Restoring a backup has been practiced once, with a demo setup. See
  [Backup and restore](../deployment/backup-and-restore.md).

[`SECURITY.md`](../../../SECURITY.md) contains the complete list of the limits that
concern security.

## Decisions

- [ADR 0030](../../adr/0030-ein-indexdienst-fuer-jeden-betrieb-sqlite-entfernt.md): PostgreSQL in every installation
- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): taflux runs only with a known person
- [ADR 0052](../../adr/0052-apache-2-0-fuer-das-ganze-repository.md): the license
- [ADR 0089](../../adr/0089-node-26-pnpm-installed-by-npm-on-debian-bookworm.md): Node.js 26
- [ADR 0096](../../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md): notes follow OKF v0.3

## See also

- [System context](system-context.md)
- [One server or several](../deployment/one-or-several-servers.md)
- [Goals](goals.md)
- [Risks and open points](../quality/risks.md)
