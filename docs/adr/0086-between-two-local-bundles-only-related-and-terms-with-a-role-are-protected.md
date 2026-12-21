# ADR 0086 — Between two bundles that each hold only for themselves only the type with the role `related` is allowed, and a term with a role can be renamed but not removed or merged away

## Status

Accepted and decided by the user, 2026-12-14. Supersedes
[ADR 0046](0046-kanten-ueber-bundle-grenzen-nennen-schreiben-bestaetigen.md),
point 4, first item («Begriffe ohne Rolle bleiben erlaubt»), and
[ADR 0036](0036-widersprueche-ueber-bundle-grenzen.md) where it lets every
type without a role link two such bundles. Design:
[`graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md`](../graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-7810a23).

## Context

A bundle with `scope: local` declares that its rules hold only in that
bundle (ADR 0036, ADR 0049). Between two sections in two different such
bundles, `set_relation` refused the types that speak about validity (an
exception, a refinement, a replacement; a contradiction has its own
refusal), and admitted every type without a role, such as «beruht_auf»
(«rests on») or «gilt_nur_mit» («holds only with»).

Those types claim that the other text counts here: a rule of project A
that «holds only with» a rule of project B says that B's rule applies in
A, which `scope: local` denies. What two projects can usefully say about
each other is that two texts deal with the same thing, so that whoever
looks for a solution in one finds the other's.

The code finds the meaning of a type by its role in the vocabulary, never
by its name, because every company names its types itself. A term without
which a role is lost can be removed today (`remove_vocabulary_term`, when
unused) or merged into another term (`merge_vocabulary_terms`); renaming
one (`rename_vocabulary_term`) dropped its role on the way. After that
nobody can resolve a contradiction as an exception, and nobody is told.

The language model that suggests edges (ADR 0085, ADR 0087) must not
suggest an edge `set_relation` would refuse; it needs to ask the same rule.

### Out of Scope

- Edges within one bundle are not touched by this decision, whatever the
  bundle's scope.
- References in a section's text (`mentions`, computed on read) are not
  touched by this decision.
- Which types a language model may suggest is decided in ADR 0087.

## Decision

1. **A new role `related`** («these two texts deal with the same thing»).
   The code finds it by the role only. Its term must have itself as
   `reverse`; otherwise the vocabulary does not load
   (`vocab_related_reverse`), as with a missing `reverse` (ADR 0044). Like
   every role, at most one term carries it (`vocab_role_claimed`). For
   confirming, an edge with the role `related` counts as an edge without
   a role (ADR 0048, point 3): confirming a section confirms it on the way.
2. **Between two sections in two different bundles that both have
   `scope: local`, `set_relation` admits only the type with the role
   `related`** (`relation_between_local`; the refusal names that type).
   A step of its own before the write (`assertScopeAdmits`), so that a
   test reaches it alone. An end whose bundle is not known is not «another
   bundle» (fail-closed, as `contradictionInForce`).
3. **Without a term with the role `related`** no edge at all is possible
   between two such sections (`relation_related_missing`, fail-closed). The
   server does not add the term itself: that would be a commit nobody
   asked for. It writes an operational notice for the admins
   (`ops_related_term_missing`, ADR 0065).
4. **Existing edges stay valid.** The rule holds when an edge is set, as in
   ADR 0018, point 4: the commit gate cannot tell how an edge came about.
5. **A term with a role is protected.** `remove_vocabulary_term` refuses
   it, used or not (`vocab_role_protected`); `merge_vocabulary_terms`
   refuses it as `from`, also for the preview (`vocab_role_protected_merge`);
   as `into` it stays allowed. `rename_vocabulary_term` stays allowed and
   takes the role along to the new name, in the commit that removes the
   old one; a term that read the same both ways keeps doing so under the
   new name. The editor offers neither «merge» nor «remove» for such a term
   and says why.

## Considered Options

- **Keep admitting every type without a role** (ADR 0046, point 4): it let
  «rests on» and «holds only with» claim validity across a border that
  `scope: local` closes. Rejected.
- **Find «betrifft» by its name:** every company names its types itself.
  Rejected.
- **The server adds the `related` term when it is missing:** a commit to
  the vocabulary nobody asked for, made by a background step. Rejected;
  the operational notice says what to do.
- **Rename refused for a term with a role:** the name is the company's;
  only the meaning is the code's. Rejected.
- **Rename as before (the role is lost):** that was a finding, not a
  decision: renaming «widerspricht» left the vocabulary without a
  contradiction. Rejected by the user.

## Consequences

- Two projects can still find each other's solutions («betrifft»), but no
  project's rule can be made to count in another project by an edge.
- A vocabulary written before this decision has no term with the role
  `related`: until an admin adds the role, no edge can link two bundles
  with `scope: local`, and the admins get an operational notice.
- Edges set before between two such bundles stay; a later decision could
  list them, if they turn out to mislead.
- Every term with a role stays in the vocabulary for good; a company that
  no longer wants it renames it.

## References

- `packages/mcp-server/src/operations/relation-guards.ts` (`scopeAdmits`,
  `assertScopeAdmits`), `packages/mcp-server/src/operations/relations.ts`
- `packages/mcp-server/src/operations/vocabulary.ts`
  (`assertTermNotProtected`, `renameVocabularyTermOp`)
- `packages/knowledge-store/src/vocabulary.ts` (`vocab_related_reverse`),
  `packages/knowledge-store/src/confirmation.ts` (`edgeClassOfRole`)
- Tests: `packages/mcp-server/test/relation-guards.test.ts`,
  `packages/mcp-server/test/vocabulary-roles.test.ts`,
  `packages/knowledge-store/test/related-role.test.ts`
