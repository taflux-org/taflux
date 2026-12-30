---
type: Guide
title: "Change the code"
description: "How to add a tool, a write rule or a setting, and which tests and documents belong to it."
tags: [guide, development]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/tool-registry.ts
  - packages/mcp-server/src/delivered-sections.ts
  - packages/mcp-server/src/roles.ts
  - packages/mcp-server/src/tools.ts
  - packages/mcp-server/src/tools/result.ts
  - packages/mcp-server/src/tools/sections.ts
  - packages/mcp-server/src/operations/write-path.ts
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/review-cycle.ts
  - packages/mcp-server/scripts/test-leak.mjs
  - packages/mcp-server/test/m4b-profiles.test.ts
  - packages/mcp-server/test/roles.test.ts
  - packages/mcp-server/test/delivery-log.test.ts
  - packages/mcp-server/test/reader-groups-tools.test.ts
  - packages/knowledge-store/src/gate.ts
  - packages/knowledge-store/src/reasons.ts
---

# Change the code

**Goal:** Add a tool, a write rule or a setting without forgetting a check, a test or a document.

**Requirement:** taflux is [set up for development](development-setup.md), and you know the
[four packages](../building-blocks/packages.md).

## Before you start

- **Is it decided?** A change that others have to know about later needs an
  [ADR - architecture decision record](../../adr/README.md).
- **Where does it belong?** A rule belongs in `knowledge-store`, the work of a tool in `mcp-server`, a statement to the
  search databases in `retrieval`, and what people see in `editor`. The editor never protects anything by itself.
- **In doubt, refuse.** If a value is missing or cannot be read, taflux chooses the stricter way. Say in a comment what
  is refused.
- **Ask first** before changing a [place that protects something](../../arbeitsweise.md#tfx-4f13e81) (in German), for
  example the commit gate for confirmations, or the rules for trust spaces.

## Add a tool

**Example:** a tool `count_notes` that says how many notes a bundle contains.

1. **Write the operation** in `packages/mcp-server/src/operations/`: the function that does the work. Export it in
   `operations.ts`.
2. **Register the tool** in the fitting file in `src/tools/`, with `reg("count_notes", …)`. The title, the description and the
   description of every input are written for the model. Return `ok(text, data)`, and `fail(err)` for an error. A new
   file must also be called in `registerTools` in `tools.ts`.
3. **Add it to the table** `TOOL_CAPABILITIES` in `tool-registry.ts`. A tool that is missing there is not offered.

   ```ts
   cap(
     "count_notes",
     { args: [{ name: "bundle", kind: "bundle" }], output: "structure" },
     { reads: true, worktree: true, human_only: true },
   ),
   ```

4. **Name the role** in `ROLE_RULES` in `roles.ts`, for example `count_notes: { need: "none" }`. A tool without a rule is
   refused.
5. **Raise the number of tools** in `test/m4b-profiles.test.ts`.

Nothing else is needed for the checks. The [write lock, the reader groups and the
role](../building-blocks/mcp-server.md#checks-before-every-tool) are checked for every tool, before it runs.

### What the table says

| Entry | Question |
| --- | --- |
| `args` | Which inputs name a file, a bundle or a section? taflux checks the [reader groups](../glossary/reader-groups.md) of these. |
| `output` | What can the answer contain? With `filtered`, **the tool itself must leave out** what the person may not read. |
| `reads` | Can it return stored text or IDs? |
| `writes` | Does it end with a commit? Only then does it wait for the write lock. |
| `worktree` | Does it read files instead of the search index? It is then not offered in a filtering [trust space](../glossary/trust-space.md). |
| `network` | Does it send something outside? It is then not offered where secret sections are. |
| `human_only` | Is it only for people? |
| `delivers` | Which sections does the answer contain? Needed for every tool an agent may call, for the [encrypted log](record-what-agents-receive.md). If there are none, write `noSections`; otherwise name a function from `delivered-sections.ts`. Without the entry, the code does not compile. |
| `in_filtering` | May a filtering trust space offer it? The default is no. |

An input that the server must decide itself, such as who is asking or whether a person confirmed something, never belongs in the
inputs of the tool.

### Tests for a tool

| Case | Test |
| --- | --- |
| always | the result, and a person or agent who must not do it |
| `output: "filtered"` | a person who may not read a bundle sees nothing of it; see `reader-groups-tools.test.ts` |
| an agent may call it | a call in `delivery-log.test.ts`, which compares the answer with what is recorded |
| it could show closed knowledge | also add the file to the list in `scripts/test-leak.mjs`, so that `pnpm test:leak` runs it |

These tests fail by themselves if you forget something: a missing role (`roles.test.ts`), an input in the table that the tool
does not have (`reader-groups-tools.test.ts`), a tool for agents that `delivery-log.test.ts` does not call, and a wrong number
of tools (`m4b-profiles.test.ts`).

## Add a write rule

**Example:** the title of a section must not end with a full stop.

1. **Decide where it applies.**

   | The rule applies to | Place |
   | --- | --- |
   | every version of a note, whoever writes it | a function of its own in `knowledge-store`, called by `runCommitGate` in `gate.ts` |
   | a change from one state to another | `transitions.ts` or `guards.ts` in `knowledge-store` |
   | one tool only, or several files | a function of its own in the operation, called before anything is written |

2. **Write it as a step of its own** that throws a `WriteRuleError` with a `reason`. Only then can a test reach it alone.
3. **Add the message** in `reasons.ts` and in all four languages:
   [Add a message of the server](translate-the-editor.md#add-a-message-of-the-server).
4. **Test both sides:** what is refused, and what must still be allowed.

> [!CAUTION]
> A new rule in the commit gate also applies to notes that already exist. If one of them breaks the rule, nobody can save
> it any more. Check existing notes first, and say in the ADR what happens to them.

An operation never writes a note by itself. It calls `finalizeWrite` in `write-path.ts`. This function composes the header,
runs the commit gate, writes all files and makes one commit. If the commit fails, it restores the files.

## Add a setting

1. **Decide where it belongs.**

   | The setting is about | Place |
   | --- | --- |
   | how a service runs | an environment variable `TAFLUX_…` |
   | the knowledge and who may do what | a [file in the knowledge base](../interfaces/settings-files.md); every change is then a commit |

2. **Read it at one place** and check it at the start. A wrong value stops the start with a message that names the variable and
   the value. `reviewCycleSettings` in `review-cycle.ts` is a good example.
3. **Pass it on.** Docker Compose gives a service only the values that `compose.yaml` names. Add it there with its default.
4. **Name it** in `.env.example`, with its default and what is allowed, and **explain it** in
   [Settings of the services](../deployment/settings.md). A test fails if one of the two is missing.
5. **Test** the default, a valid value and a wrong one.

A setting must never allow more than before if it is missing or misspelt.

## What belongs to a change

| Changed | Also change |
| --- | --- |
| a tool for agents | [MCP tools](../interfaces/mcp-tools.md) and `packages/mcp-server/SKILL.md` |
| the number of tools | the numbers in [MCP tools](../interfaces/mcp-tools.md) |
| a text people see | [all four languages](translate-the-editor.md) |
| the header of a note | [Note format](../interfaces/note-format.md) |
| a table of the search databases | [Database tables](../interfaces/database.md) |
| what a person does in the editor | the page under «User experience» in the [index](../index.md) |
| a page of this documentation | `log.md` |

`x-doc-code` in the header of a page names the files it is based on. To find the pages that a changed file affects:

```bash
grep -rl "packages/mcp-server/src/roles.ts" docs/technical --include='*.md'
```

## Check

Start with the test that belongs to the change:

```bash
pnpm build && pnpm --filter @taflux/mcp-server exec vitest run test/roles.test.ts
```

At the end, run [all five checks](run-tests.md#all-five-checks). If the documentation changed, also run:

```bash
python3 docs/technical/tools/check.py
```

A test that fails often protects a decision. Find out which one before you change the test.

## Decisions

- [ADR 0010](../../adr/0010-leserkreis-an-der-werkzeuggrenze.md): every tool says how it meets the reader groups
- [ADR 0014](../../adr/0014-rollen-je-bundle.md): every tool names its role
- [ADR 0021](../../adr/0021-eine-entscheidungsstelle-authorize.md): one function decides about permissions
- [ADR 0068](../../adr/0068-okf-header-einzige-wahrheit.md): the commit gate

## See also

- [Set up taflux for development](development-setup.md)
- [Run the tests](run-tests.md)
- [Update the dependencies](update-the-dependencies.md)
- [Translate the editor](translate-the-editor.md)
- [The four packages](../building-blocks/packages.md)
- [mcp-server](../building-blocks/mcp-server.md)
- [knowledge-store](../building-blocks/knowledge-store.md)
- [Settings of the services (.env)](../deployment/settings.md)
