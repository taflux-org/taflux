import { mkdir, writeFile, readdir, rm, stat } from "node:fs/promises";
import { join, dirname } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import {
  setDeterministicRuntime,
  linkHref,
  setClock,
  resetRuntime,
  type FileSystemPort,
  type GitAuthor,
  type IndexPort,
} from "@taflux/knowledge-store";

import { BundleFileSystem } from "../fs-adapter.js";
import { SystemGit } from "../git-adapter.js";
import { loadBundleMap } from "../bundle-registry.js";
import { createSectionOp } from "../operations/create-section.js";
import { fileNoteOp } from "../operations/inbox.js";
import { importNoteOp } from "../operations/import-note.js";
import { setRelationOp, setRelationNoteOp, settleRelationOp } from "../operations/relations.js";
import { resolveContradictionOp } from "../operations/contradictions.js";
import {
  confirmSectionOp,
  requestReviewOp,
  setSectionStateOp,
} from "../operations/section-state.js";
import { writeSection } from "../operations/write-section.js";
import { setFileDefaultsOp } from "../operations/file-defaults.js";
import {
  attachSourceOp,
  processVerifyOp,
  reopenOp,
  reviewCycleOp,
} from "../operations/runs.js";
import { nowIso } from "@taflux/knowledge-store";
import type { Scenario, Step } from "./scenario.js";
import { KGI_SCENARIO } from "./fixture-ingenieurbuero.js";
import { writeArticles } from "./fachwissen.js";
import { runAttributed } from "../attribution.js";
import { authorFor } from "../auth/git-author.js";
import type { Actor, Person } from "@taflux/knowledge-store";

const run = promisify(execFile);

/** Where a fixture key lives once written. */
interface Located {
  file: string;
  id: string;
  type: string;
}

export interface DemoResult {
  root: string;
  commits: number;
  files: string[];
  sections: Record<string, Located>;
}

/**
 * Isolates git from the machine's own configuration, so two runs on two
 * machines produce the same commits: no global hooks, no signing, no
 * templates. Commit dates come from the library clock (SystemGit).
 *
 * No automatic housekeeping either (`gc.auto=0`, `maintenance.auto=false`):
 * after enough commits git starts `gc --auto` in the
 * background, and it repacks the objects while the next step reads them.
 * The large demo failed so: «fatal: bad object HEAD» in `git status`, then
 * «ENOTEMPTY» in `.git/objects/info` when the test cleaned up while the
 * housekeeping was still writing. The commits stay the same; only how git
 * stores them on disk differs.
 */
function isolatedGitEnv(author: Scenario["author"]): Record<string, string> {
  return {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "gc.auto",
    GIT_CONFIG_VALUE_0: "0",
    GIT_CONFIG_KEY_1: "maintenance.auto",
    GIT_CONFIG_VALUE_1: "false",
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name,
    GIT_COMMITTER_EMAIL: author.email,
  };
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays the fixture into `root` (which must not exist or be empty) through
 * the regular write paths, one commit per step. Deterministic: a fixed clock,
 * seeded ids and isolated git make two runs byte-identical.
 */
export async function generateDemo(
  root: string,
  scenario: Scenario = KGI_SCENARIO,
): Promise<DemoResult> {
  if ((await exists(root)) && (await readdir(root)).length > 0) {
    throw new Error(
      `${root} is not empty; use --force to delete and rebuild it`,
    );
  }
  await mkdir(root, { recursive: true });

  const saved: Record<string, string | undefined> = {};
  const env = isolatedGitEnv(scenario.author);
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  setDeterministicRuntime({
    start: new Date(scenario.start),
    seed: scenario.seed,
  });
  try {
    return await play(root, scenario);
  } finally {
    resetRuntime();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function play(root: string, scenario: Scenario): Promise<DemoResult> {
  const BUNDLES = scenario.bundles;
  const SCAFFOLD = scenario.scaffold;
  const STEPS = scenario.steps;
  const DEMO_BLIND_CLIENT = scenario.blindClient;
  await run("git", ["init", "-q", "-b", "main", root]);
  const fs = new BundleFileSystem(root);
  const git = new SystemGit(root);
  const demoAuthor: GitAuthor = scenario.author;
  const author = demoAuthor;

  /**
   * A step with `by` runs as that person (attribution.ts): she is the git
   * author (by name), a confirmation names her (`verified[].by`), and an
   * agent step is marked `Taflux-Actor: agent`. Without `by`: the demo
   * author, and no confirmation (it needs a person, ADR 0014).
   */
  async function as<T>(
    by: string | undefined,
    actor: Actor,
    fn: (author: GitAuthor) => Promise<T>,
  ): Promise<T> {
    if (!by) return fn(demoAuthor);
    const p = scenario.people[by];
    if (!p) throw new Error(`demo fixture: unknown person "${by}"`);
    const person: Person = {
      id: scenario.personIds?.[by] ?? by,
      name: p.name,
      groups: p.groups,
    };
    return runAttributed(
      {
        person,
        gitAuthor: "name",
        auditPerson: "never",
        auditRetentionMonths: 12,
      },
      () =>
        fn(
          authorFor(
            demoAuthor,
            person,
            actor,
            actor === "agent" ? "Claude Desktop" : undefined,
            "name",
          ),
        ),
    );
  }
  const index: IndexPort | undefined = undefined;
  let commits = 0;

  // The scaffold: schema and manifests, one commit, before any knowledge.
  for (const [path, text] of Object.entries(SCAFFOLD)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text, "utf8");
  }
  await git.commit(
    Object.keys(SCAFFOLD).sort(),
    "taflux demo: schema and bundles",
    author,
  );
  commits++;

  const at: Record<string, Located> = {};
  const loc = (key: string): Located => {
    const l = at[key];
    if (!l) throw new Error(`demo fixture: unknown key "${key}"`);
    return l;
  };
  const bundleIdOf = async (file: string): Promise<string> =>
    (await loadBundleMap(fs)).bundleOf(file)?.bundle_id ?? "";
  /**
   * `{{key}}` → `bnd_…:sec-…`; `{{/key}}` → the link href taflux writes from
   * `fromFile` (`/path.md#sec-…` inside one bundle).
   */
  const expand = async (text: string, fromFile?: string): Promise<string> => {
    let out = text;
    for (const m of text.matchAll(/\{\{([^}]+)\}\}/g)) {
      // biome-ignore lint/style/noNonNullAssertion: group 1 of the pattern is not optional, so a match always has it.
      const raw = m[1]!;
      if (raw.startsWith("/") && fromFile) {
        const l = loc(raw.slice(1));
        const map = await loadBundleMap(fs);
        const info = (f: string) => {
          const b = map.bundleOf(f);
          return b ? { path: b.path, bundle_id: b.bundle_id } : null;
        };
        out = out.replace(
          m[0],
          linkHref({ file: l.file, sectionId: l.id }, fromFile, {
            from: info(fromFile),
            to: info(l.file),
          }),
        );
        continue;
      }
      const l = loc(raw.replace(/^\//, ""));
      out = out.replace(m[0], `${await bundleIdOf(l.file)}:${l.id}`);
    }
    return out;
  };
  const resolvePatch = (
    patch: Record<string, unknown>,
  ): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      out[k] =
        typeof v === "string" && v.startsWith("@") ? loc(v.slice(1)).id : v;
    }
    return out;
  };

  for (const step of STEPS) {
    commits += await apply(step);
  }

  async function apply(step: Step): Promise<number> {
    switch (step.kind) {
      case "clock":
        setClock(new Date(step.at));
        return 0;

      case "note": {
        // biome-ignore lint/style/noNonNullAssertion: the demo content puts every note in one of BUNDLES.
        const bundle = Object.values(BUNDLES).find((b) =>
          step.file.startsWith(`${b.path}/`),
        )!;
        const actor: Actor = step.as === "human" ? "human" : "agent";
        return as(step.by, actor, async (author) => {
          const created = await createSectionOp(
            fs,
            git,
            author,
            index,
            {
              file: step.file,
              note_title: step.note_title,
              title: step.title,
              body: await expand(step.body),
              type: step.type,
              ...(step.classification
                ? { classification: step.classification }
                : {}),
              // A blind writer (a portal) names no bundle: its note waits in
              // the general inbox (ADR 0013, point 3). Every
              // other new note names its bundle and waits in that inbox.
              ...(step.as === "blind" ? {} : { target_bundle: bundle.path }),
            },
            step.as === "human" ? "human" : "agent",
            undefined,
            step.as === "blind" ? { clientId: DEMO_BLIND_CLIENT } : undefined,
          );
          let file = created.file;
          let n = 1;
          if (!step.stay_in_inbox) {
            const filed = await as(step.by, "human", (filer) =>
              fileNoteOp(fs, git, filer, index, "human", {
                from: created.file,
                to: bundle.path,
              }),
            );
            file = filed.to;
            n++;
          }
          at[step.key] = { file, id: created.section_id, type: step.type };
          return n;
        });
      }

      case "section": {
        const note = loc(step.note);
        const actor: Actor = step.as === "human" ? "human" : "agent";
        return as(step.by, actor, async (author) => {
          const created = await createSectionOp(
            fs,
            git,
            author,
            index,
            {
              file: note.file,
              title: step.title,
              body: await expand(step.body, note.file),
              type: step.type ?? note.type,
              ...(step.after ? { after_section_id: loc(step.after).id } : {}),
              ...(step.placement ? { placement: step.placement } : {}),
              ...(step.classification
                ? { classification: step.classification }
                : {}),
            },
            step.as === "human" ? "human" : "agent",
          );
          at[step.key] = {
            file: created.file,
            id: created.section_id,
            type: step.type ?? note.type,
          };
          return 1;
        });
      }

      case "import": {
        // biome-ignore lint/style/noNonNullAssertion: the demo content puts every note in one of BUNDLES.
        const bundle = Object.values(BUNDLES).find((b) =>
          step.file.startsWith(`${b.path}/`),
        )!;
        const imported = await importNoteOp(fs, git, author, index, "human", {
          file: step.file,
          markdown: step.markdown,
          classification: step.classification,
          document_id: step.document_id,
          revision: step.revision,
          target_bundle: bundle.path,
        });
        const filed = await fileNoteOp(fs, git, author, index, "human", {
          from: imported.file,
          to: bundle.path,
        });
        imported.sections.forEach((s, i) => {
          const key = step.section_keys[i];
          if (key)
            at[key] = { file: filed.to, id: s.section_id, type: imported.type };
        });
        return 2;
      }

      case "state": {
        const l = loc(step.key);
        await setSectionStateOp(
          fs,
          git,
          author,
          index,
          step.as === "human" ? "human" : "agent",
          {
            file: l.file,
            section_id: l.id,
            patch: resolvePatch(step.patch),
            ...(step.reason ? { reason: step.reason } : {}),
          },
        );
        return 1;
      }

      case "confirm": {
        const l = loc(step.key);
        const md = (await fs.readFile(l.file)) ?? "";
        const level = /classification: (\w+)/.exec(
          md.split("\n").find((line) => line.includes(`id: ${l.id},`)) ?? "",
        )?.[1];
        await as(step.by, "human", (author) =>
          confirmSectionOp(fs, git, author, index, "human", {
            file: l.file,
            section_id: l.id,
            ...(step.level && level ? { seen_classification: level } : {}),
          }),
        );
        return 1;
      }

      case "write": {
        const l = loc(step.key);
        const actor: Actor = step.as === "human" ? "human" : "agent";
        const body = await expand(step.body, l.file);
        await as(step.by, actor, (author) =>
          writeSection(fs, git, author, l.file, l.id, body, actor),
        );
        return 1;
      }

      case "relate": {
        const l = loc(step.key);
        const t = loc(step.to);
        const actor: Actor = step.as === "human" ? "human" : "agent";
        const set = await as(step.by, actor, (author) =>
          setRelationOp(fs, git, author, index, actor, {
            file: l.file,
            section_id: l.id,
            rel: step.rel,
            target: `${t.file}#${t.id}`,
            ...(step.note !== undefined ? { note: step.note } : {}),
          }),
        );
        // A person's edge is a proposal first and confirmed in a second
        // step, as the editor does in one click (ADR 0048, point 2).
        if (actor === "human" && set.commit) {
          await as(step.by, "human", (author) =>
            settleRelationOp(fs, git, author, index, "human", {
              file: l.file,
              section_id: l.id,
              rel: set.rel,
              target: set.target,
              decision: "confirm",
            }),
          );
          return 2;
        }
        return 1;
      }

      case "articles": {
        // The generator calls no tool, so the role check the tools run
        // before every call (roles.ts) does not happen by itself. Done here,
        // fail-closed: without both roles nothing is written.
        const p = scenario.people[step.by];
        if (!p) throw new Error(`demo fixture: unknown person "${step.by}"`);
        const person: Person = {
          id: scenario.personIds?.[step.by] ?? step.by,
          name: p.name,
          groups: p.groups,
        };
        const map = await loadBundleMap(fs);
        for (const role of ["maintainer", "confirmer"] as const) {
          if (!map.personHasRole(step.bundle, role, person)) {
            throw new Error(
              `demo fixture: ${step.by} is no ${role} of ${step.bundle} and may not write its articles`,
            );
          }
        }
        return as(step.by, "human", (author) =>
          writeArticles(fs, git, author, {
            bundle: step.bundle,
            articles: step.articles,
            ...(step.textLinks !== undefined ? { textLinks: step.textLinks } : {}),
            ...(step.edgeArticles !== undefined ? { edgeArticles: step.edgeArticles } : {}),
          }),
        );
      }

      case "scope": {
        // An operator edits the manifest by hand, as in the operations
        // manual; the write paths have no tool for it (ADR 0036).
        const path = `${step.bundle}/.taflux.yaml`;
        const text = (await fs.readFile(path)) ?? "";
        const kept = text
          .split("\n")
          .filter((line) => line !== "" && !line.startsWith("scope:"));
        await writeFile(
          join(root, path),
          `${[...kept, `scope: ${step.scope}`].join("\n")}\n`,
          "utf8",
        );
        await git.commit([path], `taflux demo: ${step.bundle} is ${step.scope}`, author);
        return 1;
      }

      case "edge-note": {
        const l = loc(step.key);
        const t = loc(step.to);
        const r = await setRelationNoteOp(fs, git, author, index, "human", {
          file: l.file,
          section_id: l.id,
          rel: step.rel,
          target: `${t.file}#${t.id}`,
          note: step.note,
          reopen: step.reopen,
        });
        return r.commit ? 1 : 0;
      }

      case "process": {
        const l = loc(step.key);
        await processVerifyOp(fs, git, author, index, {
          file: l.file,
          section_id: l.id,
          by: step.by,
        });
        return 1;
      }

      case "reopen": {
        const l = loc(step.key);
        const r = await reopenOp(fs, git, author, index, {
          file: l.file,
          section_id: l.id,
          reason: step.reason,
          by: step.by,
        });
        return r.commit ? 1 : 0;
      }

      case "defaults": {
        const l = loc(step.note);
        await setFileDefaultsOp(fs, git, author, index, "human", {
          file: l.file,
          defaults: { owner: step.owner },
        });
        return 1;
      }

      case "resolve": {
        const l = loc(step.key);
        const o = loc(step.other);
        await as(step.by, "human", (author) =>
          resolveContradictionOp(fs, git, author, index, "human", {
            file: l.file,
            section_id: l.id,
            other: `${o.file}#${o.id}`,
            outcome: step.outcome,
            ...(step.winner ? { winner: step.winner } : {}),
            ...(step.note !== undefined ? { note: step.note } : {}),
          }),
        );
        return 1;
      }

      case "request": {
        const l = loc(step.key);
        await requestReviewOp(fs, git, author, index, "human", {
          file: l.file,
          section_id: l.id,
        });
        return 1;
      }

      case "cycle": {
        const r = await reviewCycleOp(fs, git, author, index, {
          cap: step.cap,
        });
        return r.commits.length;
      }

      case "research": {
        const l = loc(step.key);
        await attachSourceOp(fs, git, author, index, {
          file: l.file,
          section_ids: [l.id],
          source: {
            id: step.id,
            resource: step.resource,
            title: step.title,
            taflux: { researched_at: nowIso(), query: step.query },
          },
          by: "process:taflux-research",
        });
        return 1;
      }
    }
  }

  const files = (await listTree(fs)).sort();
  return { root, commits, files, sections: at };
}

async function listTree(fs: FileSystemPort): Promise<string[]> {
  return fs.listFiles(".");
}

/** Deletes a demo tree (used by `--force`). */
export async function removeDemo(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true });
}
