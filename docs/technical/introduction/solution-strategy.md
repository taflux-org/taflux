---
type: Solution Strategy
title: "Solution strategy"
description: "The basic ideas taflux is built on, why they were chosen, and what they cost."
tags: [introduction, strategy, decisions]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T21:30:00Z" }
x-doc-code:
  - packages/knowledge-store/src/gate.ts
  - packages/knowledge-store/src/policy.ts
  - packages/knowledge-store/src/derive.ts
  - packages/mcp-server/src/tool-registry.ts
  - packages/mcp-server/src/write-lock.ts
  - packages/mcp-server/src/indexer/indexer.ts
  - compose.yaml
---

# Solution strategy

A few basic ideas explain most of how taflux is built. This page names them, with
their reason and their price.

![People and agents write into Git; a person confirms; the index service fills one database per trust space; trusted models and people use taflux_closed, cloud models only taflux_cloud](../diagrams/svg/solution-idea.svg)

## 1. The truth is in Git

A note is one Markdown file. The file also contains the state of each section:
whether it still applies, how confidential it is, and who confirmed it. The search
databases are copies. The index service can build them again at any time.

- **Why:** Git records every change, and the files can be read without taflux.
- **Price:** The search finds a new text only after the index service has read the
  commit.

## 2. Agents write, people confirm

An agent may write new knowledge and suggest changes. Only a person can confirm.
The endpoints for agents do not offer the tool `confirm_section` at all.

- **Why:** A wrong text that is marked as unconfirmed can be found and corrected. A
  wrong text that is marked as confirmed spreads.
- **Price:** Confirming takes people's time.

## 3. Confidential sections are absent, not hidden

Each [trust space](../glossary/trust-space.md) has a database of its own. The index service leaves out every
section the trust space does not admit. In the usual setup, `taflux-cloud` also has no access to the main
repository.

- **Why:** An agent sends many queries, and each one could reach something
  confidential. If the section is not there, no query can find it, even if a check in
  the endpoint contains an error.
- **Price:** Several databases need more storage, and a wrong classification must be
  corrected in the note.

## 4. One program per task

| Task | Who |
| --- | --- |
| Commit to the main repository | the endpoints inside, and once a day `quarantine-expiry`, which deletes what waited too long in quarantine; one write at a time |
| Write the search databases | only the index service |
| Suggest edges | only the suggester; it changes neither notes nor databases |

- **Why:** Two programs that write the same data can contradict each other. A program
  with few rights can do little damage.
- **Price:** Someone has to run several services.

## 5. Every rule exists once

The package `knowledge-store` contains the rules: the file format, the check before
each commit, and the permissions. All programs on the server use it. The editor asks
the server and never decides about permissions itself.

- **Why:** A rule in two places will sooner or later have two meanings.
- **Price:** The editor needs the server for every step.

## 6. If in doubt, no

If something is unclear, taflux chooses the safe side:

- A section without a state counts as `secret` and unconfirmed.
- An endpoint without a known person does not start.
- If the rules for edge suggestions cannot be read, the suggester suggests nothing.

- **Why:** A refusal is noticed at once. A leak is often noticed too late.
- **Price:** A mistake in the settings can stop a service until someone corrects it.

## 7. Everything is a setting

taflux does not prescribe who may see what. `taflux-local` with `taflux_closed` and
`taflux-cloud` with `taflux_cloud` are only the setup that `compose.yaml` starts. The
company decides:

| Decision | Where | Choices |
| --- | --- | --- |
| Which trust spaces exist | `schema/trust-spaces.md` | one or more, each with the highest classification it admits |
| What an endpoint may do | `TAFLUX_PROFILE` | read and write, only read, or only write |
| Who reads a bundle, who changes it, who confirms | `.taflux.yaml` in the bundle | groups of people |
| Which model may read what | the endpoint the agent app is connected to | any model at any endpoint |

Two examples:

- **Fewer steps.** A company that trusts one model with everything needs only one
  trust space, for example with the name `trusted`. Nothing is filtered.
- **More steps.** A company can put a trust space `partner` between `local` and
  `cloud`. It admits sections up to `confidential`, for a provider with a contract.
  `cloud` admits sections up to `internal`.

Each trust space needs a database and an endpoint of its own. The index service can
fill any number of them. The scripts that set up PostgreSQL create only
`taflux_closed` and `taflux_cloud`; every further database has to be added there.

- **Why:** The company decides which model it trusts, not taflux.
- **Price:** Whoever sets up taflux must know what each endpoint may do.

## From one person to a company

The same programs serve one person or a company. Only the settings and the number of
servers change:

| Usage context | What it consists of | State |
| --- | --- | --- |
| One person, one model | one server, one trust space | built |
| [One person, several models](../ux/usage-contexts/one-person-several-models.md) | a second endpoint with a filtered database | built |
| [A team, one model](../ux/usage-contexts/team-one-model.md) or [several models](../ux/usage-contexts/team-several-models.md) | sign-in at an identity provider, [reader groups](../glossary/reader-groups.md) | built |
| [Company divisions with several zones](../ux/usage-contexts/corporate-divisions-several-zones.md) | a taflux of its own per [protection zone](../glossary/protection-zone.md), separated by network rules | separate zones: possible; shared knowledge: planned |

taflux is designed for hundreds of people. The search and the index service were
measured with up to 1,000,000 notes, but not yet with many people at the same time.

## Which idea serves which goal

| [Goal](goals.md) | Ideas |
| --- | --- |
| Responsibility | 1, 2, 5 |
| Confidentiality | 3, 4, 6, 7 |
| Up-to-date knowledge | 2 |
| Recoverability | 1, 4 |
| Independence | 1, 7 |
| Speed | 1: the databases answer, so the files need not be searched |

## Decisions

- [ADR 0003](../../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md): one database per trust space
- [ADR 0006](../../adr/0006-schreiben-nacheinander-sperre-je-repository.md): one write at a time
- [ADR 0007](../../adr/0007-indexdienst-ein-schreiber-endpunkte-lesen.md): only the index service writes the search databases
- [ADR 0021](../../adr/0021-eine-entscheidungsstelle-authorize.md): one function decides about permissions
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint has no access to the closed knowledge
- [ADR 0070](../../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md): measured with 1,000,000 notes
- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): the header of the note is the only place for its state

## See also

- [Storage, index and endpoints](../building-blocks/storage-index-endpoints.md)
- [Trust space](../glossary/trust-space.md)
- [Protection zone](../glossary/protection-zone.md)
- [Decisions](../decisions/decisions.md)
- [Goals](goals.md)
- [Company divisions with several zones](../ux/usage-contexts/corporate-divisions-several-zones.md)
