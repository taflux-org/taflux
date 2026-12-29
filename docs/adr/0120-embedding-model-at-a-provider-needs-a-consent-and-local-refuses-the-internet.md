# ADR 0120 — An embedding model at a provider needs a consent in the knowledge base, and «local» refuses an address on the internet

## Status

Accepted and decided by the user, 2026-12-29. Supplements
[ADR 0111](0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md)
(point 2 below also holds for the language model) and
[ADR 0116](0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md),
point 6: with a model at a provider, the question of an agent does leave the
server of the cloud endpoint.

## Context

taflux shall also run at a provider, with the models of that provider. The
embedding model reads every section, also `secret`, and every search text.
It is the only one of the three models without a consent: a changed
`TAFLUX_EMBED_URL` is enough to send everything out, and Git does not show
who decided it.

What shapes the choice:

- The index service and every endpoint that searches must use the same model.
- The cloud endpoint has no knowledge base. Its database holds a copy of
  `schema/trust-spaces.md`, and is empty at the first start.
- An installation in the house must not reach a model at a provider.

### Out of Scope

- A reranker at the cloud endpoint is not part of this decision. It stays off
  there.
- What taflux does when the provider's rate limit is reached is not part of
  this decision.
- What an agent sends to the provider of its own model is not part of this
  decision.

## Decision

1. **Two settings must agree.** `TAFLUX_EMBED_LOCATION=external` at the
   process, and `embedder: external` at the trust space that admits `secret`,
   in `schema/trust-spaces.md`. Without the first one, `local` holds. In a
   filtering trust space, the consent opens nothing.
2. **`local` refuses an address on the internet.** Allowed are the own
   computer, names without a dot (containers), names ending in `.localhost`,
   `.local` or `.internal`, and private IP addresses. With any other address,
   taflux does not start. The same holds for the reranker and the language
   model. No request to a model follows a redirect.
3. **The consent is checked before every request to the model**, from a copy
   at most a few seconds old. If it is missing or cannot be read, no text
   leaves. A process with the knowledge base also refuses to start.
4. **The cloud endpoint reads the consent from its database.** It starts
   without one, but a search then fails with a clear message.
5. **In Docker Compose, the texts leave through a proxy of their own**, as in
   ADR 0111: only the needed paths, to one host. It comes only with an
   additional file. Without that file, there is no way to a provider. The
   services themselves still have no way to the internet.
6. **The provider's key has a setting of its own.** The key of the own models
   is never sent to the provider.

## Considered Options

- **Believe the word `local`**, as until now. Rejected: a wrong entry sends
  everything out, and nobody notices.
- **At the cloud endpoint, only the setting.** Rejected: whoever sets up the
  server would decide alone, and taking the consent back would not stop it.
- **Check the consent only at the start.** Rejected: taking it back would need
  a restart of every service, and the database of the cloud endpoint is still
  empty then.
- **Keep the embedding model on the own servers.** Needs larger servers.
  Remains possible, and stays the default.
- **HAProxy as the way out**, as to the identity provider. Rejected: it limits
  the address only, not the paths.

## Consequences

- The provider gets every section and every search text.
- A model server of one's own with a public name counts as `external` and
  needs the consent.
- An installation that already uses a provider does not start after the update
  until both settings are made.
- taflux does not look up where a name leads. Whoever controls the name
  service or the Compose files can still open a way.
- Another model means that the index is built anew.

## References

- `packages/knowledge-store/src/trust-spaces.ts`,
  `packages/mcp-server/src/operations/search-index.ts` (`buildEmbedder`),
  `packages/mcp-server/src/suggester/llm.ts`
