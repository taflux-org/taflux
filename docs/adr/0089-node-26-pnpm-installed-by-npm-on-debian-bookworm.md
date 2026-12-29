# ADR 0089 — taflux runs on Node 26; the image installs pnpm with npm in the version `packageManager` names, on Debian bookworm

## Status

Accepted and decided by the user, 2026-12-15. Point 2 replaced by
[ADR 0123](0123-the-taflux-image-builds-on-debian-trixie.md): Debian trixie.

## Context

taflux ran on Node 22: `engines` in `package.json` (`>=22.12 <23`),
`@types/node` 22 in every package, `node:22-bookworm-slim` in both Node
stages of the `Dockerfile`, Node 22 in the CI.

- Node 26 is an LTS release (long-term support, security fixes until April
  2029). Node 22 receives fixes for a shorter time.
- New major versions of the tool chain ask for a newer Node than 22.12:
  `tsup` 9 needs `^22.18.0`, `jsdom` 31 `^22.22.2`, each or 26 and up.
  Updating them on Node 22 would have meant raising the lower bound now and
  again for Node 26.
- Node 25 and later no longer ship Corepack. The `Dockerfile` installed pnpm
  with `corepack prepare pnpm@9.15.9`, and the stage `verify` called pnpm
  through Corepack.
- The stage `verify` copies the Node binary from the first stage into the
  PostgreSQL image (`postgres:18-trixie`, Debian with glibc) and runs
  typecheck, lint, the tests and the leak test there.
- The Mac and the CI use pnpm 9.15.9, the version `packageManager` in
  `package.json` names. A different pnpm can resolve the lock file
  differently.

### Out of Scope

- Which major version of pnpm taflux uses.
- Which TypeScript version type-checks the code.

## Decision

1. taflux runs on **Node 26**: `engines` `>=26.15 <27`, `@types/node` 26,
   Node 26 in the CI, `26` in `.nvmrc`. Without `.nvmrc`, a shell hook of
   nvm that switches the version on every `cd` sets the default version
   again in this folder, and `pnpm install` and the checks run on whatever
   Node that is.
2. Both Node stages of the `Dockerfile` build on **`node:26-bookworm-slim`**.
3. The image installs pnpm with **`npm install -g`**, in exactly the version
   that `packageManager` in `package.json` names; the `Dockerfile` reads it
   from there. The stage `verify` takes pnpm with the copied global
   `node_modules` and links `pnpm` to it. Corepack is no longer used.

## Considered Options

- **Corepack installed from npm** (`npm install -g corepack`, then
  `corepack prepare` as before). Rejected: one more tool that does nothing
  here but install one other tool.
- **The pnpm version written into the `Dockerfile`** (`npm install -g
  pnpm@10`). Rejected: the version would stand in two places, and the image
  could install a different pnpm than the Mac and the CI use.
- **`node:26-alpine`.** Rejected: Alpine uses musl instead of glibc. A Node
  binary built for musl does not start in the PostgreSQL image, where
  `verify` runs every check.
- **`node:26-trixie-slim`**, the same Debian as the PostgreSQL image.
  Rejected for now: it would change Node and the operating system at once.
  A binary from bookworm runs on the newer trixie.

## Consequences

- The version of pnpm is changed in one place for the image:
  `packageManager`. The CI still names it in `ci.yml` (`pnpm/action-setup`).
- The layer that installs pnpm is rebuilt whenever `package.json` changes;
  that costs a few seconds.
- The stage `verify` copies only the Node binary into the PostgreSQL
  image, not the system libraries it needs. Node 26 needs `libatomic.so.1`,
  so `verify` installs `libatomic1`. A later Node that needs a further
  library fails there in the same way, with exit code 127.
- Revisit when Node 26 leaves LTS, when the PostgreSQL image moves to a
  Debian that a bookworm binary no longer runs on, or when taflux moves to
  another major version of pnpm.

## References

- `Dockerfile` (stages `deps`, `verify`, `runtime`), `package.json`
  (`engines`, `packageManager`), `.nvmrc`, `.github/workflows/ci.yml`.
- Node.js releases: <https://nodejs.org/about/releases/>; Corepack no longer
  distributed from Node.js 25: <https://nodejs.org/docs/latest-v25.x/api/corepack.html>.
- `tsup` 9 and `jsdom` 31: `engines` on npm.
