# ADR 0111 — The edge suggestions may ask a language model at a provider, but only one that may see the whole closed trust space

## Status

Accepted and decided by the user, 2026-12-25. Supplements
[ADR 0085](0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md),
point 4: `TAFLUX_LLM=external` no longer refuses the start as such.

## Context

The process `taflux-suggester` gives section texts to a large language
model (LLM), which suggests edges. ADR 0085 allowed only a model in the own
network. A company without suitable hardware could not use the suggestions,
even if it trusts a provider and has a contract with it.

What shapes the choice:

- The suggestions arise from new and changed text. Such text is
  unconfirmed, and a filtering trust space admits only confirmed text.
- The process reads the closed database, which holds sections of every
  classification, also `secret`.
- In Docker Compose no taflux service has a way to the internet.
- For the reranker the same question is decided already: `reranker:
  external` at a trust space lets a provider read what the space holds.

### Out of Scope

- Embedding model and reranker at a provider are not part of this decision.
- Which provider is fit for confidential texts is not part of this
  decision; the contract with the provider decides it.

## Decision

1. **The model belongs to the closed trust space.** Who does not trust a
   model with everything does not connect it. The process checks no
   classification per text.
2. **Two settings must agree.** `TAFLUX_LLM=external` at the process, and
   `llm: external` at the most closed trust space in
   `schema/trust-spaces.md`. The second one is a commit, so it is on record
   who allowed it and when. If it is missing or cannot be read, the process
   does not start. It is asked again in every round: taking it back stops
   the next round.
3. **`llm: external` opens nothing in a filtering trust space.** There it
   would promise a limit nobody checks.
4. **What never goes to the model stays as it was:** sections in quarantine
   and the bundles under `excluded_bundles`. This now also holds for the
   ranking: a suggestion whose other section was excluded or quarantined
   later is left out of it.
5. **In Docker Compose the texts leave through a proxy of their own**
   (`llm-egress`), which passes one path to one host. It comes only with the
   additional file `compose.llm-external.yaml`. `taflux-suggester` itself
   still has no way to the internet.
6. **The key of the own models is not sent to the provider.** The provider's
   key has a setting of its own.

## Considered Options

- **The trust space of the model decides which texts it gets** (for example
  a provider that may see sections up to `confidential`). Rejected: a check
  per text at three places, a new trigger, because changed text is
  unconfirmed, and suggestions from a part of the knowledge only. «No
  suggestion» could then also mean that the model was not allowed to see
  the contradiction.
- **Suggestions as a step before confirming**, started when a person opens
  the note in the editor, with a queue. Rejected together with the option
  above, whose problem it solved. The text would also have left before the
  person had read it.
- **Only the setting at the process, without the consent in the trust
  space.** Rejected: whoever sets up the server would decide alone, and
  nothing in the knowledge base would show it.

Who needs a finer separation puts the knowledge into a protection zone of
its own ([`entwurf/separate-repositories-joint-queries.md`](../entwurf/separate-repositories-joint-queries.md)).

## Consequences

- The provider gets `secret` and unconfirmed texts, automatically, after
  every change of a text.
- taflux cannot see whether an address stands in the own network.
  `TAFLUX_LLM=local` with the address of a provider would not be noticed
  outside Docker Compose. In Docker Compose the internal network prevents it.
- To be decided again if a provider is to get only a part of the knowledge.

## References

- `packages/knowledge-store/src/trust-spaces.ts` (`spaceAllowsExternalLlm`),
  `packages/mcp-server/src/suggester/llm.ts` (`externalLlmRefusal`),
  `packages/mcp-server/src/suggester/run.ts`.
- `compose.llm-external.yaml`, `docker/rpxy/llm-external.example.toml`.
- Test: `packages/mcp-server/test/suggester-external.test.ts` (part of
  `pnpm test:leak`).
