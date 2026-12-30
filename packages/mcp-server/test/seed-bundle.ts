import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  bodyHash,
  composeHeader,
  type NoteState,
  parseDocument,
  type SectionState,
  serializeDocument,
  withHeader,
} from "@taflux/knowledge-store";

/*
 * What `makeBundle` (helpers.ts) starts from. In a file of its own, because
 * the global setup builds it before any test runs and must not load
 * helpers.ts, which needs Vitest's test context.
 */

const run = promisify(execFile);

/**
 * A note in the taflux-okf/1 format, composed exactly as the write path does
 * (canonical header, derived fields recomputed). Tests that seed a repository
 * by hand use it, so their fixtures pass the gate like written ones.
 */
export function noteText(args: {
  type?: string;
  title?: string;
  /** Markdown with `{#sec-…}` headings. */
  body: string;
  sections: (Partial<SectionState> & { id: string })[];
  defaults?: NoteState["defaults"];
  sources?: NoteState["sources"];
  proposed_location?: string;
  generated?: { by: string; at: string };
}): string {
  const front = [
    `type: ${args.type ?? "guideline"}`,
    ...(args.title ? [`title: ${JSON.stringify(args.title)}`] : []),
  ].join("\n");
  const base = parseDocument(`---\n${front}\n---\n\n${args.body.trim()}\n`);
  const note: NoteState = {
    sections: args.sections.map((s) => ({
      validity: "current",
      tier: "recommended",
      classification: "internal",
      curation: "human_only",
      ...s,
    })) as SectionState[],
    ...(args.defaults ? { defaults: args.defaults } : {}),
    ...(args.sources ? { sources: args.sources } : {}),
    ...(args.proposed_location ? { proposed_location: args.proposed_location } : {}),
  };
  return serializeDocument(
    withHeader(
      base,
      composeHeader(base, note, undefined, args.generated ?? { by: "human:seed", at: "2026-07-01T00:00:00Z" }),
    ),
  );
}

/** A human confirmation entry for `body` (a seeded, already-made review). */
export function confirmedBy(
  body: string,
  at = "2026-07-13T00:00:00Z",
  by = "human:mmuster",
): { by: string; at: string; hash: string } {
  return { by, at, hash: bodyHash(body) };
}

/**
 * The seeded note. The overview is confirmed by a human (an entry for its
 * exact text); the timeout is unconfirmed and loosened to human_on_doubt, so
 * the agent may maintain it — sec-a01f22 stays human_only and untouchable.
 *
 * One file, no sidecar.
 */
export const AUTH_OVERVIEW = "The auth service issues short-lived tokens.";
export const AUTH_TIMEOUT = "The client timeout is 30 seconds.";
export const AUTH_MD = noteText({
  type: "guideline",
  title: "Auth Service",
  body:
    `## Overview {#sec-a01f22}\n\n${AUTH_OVERVIEW}\n\n` + `## Timeout configuration {#sec-b1e8d4}\n\n${AUTH_TIMEOUT}`,
  defaults: { owner: "team-platform", review_interval: "3M" },
  sections: [
    {
      id: "sec-a01f22",
      tier: "informational",
      verified: [confirmedBy(AUTH_OVERVIEW)],
    },
    { id: "sec-b1e8d4", tier: "binding", curation: "human_on_doubt" },
  ],
});

export const VOCAB_MD = `---
type: schema
vocabulary:
  types:
    - type: guideline
      default_tier: recommended
      default_review_interval: 3M
      curation_cap: human_on_doubt
    - type: principle
      default_tier: binding
      description: A binding rule everything else follows from.
      synonyms: [grundsatz]
  tags: [security, onboarding]
  relations:
    - term: see_also
      reverse: see also
      description: Worth reading alongside this one.
      synonyms: [related]
---

## Terms
`;

/**
 * `schema/repo.md` for tests.
 * Confirming tests sign in as CONFIRMER instead.
 */
export const REPO_MD = `---
type: schema
company: Test AG
admins: [everyone]
---

## Repository
`;

/**
 * Makes `root` (an existing, empty folder) a git repository with a couple of
 * notes and one commit.
 */
export async function seedBundle(root: string): Promise<void> {
  const git = (args: string[]) =>
    run("git", ["-C", root, ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  await git(["init", "-q"]);
  // Local (repo-scoped) identity for the initial commit only; the server
  // supplies its own author via -c and must not depend on this.
  await git(["config", "user.name", "Seed"]);
  await git(["config", "user.email", "seed@example.test"]);
  await noHousekeeping(root);

  await mkdir(join(root, "internal", "guidelines"), { recursive: true });
  await writeFile(join(root, "internal", "guidelines", "auth-service.md"), AUTH_MD, "utf8");
  // A reserved file that list_notes must skip. Without frontmatter, since OKF
  // §8 only allows `okf_version` in a bundle-root index.md.
  await writeFile(join(root, "index.md"), "# Bundle\n", "utf8");
  await mkdir(join(root, "schema"), { recursive: true });
  await writeFile(join(root, "schema", "vocabulary.md"), VOCAB_MD, "utf8");
  // Every known person is admin here. A test about the admin role writes its
  // own repo.md.
  // Not REPO_MD itself: several tests write REPO_MD and commit it, which
  // needs a change to commit.
  await writeFile(
    join(root, "schema", "repo.md"),
    `${REPO_MD}\nSeeded by makeBundle: every known person is admin (ADR 0051).\n`,
    "utf8",
  );

  await git(["add", "-A"]);
  await git(["commit", "-q", "-m", "seed"]);
}

/**
 * Turns git's housekeeping off in this repository. In the background (`git
 * maintenance run --auto`, started after a commit since ADR 0062, not
 * awaited) it may still write into .git/objects while a test deletes the
 * folder: «ENOTEMPTY» in the cleanup (m4-namespaces.test.ts). Set in the
 * repository the tests copy, so every copy has it.
 */
export async function noHousekeeping(root: string): Promise<void> {
  await run("git", ["-C", root, "config", "gc.auto", "0"]);
  await run("git", ["-C", root, "config", "maintenance.auto", "false"]);
}
