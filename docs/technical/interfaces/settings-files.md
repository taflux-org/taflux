---
type: Interface
title: "Settings in the knowledge base"
description: "The files in the repository that define bundles, roles, trust spaces and vocabulary."
tags: [interface, settings, bundles, vocabulary]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T00:30:00Z" }
x-doc-code:
  - packages/knowledge-store/src/bundles.ts
  - packages/knowledge-store/src/repo-config.ts
  - packages/knowledge-store/src/trust-spaces.ts
  - packages/knowledge-store/src/vocabulary.ts
  - packages/knowledge-store/src/edge-suggestion-policy.ts
  - packages/mcp-server/src/bundle-registry.ts
---

# Settings in the knowledge base

Settings about the knowledge are files in the main repository. Every change is a commit, so
it is visible who changed what. A file changed by hand takes effect only once it is committed. Settings about the servers, such as addresses and passwords,
are not here but in the environment variables of the services.

| File | Defines | Changed by |
| --- | --- | --- |
| `.taflux.yaml` in a folder | makes the folder a bundle, with its roles | administrators, in the editor |
| `schema/repo.md` | administrators and settings for the whole knowledge base | by hand; some values in the editor |
| `schema/trust-spaces.md` | [trust spaces](../glossary/trust-space.md) | by hand |
| `schema/vocabulary.md` | types, tags and kinds of edges | administrators, in the editor |
| `schema/roles.md` | the groups that bundles may name; taflux refuses every other group, except `everyone` | by hand |
| `schema/edge-suggestions.md` | what the [suggester](../building-blocks/suggester.md) may do; optional | administrators, in the editor |

## A bundle: `.taflux.yaml`

```yaml
bundle_id: bnd_7f3a91
readers:
  - everyone
maintainers:
  - sicherheit
confirmers:
  - sicherheit
  - geschaeftsleitung
four_eyes: true
scope: shared
```

| Key | Meaning | If it is missing |
| --- | --- | --- |
| `bundle_id` | fixed ID that survives every move | the folder is not a valid bundle |
| `readers` | groups that may read | not allowed to be missing |
| `maintainers` | groups that may write, change and file | nobody may |
| `confirmers` | groups that may confirm | the same as `maintainers` |
| `four_eyes` | whoever changed a section last may not confirm it | off |
| `scope` | `local`: the rules hold only in this bundle; `shared`: also beyond it | `shared` |

`everyone` means every person who can sign in. `person:` and an ID name one single person;
«My area» uses this.

## Trust spaces: `schema/trust-spaces.md`

```yaml
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
    disclosure: L1
```

| Key | Meaning | If it is missing |
| --- | --- | --- |
| `max_classification` | highest level the trust space admits | the entry is ignored |
| `cloud_access` | `read_write`: the endpoint of a filtering trust space may also search | `write_only` |
| `disclosure` | what an agent learns about left-out sections ([disclosure level](../glossary/disclosure-level.md)): `L0` nothing, `L1` that there are some, `L2` also how many and why | `L2` |
| `reranker` | `external`: a reranker at a provider may read the texts | `local` |
| `llm` | `external`: a model at a provider may suggest edges; only in a trust space that admits `secret` | `local` |
| `embedder` | `external`: the embedding model may be at a provider, and reads every section and every query; only in a trust space that admits `secret` | `local` |

Without this file, there is one trust space that admits everything. If a value of
`disclosure`, `cloud_access`, `reranker`, `llm` or `embedder` cannot be read, the strictest one applies.

## Vocabulary: `schema/vocabulary.md`

```yaml
vocabulary:
  types:
    - type: guideline
      default_tier: recommended
      default_review_interval: 6M
      curation_cap: human_on_doubt
      synonyms: [leitfaden, merkblatt]
  tags: [brandschutz, sicherheit]
  relations:
    - term: verfeinert
      reverse: verfeinert durch
      role: refinement
```

- **Types** give new sections their bindingness and say how often they are reviewed.
- **Relations** are the kinds of edges. Each one has a second name (`reverse`), as it reads
  from the other section.
- **`role`** tells taflux what an edge means, independent of its name: `contradiction`,
  `exception`, `supersedes`, `refinement`, `parallel` or `related`. Only edges with a role have
  an effect. For example, a contradiction blocks confirming.

The company chooses the words in its own language. If someone uses a synonym, taflux stores
the main word.

## The whole knowledge base: `schema/repo.md`

| Key | Meaning | If it is missing |
| --- | --- | --- |
| `admins` | groups that manage bundles and vocabulary; this gives no right to read | nobody |
| `git_author` | who is named as author in Git: `name`, `pseudonym` or `role` | `pseudonym` |
| `audit_person` | whether the audit log names people: `never` or `changes` | `never` |
| `quarantine_expiry_days` | after how many days texts in quarantine are deleted | 14 days |
| `quarantine_quota_per_client` | how many texts of one program may wait at the same time | 50 |
| `audit_person_retention_months` | how long the log with people is kept | 12 months |
| `area_unused_days` | after how many days without a sign-in administrators see a «[My area](../glossary/my-area.md)» in a list | 365 days |
| `company` | name of the company | – |

## Decisions

- [ADR 0014](../../adr/0014-rollen-je-bundle.md): roles per bundle
- [ADR 0034](../../adr/0034-vokabular-wirkt-nur-auf-die-metadaten-kopie.md): what a change of the vocabulary triggers
- [ADR 0044](../../adr/0044-jede-relation-hat-eine-gegenrichtung.md): the second name of an edge
- [ADR 0049](../../adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md): where the rules of a bundle hold

## See also

- [Note format](note-format.md)
- [Trust space](../glossary/trust-space.md)
- [Review cycle](../runtime/review-cycle.md)
- [Settings of the services (.env)](../deployment/settings.md)
- [Audit log](../crosscutting/audit-log.md)
- [Permissions](../crosscutting/permissions.md)
- [Bindingness](../glossary/bindingness.md)
- [Bundle](../glossary/bundle.md)
- [Edge](../glossary/edge.md)
- [Disclosure level](../glossary/disclosure-level.md)
- [Vocabulary](../glossary/vocabulary.md)
- [Manage bundles](../ux/user-flows/manage-bundles.md)
- [Manage the vocabulary](../ux/user-flows/manage-the-vocabulary.md)
