---
type: Deployment View
title: "Backup and restore"
description: "What is backed up, what is not, and in which order taflux is restored."
tags: [deployment, backup, restore]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T02:00:00Z" }
x-doc-code:
  - compose.yaml
  - docker/backup/backup.sh
  - docker/backup/entrypoint.sh
  - docker/postgres/write-pgbackrest-conf.sh
---

# Backup and restore

The **knowledge base in Git** is the most important thing to back up. The search index can be
built again from it at any time. A backup of the database only saves time, because the vectors
do not have to be computed again.

## What is backed up

| Data | Tool | Included |
| --- | --- | --- |
| knowledge base with its Git history and the audit log | restic | yes, every hour |
| the PostgreSQL server with `taflux_closed`; also `taflux_auth`, if it exists | pgBackRest | yes |
| `taflux_cloud` | – | **no**; the index service builds it again |
| folder of `taflux-cloud`: its audit log | – | **no**; lost if the volume is lost |
| data of the identity provider | – | **no**; it needs a backup of its own |
| `.env` with passwords and keys | – | **no** |

All backups are encrypted. **Without the passwords `RESTIC_PASSWORD` and `BACKUP_CIPHER_PASS`
from [`.env`](settings.md), they are worthless.** Both must therefore also be kept somewhere else, for
example in a password manager.

## Where and how often

The service `backup` starts every hour at 17 minutes past and decides itself what is due. If the
computer was asleep, the next run makes up for it.

### Target

| `BACKUP_TARGET` | Knowledge base | Database |
| --- | --- | --- |
| `posix` (default) | in the folder | in the folder |
| `s3` | **only** in S3 | in the folder and in S3 |

The folder is `TAFLUX_BACKUP_DIR`, by default `./backups`. A folder on the same disk does not help if the
disk fails.

### Profile

`BACKUP_PROFILE` decides how often the database is backed up and how long everything is kept:

| | `default` | `sparse`, for a laptop |
| --- | --- | --- |
| full backup | every 7 days | every 30 days |
| smaller backup | every hour | every day |
| kept | the last 4 full backups | the last 30 days, at least; usually two full backups |
| any point in time can be restored | since the oldest full backup | since the latest backup |
| kept snapshots of the knowledge base | 48 hourly, 14 daily, 8 weekly | 48 hourly, 62 daily |

The knowledge base is backed up every hour with both profiles.

After a change of the profile, run `docker compose up -d postgres backup`. When changing to `sparse`, the
existing full backups stay for 30 days.

## Restoring

1. **Stop** all services.
2. **Restore the knowledge base** from a snapshot of restic. Put the damaged folder aside
   and do not delete it yet.
3. **Database:** either let the index service build the index again, or restore it with
   pgBackRest. In the second case, choose a backup that belongs to the snapshot: the
   snapshot carries the name of the backup as a tag.
4. **Start** the services and look for a known change in the editor.
5. **Back up immediately** if the database was restored.

[Restore a backup](../guides/restore-a-backup.md) contains the complete commands.

## Limits

- Changes to the knowledge base since the last run are lost, at most about one hour.
- The restore was tried out with the setup for a small company, with a folder as the target.

## Decisions

- [ADR 0025](../../adr/0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md): the truth is in Git; the databases can be built again

## See also

- [One server or several](one-or-several-servers.md)
- [Search databases](../building-blocks/search-databases.md)
- [Audit log](../crosscutting/audit-log.md)
- [Restore a backup](../guides/restore-a-backup.md)
- [Save the vectors](../guides/save-the-vectors.md)
- [Settings of the services (.env)](settings.md)
