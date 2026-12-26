---
type: Term
title: "Trust space"
description: "Decides which sections an endpoint can find, and so which model can see them."
tags: [glossary, confidentiality]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T12:30:00Z" }
x-doc-code:
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/knowledge-store/src/derive.ts
  - packages/mcp-server/src/indexer/indexer.ts
---

# Trust space

A trust space is a search database together with the [endpoints](endpoint.md) that use it. It
answers the question: **Which model may see this [section](section.md)?**

| | |
| --- | --- |
| German | Vertrauensraum; in the editor also «Raum» |
| In the code | `TrustSpace` |
| Defined in | `schema/trust-spaces.md` in the knowledge base |
| Chosen for an endpoint by | `TAFLUX_TRUST_SPACE` |

## How it works

Each trust space has a highest [classification](classification.md) it admits. The levels, from open
to closed, are `public`, `internal`, `confidential` and `secret`. The company decides
how many trust spaces there are, from one for everything to several steps.

- The **most closed trust space** admits `secret`. It contains every section,
  except those in quarantine.
- A **filtering trust space** admits less. It contains a section only if all of
  these conditions are met:
  - Its classification is not higher than the trust space admits.
  - A person confirmed the classification, and no request for a higher level is
    open.
  - A person confirmed exactly the current text.

The index service leaves all other sections out of the database of that trust
space. An endpoint can therefore not deliver them, even if a query asks for
them.

If an endpoint with access to the knowledge base names a trust space that does
not exist, it uses the most closed one.

## Changing from one to several

Without `schema/trust-spaces.md`, there is one trust space that admits everything. A filtering one that is added
later contains only what a person has already confirmed and what its level allows. Sections confirmed in the
editor are there at once. **Imported notes and notes written by agents are missing until someone confirms them.**

There is deliberately no way to confirm many sections at once: a [confirmation](confirmation.md) says that a person has read exactly
this text. Begin with the sections the cloud model really needs. The editor and agents with a trusted model find
the others anyway, marked as unconfirmed.

## Not to be confused with

A **[protection zone](protection-zone.md)** is an installation of taflux of its own. Every zone has its own
trust spaces.

**[Reader groups](reader-groups.md)** answer a different question: Which people may read this
[bundle](bundle.md)? Both apply at the same time. An agent finds a section only if its trust
space contains the section and its person is in the reader groups of the bundle.

## Decisions

- [ADR 0003](../../adr/0003-suchindex-in-postgres-je-raum-eine-datenbank.md): one database per trust space
- [ADR 0031](../../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md): the cloud endpoint and its filtered database

## See also

- [One person, several models](../ux/usage-contexts/one-person-several-models.md)
- [Settings in the knowledge base](../interfaces/settings-files.md): how a trust space is defined
- [knowledge-store](../building-blocks/knowledge-store.md)
- [One server or several](../deployment/one-or-several-servers.md)
- [Solution strategy](../introduction/solution-strategy.md)
- [A team, several models](../ux/usage-contexts/team-several-models.md)
- [Confidentiality](../crosscutting/confidentiality.md)
- [Classification](classification.md)
- [Disclosure level](disclosure-level.md)
- [Protection zone](protection-zone.md)
