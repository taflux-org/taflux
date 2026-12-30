---
type: Quality
title: "Quality"
description: "How the quality goals are checked, what has been measured, and what has not."
tags: [quality, tests, performance]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - package.json
  - scripts/pruefungen.sh
  - Dockerfile
  - packages/mcp-server/scripts/test-leak.mjs
  - packages/mcp-server/test/load/editor-start.load.ts
  - .github/workflows/ci.yml
---

# Quality

The [goals](../introduction/goals.md) say what matters for taflux. This page says how each goal is
checked and what is known about it today.

## Five checks

Every change must pass all five. `scripts/pruefungen.sh` runs them one after the other:

| Check | Command | Finds |
| --- | --- | --- |
| Types | `pnpm typecheck` | code that does not fit together; missing translations |
| Rules for code | `pnpm lint` | known mistakes and wrong formatting |
| Tests | `pnpm test` | wrong behaviour of all packages |
| Leak tests | `pnpm test:leak` | ways to get at closed knowledge |
| Browser tests | `test:e2e` in the editor | steps that no longer work in a real browser |

The tests use a real PostgreSQL, but no real model: vectors are calculated in a simple way, so
that every run gives the same result. [Run the tests](../guides/run-tests.md) contains the commands.

**The leak tests are special.** They do not check that something works, but try to get at
sections that must stay closed: through the search, through proposals, through edges into closed
bundles or through the language model. If one of them succeeds, no Docker image is built.

### When they run

| When | What | Finds in addition |
| --- | --- | --- |
| after every change of the code, by hand | all five | – |
| at every push, on GitHub | all except the browser tests | what works only on one computer |
| every night, on GitHub | the same | an update of a dependency that changes the behaviour without a commit |
| at every build of the Docker image | the same | – |

## Goals and how they are checked

| Goal | Checked by | Known gap |
| --- | --- | --- |
| Responsibility | tests of the rules before every commit | – |
| Confidentiality | leak tests | which model an app uses cannot be checked |
| Up-to-date knowledge | tests of the review cycle | whether people really review |
| Recoverability | tests that build the databases again from Git | a restore from a backup was practiced once, not from S3 |
| Independence | tests that read the notes like another OKF program | – |
| Speed | measurements, see below | many people at the same time |

## Measured speed

The target for the editor: every step takes less than 100 ms with 2,000 notes. With more than
1,000 sections waiting for a review, the review list may take up to 1 second.

With large knowledge bases on a developer's Mac, these times were measured:

| Notes | Bundles | Step | Time |
| --- | --- | --- | --- |
| 100,000 | 100 | search by someone who may read everything | about 0.3 s |
| 100,000 | 100 | create a section | about 0.5 s |
| 1,000,000 | 1,000 | search by someone who may read everything | about 9 s, before the change described below |
| 1,000,000 | 1,000 | build the databases completely again | 37 minutes |

### What has changed since the large measurement

The slow search affected only people who may read very many bundles. The reason was not the number
of notes: the table was divided by bundle, and a search had to look into the part of every readable
bundle, up to 1,000 of them.

Today, the table is divided by [reader groups](../glossary/reader-groups.md). All bundles with the
same reader groups share one part, so a search is expected to look into 5 to 20 parts instead of
1,000. This removes the cause.

**The large measurement was deliberately not repeated**, because it takes many hours and about
46 GB of disk space. [Measure with 1,000,000 notes](large-measurement.md) describes how it was done. The time of about 9 seconds therefore no longer describes the current state,
but there is no new number yet. It should be measured again before someone runs taflux with a very
large knowledge base, or if many people have more than 20 to 50 combinations of reader groups.

The measurements used simple vectors, not a real embedding model. With a real model, the first
build takes much longer, because every section needs a vector.

## Not measured or tested

- many people working at the same time, and many connections to PostgreSQL at once,
- models at a provider,
- a backup of the encrypted log on S3,
- access through HTTPS,
- the setup with two servers.

## Decisions

- [ADR 0029](../../adr/0029-leistungsziel-jeder-schritt-unter-100-ms.md): the target of 100 ms
- [ADR 0035](../../adr/0035-leistung-bei-grossem-bestand.md): limits for a large knowledge base
- [ADR 0070](../../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md): the measurement with 1,000,000 notes
- [ADR 0071](../../adr/0071-search-table-partitioned-by-reader-groups.md): the search table by reader groups

## See also

- [Goals](../introduction/goals.md)
- [Risks and open points](risks.md)
- [Run the tests](../guides/run-tests.md)
- [Measure with 1,000,000 notes](large-measurement.md)
- [Try out sign-in and the encrypted log](try-out-an-agent.md)
