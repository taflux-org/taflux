import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listSections, parseDocument, type QueryHit, resetRuntime } from "@taflux/knowledge-store";
import { afterEach, beforeEach, expect, inject, it } from "vitest";
import { loadBundleMap } from "../src/bundle-registry.js";
import { BundleFileSystem } from "../src/fs-adapter.js";
import { SystemGit } from "../src/git-adapter.js";
import { externalLlmRefusal, type LlmLocation } from "../src/suggester/llm.js";
import { FileSuggesterState, FileSuggestionLog } from "../src/suggester/log.js";
import { Suggester } from "../src/suggester/run.js";

/**
 * A language model at a provider (ADR 0111): what it gets has left the own
 * network. It gets what the closed trust space holds, and only where that
 * space says `llm: external`; never an excluded bundle, never quarantine.
 *
 * Part of `pnpm test:leak`: an image that sends texts out without the
 * consent must not be built.
 */

const FROM = "brandschutz/fluchtwege.md";
const NEAR = "brandschutz/entrauchung.md";
const THIRD = "brandschutz/brandabschnitte.md";

let root: string;
let sent: string[];
let said: string[];
/** What the model answers; the ranking keeps the first. */
let suggest: string | undefined;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" });

async function commitFile(path: string, text: string): Promise<void> {
  await writeFile(join(root, path), text);
  git("add", "-A");
  git("commit", "-qm", path);
}

const spaces = (extra: string, max = "secret") =>
  `---\ntype: schema\ntrust_spaces:\n  - name: local\n    max_classification: ${max}\n${extra}---\n\n## Trust spaces\n`;
const CONSENT = "    llm: external\n";

const policy = (excluded = "") =>
  `---\ntype: schema\nedge_suggestions:\n  quiet_minutes: 0\n  max_open_per_section: 1\n${excluded}---\n\nNur Klares.\n`;

async function firstOf(file: string): Promise<{ file: string; id: string; title: string; body: string }> {
  const s = listSections(parseDocument(await readFile(join(root, file), "utf8"))).find((x) => x.id)!;
  return { file, id: s.id, title: s.title, body: s.body.trim() };
}

async function changeFirst(file: string, add: string): Promise<void> {
  const { body } = await firstOf(file);
  const md = await readFile(join(root, file), "utf8");
  await commitFile(file, md.replace(body, `${body} ${add}`));
}

function process(location: LlmLocation, hits: { file: string; id: string; title: string }[]): Suggester {
  return new Suggester({
    fs: new BundleFileSystem(root),
    git: new SystemGit(root),
    // Returns every hit, whatever bundles it is asked for: the check of each
    // candidate must hold on its own.
    index: {
      query: async () => ({
        hits: hits.map(
          (h): QueryHit => ({
            file: h.file,
            section_id: h.id,
            title: h.title,
            depth: 2,
            summary: "",
            length: 0,
            state: { classification: "internal", validity: "current", trust: "confirmed" },
            score: 1,
          }),
        ),
      }),
    },
    llm: {
      complete: async (_system, user) => {
        sent.push(user);
        if (user.includes('"number"')) return { keep: [1] };
        return { suggestions: suggest ? [{ to: suggest, rel: "betrifft", note: "Gehört zusammen." }] : [] };
      },
    },
    llmLocation: location,
    log: new FileSuggestionLog(root),
    state: new FileSuggesterState(root),
    say: (l) => said.push(l),
  });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-llm-external-"));
  await cp(inject("kgiTree"), root, { recursive: true });
  git("init", "-q");
  git("config", "gc.auto", "0");
  await commitFile("schema/edge-suggestions.md", policy());
  sent = [];
  said = [];
  suggest = undefined;
});
afterEach(async () => {
  resetRuntime();
  await rm(root, { recursive: true, force: true });
});

it("without the consent nothing is sent and the section stays queued; with it the text goes; taken back, it stops again", async () => {
  await commitFile("schema/trust-spaces.md", spaces(""));
  const s = process("external", [await firstOf(NEAR)]);
  await s.round();
  await changeFirst(FROM, "Eins.");
  expect(await s.round()).toMatchObject({ queued: 1, handled: 0 });
  expect(sent).toEqual([]);
  expect(said.join("\n")).toContain("llm: external");

  await commitFile("schema/trust-spaces.md", spaces(CONSENT));
  expect(await s.round()).toMatchObject({ handled: 1 });
  expect(sent.join("")).toContain("Eins.");

  await commitFile("schema/trust-spaces.md", spaces(""));
  await changeFirst(FROM, "Zwei.");
  await s.round();
  expect(sent.join("")).not.toContain("Zwei.");
});

it("a model in the own network needs no consent", async () => {
  await commitFile("schema/trust-spaces.md", spaces(""));
  const s = process("local", [await firstOf(NEAR)]);
  await s.round();
  await changeFirst(FROM, "Eins.");
  expect(await s.round()).toMatchObject({ handled: 1 });
  expect(sent.join("")).toContain("Eins.");
});

it("the refusal: no file, a typo, a filtering space, the consent of another space", async () => {
  const at = (text: string | null) => externalLlmRefusal({ readFile: async () => text }, "external");
  expect(await at(null)).toContain("not allowed");
  expect(await at(spaces("    llm: extern\n"))).toContain("not allowed");
  expect(await at(spaces(CONSENT, "confidential"))).toContain("not allowed");
  expect(await at(spaces(`  - name: cloud\n    max_classification: internal\n${CONSENT}`))).toContain('"local"');
  expect(await at(spaces(CONSENT))).toBeNull();
});

it("with the consent: a candidate in quarantine is not sent, the others are", async () => {
  await commitFile("schema/trust-spaces.md", spaces(CONSENT));
  const near = await firstOf(NEAR);
  const third = await firstOf(THIRD);
  const md = await readFile(join(root, NEAR), "utf8");
  const line = md.split("\n").find((l) => l.includes(`id: ${near.id},`))!;
  await commitFile(
    NEAR,
    md.replace(line, line.replace(/ \}$/, ", quarantine: { by: portal, at: 2026-12-01T10:00:00Z } }")),
  );
  const s = process("external", [near, third]);
  await s.round();
  await changeFirst(FROM, "Eins.");
  await s.round();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain(third.id);
  expect(sent[0]).not.toContain(near.id);
});

it("a bundle excluded after a suggestion was made: the ranking does not send its text", async () => {
  await commitFile("schema/trust-spaces.md", spaces(CONSENT));
  const files = ["projekte/projekt-a/statik.md", "projekte/projekt-b/baugrund.md", "projekte/projekt-a/plaene.md"];
  const [from, other, same] = await Promise.all(files.map(firstOf));
  const hits = [other!];
  const s = process("external", hits);
  await s.round();
  suggest = other!.id;
  await changeFirst(from!.file, "Eins.");
  expect(await s.round()).toMatchObject({ suggested: 1 });

  const map = await loadBundleMap(new BundleFileSystem(root));
  const b = map.bundleOf(other!.file)!;
  await commitFile(
    "schema/edge-suggestions.md",
    policy(`  excluded_bundles:\n    - bundle_id: ${b.bundle_id}\n      path: ${b.path}\n`),
  );
  sent = [];
  hits.splice(0, 1, same!);
  suggest = same!.id;
  await changeFirst(from!.file, "Zwei.");
  expect(await s.round()).toMatchObject({ suggested: 1 });
  expect(sent.join("")).toContain(same!.id);
  expect(sent.join("")).not.toContain(other!.body.slice(0, 40));
});
