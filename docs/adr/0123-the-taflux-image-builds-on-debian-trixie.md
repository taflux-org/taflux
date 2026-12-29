# ADR 0123 — The taflux image builds on Debian trixie, like the PostgreSQL image

## Status

Accepted and decided by the user, 2026-12-29. Replaces point 2 of
[ADR 0089](0089-node-26-pnpm-installed-by-npm-on-debian-bookworm.md).

## Context

[ADR 0089](0089-node-26-pnpm-installed-by-npm-on-debian-bookworm.md) kept
Debian bookworm for the Node stages of the `Dockerfile`, so that Node and the
operating system would not change at once. Node 26 has been running since then.

- **The git of bookworm is 2.39.** It does not check a tree object before it
  writes it, so taflux commits through git's index, the slower way
  ([ADR 0062](0062-commit-ohne-den-index-von-git.md)): with 100 000 files, a
  commit takes about 188 instead of 90 ms. The server in the image says so at
  its start, and administrators see a message in the editor.
- **The tests ran with another git than the server.** The stage `verify` stands
  on the PostgreSQL image, on trixie with git 2.47. What it tests is the faster
  way, but the image that comes out of it took the slower one.

## Decision

Both Node stages of the `Dockerfile` build on **`node:26-trixie-slim`**, the same
Debian as the PostgreSQL image. Node itself stays in the same version.

## Considered Options

- **git from bookworm-backports:** changes only git, but leaves two versions of
  Debian in one build, and one more source of packages.
- **Staying on bookworm:** no work. Nothing breaks, but the tests keep checking
  another way of committing than the one in use.

## Consequences

- The tests and the server use the same git.
- `scripts/images.sh` follows `node:26-trixie-slim`, and a test fails if the Node
  image and the PostgreSQL image stand on different versions of Debian. If the
  PostgreSQL image moves to the next Debian, both move together.
- The images must be built again. Knowledge base and database do not change.

## References

- `Dockerfile`, `scripts/images.sh`,
  `packages/mcp-server/test/images-pinned.test.ts`
- Versions of git in Debian: <https://sources.debian.org/patches/git>
