---
type: guideline
title: Auth Service
okf_version: "0.2"
owner: team-platform
---

## Overview {#sec-a01f22}

The auth service issues short-lived tokens for internal callers. It is the
single source of truth for session identity across the platform.

Key properties:

- tokens expire after 15 minutes
- refresh happens transparently at the edge
- no long-lived credentials are stored client-side

## Timeout configuration {#sec-b1e8d4}

The client timeout is 30 seconds.

```js
const client = new AuthClient({ timeoutMs: 30_000 });
```

### Retry behaviour {#sec-c9a301}

On timeout the client retries **twice** with exponential backoff.

| attempt | delay |
| ------- | ----- |
| 1       | 200ms |
| 2       | 800ms |

## Rotation policy

Signing keys rotate every 90 days. Old keys stay valid for one extra cycle to
allow in-flight tokens to drain.

> Rotation is coordinated by the platform on-call, not by individual services.
