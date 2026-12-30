---
type: Building Block
title: "knowledge-store"
description: "The package with the rules: how a note is stored, what is checked before each commit, and who may do what."
tags: [building-block, rules, file-format, permissions]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T18:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/index.ts
  - packages/knowledge-store/src/types.ts
  - packages/knowledge-store/src/header.ts
  - packages/knowledge-store/src/header-keys.ts
  - packages/knowledge-store/src/derive.ts
  - packages/knowledge-store/src/gate.ts
  - packages/knowledge-store/src/policy.ts
  - packages/knowledge-store/src/transitions.ts
  - packages/knowledge-store/src/lifecycle.ts
  - packages/knowledge-store/src/bundles.ts
  - packages/knowledge-store/src/vocabulary.ts
  - packages/knowledge-store/src/ports.ts
---

# knowledge-store

`packages/knowledge-store` contains the rules of taflux. It answers three
questions:

- How is a note stored in a file?
- Is this change allowed?
- May this person do this?

The package is a library. It does not run by itself, and it opens no files. The
program that uses it reads and writes the files and passes the content on. The
endpoints, the index service and the suggester all use the same rules.

## How a note is stored

A note is one Markdown file. It has a header and a text. The header follows the
Open Knowledge Format (OKF). Each heading starts a section, and each section has an
ID that never changes.

```markdown
---
type: guideline
title: Expenses
x-taflux-state:
  profile: taflux-okf/2
  sections:
    - { id: sec-b1e8d4, validity: current, tier: binding, classification: internal, curation: human_only }
---

# Limits {#sec-b1e8d4}

Meals are reimbursed up to 30 francs.
```

Everything taflux records about a section is in one line under `x-taflux-state`.
There is no second file.

| Property | Name in the file | Question it answers |
| --- | --- | --- |
| Validity | `validity` | Does the section still apply? `current`, `superseded` or `retired` |
| Bindingness | `tier` | How strictly does it apply? `binding`, `recommended` or `informational` |
| Classification | `classification` | How confidential is it? `public`, `internal`, `confidential` or `secret` |
| Maintenance | `curation` | May an agent change it? `human_only`, `human_on_doubt` or `ai_curated` |
| Confirmations | `verified` | Who confirmed which text, and when? |

**Trust is not stored.** taflux works out whether a section is confirmed: it
compares the text with the hash (a short checksum) in the last confirmations. If
the text has changed, the section is no longer confirmed.

## What is checked before a commit

The commit gate (`runCommitGate`) checks the complete new version of a note. If one
check fails, nothing is written. The checks run in this order:

1. The file is valid OKF and has a type.
2. There are no files of the old format with a separate file for the state.
3. All types, tags and kinds of edges are in the vocabulary.
4. Every section has exactly one line in the header, with a unique ID and valid
   values. Every footnote belongs to a source.
5. The header is written in exactly one form: the same content always gives the
   same text. Changes in Git therefore show only what really changed.
6. Values that taflux works out are correct.
7. The author is allowed to make this entry. For example, only the confirmation by
   a person may add a person to `verified`.
8. The file belongs to exactly one bundle.

## Who may do what

One function, `authorize()`, decides about permissions. The endpoint calls it when
it offers tools, before every tool call and at each confirmation. The function
receives all the facts it needs, for example the groups of the person and the
roles of the bundle. It answers with «allowed» or with the reason for the refusal.

## Other content

| Topic | File |
| --- | --- |
| Which changes of state a person or an agent may make | `transitions.ts` |
| Confirm, release from quarantine, reopen | `lifecycle.ts` |
| Bundles, [reader groups](../glossary/reader-groups.md) and roles | `bundles.ts` |
| [Trust spaces](../glossary/trust-space.md) | `trust-spaces.ts` |
| Vocabulary | `vocabulary.ts` |
| Edges between sections | `relations.ts` |
| Import and export | `import.ts`, `okf-export.ts` |

## Decisions

- [ADR 0021](../../adr/0021-eine-entscheidungsstelle-authorize.md): one function decides about permissions
- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): the header of the note is the only place for its state
- [ADR 0082](../../adr/0082-confirmation-list-keeps-only-entries-a-fixed-rule-selects.md): which confirmations stay in the header
- [ADR 0096](../../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md): notes follow OKF v0.3
- [ADR 0097](../../adr/0097-taflux-keys-x-taflux-state-and-x-taflux-source.md): the name `x-taflux-state`

## See also

- [The write path](../runtime/write-path.md)
- [Trust space](../glossary/trust-space.md)
- [Note format](../interfaces/note-format.md): how a note looks as a file
- [Export](../interfaces/export.md)
- [Change the code](../guides/change-the-code.md)
