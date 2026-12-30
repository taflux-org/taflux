---
type: Guide
title: "Save the vectors"
description: "How to save the computed vectors and load them into another or a new database, so that the model does not have to compute them again."
tags: [guide, backup, embedding]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - scripts/vectors-backup.sh
  - scripts/vectors-restore.sh
  - packages/retrieval/src/embedding-cache.ts
  - packages/retrieval/test/vector-cache-scripts.test.ts
---

# Save the vectors

**Goal:** A new or slower computer reads a large knowledge base in minutes instead of hours.

The most expensive part of reading a knowledge base is computing the vectors. For about 10,000 sections,
the model on a Mac needs about one hour. The index service keeps every vector in a cache, the table
`cache.embeddings` in `taflux_closed`. Two scripts save this table and load it again.

**This does not replace the [backup](../deployment/backup-and-restore.md).** The file contains vectors, but
neither texts nor the search index. It is encrypted, because vectors say something about the texts.

## Prepare once

`age` encrypts the file. The AWS command line is only needed for S3:

```bash
brew install age awscli
mkdir -p ~/.config/taflux
age-keygen -o ~/.config/taflux/vektoren-age.key
```

**Keep a copy of this key file somewhere else.** Without it, nobody can read the saved file.

For S3, run `aws configure`. For storage outside Amazon, also set `AWS_ENDPOINT_URL`.

## Save

taflux can keep running, because the script only reads:

```bash
export AGE_RECIPIENT=$(age-keygen -y ~/.config/taflux/vektoren-age.key)
bash scripts/vectors-backup.sh
```

Expected at the end: `== Done:` with the name of the file, for example
`backups/vectors-2026-12-08-v1.tsv.gz.age`. With 10,000 sections, it has about 110 MB.

To save to S3, name the target: `bash scripts/vectors-backup.sh s3://<bucket>/<folder>/`.

## Load

**The index service must be stopped.** It checks only at the beginning of a pass which vectors are
missing. The script refuses to run while it is active:

```bash
docker compose stop taflux-indexer
bash scripts/vectors-restore.sh
docker compose start taflux-indexer
```

Expected: `== Vectors in cache: before …, now …`. Without a name, the script takes the newest file in
`backups/`. Otherwise, name a file or an address `s3://…`.

The script only adds vectors and replaces none. Vectors of another model do no harm: taflux does not use
them.

## If something does not work

| Problem | Solution |
| --- | --- |
| `Not exactly one container of the service postgres is running` | Name the right one with `TAFLUX_PG_CONTAINER=<name>`. |
| `Key file missing` | Name the key file with `AGE_IDENTITY=<file>`. |

## See also

- [Restore a backup](restore-a-backup.md)
- [Backup and restore](../deployment/backup-and-restore.md)
- [Search databases](../building-blocks/search-databases.md)
