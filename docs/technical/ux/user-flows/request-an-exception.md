---
type: User Flow
title: "Request an exception"
description: "How a team asks to depart from a rule of another bundle, and how those responsible for the rule decide."
tags: [ux, edges, exception]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:37:00Z" }
x-doc-code:
  - packages/editor/src/panels/ExceptionForms.tsx
  - packages/editor/src/panels/ExceptionRequests.tsx
  - packages/editor/src/panels/LapsedExceptions.tsx
  - packages/editor/src/panels/RelationsPanel.tsx
  - packages/mcp-server/src/operations/exceptions.ts
  - packages/knowledge-store/src/approval.ts
---

# Request an exception

**Goal:** A rule of another bundle does not fit one case. Those responsible for the rule decide whether an
[exception](../../glossary/exception.md) applies there.

**Example:** The bundle of the IT security team contains the rule «Customer data is never stored on laptops». A
project works in a tunnel without a network and needs the plans of the customer on site. Everyone can read the rule,
but only the security team may change and confirm it, and the security team cannot read the project.

**Requirement:** The person who asks has the roles maintainer and confirmer in her own bundle and may read the rule. The
person who decides has the role confirmer in the bundle of the rule. Agents can do neither.

![The project requests an exception; until someone in the bundle of the rule approves, the rule applies; if one of the two texts changes, the approval lapses and the request waits again](../../diagrams/svg/request-an-exception.svg)

## Ask

1. **Write the exception as a section of its own,** in the bundle of the project: «On site in the tunnel, the plans may
   be on an encrypted laptop.»
2. **Open «Related»** at this section, with «Edit» or «Whole context…», and choose «Request an exception…».
3. **Choose the rule.** Only rules in other bundles that she may read are offered.
4. **Give the reason.** It is required, because those who decide read it.
5. **Check who will see the section.** The editor names the groups. Then she chooses «Send the request».

Until someone approves, **the rule applies**. The request does not block anything: the rule can still be confirmed.

This is not possible for a section classified `secret`, because it is never shown outside its bundle.

## Decide

1. On the start page, the person responsible for the rule sees «… exceptions to approve» and chooses «Decide».
2. She sees both texts, the reason, who asked, and the name of the bundle. She sees nothing else of the project, not
   even the path of the file. taflux records in the [audit log](../../crosscutting/audit-log.md) that the section was
   shown.
3. She decides:

   | Button | Effect |
   | --- | --- |
   | «Approve» | The exception applies, for exactly the two texts she sees. |
   | «Reject…» | The rule applies. A reason is required; the project reads it. |

She can change her mind later: «Reject…» takes an approval back, and «Approve after all» approves a rejected
request.

If the bundle of the rule uses the four-eyes principle, the person who asked cannot approve it herself.

## When a text changes later

The approval belongs to the two texts as they were. If the title, the text or the classification of the exception **or** of
the rule changes, the approval lapses:

- The rule applies again at once.
- The request appears again on the start page of those responsible for the rule. Nobody has to ask again.
- The project sees «… exceptions no longer apply» on its start page.

**Example:** The security team adds to its rule that lost devices must be reported within one hour. The exception of the
project lapses. The security team looks at both texts again and approves.

## After a rejection

The project sees the reason, but not who rejected the request. It changes the section, chooses «Withdraw the request» under «Related», and
asks again.

## The other way to an exception

Whoever has both roles in both bundles does not need a request. She can
[resolve the contradiction](resolve-a-contradiction.md) between the two sections as an exception. If the bundle of the
rule uses the four-eyes principle, this also only creates a request.

Within one bundle, this is the only way.

## Decisions

- [ADR 0018](../../../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md): why an exception is not an ordinary edge
- [ADR 0047](../../../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md): request and approval
- [ADR 0050](../../../adr/0050-ausnahme-durch-aufloesen-bei-vier-augen-nur-antrag.md): exceptions and the four-eyes principle

## See also

- [Exception](../../glossary/exception.md)
- [Resolve a contradiction](resolve-a-contradiction.md)
- [Connect sections](connect-sections.md)
- [Permissions](../../crosscutting/permissions.md)
