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
| How long are the **logs** kept, and who reads them? | They contain search queries, and nobody deletes them automatically. | [Audit log](technical/crosscutting/audit-log.md#handling-the-logs) |
| Where does the **backup** go, and who practices restoring it? | It has been practiced only once. | [Backup and restore](technical/deployment/backup-and-restore.md) |
| Is **HTTPS** needed? | Yes, as soon as other computers have access. | [HTTP](technical/interfaces/http.md#encryption) |

## Where the former sections are

This file used to be a German handbook (`betriebshandbuch.md`). Older documents and comments in the code still refer
to these sections:

| Former section | Now |
| --- | --- |
| §1 Was der Code zusichert · §7 Bekannte Grenzen | [Confidentiality](technical/crosscutting/confidentiality.md), [Risks and open points](technical/quality/risks.md) |
| §2 Die Endpunkte | [mcp-server](technical/building-blocks/mcp-server.md) |
| §3 Der ausgehende Kanal · §4 Die Agenten-Oberfläche · §4a Was der Agenten-Host tun muss | [Connect an agent app safely](technical/guides/connect-an-agent-app.md) |
| §4b Wo landet, was ich ablege? · §4c Was an taflux vorbei ins Repository kommt | [Ways to write a note](technical/runtime/ways-to-write-a-note.md) |
| §5.1 Welche Räume es gibt · §5.2 Der Migrationsmodus | [Trust space](technical/glossary/trust-space.md) |
| §5.3 Wie oft `rebuild_index` läuft | no longer a question: the [index service](technical/building-blocks/index-service.md) updates every database |
| §5.4 · §5.5 Cloud-Endpunkt | [One person, several models](technical/ux/usage-contexts/one-person-several-models.md) |
| §5.6 Offenlegung von Auslassungen | [Disclosure level](technical/glossary/disclosure-level.md) |
| §6.1 Der Wirkungstest | [Quality](technical/quality/quality.md#five-checks) |
| §6.3 Das Audit-Verzeichnis | [Audit log](technical/crosscutting/audit-log.md) |
| §7a Container | [Services and networks](technical/deployment/services-and-networks.md) |
| §8 Was dieses System nicht regelt | [Permissions](technical/crosscutting/permissions.md): the reader groups exist today |
