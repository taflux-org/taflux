---
type: Concept
title: "Audit log"
description: "What taflux records about changes, refusals, exports and answers to agents, what it does not record, and which personal data this contains."
tags: [crosscutting, audit, privacy]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/audit.ts
  - packages/mcp-server/src/delivery-log.ts
  - packages/mcp-server/src/indexer/deferred-counts.ts
  - packages/mcp-server/src/attribution.ts
  - packages/mcp-server/src/auth/git-author.ts
  - packages/knowledge-store/src/repo-config.ts
---

# Audit log

Four places show what happened. Each one answers a different question:

| Place | Answers | Names people |
| --- | --- | --- |
| Git history | Which text was changed, and when? | depends on `git_author` |
| audit log | What was refused, what was exported? | never |
| person log | Who changed what, with which tool? | yes; switched off by default |
| encrypted log | Which sections did an agent receive, and on whose behalf? | yes; switched off by default, and taflux cannot read it |

## Audit log

The files are in `.taflux/audit/` in the folder of the knowledge base, one per day, with one
JSON object per line. taflux makes sure that they do not get into Git.

An entry has to answer a question that somebody will ask, and Git must not hold the answer already:

| Entry (`kind`) | Records | Question |
| --- | --- | --- |
| `refusal` | a refused tool call: tool and reason, without text | Why can someone not do it? |
| `export` | an export of a bundle | When did a copy leave taflux? |
| `exception_shown` | a section was shown for a decision about an [exception](permissions.md#what-someone-without-the-right-to-read-learns) to someone who may not read its bundle | When did this happen? |
| `review_cycle` | a run of the [review cycle](../runtime/review-cycle.md), with numbers | Did it run, and with which limit? |

Everything else about the knowledge is in Git: new, changed, moved and confirmed text, text that left the
quarantine, changed levels, intervals and [reader groups](../glossary/reader-groups.md).

`taflux-cloud` has a log of its own in its own folder, because it does not reach the knowledge
base.

## Searches are not recorded

taflux never records what someone searched for: a query can say something about people. What people read in the editor
is not recorded either.

There is one short exception. To count the [left-out sections](../glossary/disclosure-level.md), the index
service needs the query and the IDs of the [bundles](../glossary/bundle.md) the person may read, because only there
is counted. `taflux-cloud` therefore writes both into the file `count-requests.jsonl`, without the person, waits at
most 2 seconds for the number and then removes them.

## Encrypted log: what agents received

If the company switches it on, `taflux-local` records for every answer to an agent which sections it contained: when, to
which program and on whose behalf, and whether the text or only the title went out. It answers one question after an
incident: **what went out, and when?**

- **taflux can write it, but not read it.** It only knows a public key. The private key is outside taflux; the
  company decides who has it.
- **It is about people**, although it is encrypted. The staff must know about it.
- It is in a folder of its own and is deleted after 90 days, also in its own backup. `TAFLUX_DELIVERY_LOG_DAYS`
  changes this period.

[Record what agents receive](../guides/record-what-agents-receive.md) describes how to switch it on and open it.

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

- **Protect them.** They contain no queries, but the names of tools, bundles and sections.
- **The audit log is never deleted automatically.** It contains no people and grows slowly. Only the
  person log has a period.
- **No log is a complete proof.** If writing fails, for example because the disk is full, the
  action still takes place.
- Nobody sees the entries in the editor. They can only be read in the files, those of the encrypted log only with the
  private key.

## Decisions

- [ADR 0112](../../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md): no searches, and nothing that Git already holds
- [ADR 0113](../../adr/0113-encrypted-log-of-the-sections-an-agent-received.md): the encrypted log of what an agent received
- [ADR 0065](../../adr/0065-betriebsmeldungen-mit-bericht.md): notices for administrators
- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in, and who is recorded
- [ADR 0021](../../adr/0021-eine-entscheidungsstelle-authorize.md): every refusal is recorded

## See also

- [Permissions](permissions.md)
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Backup and restore](../deployment/backup-and-restore.md): the audit log is part of the backup
- [Record what agents receive](../guides/record-what-agents-receive.md)
