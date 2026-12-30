# ADR 0127 — taflux has one version, in one place, after Semantic Versioning, with alpha and beta

## Status

Accepted and decided by the user, 2026-12-30

## Context

The five `package.json` files said `0.1.0`, the server and the editor said
`0.2.0` in their code, and no Git tag existed. Nobody could say which state an
installation runs.

The four packages are built and installed together. None is published.

### Out of Scope

- The version of the note format (`taflux-okf/…`). It counts on its own.
- Publishing packages or images.

## Decision

1. **One version for all of taflux, only in the `package.json` at the top.** The
   packages have none. Server and editor take it over when they are built.
2. **Semantic Versioning 2.0.0**, with `-alpha.N` and `-beta.N` before a
   version is finished.
3. **The first version is `0.3.0-alpha.1`.** *Why:* the server already announced
   `0.2.0`, and a version must not go backwards.
4. **Every version has a Git tag on `main`**, `v` and the version.

## Considered Options

- **A file `.version`.** Rejected: pnpm needs `package.json` anyway, so there
  would be two places.
- **The same version in every package, checked by a test.** Rejected: five
  places to change, for packages nobody installs alone.
- **A version of its own for each package.** Rejected for the same reason.
- **The version from the Git tag at build time.** Rejected: the Docker build has
  no Git history (`.dockerignore`).

## Consequences

- A new version changes one line.
- If a package is published one day, it needs a version again.

## References

- `package.json`, `packages/mcp-server/src/version.ts`,
  `packages/editor/src/lib/mcp-client.ts`
- Test: `packages/mcp-server/test/version.test.ts`
- Semantic Versioning 2.0.0: <https://semver.org/spec/v2.0.0.html>
