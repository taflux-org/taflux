---
type: Concept
title: "Audit log"
description: "What taflux records about deliveries, changes and refusals, and which personal data it contains."
tags: [crosscutting, audit, privacy]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T05:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/audit.ts
  - packages/mcp-server/src/attribution.ts
  - packages/mcp-server/src/auth/git-author.ts
  - packages/knowledge-store/src/repo-config.ts
---

# Audit log

Three places show what happened. Each one answers a different question:

| Place | Answers | Names people |
| --- | --- | --- |
| Git history | Which text was changed, and when? | depends on `git_author` |
| audit log | What was delivered, what was refused, what left the quarantine? | never |
| person log | Who changed what, with which tool? | yes; switched off by default |

## Audit log

The files are in `.taflux/audit/` in the folder of the knowledge base, one per day, with one
JSON object per line. taflux makes sure that they do not get into Git.

| Entry (`kind`) | Records |
| --- | --- |
| `delivery` | one search for an answer: the **text of the query**, [trust space](../glossary/trust-space.md), commit |
| `omission` | which sections were left out of a delivery |
| `quarantine` | a section was delivered into quarantine, released, confirmed or deleted |
| `refusal` | a refused tool call: tool and reason, without text |
| `exception_shown` | a section was shown to someone who may otherwise not read it |
| `export` | an export of a bundle |
| `review_cycle` | a run of the review cycle, with numbers |

There are also entries for moved notes, for renamed and deleted bundles, and for bundles
that are excluded from edge suggestions.

`taflux-cloud` has a log of its own in its own folder, because it does not reach the knowledge
base.

## People in Git

`git_author` in `schema/repo.md` decides who is named as the author of a commit:

| Value | Author |
| --- | --- |
| `name` | name and e-mail address |
| `pseudonym` (default) | the ID from the sign-in; only the identity provider knows who it is |
| `role` | only «taflux human» or «taflux agent» |

A commit also says whether the person herself or an agent on her behalf made the change
(`Taflux-Actor`), and with which app (`Taflux-Client`). This command shows it:

```bash
git log --format='%an <%ae> / %cn%n%(trailers)'
```

The note itself also names people: every confirmation contains the ID of the person, whatever
the setting. A confirmation without a name would confirm nothing.

A change applies only to new commits. **Names cannot be removed from the Git history later**
without rewriting it. The value should therefore be chosen before the first real use.

## Person log

With `audit_person: changes`, taflux also records which person changed something or was
refused. Searches are never recorded with a person, whatever the setting.

These entries are in a folder of their own, `.taflux/audit/person/`, and are deleted after 12
months. `audit_person_retention_months` changes this period.

## Operational notices

Problems of taflux itself are not in the audit log but in `.taflux/meldungen/`, for example a section ID that
exists twice. They are kept for 90 days. Administrators see them
[in the editor](../guides/run-with-docker-compose.md#operational-notices).

## Handling the logs

- **Protect them like the knowledge itself.** Queries can contain secrets.
- **The audit log is never deleted automatically.** Only the person log has a period. Whoever
  needs one for the audit log has to delete old files. A period of 10 years is planned.
- **The log is no complete proof.** If writing fails, for example because the disk is full, the
  delivery still takes place.
- An administrator sees deliveries in the editor. All other entries can only be read in the files.
- **Known gap:** searches at `taflux-cloud` appear there only if something was left out, and without the query.
  A search that could not be checked does not appear at all. The complete list is in the log of `taflux-cloud`.

## Decisions

- [ADR 0065](../../adr/0065-betriebsmeldungen-mit-bericht.md): notices for administrators
- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in, and who is recorded
- [ADR 0021](../../adr/0021-eine-entscheidungsstelle-authorize.md): every refusal is recorded

## See also

- [Permissions](permissions.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Backup and restore](../deployment/backup-and-restore.md): the audit log is part of the backup
