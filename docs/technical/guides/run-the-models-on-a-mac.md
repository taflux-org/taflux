---
type: Guide
title: "Run the models on a Mac"
description: "How to download, start and check the models, so that only taflux can use them."
tags: [guide, models, deployment]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - docker/rpxy/models.toml
  - docker/rpxy/llm.toml
  - compose.yaml
  - scripts/models.sh
---

# Run the models on a Mac

**Goal:** The models run on the Mac, start by themselves after a restart, and only taflux can use them. The first
two are for the search. The third one is optional and suggests edges.

They do not run in Docker, because a container on a Mac cannot use the graphics processor. Each model has
a server of its own, `llama-server` from llama.cpp:

| Port | Model | Task |
| --- | --- | --- |
| 8081 | Qwen3-Embedding-4B | turns every section and every query into a vector |
| 8082 | Qwen3-Reranker-4B | sorts the best hits again, only for agents |
| 8083 | gemma-4-26B | optional: suggests edges after a text was written, for example a contradiction |

The first two need about 10 GB of memory together (estimated). The third one is larger and needs much more on top.
[Models](../crosscutting/models.md) explains what they do and what happens if one is missing.

**Not enough memory?** A model can also run at a provider in the cloud that your company trusts, for example
Infomaniak or Cohere. The provider then reads your texts, so read
[In-house or at a provider](../crosscutting/models.md#in-house-or-at-a-provider) first. It also says
[how to set it up](../crosscutting/models.md#set-up-a-provider).

## 1. Prepare once

### The program and the embedding model

The download is about 4.3 GB:

```bash
brew install llama.cpp
mkdir -p ~/models/qwen3 && cd ~/models/qwen3
curl -L --fail -C - -o Qwen3-Embedding-4B-Q8_0.gguf \
  https://huggingface.co/Qwen/Qwen3-Embedding-4B-GGUF/resolve/main/Qwen3-Embedding-4B-Q8_0.gguf
```

If the download stops, the same command continues it.

### The reranker

Qwen offers no ready file for the reranker. Some files of other people give almost the same value to every
text, so convert it yourself. The download is about 8 GB, the result about 4.3 GB:

```bash
cd ~/models/qwen3
python3 -m venv .venv && source .venv/bin/activate
pip install -U "huggingface_hub[cli]" gguf torch safetensors sentencepiece transformers numpy
hf download Qwen/Qwen3-Reranker-4B --local-dir Qwen3-Reranker-4B-src
git clone --depth 1 https://github.com/ggml-org/llama.cpp llama.cpp-src
python llama.cpp-src/convert_hf_to_gguf.py --outtype q8_0 \
  --outfile Qwen3-Reranker-4B-Q8_0.gguf Qwen3-Reranker-4B-src
deactivate
```

**With little memory,** use `Qwen3-Reranker-0.6B` in the same way. It is less accurate. Or switch the
reranker off with `TAFLUX_RERANKER=none` in `.env`.

### The key

Without a key, every program and every container on the Mac could use the models. Create one that only
you can read:

```bash
( umask 077; openssl rand -hex 32 > ~/models/qwen3/api-keys.txt )
```

The content of this file must also be in `.env`, at `TAFLUX_MODEL_API_KEY`.

## 2. Start

### Automatically

This starts all three models now, and again every time you sign in to the Mac:

```bash
brew upgrade llama.cpp
bash scripts/models.sh install
```

- End servers that you have started by hand first. Otherwise, the script stops with a message.
- The first start downloads the third model. This can take a long time.
- If a model crashes, macOS starts it again.
- If a model is not needed, for example because it runs at a provider, name the others:
  `bash scripts/models.sh install embedding reranker`.
- For the smaller reranker, put `TAFLUX_RERANKER_FILE=Qwen3-Reranker-0.6B-Q8_0.gguf` in front of the command.
- macOS may report that a new program runs in the background. That is this one.

| Command | What it does |
| --- | --- |
| `bash scripts/models.sh status` | shows which models are ready |
| `bash scripts/models.sh install` | again after a change; it replaces the old setting |
| `bash scripts/models.sh stop` | stops the models and frees their memory; they start again when you sign in the next time |
| `bash scripts/models.sh start` | starts them again after `stop` |
| `bash scripts/models.sh uninstall` | stops the models and ends the automatic start; the files and the key stay |

Each command also takes single models. `stop suggestions` frees the most memory, and the search continues to
work. Without the embedding model, a search by an agent fails
([what happens without a model](../crosscutting/models.md#if-a-model-does-not-answer)). Ending `llama-server` in
the Activity Monitor does not help, because macOS starts it again.

If a model does not start, the reason is in `~/Library/Logs/taflux/`. Only warnings and errors are written there.

### By hand

To try something out, start each one in a terminal of its own:

```bash
llama-server -m ~/models/qwen3/Qwen3-Embedding-4B-Q8_0.gguf \
  --embedding --pooling last -c 8192 -ub 8192 -ngl 99 \
  --host 127.0.0.1 --port 8081 \
  --api-key-file ~/models/qwen3/api-keys.txt \
  --cors-origins http://models:8080 --no-cors-credentials
```

```bash
llama-server -m ~/models/qwen3/Qwen3-Reranker-4B-Q8_0.gguf \
  --reranking --pooling rank -c 8192 -ub 8192 -ngl 99 \
  --host 127.0.0.1 --port 8082 \
  --api-key-file ~/models/qwen3/api-keys.txt \
  --cors-origins http://models:8080 --no-cors-credentials
```

- **`--host 127.0.0.1`** keeps other computers out. Never use `0.0.0.0` here.
- **`--cors-origins`** keeps web pages in the browser out. `http://models:8080` is the name under which
  taflux calls. If it is missing, taflux itself is refused too.

#### Optional: the model for edge suggestions

After a section was written or changed, the [suggester](../building-blocks/suggester.md) asks this model whether
the section belongs to similar ones, for example because it contradicts or refines them. A person decides about
every suggestion. At the first start, the command downloads the model:

```bash
brew upgrade llama.cpp
llama-server -hf lmstudio-community/gemma-4-26B-A4B-it-QAT-GGUF:Q4_0 \
  --jinja -c 16384 -ngl 99 \
  --host 127.0.0.1 --port 8083 \
  --api-key-file ~/models/qwen3/api-keys.txt \
  --cors-origins http://llm-bridge:8080 --no-cors-credentials
```

Here, taflux calls under another name, `http://llm-bridge:8080`. Without this model, taflux works as usual,
only without suggestions. They must also be
[switched on in the editor](suggest-edges-with-a-language-model.md#switch-the-suggestions-on).

After a restart of the Mac, servers started by hand must be started again.

## 3. Check

The embedding model returns 2560 numbers:

```bash
KEY=$(cat ~/models/qwen3/api-keys.txt)
curl -s http://127.0.0.1:8081/v1/embeddings -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"input":["Notice period"]}' \
  | python3 -c 'import sys,json; print(len(json.load(sys.stdin)["data"][0]["embedding"]))'
```

Expected: `2560`.

The reranker gives the matching text a value close to 1 and the other one a low value. If both are close
to 0, the file is broken:

```bash
curl -s http://127.0.0.1:8082/v1/rerank -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"query":"How long is the notice period?","documents":["The notice period is three months.","The menu hangs in the hallway."]}'
```

Without the key, the answer must be `401`:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8081/v1/embeddings \
  -H 'Content-Type: application/json' -d '{"input":["x"]}'
```

The model for edge suggestions answers with `choices`:

```bash
curl -s http://127.0.0.1:8083/v1/chat/completions -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Just say: ok"}]}' | head -c 300; echo
```

As soon as taflux is running, check the way from a container to the model:

```bash
docker compose exec taflux-editor node -e \
  "fetch('http://models:8080/v1/embeddings',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+process.env.TAFLUX_EMBED_API_KEY},body:JSON.stringify({input:['x']})}).then(r=>r.json()).then(j=>console.log(j.data[0].embedding.length))"
```

Expected: `2560`.

## If something does not work

| Message or problem | Cause and solution |
| --- | --- |
| `401` | The key in `.env` and the one in `api-keys.txt` are different. |
| `403 Cross-origin request not allowed` | `--cors-origins` is missing or names the wrong address: `http://models:8080` for the first two models, `http://llm-bridge:8080` for the third one. |
| `port … is in use` from `models.sh` | A server started by hand is still running. End it with `Ctrl+C` in its terminal. |
| `503 Loading model` | The server is still loading. Wait a moment. |
| `string length … exceeds remaining file size` | The download was not complete. Run the `curl` command again. |

A complete file of the embedding model has 4,279,660,224 bytes and begins with `GGUF`. Check it with
`ls -l` and `head -c 4`.

## Faster answers of the reranker

With the 4B model, one search takes about 1 to 2 seconds, because the reranker reads one text after the
other. `--parallel 4 -c 32768` lets it read four texts at the same time. This needs several more GB of
memory and is therefore not the default. taflux needs no change for it.

## Decisions

- [ADR 0005](../../adr/0005-vektoren-qwen3-mrl-halfvec-reranker.md): the models and shortened vectors
- [ADR 0045](../../adr/0045-reranker-4b-nur-fuer-agenten.md): the 4B reranker, only for agents

## See also

- [Models](../crosscutting/models.md)
- [Run the models on Linux](run-the-models-on-linux.md)
- [Run taflux with Docker Compose](run-with-docker-compose.md)
- [Set up taflux for development](development-setup.md)
- [Suggest edges with a language model](suggest-edges-with-a-language-model.md)
