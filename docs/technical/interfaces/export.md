---
type: Interface
title: "Export"
description: "How to copy a bundle as plain OKF files, and what the copy contains."
tags: [interface, okf, export, command-line]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T00:30:00Z" }
x-doc-code:
  - packages/mcp-server/src/bin/export-okf.ts
  - packages/mcp-server/src/bin/taflux.ts
  - packages/knowledge-store/src/okf-export.ts
---

# Export

An export is a copy of one bundle for use **inside the company**, for example to move to
another system or for a script. It contains sections of every level, also `secret`. It is not
meant for customers or partners.

## Command

```bash
taflux export --root ./bundle --bundle brandschutz --space local --out /tmp/brandschutz
```

| Option | Meaning |
| --- | --- |
| `--bundle` | path of the bundle |
| `--space` | name of the [trust space](../glossary/trust-space.md) that admits everything; required, so that nobody expects a filtered copy |
| `--out` | target folder, outside the repository; it must be new or empty, because the command deletes nothing |
| `--root` | folder of the knowledge base; default: the current folder |
| `--links remove` | removes links to sections that are not in the copy, but keeps their text |
| `--plain` | leaves out everything that only taflux needs |

Whoever runs this command needs access to the files of the main repository. This person can
read everything there anyway. The command therefore checks no roles.

## What the copy contains

- all sections, except those that are `retired` or in quarantine, and notes that still lie in
  an inbox,
- the header in the [note format](note-format.md),
- the number of left-out sections, so that a reader knows something is missing.

The names of the people who last changed a section are not in the copy.

At the end, the command says how many sections are `secret` and which links lead to sections
outside the copy. Every export is recorded in the audit log.

## Not possible yet

There is no export for partners or customers that leaves out sections above a certain level.

## Decisions

- [ADR 0096](../../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md): OKF v0.3
- [ADR 0098](../../adr/0098-links-follow-okf-v0-3-taflux-uri-unique-section-ids-export-for-in-house-use.md): the export is a copy for in-house use

## See also

- [Note format](note-format.md)
- [knowledge-store](../building-blocks/knowledge-store.md)
