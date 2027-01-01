---
type: Quality
title: "Local models, measured"
description: "How well four small models on one Mac answer questions from a taflux knowledge base, how long they need, and what each one does badly."
tags: [quality, agents, language-model, measurement]
status: draft
generated: { by: "claude/opus-5.6", at: "2027-01-01T01:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/operations/search-texts.ts
  - packages/mcp-server/src/agent-limits.ts
  - packages/mcp-server/src/agent-instructions.ts
---

# Local models, measured

taflux does not choose the model of an agent app. But whoever wants to keep everything in-house needs a small
model that gets along with it. We tried four on one Mac, on 31 December 2026 and 1 January 2027.

**The best one was `qwen3.5:35b-a3b-coding-nvfp4`**: it was the fastest, named every fact we expected and always
gave an answer. Its weak point is its German.

## Results

Every question was asked three times, the questions to Muse Glimmer once.

| Model in Ollama | Seconds per question | Expected facts named | Answers that never came | Answers without a search |
| --- | --- | --- | --- | --- |
| `qwen3.5:35b-a3b-coding-nvfp4` | **19** | **90 of 90** | 0 of 27 | 0 of 27 |
| `gemma4:26b-a4b-it-qat` | 27 | 84 of 90 | 1 of 27 | 0 of 27 |
| `gemma4:26b-mlx` | 34 | 84 of 90 | 1 of 27 | 3 of 27 |
| `muse-glimmer:30b-mlx`, thinking level `low` | 66 | 29 of 30 | 0 of 9 | 0 of 9 |

Every model received all the sections it needed, in every run. That is the work of the search, which
[brings the connected sections along](../runtime/search.md#which-whole-texts-come-along). The differences come
from the models.

## What each model does badly

**Qwen3.5 35B**

- **Its German has small mistakes**, in the verb («Eine Sprinkleranlage löschen einen Brand», «fasste ich die Regeln
  zusammen») and in the case («jedem Person», «neuer Mitarbeitende»). The meaning stayed clear each time.
- **It often copies** whole sentences instead of summarizing them. Long answers read like a list of the sections.
- **It sometimes adds advice nobody asked for.** About the costs of roaming, it said correctly that the knowledge base
  contains nothing, and then sent the person to her mobile phone provider.

On the other hand, its sources were right: among 169 named sections, none was invented and none was given the wrong file.

**Gemma 4 26B**

- **Sometimes no answer comes.** It writes until the limit is reached. Once these were only spaces.
  An app needs a limit for the length of an answer, and should ask again if the answer is empty.
- **Two sections were named with the wrong file.**
- The version `mlx` said three times that the knowledge base contains nothing, **without having searched**. This
  happened to be true.

**Muse Glimmer 30B**

- It is too slow for a conversation, and its answers were not more complete.

## How we measured

- **Knowledge base:** the demo with one person, 526 sections, half of them shorter than 280 characters.
- **Questions:** nine in German: single facts, a rule with an exception, summaries, and two about something the knowledge
  base does not contain.
- **Expected:** for each question, the sections that are needed and words that must be in the answer.
- **Program:** a small script passed the questions to Ollama and the tool calls to `taflux-local`, with the
  instructions of the endpoint and only the tools that read. It is not in the repository.
- **Quality of the language:** judged by reading answers of Qwen, not measured.

## What this does not show

- **Other knowledge bases.** The sections were short. With long ones, fewer texts fit into an answer.
- **Small differences.** Nine questions and three runs show only large ones.
- **That the facts are right.** The script looks for words. An answer that says «nothing found» without a search counts as
  correct.
- **Other computers.** The seconds count only for this Mac.

## Decisions

- [ADR 0134](../../adr/0134-a-search-follows-the-edges-of-its-first-hits-itself.md): why the search follows the edges itself

## See also

- [One search, step by step](../runtime/search.md)
- [Settings: what an agent gets at once](../deployment/settings.md#what-an-agent-gets-at-once)
- [Models](../crosscutting/models.md)
