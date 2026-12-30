---
type: Risks
title: "Risks and open points"
description: "What could go wrong with taflux today, what is missing for production, and what is planned."
tags: [risks, open-points, roadmap]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - SECURITY.md
  - roadmap-2026-12.md
  - packages/retrieval/test/semantic-recall.test.ts
---

# Risks and open points

taflux is in an early state and is not yet used in production. This page helps to decide what has
to be done first.

## Before real use

| Risk | Consequence | What helps |
| --- | --- | --- |
| HTTPS has to be switched on, and it has not been tried from another computer yet | With access from other computers and without HTTPS, texts and tokens can be read on the way. As delivered, other computers have no access: all ports are bound to `127.0.0.1`. | [Set up HTTPS](../guides/set-up-https.md) before opening a port |
| A restore was practiced only once, not from S3. The backup of the encrypted log has not been tried on S3 either | In an emergency, it takes longer or fails. | [Practice it](../deployment/backup-and-restore.md) with your own setup |
| Running the models on Linux has not been tested | Unknown errors when setting it up | [Follow the guide](../guides/run-the-models-on-linux.md) and check every step |
| Many people at the same time have not been tested, only up to 32 calls at once in a load test | Writes run one after the other and may have to wait. Tests check that none gets lost. | Start with a small team and measure |
| The setup with two servers [has been tested](../guides/run-the-cloud-endpoint-on-its-own-server.md#what-has-been-tested) with virtual machines on one computer, not at a provider | Unknown errors when setting it up. A forgotten `https://` is not one of them: taflux then [does not start](../deployment/one-or-several-servers.md#settings-for-two-servers). | Plan time for it |

## Confidentiality and privacy

| Risk | Consequence | What helps |
| --- | --- | --- |
| Someone connects a cloud model to `taflux-local` | Closed knowledge reaches the provider. taflux does not notice. | [Set up the agent apps](../guides/connect-an-agent-app.md) so that nobody can do this |
| An agent with closed knowledge has access to the internet | It can pass on what it reads. | [No way out](../crosscutting/confidentiality.md) for such agents |
| taflux judges an address only by how it is written | If a name of the own network leads to a provider, a model declared as local receives texts there, without a consent. With Docker Compose, this is not enough: the services have no way to the internet. | Without Docker Compose, check where the names of the model servers lead |
| taflux does not report an agent that probes for closed knowledge | The attempt stays unnoticed. The agent gets no text, but learns from the numbers that something exists. | `L0` as the [disclosure level](../glossary/disclosure-level.md) |
| The encrypted log of what agents received is switched off by default. | Without it, a leak through an agent cannot be reconstructed. | [Switch it on](../guides/record-what-agents-receive.md) before real use, after informing the staff. What somebody searched for is [never recorded](../../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md). |
| Deleted text stays in the Git history | Personal data cannot be removed completely. | Do not store personal data in taflux |

## Dependencies

| Dependency | Risk |
| --- | --- |
| `pg_search` | It is under the AGPL 3.0: whoever passes on the database image must provide its source code and enter its address as `PG_SEARCH_SOURCE_MIRROR` in `.env`. The search depends on how it works with divided tables, so every update needs a test. The tests run at every build of the image and every night on GitHub. |
| OKF v0.3 | The format is young and can change. A new version could require changing all notes. |
| Images of other projects | Each one has a fixed version and a checksum. Security updates therefore only arrive if somebody [asks for them](../guides/update-the-dependencies.md). The packages of Debian and the Rust compiler are not fixed, so a build next month can still differ a little from today's. |
| The limit for a match | It is a number in the code that confidentiality depends on. A test fails if somebody changes it, or if it no longer fits the formula. [Why it matters](../building-blocks/retrieval.md#when-a-section-counts-as-matching) |
| Few people know the code | This documentation and the newer decisions are in English. Most of the decisions up to ADR 0070 are only in German. |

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
- [Update the dependencies](../guides/update-the-dependencies.md)
