# ADR 0083 — The cloud endpoint runs on a host of its own; the inside fetches its inbox and its count requests over HTTPS

## Status

Accepted and decided by the user, 2026-12-12

## Context

The cloud endpoint (`taflux-cloud`) is the server agents in the cloud talk
to. Today it runs with everything else in Docker Compose on one machine.
The goal is a host of its own in a DMZ (demilitarized zone: a network
segment between the internet and the internal network). A firewall between
the DMZ and the internal network allows only connections opened from
inside ([ADR 0031](0031-cloud-endpunkt-ohne-geschlossenen-bestand.md)).

Two of the connections across the boundary are not connections today but
shared files. They work only because both sides run on the same Docker
host ([`entwurf/cloud-endpoint-own-host.md`](../entwurf/cloud-endpoint-own-host.md#tfx-067866f),
connections C1 and C4):

- **The inbox (C1).** An agent's new note is a commit in the endpoint's
  own small git repository, the inbox. The editor backend, inside, fetches
  from it every 10 s over a shared folder (`file://`,
  `packages/mcp-server/src/inbox/takeover.ts`, `fetch`) and writes each new
  note anew into the main repository, in quarantine, trusting nothing of
  its header.
- **The count requests (C4).** An endpoint that may search
  (`cloud_access: read_write`) appends one line per search to a file,
  `count-requests.jsonl`. The index service, inside, reads it every 0.5 s,
  counts in the closed database what the search withheld and writes only
  the number into the endpoint's database
  (`packages/mcp-server/src/indexer/deferred-counts.ts`).

A third question was whether the DMZ host needs a model server (the
service that computes embeddings and reranks). An endpoint that searches
needs one: every search turns the question into a vector
(`packages/retrieval/src/postgres-index.ts`, `embed([q], "query")`). For an
endpoint that only writes (`write_only`, the default) a throwaway test
gave: it calls the model in exactly one case. When an agent names a type
the vocabulary does not know, the server proposes similar known types and
lets the model compare the words (`proposeTerm`,
`packages/knowledge-store/src/vocab-proposal.ts`). Without a model the same
function compares the letters only (trigrams: sequences of three
characters); the write succeeds either way.

### Out of Scope

- How the hosts are set up and kept up to date (the tool for it, the
  firewall rules, the certificates) is not part of this decision; it is a
  decision of its own.
- Several endpoints for the same trust space are not part of this
  decision: each DMZ endpoint serves one trust space.
- How the endpoint checks its callers' tokens is not changed by this
  decision: it reaches the identity provider outward.

## Decision

1. **The inbox as a `git bundle` over HTTPS.** A `git bundle` is one file
   that holds commits and that git can fetch from like from a repository.
   The cloud endpoint hands out the new commits of its inbox as such a
   file, on a route protected by a token. The editor backend fetches the
   file, checks it with `git bundle verify` and fetches from it into its
   own bare copy, as it does from the folder today. No SSH server and no
   git web service on the DMZ host.
2. **The count requests over HTTPS.** The index service asks the cloud
   endpoint for the lines of the request log on a route protected by a
   token. The endpoint's database stays read-only for the endpoint.
3. **No model for an endpoint that only writes.** Under `write_only` the
   server gives the type proposal no embedder; it compares letters only.
   So a DMZ host whose endpoint only writes needs no model server. An
   endpoint under `read_write` gets a model server of its own on the DMZ
   host; the models and their versions must match those inside, or the
   endpoint refuses the database.
4. **What the editor backend asks for.** It sends the commit it
   already has (`have`). The endpoint answers:
   - nothing (status 204) if `have` is its newest commit;
   - a bundle with only the newer commits if `have` is an ancestor of its
     newest commit;
   - a bundle with the whole history otherwise (an unknown `have`, or the
     first request).
   A bundle above a size limit is refused and logged; the takeover today
   refuses single notes above 256 KB in the same way. It asks every 10 s;
   `TAFLUX_INBOX_POLL_SECONDS` changes the interval.
5. **One token per reader.** The editor backend gets a token of
   its own for the bundle (`TAFLUX_INBOX_FETCH_TOKEN_<NAME>`). The index
   service keeps its token (`TAFLUX_INBOX_TOKEN_<NAME>`) for the removal of
   taken-over files and uses it for the count requests too. Whoever steals
   the editor backend's token can read the inbox but cannot remove files
   from it.
6. **The folder stays possible.** A source may still be a path,
   as today, for Compose on one machine (the demo); an `https://` address
   selects the new way. The same holds for the request log.
7. **TLS on every connection between the hosts.** `sslmode=verify-full`
   for the index service's connection to the endpoint's database, HTTPS for
   all routes.

## Considered Options

- **`git fetch` over SSH** (the draft's recommendation): the DMZ host runs
  `sshd`, restricted to git (`git-shell`), and the firewall opens port 22
  from inside. Rejected by the user: no SSH server in the DMZ, because of
  past vulnerabilities such as «regreSSHion» (2024); one protocol and one
  firewall rule fewer outweigh the extra code on both sides.
- **`git fetch` over HTTPS with `git http-backend`:** a second web service
  on the DMZ host whose only job is git; misconfigured, it also accepts
  pushes. Rejected.
- **The endpoint writes the count requests into a table of its own
  database:** the endpoint's database role, read-only today, would need
  write rights. Rejected.
- **A model bridge in the DMZ that forwards to the model servers inside:**
  a connection from the DMZ inward. Excluded by the goal.
- **No model under `write_only` by configuration only** (the embedder
  points nowhere): behind a firewall that drops packets instead of refusing
  them, every unknown type would wait until the connection times out.
  Rejected.

## Consequences

- The DMZ host offers one HTTPS port to the inside and nothing else; the
  firewall needs no rule from the DMZ inward.
- The editor backend still unpacks git objects written in the DMZ. This
  risk is the same as with SSH; `git bundle verify` and the takeover, which
  writes each note anew in quarantine, stay the defence.
- An agent that names an unknown type at an endpoint that only writes gets
  proposals by spelling only, no synonyms with other letters.
- The count requests arrive with the delay of one HTTPS request; the
  endpoint still waits at most 2 s for its number.

## References

- [`entwurf/cloud-endpoint-own-host.md`](../entwurf/cloud-endpoint-own-host.md)
- [ADR 0031](0031-cloud-endpunkt-ohne-geschlossenen-bestand.md)
- `packages/mcp-server/src/inbox/takeover.ts`,
  `packages/mcp-server/src/inbox/remover.ts`,
  `packages/mcp-server/src/indexer/deferred-counts.ts`,
  `packages/mcp-server/src/operations/type-decision.ts`,
  `packages/knowledge-store/src/vocab-proposal.ts`
