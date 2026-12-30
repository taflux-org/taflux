---
type: User Flow
title: "Connect sections"
description: "How a person sets an edge between two sections, and accepts or rejects a proposed one."
tags: [ux, edges]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T06:37:00Z" }
x-doc-code:
  - packages/editor/src/panels/RelationsPanel.tsx
  - packages/editor/src/panels/EdgeForms.tsx
  - packages/editor/src/panels/EdgesToDecide.tsx
  - packages/editor/src/panels/EdgeSuggestions.tsx
  - packages/mcp-server/src/operations/relations.ts
  - packages/mcp-server/src/operations/relation-guards.ts
  - packages/mcp-server/src/operations/edge-proposals.ts
  - packages/knowledge-store/src/confirmation.ts
---

# Connect sections

**Goal:** Two sections that belong together are connected by an [edge](../../glossary/edge.md) that says how. Whoever
finds one of them, a person or an agent, then also learns about the other.

**Requirement:** The role maintainer in the bundle of the first section to set an edge, the role confirmer there to
decide about one. She must be able to read both sections.

## Set an edge

1. At the section, the person chooses «Edit» or «Whole context…» and opens «Related».
2. She chooses «+ Add relation».
3. **Kind of edge:** she chooses it from the [vocabulary](../../glossary/vocabulary.md). The editor shows its meaning.
4. **Target:** she types a part of the title and chooses the section.
5. **Remark:** in one line, why the two belong together. This is optional.
6. She chooses «Add relation».

If she is also a confirmer, the edge is accepted at once. Otherwise it is a **proposal** and waits for someone who may
confirm there.

### Which kind?

| The two sections … | Kind of edge with the role |
| --- | --- |
| both apply, and one is more precise | `refinement` |
| say different things | `contradiction` |
| deal with the same topic | `related`, or a kind without a role |

- **A [contradiction](../../glossary/contradiction.md) has consequences.** The sections cannot be confirmed until it is resolved.
- **An exception cannot be set directly.** It comes from [resolving a contradiction](resolve-a-contradiction.md) or from a
  [request](request-an-exception.md). «Both hold, each in its own area» only comes from resolving. The form offers neither.
- **A `supersedes` edge does not retire the other section.** To take it out of force, the person resolves the contradiction with
  «… stands, … is superseded», or changes the [validity](../../glossary/validity.md) of the old section.
- **Between two bundles whose rules hold only there,** only `related` is possible.

## Decide about edges

Edges wait in three places:

| Place | What waits there |
| --- | --- |
| start page, «… edges to confirm» | proposals by agents and people, wishes to remove an edge, and edges whose text has changed |
| start page, «… edge suggestions» | suggestions by the language model of the [suggester](../../building-blocks/suggester.md) |
| at the section, «Edges that need a decision» | both, for this section |

| Decision | Effect |
| --- | --- |
| «Confirm» or «Accept» | The edge applies. This says nothing about the texts: neither section has to be confirmed again. |
| «Discard» or «Reject» | The edge is gone. An agent or the model cannot propose it again until one of the two texts changes. |
| «Resolve…» | Offered for a contradiction instead of «Confirm». The person decides at once what applies. |

Only the suggestions of the language model can be accepted several at once, and only those that do not say which text
applies. If one of them fails, none is accepted. A suggestion nobody decides about disappears after some time, by default after
30 days.

Edges without a role, and those with the role `related`, need no decision of their own. They are accepted together with
the section when somebody confirms it.

## When a text changes later

An accepted edge with the role `refinement`, `supersedes`, `contradiction` or `parallel` belongs to the two texts as they were. If the title,
the text or the classification of one of them changes, the edge waits under «… edges to confirm» again.

## Change or remove an edge

- **«Remark…»** changes the line that explains the edge. If one of the sections is confirmed, the editor asks whether
  both should be reviewed again. Usually this is not necessary.
- **«Remove»** deletes a proposal at once. For an accepted edge, the role confirmer is needed. Without it, the wish to
  remove the edge waits until a confirmer agrees.

## Good to know

- An edge is stored once, at the section where it was set. The other section shows it, too, with its reverse name.
- An edge can lead into another bundle. Whoever may not read that bundle sees only the kind and the number of such edges.
- An agent may only propose edges, at most five per section at a time. For a contradiction, a refinement or a
  supersession, it must give a reason.
- The four-eyes principle does not apply to edges. A person can accept an edge she has set herself.

## Decisions

- [ADR 0018](../../../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md): refinement and exception
- [ADR 0046](../../../adr/0046-kanten-ueber-bundle-grenzen-nennen-schreiben-bestaetigen.md): edges between bundles
- [ADR 0048](../../../adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md): proposals and decisions
- [ADR 0086](../../../adr/0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md): edges between two local bundles
- [ADR 0087](../../../adr/0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md): suggestions by a language model

## See also

- [Edge](../../glossary/edge.md)
- [Resolve a contradiction](resolve-a-contradiction.md)
- [Request an exception](request-an-exception.md)
- [Suggester](../../building-blocks/suggester.md)
- [Vocabulary](../../glossary/vocabulary.md)
