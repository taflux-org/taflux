---
type: Quality
title: "Try out sign-in and the encrypted log"
description: "How an agent signs in at a running installation and reads, and how to check that the encrypted log contains exactly that."
tags: [quality, agents, sign-in, audit]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/test/live/agent-reads.live.ts
  - packages/mcp-server/vitest.live.config.ts
  - scripts/open-delivery-log.sh
  - docker/backup/delivery-log.sh
---

# Try out sign-in and the encrypted log

The normal tests replace the identity provider and do not use Docker. This test does the opposite: an agent signs in at a
**running** installation and reads. It shows two things:

- how a program gets a token and calls taflux on behalf of a person,
- which sections went out, so that the [encrypted log](../guides/record-what-agents-receive.md) can be compared
  with them.

It is not part of `pnpm test`, because it needs the installation described here.

## What it needs

- the demo «Mini-Firma» with Rauthy, set up as in the
  [guide](../../getting-started-demo/03-mini-firma-rauthy.md) (in German), with its file `.env.mini` and with the knowledge
  base «Ingenieurbüro» and its people,
- for the comparison, a [public key](../guides/record-what-agents-receive.md#1-make-the-key-pair) in `.env.mini`.

The commands use the abbreviation `tc` from that guide.

## Step 1: let the agent read

```bash
pnpm --filter @taflux/mcp-server test:live
```

| The test | Expected |
| --- | --- |
| calls taflux without a token | `401`, and the answer names where to sign in |
| signs in at Rauthy as Reto Brunner | a token that is valid for `http://localhost:8849/mcp` |
| searches, reads a section and reads a note | each time the IDs of the sections, and «one line» |
| lists the notes of a folder | «no line»: a list of notes contains no section |

It changes nothing in the knowledge base and prints no token and no password.

**A real app signs in differently.** The test sends the password of the demo person itself, through the client
`taflux-versuch`. A real app opens the page of the identity provider instead, and never sees the password
([Connect an identity provider](../guides/connect-an-identity-provider.md#3-the-agents)).

## Step 2: back up

```bash
tc exec backup /usr/local/bin/taflux-delivery-log-backup.sh
```

Expected: `delivery log: <day> backed up`.

## Step 3: open and compare

[Get the file of the day from the backup](../guides/restore-a-backup.md#the-encrypted-log) and open it with the
private key. Expected: one line for each step with «one line», with the same IDs under `text` as in step 1. The query is
nowhere in it.

## Result of 27 December 2026

On a Mac with Docker Compose, Rauthy 0.38.5 and a knowledge base of the demo:

- Three answers with sections gave three lines, with exactly the sections the agent had received.
- In the search, 13 more sections were listed under `title`: only their titles had gone out.
- Before opening, neither an ID nor the person nor the query could be found in the file.
- The file from the backup was the same, byte for byte.

The test itself was written down after this run; the run used a first version with the same steps. A backup on S3 has not
been tried.

## Other settings

| Variable | Default |
| --- | --- |
| `TAFLUX_LIVE_ENDPOINT` | `http://localhost:8849/mcp` |
| `TAFLUX_LIVE_RAUTHY_URL` | `http://localhost:8080/auth/v1` |
| `TAFLUX_LIVE_ENV_FILE` | `.env.mini` in the project folder |

## Decisions

- [ADR 0012](../../adr/0012-agenten-tokens-des-idp-direkt-pruefen.md): which tokens an endpoint accepts
- [ADR 0113](../../adr/0113-encrypted-log-of-the-sections-an-agent-received.md): the encrypted log

## See also

- [Record what agents receive](../guides/record-what-agents-receive.md)
- [Quality](quality.md)
- [Run the tests](../guides/run-tests.md)
- [Connect an identity provider](../guides/connect-an-identity-provider.md)
