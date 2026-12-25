---
type: Term
title: "Maintenance"
description: "Whether an agent may change a section, or only people."
tags: [glossary, maintenance, agents]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T08:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/transitions.ts
  - packages/knowledge-store/src/file-defaults.ts
---

# Maintenance

The maintenance says who keeps the text of a [section](section.md) up to date. In the beginning, this is always
a person.

**Example:** A person sets a list of software versions to «AI curated». From then on, an agent may
change its text. After every change, the section is unconfirmed until a person confirms it.

| | |
| --- | --- |
| German | Pflege |
| In the code | `curation`, upper limit `curation_cap` |

## What the values do today

| Value | May an agent change the text? |
| --- | --- |
| human only (default) | no |
| human on doubt | yes |
| AI curated | yes |

Today, the last two have **the same effect**. taflux has no program yet that changes text by itself.
A person can already choose a value to record her intention.

Only a person can give agents more freedom. A type or a file can set an upper limit.

## What is planned

Later, taflux will keep sections up to date by itself, for example when a source has changed. Then
the values will differ:

| Value | Planned meaning |
| --- | --- |
| human on doubt | Changes within set limits are made automatically. If something else could be affected, a person decides. |
| AI curated | The section is maintained independently. Only conflicts are reported. |

**The agent does not judge the doubt itself.** Otherwise, it could give itself more freedom. Fixed
rules decide, for example:

- Does the change delete text, or does it change a number or a word such as «must»?
- Is there a similar section or an [edge](edge.md) to a section that only people maintain?
- How far is the text from the version a person last confirmed?

Even with «AI curated», a change is not made if a section that only people maintain depends on it.
The concept describes this in detail (in German):
[«Maschinelle Pflege»](../../taflux-konzept_verbessert.md#maschinelle-pflege-erneuern-und-fortschreiben).

## Decisions

- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): the state of a section is in the header of the note

## See also

- [Section](section.md)
- [Ways to write a note](../runtime/ways-to-write-a-note.md)
