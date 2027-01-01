---
type: Runtime View
title: "Quarantine"
description: "How text from outside gets into the main repository without anyone having to trust its source."
tags: [runtime, quarantine, inbox, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T02:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/quarantine-guard.ts
  - packages/mcp-server/src/inbox/takeover.ts
  - packages/mcp-server/src/inbox/remover.ts
  - packages/mcp-server/src/inbox/transfer.ts
  - packages/mcp-server/src/inbox/proposals.ts
  - packages/mcp-server/src/operations/create-section.ts
  - packages/mcp-server/src/bin/expire-quarantine.ts
  - packages/knowledge-store/src/lifecycle.ts
---

# Quarantine

Text from a cloud agent, a program or an unknown source could be wrong or could contain
hidden instructions for agents. Such text therefore waits in quarantine. It is in no search
index, so no agent can find it, until a person has decided.

An agent cannot get around this with the file name or the ID either. Every tool answers as if
the section did not exist, also when the agent wants to change or delete it. A note that contains
nothing else is missing in its lists. Only people see the text, in the editor.

[Ways to write a note](ways-to-write-a-note.md) says which text goes into quarantine. This
page describes how it gets there and how taflux protects itself.

## From the cloud endpoint to the main repository

`taflux-cloud` cannot reach the main repository. It writes into a Git repository of its own,
the inbox repository. `taflux-editor` fetches new notes from there:

1. Every 10 seconds, `taflux-editor` asks for new commits.
2. It copies them into its own copy and reads the files only there. Settings or scripts in
   the foreign repository are never run.
3. It writes each note **anew** into the main repository, in quarantine, and makes a commit. The
   note waits in the inbox of the bundle that the agent named as its target. Without a target, it
   waits in the general inbox, the bundle `inbox`.
4. The index service reads this commit and asks `taflux-cloud` to remove the note from the
   inbox repository.

If something fails, nothing is lost: the note stays in the inbox repository until it has been
taken over. A note that has already been taken over is recognised by a line in the commit.

> [!IMPORTANT]
> If the knowledge base has no bundle `inbox`, a note without a target is not taken over. The agent
> does not learn this. Only the log of `taflux-editor` says so: `not taken over (refused: …)`. As
> soon as the bundle exists, the note arrives.

## What taflux does not believe

`taflux-cloud` is easier to attack than the internal services. `taflux-editor` therefore takes
only the content from such a note:

| Taken over | Set again by taflux |
| --- | --- |
| text and title | IDs of the sections |
| type, if it is in the vocabulary | time of arrival |
| classification | who delivered it: the name of the inbox repository |
| proposed folder | unconfirmed, and maintenance `human_only` |

So a note cannot claim to be confirmed, and nobody can avoid the limit with a false name.

## Limits

| Limit | Default | Setting |
| --- | --- | --- |
| sections waiting per program | 50 | `quarantine_quota_per_client` in `schema/repo.md` |
| size of a note from the inbox repository | 256 KB | none |
| days until a section is deleted | 14 | `quarantine_expiry_days` in `schema/repo.md` |

When the first limit is reached, a `write-only` endpoint refuses new text. Notes in the inbox
repository keep waiting there until there is room again.

A service deletes expired sections once a day. Git still contains the deleted text.

## Decisions

- [ADR 0013](../../adr/0013-eingang-je-bundle.md): one inbox per bundle
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint has no access to the closed knowledge base
- [ADR 0083](../../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md): fetching from another server
- [ADR 0118](../../adr/0118-a-note-from-a-cloud-endpoint-waits-in-the-inbox-of-its-target-bundle.md): in which inbox a note from the cloud endpoint waits
- [ADR 0128](../../adr/0128-for-an-agent-a-section-in-quarantine-does-not-exist.md): for an agent, such a section does not exist

## See also

- [Release a text from quarantine](../ux/user-flows/release-from-quarantine.md): what the person sees
- [Ways to write a note](ways-to-write-a-note.md)
- [Confidentiality](../crosscutting/confidentiality.md)
- [Inbox](../glossary/inbox.md)
- [Quarantine](../glossary/quarantine.md) in the glossary
