---
type: Concept
title: "Permissions"
description: "Who may read, change, confirm and manage what, and where taflux decides about it."
tags: [crosscutting, permissions, roles, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T05:00:00Z" }
x-doc-code:
  - packages/knowledge-store/src/policy.ts
  - packages/knowledge-store/src/bundles.ts
  - packages/mcp-server/src/roles.ts
  - packages/mcp-server/src/policy-input.ts
  - packages/mcp-server/src/operations/four-eyes.ts
  - packages/mcp-server/src/tool-registry.ts
---

# Permissions

Rights belong to groups, not to single people. The groups come from the identity provider.
Which group may do what is a [setting in each bundle](../interfaces/settings-files.md).

## Four roles

| Role | Set in | May |
| --- | --- | --- |
| Reader | bundle (`readers`) | find and read |
| Maintainer | bundle (`maintainers`) | write, change, file, delete, connect; release and discard text in quarantine |
| Confirmer | bundle (`confirmers`) | confirm sections, accept edges, approve exceptions |
| Administrator | whole knowledge base (`admins`) | manage bundles and the vocabulary, build the index again |

- The roles are independent of each other. A confirmer may not change text, and an
  administrator may not automatically read anything.
- Bundles do not inherit rights. Each one names all its groups itself.
- If `maintainers` is missing, nobody may write. If `readers` is missing, the bundle is not
  valid.

Some actions need two roles. Whoever resolves a contradiction must be maintainer and
confirmer, because this is a judgement and also changes knowledge.

**Example:** The bundle `brandschutz` names `everyone` as readers, `sicherheit` as maintainers
and `sicherheit` and `geschaeftsleitung` as confirmers. Everyone who can sign in finds the
fire safety rules. Only the safety team changes them. The management can confirm them, but
not rewrite them.

## What an agent may do

An agent has the rights of the person it works for, **minus** everything that requires
responsibility. Even if the person is a confirmer, her agent can never:

- confirm a section or accept an edge,
- release text from quarantine,
- lower a classification,
- manage bundles, roles or the vocabulary.

The tools for this do not exist at an endpoint for agents. Where a tool exists, but not every
use is allowed, the rules in [knowledge-store](../building-blocks/knowledge-store.md) refuse
it.

If an agent should see even less than its person, it can get a person of its own with its own
group.

## Where the decision is made

One function decides: `authorize()` in `policy.ts`. It answers three questions:

1. Does this endpoint offer this tool?
2. May this person call this tool in these bundles? First the [reader groups](../glossary/reader-groups.md) are checked, then
   the role.
3. May this person confirm this section, if the bundle uses the four-eyes principle?

The function reads no files and no database. The endpoint collects the facts and passes them
on. The rules can therefore be tested without a server: the cases are files with an input and
the expected decision.

**Without a rule, the answer is no.** A new tool that nobody has assigned a role to is refused.

Lists and searches contain only entries from bundles the person may read. In the search, the
database itself is asked only for these bundles.

## What someone without the right to read learns

| Situation | What she sees |
| --- | --- |
| list of bundles | the bundle is missing; an administrator sees its name and roles, but no content |
| search | no hit and no hint |
| opening it with a path she knows | «not readable», not «not found» |
| request for an exception to a rule of her bundle | the section that asks for the exception, even if its bundle is closed to her |

The last case is the only one in which taflux shows a section across this limit. Without it,
she could not decide. Every showing is recorded in the [audit log](audit-log.md).

## Limits

- The rights apply only through taflux. Whoever can read the files of the main repository can
  read everything, and whoever commits there bypasses all roles.
- The four-eyes principle applies to confirming sections and approving exceptions. One person
  alone can accept an edge or retire a section.

## Decisions

- [ADR 0010](../../adr/0010-leserkreis-an-der-werkzeuggrenze.md): reader groups are checked before every tool
- [ADR 0014](../../adr/0014-rollen-je-bundle.md): roles per bundle
- [ADR 0015](../../adr/0015-gesperrte-bundles-unsichtbar.md): closed bundles are invisible
- [ADR 0020](../../adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md): four-eyes principle
- [ADR 0021](../../adr/0021-eine-entscheidungsstelle-authorize.md): one function decides
- [ADR 0047](../../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md): exceptions across bundles

## See also

- [Confidentiality](confidentiality.md): which model may see a section
- [Sign-in](../runtime/sign-in.md): where the groups come from
- [mcp-server](../building-blocks/mcp-server.md): the checks before every tool
- [Settings in the knowledge base](../interfaces/settings-files.md)
- [Bundle](../glossary/bundle.md)
- [Reader groups](../glossary/reader-groups.md)
- [Connect an identity provider](../guides/connect-an-identity-provider.md)
- [Manage bundles](../ux/user-flows/manage-bundles.md)
- [Manage the vocabulary](../ux/user-flows/manage-the-vocabulary.md)
- [Request an exception](../ux/user-flows/request-an-exception.md)
- [Audit log](audit-log.md)
