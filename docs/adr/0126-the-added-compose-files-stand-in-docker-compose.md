# ADR 0126 — The added Compose files stand in docker/compose; compose.yaml stays at the top

## Status

Accepted and decided by the user, 2026-12-30

## Context

Every way of running taflux adds a Compose file of its own
([ADR 0115](0115-https-for-the-gateways-in-a-compose-file-of-its-own.md),
[ADR 0116](0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md)).
19 of them stood at the top of the repository, between the files a newcomer
looks for.

Docker Compose derives three things from the folder of the first file it is
given: where `.env` is, where paths such as `./bundle` begin, and the name of
the project, which is part of the name of every volume.

### Out of Scope

- What the files contain, and which ones are used together.
- The Compose files of a provider (`deploy/`).

## Decision

1. **`compose.yaml` stays at the top.** *Why:* it is the first file of every
   command that runs the inside. `.env`, the knowledge base, the backups and
   the names of the volumes stay as they are, also in existing installations.
2. **All others stand in `docker/compose/`, with their names unchanged.** Added
   to `compose.yaml`, their paths still begin at the top.
3. **`compose.dev.yaml` and `compose.auth.yaml` start alone.** Their paths begin
   at their own folder, and each one names its project.
4. **The files for a server of its own** (`compose.cloud-host*.yaml`,
   `compose.idp-host.yaml`) are copied there into one folder, with `.env` beside
   them. Their paths begin in that folder.

## Considered Options

- **Move `compose.yaml` too.** Rejected: every command would need
  `--project-directory .`. Whoever forgets it starts taflux with an empty
  knowledge base and new volumes, and it looks as if the data were lost.
- **`deploy/compose/`.** Rejected: `deploy/` holds what belongs to one provider,
  while these files read their settings from `docker/`.
- **`packages/`.** Rejected: it holds the source code, and the `Dockerfile`
  copies all of it into the image.
- **One file with profiles.** Rejected: Compose asks for the values of every
  service in a file, also of a profile that is off.

## Consequences

- `docker compose up` works as before. Commands with added files are longer.
- The first start of `compose.auth.yaml` under its own project name begins with
  an empty Rauthy. It is only for trying things out.
- A script that looks for Compose files must look in both places
  (`scripts/images.sh`).

## References

- `compose.yaml`, `docker/compose/`, `scripts/images.sh`,
  `deploy/infomaniak/deploy-app.sh`, `deploy/infomaniak/app/server.sh`
- Tests: `packages/mcp-server/test/images-pinned.test.ts`,
  `packages/mcp-server/test/deploy-infomaniak.test.ts`
