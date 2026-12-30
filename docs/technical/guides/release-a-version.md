---
type: Guide
title: "Release a version"
description: "What the parts of a version number mean, what alpha and beta promise, and how to release a new version."
tags: [guide, development, version]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-30T21:00:00Z" }
x-doc-code:
  - package.json
  - packages/mcp-server/src/version.ts
  - packages/editor/src/lib/mcp-client.ts
---

# Release a version

**Goal:** Everybody can tell which state of taflux is running, and what a newer one changes for them.

## The number

taflux follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Server and editor always have the same
version, for example `0.3.0-alpha.1`:

| Part | Example | Goes up when |
| --- | --- | --- |
| first number | `0` | something that worked before no longer works without a change by the person who runs taflux |
| second number | `3` | there is something new, and everything from before still works |
| third number | `0` | only errors were corrected |
| stage | `alpha.1` | see below |

**As long as the first number is `0`, anything may change**, also when only the second number goes up.

What counts as «worked before»: the tools for agents, the settings in `.env`, the Compose files, and the files in the
knowledge base. The note format also has [a version of its own](../interfaces/note-format.md).

## Stages

| Stage | Example | Means |
| --- | --- | --- |
| alpha | `0.3.0-alpha.2` | Parts are missing. Everything may still change from one alpha to the next. For trying out. |
| beta | `0.3.0-beta.1` | Nothing new is added any more, only errors are corrected. For testing with a copy of real data. |
| finished | `0.3.0` | Tested. The next change gets a new number. |

The order is `0.3.0-alpha.1`, `0.3.0-alpha.2`, `0.3.0-beta.1`, `0.3.0`. After that, for example, `0.4.0-alpha.1`.

## Release a new version

1. **Change the number** in `package.json`, at the top of the repository. It stands nowhere else.
2. **Check:** run [all five checks](run-tests.md#all-five-checks).
3. **Commit**, for example `chore(release): 0.3.0-alpha.2`, and bring the commit to `main` with a pull request.
4. **Set the tag** on `main`, after the merge. Its name is `v` and the version:

   ```bash
   git switch main && git pull --ff-only
   version=$(node -p "require('./package.json').version")
   git tag -a "v$version" -m "taflux $version"
   git push origin "v$version"
   ```

Never move a tag that has been pushed. If something was wrong, release the next version.

## Find out which version is running

- **In the editor:** «Settings» → «Operational notices» → «Report for the developers» names the version of the server.
- **For an agent app:** the server names its version when the app connects (`serverInfo`).

## Decisions

- [ADR 0127](../../adr/0127-one-version-in-one-place-semantic-versioning-with-alpha-and-beta.md): one version, in one place

## See also

- [Change the code](change-the-code.md)
- [Run the tests](run-tests.md)
- [Update the dependencies](update-the-dependencies.md)
