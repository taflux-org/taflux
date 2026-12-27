---
type: Guide
title: "Restore a backup"
description: "How to bring back the knowledge base, and if needed the database, from the backup."
tags: [guide, backup, restore]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - compose.yaml
  - docker/backup/backup.sh
  - docker/backup/entrypoint.sh
  - docker/backup/delivery-log.sh
  - docker/postgres/write-pgbackrest-conf.sh
---

# Restore a backup

**Goal:** The knowledge base is back in the state of a backup, and taflux works with it again.

**Is only the search index damaged?** Then nothing has to be restored. An administrator chooses «Rebuild
index» in the settings of the editor.

This procedure was practiced once, with the demo of a small company and a backup in a folder, not from S3.
Practice it with your own setup before you need it.

## Before you start

- The commands assume the folders `./bundle` and `./backups`. If `.env` names others
  (`TAFLUX_BUNDLE_DIR`, `TAFLUX_BACKUP_DIR`), use those.
- With several Compose files or a project name, add `-f`, `-p` and `--env-file` to every command, exactly
  as at the start.
- `.env` must contain the same `RESTIC_PASSWORD` and `BACKUP_CIPHER_PASS` as at the time of the backup.

## 1. Choose the backup

```bash
docker compose exec backup su postgres -s /bin/bash -c \
  'set -a; source /etc/taflux-backup-env; set +a; restic snapshots'
docker compose exec -u postgres backup pgbackrest --stanza=taflux info
```

The first list shows the backups of the knowledge base, the second one those of the database. A snapshot
with the tag `db:<name>` belongs to the database backup `<name>`.

Note the ID of the snapshot. If you also want to restore the database, choose a snapshot with a tag and
note `<name>` as well.

## 2. Stop taflux

```bash
docker compose down
```

Without `-v`, all volumes stay.

## 3. Restore the knowledge base

Put the damaged folder aside. **Do not delete it yet:**

```bash
mv bundle bundle.before
docker compose run --rm --no-deps --entrypoint bash backup -c \
  'RESTIC_REPOSITORY=/backups/restic restic restore <snapshot ID> --target /backups/restored'
rmdir bundle 2>/dev/null
mv backups/restored/bundle bundle
git -C bundle status --short
```

Expected: the last command prints nothing. `rmdir` removes the empty folder that Docker has created.

With `BACKUP_TARGET=s3`, leave out `RESTIC_REPOSITORY=/backups/restic`. The address then comes from `.env`.

## 4. Restore the database, only if needed

**Usually, this step is not needed.** The index service builds the database again from Git. Restoring only
saves the time for computing the vectors. [Save the vectors](save-the-vectors.md) is a simpler way to the
same goal.

If the volume is damaged, delete it first. `<project>` is the project name, by default the name of the
folder:

```bash
docker volume rm <project>_pgdata
```

Then restore the backup with the name from step 1:

```bash
docker compose run --rm --no-deps --entrypoint bash backup -c '
  write-pgbackrest-conf.sh &&
  mkdir -p /var/lib/postgresql/18/docker &&
  chown -R postgres:postgres /var/lib/postgresql &&
  chmod 700 /var/lib/postgresql/18/docker &&
  su postgres -s /bin/bash -c "pgbackrest --stanza=taflux \
    --set=<name> --type=immediate --target-action=promote restore"'
```

Expected: `restore command end: completed successfully`. The warning `unknown group 'root' in backup
manifest` is harmless.

Start only PostgreSQL, so that it can finish:

```bash
docker compose up -d postgres
docker compose logs --tail 20 postgres
```

Expected: `archive recovery complete` and `database system is ready to accept connections`. Messages about
missing `.history` files are normal.

Check the content. Neither number may be 0:

```bash
docker compose exec postgres psql -U postgres -d taflux_closed -tAc \
  "SELECT count(*) FROM docs UNION ALL SELECT count(*) FROM cache.embeddings"
```

## 5. Start taflux and check

```bash
docker compose up -d
```

Look for a known change in the editor, for example the last one before the backup.

**If the database was restored, back up at once.** The old backups do not cover what happens from now on:

```bash
docker compose exec backup /usr/local/bin/taflux-backup.sh incr
```

Expected: `done (incr)`. A warning about a `timeline switch` is normal.

Delete `bundle.before` and `backups/restored` only when everything is right.

## The encrypted log

The [encrypted log](record-what-agents-receive.md) of what agents received is not put back into taflux. After an incident,
you take single files out of its backup and open them elsewhere. Show the snapshots:

```bash
docker compose exec backup bash -c 'set -a; . /etc/taflux-backup-env
  export RESTIC_REPOSITORY="$RESTIC_REPOSITORY-delivery-log" RESTIC_CACHE_DIR=/tmp/c
  restic snapshots'
```

Every snapshot holds one day file; the tag says which. Take out the newest one of a day:

```bash
docker compose exec -T backup bash -c 'set -a; . /etc/taflux-backup-env
  export RESTIC_REPOSITORY="$RESTIC_REPOSITORY-delivery-log" RESTIC_CACHE_DIR=/tmp/c
  restic dump --tag day:2026-12-27 latest /delivery-log/2026-12-27.log' > 2026-12-27.log
```

**If somebody may have deleted lines on the server,** compare the sizes in the list, and take an older snapshot of the day:
write its ID instead of `--tag day:2026-12-27 latest`.

With `BACKUP_TARGET=s3`, write `$RESTIC_REPOSITORY/delivery-log` instead of `$RESTIC_REPOSITORY-delivery-log`. This has not
been tried.

## See also

- [Backup and restore](../deployment/backup-and-restore.md): what is backed up, and how often
- [Record what agents receive](record-what-agents-receive.md)
- [Save the vectors](save-the-vectors.md)
- [Run taflux with Docker Compose](run-with-docker-compose.md)
