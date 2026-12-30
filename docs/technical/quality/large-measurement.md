---
type: Quality
title: "Measure with 1,000,000 notes"
description: "How the large measurement was done, so that it can be repeated."
tags: [quality, performance, measurement]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/indexer/test-harness.ts
  - packages/retrieval/src/testing.ts
---

# Measure with 1,000,000 notes

taflux was measured once with 1,000 bundles of 1,000 notes each. [Quality](quality.md#measured-speed)
contains the results that matter, and
[ADR 0070](../../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md) all of them.

The programs for it were temporary tests and are **not in the repository**. This page says what they did, so
that someone can build them again. The large measurement was deliberately not repeated after the search
table had been changed; [Quality](quality.md#what-has-changed-since-the-large-measurement) says when it
should be.

## What it needs

- about 46 GB of free disk space: 38 GB for the databases, 8 GB for the repository,
- more than one hour to build the notes and read them for the first time,
- on a Mac, `caffeinate -ims`, so that it does not go to sleep,
- limits that are set **before** measuring. Otherwise, every result looks acceptable.

## Step 1: build the notes

- **Notes:** each one has the type `guideline` and four sections with a short text that contains the number
  of the note. Every section is classified and confirmed, with the correct hash of its text.
- **Writing:** the files are written directly, not through taflux. Then the derived files of all bundles are
  created (`regenerateBundleIndexes`, `regenerateReferrerRegisters`), and everything becomes one commit.
- **Git settings:** `gc.auto=0`, `maintenance.auto=false`, `feature.manyFiles=true`.
- **Progress** goes into a file, because vitest shows nothing while the test is busy.

## Step 2: first run of the index service

Each [trust space](../glossary/trust-space.md) gets an empty database. The index service reads everything, with the built program from
`dist/` and simple vectors of 256 numbers instead of a real model. Measured are:

- the duration,
- the highest use of memory,
- the size of each database and of its largest tables.

Keep the repository and the databases, so that the next steps do not have to build them again.

## Step 3: Git

In the repository, measure `git status`, `git gc`, `git status` again, `git clone`, and the size of `.git`.

## Step 4: write and search

Compare two knowledge bases with the same number of bundles. In the small one, one bundle has 1,000 notes
and every other one has 10. In the large one, every bundle has 1,000.

In each of four rounds, in two bundles:

1. change a section, create a section, set an edge into another bundle, create a note, file it,
2. search in all bundles for a word that is everywhere and for two rare ones, and search by meaning in one
   bundle.

For each write, two times count: until the answer comes, and until the index service has read the commit.
The median of the rounds is the result. **The difference between large and small** shows what becomes slower
with the number of all notes.

## Decisions

- [ADR 0069](../../adr/0069-treffer-einer-suche-mit-einer-abfrage-lesen.md): the change to the search that followed
- [ADR 0070](../../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md): the results
- [ADR 0071](../../adr/0071-search-table-partitioned-by-reader-groups.md): the search table by reader groups

## See also

- [Quality](quality.md)
- [Run the tests](../guides/run-tests.md)
