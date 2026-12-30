# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it
privately on GitHub (*Security* → *Report a vulnerability*) or write to
**security@taflux.ch**, with a description and, if you can, the steps to
reproduce it. We answer within a week.

## Known limitations

taflux decides who may read and change knowledge, and which trust space
(local or cloud) may receive which section. These limits are known and
documented on purpose, so nobody mistakes them for guarantees.

- **Only the taflux server may write to the git repository.** Roles per
  bundle, the four-eyes rule and the record of who last changed a section
  (`last_change`) are enforced by the server. Anyone who commits to the
  repository directly, outside taflux, bypasses them. Restrict write access to
  the repository to the server's account.
- **The four-eyes rule (`four_eyes`) covers confirming a section and
  approving an exception.** It does not cover confirming an edge between
  two sections or retiring a rule: one person may do these alone.
- **`everyone` means every known person.** Since ADR 0051 taflux runs only
  with a known person: signed in at an identity provider (OIDC), Dev-Login
  in development, or single-person mode. The one exception is the
  write-only endpoint (for example a customer portal): it reads nothing,
  and what it writes waits in quarantine until a person releases it.
- **Use single-person mode for a demo or a test only.** In this mode
  (`TAFLUX_SINGLE_PERSON_*`) nobody signs in: whoever reaches a port of
  taflux works as the person named in the server's configuration. An agent
  endpoint acts on her behalf and reads everything she may read; it never
  confirms. The ports listen on `127.0.0.1` only. For a team, or for any
  setup reachable from another machine, sign in at an identity provider
  with OIDC (`compose.idp.yaml`, [Connect an identity provider](docs/technical/guides/connect-an-identity-provider.md)). An agent
  endpoint that should see less than the person gets a person of its own,
  a system user such as `claude-agent` with its own group
  (`TAFLUX_AGENT_PERSON_*` in `.env.example`).
- **Classification of a request is advisory.** The check that suggests a
  profile before a session (`/classify`) helps the agent host choose; it is
  not a security boundary. The boundary is the trust space: what a space
  does not admit never enters its index.
- **Omission figures are estimates.** When a search leaves sections out,
  taflux reports how many it found by a relevance check; there may be more.
  An export reports how many sections it left out and why
  (`x-taflux-state.omitted`), which tells its reader that something was left out.
- **What agents received is recorded only if you switch it on.** By default,
  taflux cannot say after an incident what an agent had read. An encrypted
  log can record which sections it received; it is off by default, because it
  is about people ([Record what agents receive](docs/technical/guides/record-what-agents-receive.md)).
  What somebody searched for is never recorded
  ([ADR 0112](docs/adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md)).
- **Blind-written text in quarantine expires only when the expiry runs.**
  With Docker Compose the service `quarantine-expiry` runs it once a day
  (`TAFLUX_QUARANTINE_EXPIRY_AT`; see
  [Quarantine](docs/technical/runtime/quarantine.md#limits)). Without Docker Compose,
  schedule `taflux-expire-quarantine --root <knowledge base> --commit`
  yourself, for example daily with cron.
- **The development and demo setups start without TLS, and some sign in only
  by Dev-Login or single-person mode.** Their ports listen on `127.0.0.1`
  only. `compose.https.yaml` adds HTTPS to the setups with Docker Compose
  ([Set up HTTPS](docs/technical/guides/set-up-https.md)); it encrypts, but it
  does not ask who somebody is. The index service uses one shared
  token for all endpoints. Do not make these setups reachable from other
  computers, not even in an internal network, without HTTPS and an identity
  provider.
- **Restoring from backup has been rehearsed only once,** with a small demo
  setup and a backup in a folder, not from S3. The procedures for restic and
  pgBackRest are described in [Restore a backup](docs/technical/guides/restore-a-backup.md); test a
  restore with your own setup before you rely on it.
