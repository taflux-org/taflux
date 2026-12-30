---
type: Runtime View
title: "Review cycle"
description: "How confirmed knowledge is reviewed again regularly, without too much work at once."
tags: [runtime, review, confirmation]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T02:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/review-cycle.ts
  - packages/mcp-server/src/operations/runs.ts
  - packages/knowledge-store/src/lifecycle.ts
  - packages/knowledge-store/src/derive.ts
  - compose.yaml
---

# Review cycle

Knowledge becomes outdated, even if nobody changes it. Every type of section can therefore
have a review interval, for example six months. When it is over, taflux asks for a new
review.

## Overdue and reopened

These are two different steps:

| Step | What it means |
| --- | --- |
| **Overdue** | The interval since the last confirmation is over. The section still counts as confirmed. |
| **Reopened** | The review cycle has put the section on the review list. It counts as **unconfirmed** until someone confirms it. Agents with a cloud model no longer find it. |

If every overdue section were reopened at once, a team could suddenly lose a large part of
its confirmed knowledge. The review cycle therefore reopens only a few at a time.

## One run

`taflux-editor` starts the review cycle once a day, by default at 03:00:

1. It looks for overdue sections. The directory in the database names the files that come into
   question, so that not every file has to be read.
2. It counts for each bundle how many sections from earlier runs are still waiting for a
   review.
3. It fills up each bundle to at most 10 waiting sections, starting with the one that has been
   overdue the longest.
4. It writes one commit per file and one line into the audit log.

**Example:** 25 sections in a bundle are overdue. The first run reopens 10. If nobody reviews
them, the next run reopens none. If someone confirms 4, the next run reopens 4 more.

The limit applies per bundle, because each bundle has its own confirmers. A team that does not
review anything does not hold up the others.

If the server is off at that time, the run is skipped. The next one follows the day after.

## Settings

| Setting | Where | Default |
| --- | --- | --- |
| interval per type | «Settings» in the editor, or `schema/vocabulary.md` | none: never overdue |
| interval for one note or section | header of the note | the one of the type |
| on or off | `TAFLUX_REVIEW_CYCLE` | on in Docker Compose |
| time | `TAFLUX_REVIEW_CYCLE_AT` | 03:00 |
| waiting sections per bundle | `TAFLUX_REVIEW_CYCLE_CAP` | 10 |

An administrator can see a preview in the editor and start a run by hand. Before she saves a
new interval, the editor shows how many sections would become overdue at once.

## Decisions

- [ADR 0023](../../adr/0023-pruefzyklus-im-editor-server-index-ohne-takt.md): the review cycle runs in the server of the editor
- [ADR 0038](../../adr/0038-pruefzyklus-ueber-das-abschnittsverzeichnis.md): the directory names the files
- [ADR 0081](../../adr/0081-review-interval-of-a-type-set-by-an-admin.md): administrators set the intervals

## See also

- [Confirm a section](../ux/user-flows/confirm-a-section.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Confirmation](../glossary/confirmation.md)
- [Manage the vocabulary](../ux/user-flows/manage-the-vocabulary.md)
