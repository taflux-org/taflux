---
type: Guide
title: "Suggest edges with a language model"
description: "How to give the suggester a language model, on your own computer or at a provider."
tags: [guide, edges, language-model, deployment]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - compose.yaml
  - compose.llm-external.yaml
  - docker/rpxy/llm.toml
  - docker/rpxy/llm-external.example.toml
  - packages/mcp-server/src/bin/suggester.ts
  - packages/mcp-server/src/suggester/run.ts
  - scripts/kantenvorschlaege-policy-migrieren.mjs
---

# Suggest edges with a language model

**Goal:** The [suggester](../building-blocks/suggester.md) can use a language model and suggests edges.
Without this guide, taflux works as usual, only without suggestions.

The guide needs a running installation with
[Docker Compose](run-with-docker-compose.md). Choose **one** of the two ways for the model.

## Way 1: a model on your Mac

The texts do not leave your computer. The server uses the key from
[Run the models on a Mac](run-the-models-on-a-mac.md#the-key). At the first start, it downloads the model,
which has several GB:

```bash
brew upgrade llama.cpp
llama-server -hf lmstudio-community/gemma-4-26B-A4B-it-QAT-GGUF:Q4_0 \
  --jinja -c 16384 -ngl 99 \
  --host 127.0.0.1 --port 8083 \
  --api-key-file ~/models/qwen3/api-keys.txt \
  --cors-origins http://llm-bridge:8080 --no-cors-credentials
```

Check it in another terminal:

```bash
KEY=$(cat ~/models/qwen3/api-keys.txt)
curl -s http://127.0.0.1:8083/v1/chat/completions -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Just say: ok"}]}' | head -c 300; echo
```

Expected: an answer with `choices`.

For another server, such as Ollama, `TAFLUX_LLM_MODEL` in `.env` must name the model.

## Way 2: a model at a provider

> [!CAUTION]
> The provider automatically receives every changed section and similar ones, **of every classification,
> also `secret`, and also unconfirmed ones**. Only choose a provider the company would trust with the
> whole knowledge base. Sections in quarantine and excluded bundles are not sent.

This way has not been tried with a real provider yet. The provider must support the format of OpenAI, with
a fixed form of the answer (`response_format` with `json_schema`).

1. **Give the consent in the knowledge base.** Add `llm: external` in `schema/trust-spaces.md` to the
   [trust space](../glossary/trust-space.md) that admits `secret`, and commit the file:

   ```yaml
   trust_spaces:
     - name: local
       max_classification: secret
       llm: external
   ```

2. **Enter the address.** Copy the template and replace `llm.example.com`. If the provider uses another
   path, also set `replace_path`:

   ```bash
   cp docker/rpxy/llm-external.example.toml docker/rpxy/llm-external.toml
   ```

3. **Add three values** to `.env`:

   ```bash
   TAFLUX_LLM_EGRESS_TOML=./docker/rpxy/llm-external.toml
   TAFLUX_LLM_EXTERNAL_MODEL=<name of the model at the provider>
   TAFLUX_LLM_EXTERNAL_API_KEY=<key of the provider>
   ```

4. **Start** with the additional file, together with the files you use otherwise:

   ```bash
   docker compose -f compose.yaml -f compose.llm-external.yaml up -d
   docker compose -f compose.yaml -f compose.llm-external.yaml logs taflux-suggester
   ```

   Expected in the log: `the language model runs at a provider: section texts leave the own network`. If
   the consent is missing, the suggester does not start and names the reason.

**To withdraw the consent,** remove `llm: external` and commit. From the next round on, nothing is sent
any more.

## Switch the suggestions on

In the editor, an administrator opens «Settings» → «Edge suggestions» and decides which bundles take part.
Before that, the suggester calls no model.

## If something does not work

| Problem | Cause and solution |
| --- | --- |
| No suggestions appear | At its first start, the suggester does not go through existing notes. Change a section and wait more than 5 minutes. |
| `gave up after 5 attempts` in the log | The model did not answer or answered wrongly. The section is tried again after its text has changed. |
| No edges between two bundles with `scope: local` | Only a kind of edge with `role: related` is allowed there. Add this role to one in `schema/vocabulary.md`. |
| The settings are refused after an update | The file still has the old format, see below. |

**Convert old settings.** An old `schema/edge-suggestions.md` contains the keys `relations` and `bundles`.
The first command after the build only shows the result, the second one writes it as a commit:

```bash
pnpm build
node scripts/kantenvorschlaege-policy-migrieren.mjs <folder of the knowledge base>
node scripts/kantenvorschlaege-policy-migrieren.mjs <folder of the knowledge base> --schreiben
```

## Decisions

- [ADR 0085](../../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md): a program of its own
- [ADR 0086](../../adr/0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md): edges between two local bundles
- [ADR 0087](../../adr/0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md): the current format of the settings
- [ADR 0111](../../adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md): a model at a provider

## See also

- [Suggester](../building-blocks/suggester.md)
- [Models](../crosscutting/models.md)
- [Run the models on a Mac](run-the-models-on-a-mac.md)
