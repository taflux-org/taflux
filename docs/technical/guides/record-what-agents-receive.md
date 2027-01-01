---
type: Guide
title: "Record what agents receive"
description: "How to switch on the encrypted log of the sections agents received, keep its key safe, and open it after an incident."
tags: [guide, agents, audit, privacy, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/delivery-log.ts
  - packages/mcp-server/src/delivered-sections.ts
  - docker/backup/delivery-log.sh
  - scripts/open-delivery-log.sh
  - compose.yaml
  - .env.example
---

# Record what agents receive

**Goal:** After an incident, the company can say which sections went out to an agent, when and on whose behalf.

An agent at `taflux-local` may read secret sections too. A hidden instruction in a text can make it collect them and
pass them on. Without this log, nobody can say afterwards what it had received. The log is **switched off by default**.

## Before you switch it on

- **Inform the people who work with taflux.** The log shows who worked on what, and when. It is encrypted, but
  encrypted is not anonymous. Have an expert check whether you may record this.
- **Decide who keeps the private key.** Not the administrator of taflux alone: otherwise, the encryption does not protect
  the staff from him. The key can, for example, be in a safe that two people open together.

## 1. Make the key pair

Do this on a computer that is **not** the server. You need the program `age` (`brew install age`, or
`apt install age`):

```bash
age-keygen -o delivery-log-key.txt
```

The file contains the private key. Whoever has it can read the log. **If it is lost, nobody can read the log any
more**, not even you. Keep a copy in a second place, or make a second pair as a spare: each of the two private keys
then opens the log alone.

The program also prints the public key (`age1…`). taflux only gets this one.

## 2. Switch it on

Enter the public key in `.env`. Separate several keys with a space:

```bash
TAFLUX_DELIVERY_LOG_KEYS=age1…
```

Start the services again with the same files as at the first start, and look at the log of the service:

```bash
docker compose up -d
docker compose logs taflux-local | grep "recording encrypted"
```

Expected: `taflux: recording encrypted which sections agents receive, kept 90 days`.

`TAFLUX_DELIVERY_LOG_DAYS` changes the period of 90 days. With a wrong key, `taflux-local` does not start, and the log
names the reason. If you enter the private key by mistake, make a new pair.

## 3. Open it after an incident

Copy the files from the running service:

```bash
docker compose cp taflux-local:/delivery-log ./delivery-log
```

**If the server was attacked, take the files from the backup instead.** Somebody may have deleted lines on the server.
[Restore a backup](restore-a-backup.md#the-encrypted-log) says how.

Take the files to the computer with the private key, and open them there:

```bash
bash scripts/open-delivery-log.sh delivery-log-key.txt ./delivery-log
```

The script only needs `age` and `openssl`, not taflux. It prints one line per answer:

```json
{"at":"2026-12-27T07:32:38.427Z","endpoint":"local","client":"taflux-versuch","client_by":"idp","person":"o8qP…","text":["sec-41cd","sec-e221"],"title":["sec-f0ef"]}
```

| Field | Meaning |
| --- | --- |
| `at` | time of the answer (UTC) |
| `endpoint` | the [trust space](../glossary/trust-space.md) of the endpoint |
| `client` | the program that asked |
| `client_by` | who names the program: `idp` for the identity provider, `self` for the program itself, which proves nothing |
| `person` | ID of the person on whose behalf the agent acted; the identity provider knows who it is |
| `text` | sections whose text, or an excerpt of it, went out |
| `title` | sections of which only the title went out |

What somebody searched for is never in it.

### Find out what a section said

The log contains only the IDs. The text at that time is in Git. In the folder of the knowledge base:

```bash
commit=$(git rev-list -1 --before="2026-12-27T07:32:38Z" HEAD)
git grep -n "sec-41cd}" "$commit" -- '*.md'
git show "$commit:brandschutz/fluchtwege.md"
```

The second command names the file, the third one shows it as it was at that moment.

## What the log cannot do

- **It is no proof.** Whoever controls the server can delete lines or add wrong ones.
- **It detects no attack.** It only helps when somebody already suspects something.
- **It says what taflux sent,** not what the program did with it, and not which language model is behind the program.
- **Some things are visible without the key:** on which days agents received something, and how many answers there were.
- **Only `taflux-local` records.** `taflux-cloud` cannot deliver secret sections.
- If the disk is full, the answers still go out without a line. Administrators then see an
  [operational notice](run-with-docker-compose.md#operational-notices).

## Switch it off

Remove the key from `.env` and run `docker compose up -d`. The existing files stay until their period is over, then
taflux deletes them, also in the backup.

## Decisions

- [ADR 0113](../../adr/0113-encrypted-log-of-the-sections-an-agent-received.md): what is recorded, how, and why
- [ADR 0112](../../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md): why searches are not recorded

## See also

- [Audit log](../crosscutting/audit-log.md)
- [Restore a backup](restore-a-backup.md)
- [Try out sign-in and the encrypted log](../quality/try-out-an-agent.md)
- [Connect an agent app safely](connect-an-agent-app.md)
