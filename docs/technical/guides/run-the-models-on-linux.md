---
type: Guide
title: "Run the models on Linux"
description: "How to run the models on a Linux computer, start them automatically and let the containers reach them. Not tested yet."
tags: [guide, models, deployment, linux]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T13:00:00Z" }
x-doc-code:
  - scripts/models.sh
  - docker/compose/compose.linux.yaml
  - docker/rpxy/models.toml
  - docker/rpxy/llm.toml
---

# Run the models on Linux

**Goal:** The three models run on the Linux computer that also runs taflux, start by themselves after a
restart, and the containers reach them.

> [!WARNING]
> **Not tested.** Nobody has run taflux with its models on Linux yet. This guide and `compose.linux.yaml` are
> written from the documentation of the programs. Check every step.

[Run the models on a Mac](run-the-models-on-a-mac.md) explains the models, their ports and the key. This page
only describes what is different on Linux.

## What is different

On a Mac, a container reaches a program that listens on `127.0.0.1`. On Linux, it does not. Therefore:

- the model servers listen on the address of the Docker bridge, usually `172.17.0.1`,
- `compose.linux.yaml` tells the two proxies `models` and `llm-bridge` this address.

The guide assumes Docker with its usual settings. Docker without administrator rights («rootless») and Podman have
other addresses.

## 1. Prepare once

1. Install `llama-server` so that it is in the `PATH`, with support for your graphics card. The
   [instructions of llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md) name the ways.
   Without a graphics card, the models work too, but probably much too slowly for daily use.
2. Get the two model files and create the key, exactly as
   [on a Mac](run-the-models-on-a-mac.md#1-prepare-once), but without `brew`.

## 2. Start

Docker must be running, because the script asks it for the address:

```bash
bash scripts/models.sh install
```

This creates one `systemd` service per model for your user, without administrator rights. They start when you
sign in. On a server, nobody does; there, allow them to start with the computer:

```bash
sudo loginctl enable-linger "$(id -un)"
```

At the first start, the third model is downloaded. `bash scripts/models.sh status` shows which models are ready. `stop`, `start` and `uninstall` work
[as on a Mac](run-the-models-on-a-mac.md#automatically).

Start taflux with the additional file, always together with the files you already use:

```bash
docker compose -f compose.yaml -f docker/compose/compose.linux.yaml up -d
```

## 3. Keep others out

> [!CAUTION]
> The connections to the models are not encrypted. Only this computer may reach the ports 8081 to 8083.

- Block these ports for other computers in the firewall. The address of the Docker bridge is not public, but
  another computer in the same network could try to reach it.
- Every container on the computer can reach the models. The key keeps the others out.
- A firewall such as `ufw` can also block the containers of taflux. Then allow the network `edge` of Docker
  Compose to reach the ports 8081 to 8083 on the address of the Docker bridge.

## 4. Check

Use the [checks for the Mac](run-the-models-on-a-mac.md#3-check), with the address of the Docker bridge instead
of `127.0.0.1`:

```bash
docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}'
```

The last check there, from a container, is the important one: it needs `compose.linux.yaml` and the firewall.

## If something does not work

| Problem | Cause and solution |
| --- | --- |
| `status` shows «does not answer» | `journalctl --user -u 'taflux-model-*'` shows why. If Docker started later than the model, wait 30 seconds: the service tries again. |
| The models are ready, but taflux does not reach them | `compose.linux.yaml` is missing in the command, or the firewall blocks the containers. |
| Docker uses another address than before | Run `bash scripts/models.sh install` again. |

## See also

- [Run the models on a Mac](run-the-models-on-a-mac.md)
- [Models](../crosscutting/models.md)
- [Run taflux with Docker Compose](run-with-docker-compose.md)
