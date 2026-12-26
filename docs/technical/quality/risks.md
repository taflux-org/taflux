---
type: Risks
title: "Risks and open points"
description: "What could go wrong with taflux today, what is missing for production, and what is planned."
tags: [risks, open-points, roadmap]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:30:00Z" }
x-doc-code:
  - SECURITY.md
  - roadmap-2026-12.md
---

# Risks and open points

taflux is in an early state and is not yet used in production. This page helps to decide what has
to be done first.

## Before real use

| Risk | Consequence | What helps |
| --- | --- | --- |
| No HTTPS configuration is included | With access from other computers, texts and tokens can be read on the way. | [Set up HTTPS](../interfaces/http.md) before opening a port |
| A restore was practiced only once, not from S3 | In an emergency, it takes longer or fails. | [Practice it](../deployment/backup-and-restore.md) with your own setup |
| The model servers do not start by themselves | After a restart of the computer, the agents find nothing. | Set up an automatic start, or [start them by hand](../guides/run-the-models-on-a-mac.md) |
| Many people at the same time have not been tested | Writes run one after the other and may have to wait. | Start with a small team and measure |
| The setup with two servers has not been tested | Unknown errors when setting it up | Plan time for it |

## Confidentiality and privacy

| Risk | Consequence | What helps |
| --- | --- | --- |
| Someone connects a cloud model to `taflux-local` | Closed knowledge reaches the provider. taflux does not notice. | [Set up the agent apps](../guides/connect-an-agent-app.md) so that nobody can do this |
| An agent with closed knowledge has access to the internet | It can pass on what it reads. | [No way out](../crosscutting/confidentiality.md) for such agents |
| The embedding model can be at a provider without consent | All knowledge reaches a provider without a decision in Git. | Check `TAFLUX_EMBED_URL` |
| taflux does not report an agent that probes for closed knowledge | The attempt stays unnoticed. The agent gets no text, but learns from the numbers that something exists. | `L0` as the [disclosure level](../glossary/disclosure-level.md) |
| taflux does not record what an agent searched for or read. This was [decided](../../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md), to protect the people who ask. | A leak through an agent cannot be reconstructed. | [No way out](../crosscutting/confidentiality.md) for such agents. An encrypted log of what they received is the [next step](../../../roadmap-2026-12.md#1-encrypted-log-of-what-an-agent-has-received). |
| A text can change between reading and confirming | A person vouches for a text she has not seen. | Look at the section again before confirming |
| Deleted text stays in the Git history | Personal data cannot be removed completely. | Do not store personal data in taflux |

## Dependencies

| Dependency | Risk |
| --- | --- |
| `pg_search` | It is under the AGPL 3.0: whoever passes on the database image must provide its source code and enter its address as `PG_SEARCH_SOURCE_MIRROR` in `.env`. The search depends on how it works with divided tables, so every update needs a test. |
| OKF v0.3 | The format is young and can change. A new version could require changing all notes. |
| Images of other projects | Most have a fixed version, but none a checksum. The one of PostgreSQL follows the latest 18. A build next month can therefore differ from today's. |
| The limit for a match | It is a number in the code that confidentiality depends on. A change can go unnoticed. [Why](../building-blocks/retrieval.md#when-a-section-counts-as-matching) |
| Few people know the code | Most of the older decisions are only documented in German. |

## Planned

**A joint search over several [protection zones](../glossary/protection-zone.md).** Several separate
installations, for example for the management and for everyone else, are possible today: a stolen
password in one of them does not open the others. But they know nothing of each other. It is planned
that the management can search both. See
[Company divisions with several zones](../ux/usage-contexts/corporate-divisions-several-zones.md).

[`roadmap-2026-12.md`](../../../roadmap-2026-12.md) names the next steps and lists the
[known bugs and gaps](../../../roadmap-2026-12.md#known-bugs-and-gaps). Ideas without a decision
are in [`docs/further_dev/`](../../further_dev) (in German).

## Decisions

- [ADR 0070](../../adr/0070-planungsgroesse-1-000-000-notizen-gemessen.md): what was measured with a large knowledge base
- [ADR 0083](../../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md): the cloud endpoint on a server of its own

## See also

- [Quality](quality.md)
- [Constraints](../introduction/constraints.md): what is fixed
- [Confidentiality](../crosscutting/confidentiality.md): where the protection ends
- [Decisions](../decisions/decisions.md)
