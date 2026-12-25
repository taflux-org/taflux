---
type: Goals
title: "Goals"
description: "What taflux is for, which qualities matter most, who relies on it, and what it is not for."
tags: [introduction, goals, quality]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T20:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/derive.ts
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/mcp-server/src/tool-registry.ts
  - packages/mcp-server/src/review-cycle.ts
  - packages/mcp-server/src/operations/notes.ts
  - packages/mcp-server/scripts/test-leak.mjs
  - packages/mcp-server/test/load/editor-start.load.ts
---

# Goals

taflux holds the knowledge of a company so that people and AI agents can rely on
it. It answers three questions about every section of a text:

- Does it still apply?
- Which person confirmed it, and when?
- Which AI model may see it?

## The problem

Company knowledge goes out of date. Rules and contracts change, and people leave.
An agent cannot tell that a text is old. It uses the text and gives a wrong answer
that sounds right. taflux therefore treats knowledge as something that needs
regular care. It prefers a gap that everybody can see to an answer nobody
has checked.

## Quality goals

| Goal | What it means | How taflux reaches it |
| --- | --- | --- |
| **Responsibility** | A person stands behind every confirmed text. | Agents have no tool to confirm. If the text changes, the confirmation no longer counts. |
| **Confidentiality** | A cloud model cannot find a section it may not see. | The section is not in the database of the cloud endpoint. A set of tests tries to get at such sections (`pnpm test:leak`). |
| **Up-to-date knowledge** | People notice when a text may be out of date. | Sections come up for review again after a set time. An edge shows when two sections contradict each other. |
| **Recoverability** | A damaged search database costs time, but no knowledge. | Everything the search needs can be built again from Git. |
| **Independence** | The knowledge does not depend on one model or one vendor. | Notes are Markdown files in the Open Knowledge Format (OKF). Agents connect through the Model Context Protocol (MCP). |
| **Speed** | The editor reacts at once. | Target: less than 100 ms for each step, with 2,000 notes. Long review lists may take up to 1 second. |

## Who relies on taflux

| Who | What they expect |
| --- | --- |
| People who look something up | An answer with its source and its state |
| People who write (role maintainer) | Writing without knowing Git |
| People who confirm (role confirmer) | A clear list of what waits for them, and why |
| Administrators | Control over who may read, change and confirm in which bundle |
| The IT team that runs taflux | Few parts, encrypted backups, and clear limits of what taflux protects |
| Developers and AI coding agents | Rules in one place, and tests that fail when a rule is broken |

## What taflux is not for

- **Personal data.** taflux is meant for company knowledge, not for customer files or
  personnel records. taflux does not check this.
- **A memory of conversations.** taflux keeps only what someone writes on purpose.
- **A copy of other systems.** taflux does not keep other systems in step with itself.
- **Writing together at the same time.** Two people cannot edit a section together
  live. If someone else has changed it in the meantime, the editor says so before
  saving.
- **Protection against intent.** Someone who may read a secret text can copy it
  elsewhere. taflux prevents accidents, not this.

## Deleting

Deleting a section removes it from the current version. After the next pass of the
index service, no search finds it. The Git history still contains it, because the
history shows who changed what.

No tool gives an agent text from this history. In the editor, a person sees one kind of
older text: if an agent rewrote a section, the replaced text is shown next to the new one
until a person saves or confirms the section.

## Decisions

- [ADR 0025](../../adr/0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md): the truth is in Git, the databases are copies
- [ADR 0029](../../adr/0029-leistungsziel-jeder-schritt-unter-100-ms.md): the target of 100 ms
- [ADR 0035](../../adr/0035-leistung-bei-grossem-bestand.md): up to 1 second for long review lists
- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): taflux runs only with a known person
- [ADR 0110](../../adr/0110-the-text-an-agent-replaced-is-shown-to-people-only.md): no agent reads text from the Git history

## See also

- [Solution strategy](solution-strategy.md): the ideas behind these goals
- [Constraints](constraints.md): what is fixed from the start
- [Confirm a section](../ux/user-flows/confirm-a-section.md)
- [System context](system-context.md)
- [Quality](../quality/quality.md)
