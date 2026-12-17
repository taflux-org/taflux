# Draft: The cloud endpoint on a host of its own, in a DMZ

*Draft of 2026-12-01, from a conversation with the user. Nothing is built. The questions in §5 are decided, §5.1 differently from
its recommendation; the decisions are listed in §8 and recorded in
[ADR 0083](../adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md)
and [ADR 0084](../adr/0084-hosts-set-up-with-compose-cloud-init-and-scripts.md) (§5.8).
§3 and §6 follow the decisions; §5 keeps the options as they were weighed. It builds on
[ADR 0031](../adr/0031-cloud-endpunkt-ohne-geschlossenen-bestand.md)
(the cloud endpoint holds no closed knowledge, connections only from inside
out) and on
[`../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md`](../graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-9a4acd9),
§2.12 «Verbindungen nur von innen nach aussen». A decision would go into a
new ADR.*

<a id="tfx-03e1bb2"></a>
## 1. Goal

Today the whole stack runs in Docker Compose on **one** machine. The cloud
endpoint (`taflux-cloud`, the server an agent in the cloud talks to) sits in
the Docker network `dmz`; everything else sits in the network `taflux`
(called «inside» in the earlier draft). Both networks are `internal: true`
(no route to the internet).

The goal of this draft:

- The cloud endpoint, its database (`postgres-cloud`) and its gateway run on
  a **separate host** in a DMZ (demilitarized zone: a network segment
  between the internet and the internal network, reachable from both, from
  which the internal network is not reachable).
- A firewall between the DMZ and the internal network allows **only
  connections opened from inside**. There is no rule for a connection opened
  from the DMZ.
- **Several sources**: more than one filtering endpoint (for example one per
  trust space, or one per DMZ host) can deliver new notes to the inside.
- Rolling it out is a job for configuration management, not for hand
  work. How: §5.8.

**Out of scope:** the Ansible playbooks themselves; high availability (two
DMZ hosts for the same endpoint behind a load balancer); protection zones
with separate knowledge bases (that is
[`separate-repositories-joint-queries.md`](separate-repositories-joint-queries.md)).

<a id="tfx-067866f"></a>
## 2. Every connection across the boundary today (checked 2026-12-01)

The table lists WHO opens a connection, to WHOM, by WHICH means, and whether
it survives a separate host unchanged. «Inside» means the network `taflux`.

| # | Who opens it | Target | Means today | Separate host? |
| --- | --- | --- | --- | --- |
| C1 | editor backend (`taflux-editor`, inside) | inbox repository of the cloud endpoint | shared Docker volume `inbox-cloud`, mounted read-only; `git fetch` over `file://` every 10 s (`inbox/takeover.ts` lines 145, 203–232; `compose.yaml` lines 150–158) | **no**: there is no shared volume between hosts |
| C2 | indexer (`taflux-indexer`, inside) | database `taflux_cloud` on `postgres-cloud` | TCP 5432 (`compose.yaml` line 302) | yes, it is a network connection already |
| C3 | indexer | `POST /inbox/remove` on the cloud endpoint | HTTP with a token, 5 s timeout, only the status code counts (`inbox/remover.ts` line 176; `http.ts` line 629) | yes |
| C4 | indexer | count requests of the cloud endpoint | shared Docker volume `cloud-state`, mounted read-only; the indexer reads the file `count-requests.jsonl` every 0.5 s (`indexer/deferred-counts.ts` lines 19–37, 275; `compose.yaml` lines 305, 319) | **no** |
| C5 | cloud endpoint | model bridge `models` (embeddings, reranker) | HTTP; the container `models` hangs in both networks (`compose.yaml` line 399) | **open**: the model servers run inside today |
| C6 | cloud endpoint (only with `compose.idp.yaml`) | Identity Provider (IdP, here Rauthy) | HTTPS for the discovery document and the signing keys of the tokens (`auth/oidc.ts` line 210); Rauthy hangs in both networks (`compose.rauthy.yaml` lines 44–52) | **open**: the IdP runs inside today |
| C7 | agent in the cloud | cloud endpoint | via `gateway-cloud` (`compose.yaml` line 362) | yes |

Two findings:

- **C1 and C4 are files, not connections.** They work only because both
  sides run on the same Docker host. They are the two places that need a
  code change.
- **C5 and C6 are connections opened from the DMZ toward the inside.** In
  Compose they look harmless, because the container in the middle (`models`,
  `rauthy`) hangs in both networks and forwards only a few paths. On separate
  hosts each of them would need a firewall rule from the DMZ inward, which is
  exactly what the goal excludes.

<a id="tfx-0c3b204"></a>
## 3. Target picture

```
            internet / agents
                   │
        ┌──────────▼───────────── DMZ host ─────────────────┐
        │ gateway-cloud → taflux-cloud      postgres-cloud   │
        │                 (inbox repo,      (taflux_cloud)   │
        │                  /state)                           │
        │ [model server, only under read_write]              │
        └──────▲────────────────────────────▲───────────────┘
   firewall:   │ 5432 (TLS)                 │ 443 (HTTPS)
   only from   │                            │
   inside      │                            │
        ┌──────┴────────────────────────────┴─ internal ─────┐
        │ taflux-indexer        taflux-editor    postgres     │
        │ (C2, C3, C4)          (C1)             (closed)     │
        └────────────────────────────────────────────────────┘
```

Firewall rules, all opened from inside:

| Rule | From | To | Port | For |
| --- | --- | --- | --- | --- |
| F1 | indexer | `postgres-cloud` | 5432 (TLS) | C2 |
| F2 | indexer | cloud endpoint | 443 | C3 and C4 (§8, points 1 and 2) |
| F3 | editor backend | cloud endpoint | 443 | C1, the inbox as a `git bundle` (§8, point 1) |

From the DMZ to the inside: **no rule**.

<a id="tfx-122c30b"></a>
## 4. What stays as it is

- `create_section` on the cloud endpoint writes into its own inbox
  repository, every section in quarantine (`operations/create-section.ts`
  lines 384–405, 586–594). Nothing changes there.
- The takeover (the editor backend writes each new note anew into the main
  repository, in quarantine, trusting nothing of the file's state) stays
  the same (`inbox/takeover.ts` lines 44–66). Only the way it gets the
  commits changes.
- The indexer keeps writing `taflux_cloud` (C2) and keeps asking for the
  removal of taken-over files (C3).

<a id="tfx-18c2a46"></a>
## 5. Open questions

Each question has at least two approaches and a recommendation.

<a id="tfx-1b6ef56"></a>
### 5.1 How does the inbox repository get inside? (C1)

Today the editor backend checks with `existsSync` that the local path
exists and fetches with a fixed `file://` URL (`inbox/takeover.ts`
lines 209–231). Whatever replaces it, two safety properties of today must
hold: git on the inside runs `upload-pack` on the far side (made for
untrusted repositories), and the commits land in a bare copy owned by the
editor backend, never in a working tree.

- **A. `git fetch` over SSH, opened from inside.** The DMZ host runs `sshd`;
  the user that owns the inbox repository has `git-shell` as its login shell
  (it can run nothing but git's own commands), and the key of the editor
  backend is limited further with a `command=` entry in `authorized_keys`.
  The source in `TAFLUX_INBOX_SOURCES` becomes a URL
  (`cloud=ssh://inbox@dmz-host/srv/inbox`). The editor backend pins the
  host key (`StrictHostKeyChecking=yes`, own `known_hosts`) and allows only
  the SSH protocol (`protocol.allow=never`, `protocol.ssh.allow=always`).
  *Cost:* a small code change in `takeover.ts` (accept a URL, skip the
  `existsSync` check for it), an SSH key per source, `sshd` on the DMZ host.
- **B. `git fetch` over HTTPS (smart HTTP, `git http-backend` behind the
  gateway).** Read-only, with a token. *Cost:* the same code change, plus a
  second web service on the DMZ host whose only job is to serve git; a
  misconfigured `http-backend` can also accept pushes.
- **C. A `git bundle` file.** The cloud endpoint writes a bundle file after
  each commit; the inside fetches the file (over SSH or HTTPS) and checks it
  with `git bundle verify` before fetching from it. *Cost:* more code on both
  sides; the inside still unpacks objects written by the DMZ, so the gain
  over A is small.

**Recommendation: A.** SSH with `git-shell` is the narrowest service git
offers, and the firewall needs one port opened from inside.

<a id="tfx-21d9c87"></a>
### 5.2 How do the count requests get inside? (C4)

A count request is one line the cloud endpoint appends per search to its own
log, so that the indexer can count in the closed database what the filtering
space withheld, and write only the number back into `taflux_cloud`
(`indexer/deferred-counts.ts` lines 19–37). The endpoint waits at most 2 s
for that number (`COUNT_WAIT_MS`, line 57); the indexer reads the log every
0.5 s (`COUNT_POLL_MS`, line 59). As far as I read the code, only an endpoint
under `read_write` searches and so writes such requests; this is not
verified.

- **A. The indexer pulls the log over HTTPS.** A new route on the cloud
  endpoint, `GET /counts/requests?after=<offset>`, protected by a token like
  `POST /inbox/remove` (C3). The indexer asks every 0.5 s over the same rule
  F2. *Cost:* one route, one client; the 2 s budget holds on a LAN.
- **B. The cloud endpoint writes the requests into a table of its own
  database.** The indexer is connected there anyway (C2). *Cost:* the cloud
  endpoint's database role, today read-only (`docker/postgres/roles.sh`
  lines 5–11), needs `INSERT` on one table. That weakens a rule that today
  holds without exception: the endpoint writes nothing into a database.
- **C. Same channel as the inbox (SSH).** The indexer reads the file over
  SSH (`tail` behind a forced command). *Cost:* a second key and a second
  forced command; polling every 0.5 s over SSH is clumsy.

**Recommendation: A.** It keeps the endpoint's database read-only and needs
no new port.

<a id="tfx-276da00"></a>
### 5.3 Where does the cloud endpoint get its embeddings? (C5)

To search, the endpoint turns the question into a vector, with the same
model the indexer used, or the endpoint refuses the database (comment in
`bin/indexer.ts` lines 36–37). Whether an endpoint under `write_only` calls
the model at all is not checked; `server.ts` builds an embedder in every
case (line 522).

- **A. A model server of its own on the DMZ host** (or in the DMZ). *Cost:*
  hardware for the embedding model and the reranker; the model files and
  versions must match the inside.
- **B. A model bridge in the DMZ that forwards to the model servers
  inside.** *Cost:* a connection from the DMZ inward. Excluded by the goal.
- **C. A hosted embedding API outside.** *Cost:* every question an agent
  asks leaves the company as text; the indexer must use the same API, so
  every note admitted to any space goes there as well.
- **D. None under `write_only`**, if the check above shows that a
  write-only endpoint never calls the model.

**Recommendation: A for `read_write`; check D first** (one throwaway test).
If D holds, a write-only DMZ host needs no model at all.

<a id="tfx-3212f7a"></a>
### 5.4 Where does the cloud endpoint check the tokens of its callers? (C6)

With `compose.idp.yaml` the endpoint reads the IdP's discovery document and
its signing keys (JWKS, JSON Web Key Set) to check each caller's token.

- **A. The IdP is reachable from the DMZ by its own nature**: an external
  IdP (Entra ID, Google), or the company's IdP published for external users
  anyway. *Cost:* none in taflux; the DMZ needs a rule outward to the IdP,
  not inward.
- **B. The inside pushes the JWKS to the DMZ host** (Ansible or the indexer,
  on a schedule). The endpoint reads the keys from a file. *Cost:* code for
  a static key source; a key rotation at the IdP breaks the sign-in until
  the next push.
- **C. A proxy in the DMZ to the IdP inside, for the two paths only.**
  *Cost:* a connection from the DMZ inward. Excluded by the goal.

**Recommendation: A.** Agents in the cloud must reach the IdP to get a token
anyway; the IdP is therefore already outside the internal network.

<a id="tfx-3ac2313"></a>
### 5.5 Several sources

Several inboxes work today, by configuration only: `TAFLUX_INBOX_SOURCES`
takes a list (`inbox/takeover.ts` line 123), the removal and the count
requests are configured per name (`TAFLUX_INBOX_REMOVE_<NAME>`,
`TAFLUX_COUNT_REQUESTS_<NAME>`, `bin/indexer.ts` lines 70–89). The name of a
source is the name of a trust space (`inbox/takeover.ts` line 72). Not
checked: whether two inboxes for the **same** trust space work.

- **A. One trust space per DMZ endpoint.** Two DMZ hosts mean two trust
  spaces, each with its own database. *Cost:* none in code; a second
  database even when the two spaces admit the same.
- **B. The source name names the endpoint, not the space.** The trailer
  `Taflux-Inbox: <name>:<path> <blob>` and the quarantine owner carry the
  endpoint name; the space comes from configuration. *Cost:* changes in
  takeover, remover and the quota per client.

**Recommendation: A** until a second endpoint for the same space is really
needed.

<a id="tfx-3b7772a"></a>
### 5.6 How is the separation proven?

`docker/check-separation.sh` opens TCP connections from inside the
`taflux-cloud` container and expects them to fail (to the closed
PostgreSQL, the indexer, the editor backend, the local endpoint) or to
succeed (its own database). It assumes one Docker host.

- **A. The same probe, run on the DMZ host by Ansible**, against the
  internal addresses. Plus the counter-check, as today.
- **B. A check of the firewall rules themselves** (the rule set exported
  and compared with the table in §3).

**Recommendation: A and B.** A proves what a break-in could reach; B
catches a rule that is too wide but happens not to be used yet.

<a id="tfx-41fcdc7"></a>
### 5.7 Encryption on the wire

In Compose, C2 and C3 run without TLS inside a Docker network. Between hosts
they cross a real network.

- **A. TLS everywhere:** `sslmode=verify-full` for C2, HTTPS through the
  gateway on the DMZ host for C3 (and §5.2 A), SSH for C1.
- **B. A VPN tunnel between the hosts** (WireGuard), plain protocols inside
  it. *Cost:* the tunnel is one more component that must itself only be
  opened from inside.

**Recommendation: A.** Every connection then carries its own check of the
far side.

<a id="tfx-409bfb4"></a>
### 5.8 How are the hosts set up and kept up to date?

The goal (§1) named Ansible without weighing it. One finding first:
Ansible pushes its changes over SSH, so the DMZ host would need an SSH
server after all, which §8 point 1 rules out for the inbox. Whatever tool
is chosen must answer how an administrator reaches the DMZ host at all
(updates, logs).

- **A. Ansible over SSH, SSH limited:** `sshd` only for the administrators'
  host, key only, the firewall rule only from that host, possibly switched
  on only for maintenance. *Cost:* an SSH server in the DMZ, the risk §8
  point 1 wanted to avoid, smaller but not gone.
- **B. Replace instead of change (immutable host):** an image of the DMZ
  host (operating system, Compose files, configuration) is built inside,
  for example with Packer, and the running host is replaced by a new one
  through the virtualisation platform; first settings through cloud-init.
  No SSH server. *Cost:* needs a virtualisation platform with an
  interface; every change is a new image.
- **C. The DMZ host pulls:** it fetches signed container images and
  configuration from a registry in the DMZ, which the inside fills
  (a connection from inside out). *Cost:* a registry in the DMZ and a
  service on the host that pulls; logs must still get out.
- **D. Scripts and a written procedure, by hand at the console:** the
  least to build, for one or two hosts. *Cost:* hand work, the very thing
  §1 wanted to avoid; errors are not repeatable.

<a id="tfx-571255f"></a>
## 6. What changes

**Code** (small):

1. A route on the cloud endpoint that hands out the new commits of its
   inbox as a `git bundle`, with a token; in `inbox/takeover.ts` a source
   may be an `https://` address: the editor backend fetches the file,
   checks it with `git bundle verify` and fetches from it (§8, point 1).
2. A route `GET /counts/requests` on the cloud endpoint and a client in the
   indexer instead of the file read in `deferred-counts.ts` (§5.2 A).
3. Under `write_only` the type proposal gets no embedder (§8, point 3).
4. Tests: the bundle route refuses a request without the token and serves
   one with it; a file that fails `git bundle verify` is not fetched from,
   a valid one is; the count route refuses a request without the token and
   serves one with it; under `write_only` no request reaches the model
   server, under `read_write` it does (both sides of each rule in the same
   test, [`arbeitsweise.md`, «Umgang mit Tests»](../arbeitsweise.md#tfx-277dd97)).

**Configuration and operations** (§5.8, ADR 0084):

- Compose split into one file per host (DMZ, inside).
- Firewall rules F1 to F3, nothing inward.
- A model server on the DMZ host only for an endpoint under `read_write`.
- TLS certificates for `postgres-cloud` and the gateway.
- The separation check of §5.6.
- Description in [`betrieb-container.md`](../betrieb-container.md).

<a id="tfx-5b15717"></a>
## 7. Effort (estimated, not measured)

Small to medium. The code changes in §6 are two places plus tests and an
ADR. The larger part is operations: the playbooks, certificates, keys and
the model server.

<a id="tfx-5ceb6ba"></a>
## 8. Decisions

1. **Inbox transport (§5.1).** Decided: a variant of **C** over HTTPS,
   without SSH. The cloud endpoint hands out its new commits as a
   `git bundle` file through the same channel as the count requests
   (§5.2 A): HTTPS with a token, on a port only the inside reaches. The
   editor backend checks the file with `git bundle verify` before it
   fetches from it. No `sshd` and no `git http-backend` on the DMZ host;
   rule F3 falls away. Why not A: the user would rather not run an SSH
   daemon on the DMZ host (past vulnerabilities such as «regreSSHion»,
   2024); one protocol and one rule fewer outweigh the extra code on both
   sides. Unpacking objects that come from the DMZ stays the same risk as
   with A.
2. **Count requests (§5.2).** Decided as recommended: **A**, the indexer pulls them
   over HTTPS from a new route; the endpoint's database stays read-only.
3. **Models in the DMZ (§5.3).** Decided as recommended: first a throwaway test
   whether `write_only` calls the model; then **A** (own model server) for
   `read_write` only. The throwaway test showed one call under
   `write_only`: the proposal for an unknown type. Decided: under
   `write_only` that proposal gets no embedder and compares letters only
   (**D**), so a write-only DMZ host needs no model server.
4. **IdP (§5.4).** Decided as recommended: **A**, an IdP the DMZ reaches outward.
5. **Several sources (§5.5).** Decided as recommended: **A**, one trust space per
   DMZ endpoint, no code change.
6. **Proof of separation (§5.6).** Decided as recommended: **A and B**.
7. **Encryption (§5.7).** Decided as recommended: **A**, TLS on every
   connection (without SSH, point 1).
8. **Setting up the hosts (§5.8).** Decided: Docker Compose, cloud-init
   and scripts (at Infomaniak with the OpenStack command line tool), no
   Ansible for now. The DMZ host is replaced, not changed, also on own
   machines, without SSH (**B**). Rootless Docker and hardened Compose
   files on every host in operation. Recorded in ADR 0084.
