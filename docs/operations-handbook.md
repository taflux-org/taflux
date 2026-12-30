# Decisions before you run taflux

Part of the protection does not come from the code of taflux but from decisions of the people who run it. This page
lists them. The content is in the [technical documentation](technical/index.md).

## What taflux promises, and what it does not

**taflux promises:** closed knowledge does not reach a model that must not see it.
[Confidentiality](technical/crosscutting/confidentiality.md) explains how, and where this ends.

**taflux does not promise:**

- that the files are encrypted: whoever can read them on the server can read everything,
- that an agent app uses the right model: taflux cannot check this,
- that people classify correctly.

## Decide before the first real use

| Decision | Why it matters | Read |
| --- | --- | --- |
| Which **trust spaces** are there, and what may each admit? | It decides which model can see what. | [Trust space](technical/glossary/trust-space.md) |
| Which **model** belongs to which endpoint, and who may change this? | A cloud model at the wrong endpoint bypasses the protection. | [Connect an agent app safely](technical/guides/connect-an-agent-app.md) |
| How much may an agent learn about **left-out sections**? | Even a number can reveal something. | [Disclosure level](technical/glossary/disclosure-level.md) |
| May the cloud endpoint **search**, or only write? | By default, it only writes. | [One person, several models](technical/ux/usage-contexts/one-person-several-models.md) |
| Who **confirms**, and how often? | An unconfirmed section never reaches a cloud model. | [Confirm a section](technical/ux/user-flows/confirm-a-section.md), [Review cycle](technical/runtime/review-cycle.md) |
| Who appears as the **author** in Git? | It cannot be changed later. | [Audit log](technical/crosscutting/audit-log.md#people-in-git) |
| Should the log name **who changed what**? | It is switched off by default, because it is about people. | [Audit log](technical/crosscutting/audit-log.md#person-log) |
| Where does the **backup** go, and who practices restoring it? | It has been practiced only once. | [Backup and restore](technical/deployment/backup-and-restore.md) |
| Is **HTTPS** needed? | Yes, as soon as other computers have access. | [HTTP](technical/interfaces/http.md#encryption) |
