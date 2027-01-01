import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * References from the code into the documents: a
 * comment names a document by its path from the repository root and a
 * place in it by a stable anchor, `docs/entwurf/vorrang.md#tfx-1e284a9`.
 * The anchor stands in the document as `<a id="tfx-1e284a9"></a>` before a
 * heading; it does not change when the heading's number or words do.
 * The rules: docs/arbeitsweise.md#tfx-47f8fc4.
 *
 * Tripwire: fails when a referenced document or anchor is gone, when an
 * anchor id is given twice, or when the code still names a design or a
 * handover by its old place (`docs/entwurf-…`, `uebergabe-…`). Handovers
 * (`docs/uebergabe/`) are not in the published repository: references to
 * them are checked only where the folder is there.
 */

const ROOT = resolve(__dirname, "../../..");
const DOCS = join(ROOT, "docs");
const HANDOVERS = join(DOCS, "uebergabe");

function walk(dir: string, keep: (p: string) => boolean, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === "dist" || e === ".git" || e === "test-results") continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, keep, out);
    else if (keep(p)) out.push(p);
  }
  return out;
}

const docs = walk(DOCS, (p) => p.endsWith(".md"));
const anchorsOf = new Map<string, Set<string>>();
const whereIs = new Map<string, string[]>();
for (const d of docs) {
  const rel = relative(ROOT, d);
  const ids = new Set<string>();
  for (const m of readFileSync(d, "utf8").matchAll(/<a id="(tfx-[0-9a-f]{7})"><\/a>/g)) {
    ids.add(m[1]!);
    whereIs.set(m[1]!, [...(whereIs.get(m[1]!) ?? []), rel]);
  }
  anchorsOf.set(rel, ids);
}

// Every file of the repository that can hold a reference: code, tests,
// documents, Compose and Docker files (reading only packages/ would leave
// an old path in the Dockerfile unnoticed). Read: the
// files directly in the project folder and the folders git holds
// (`TOP_DIRS`), not every folder on the disk: a folder of one's own beside
// them («Claude outputs/» on the Mac, with old copies of
// documents) is not the repository, and git is not at hand in the Docker
// build (.dockerignore). A new folder at the top that git holds must be
// added to TOP_DIRS. Left out as well: the graveyard (kept as it was),
// the handovers (not published), files that are not text, the example
// knowledge base of the tests (its links start at its own root), and the
// articles of Wikipedia for the demo (docs/graveyard/entwurf/demo-ausbau.md#tfx-18da7e3):
// they are foreign text, not documents of this project, and chemical
// notation like «[Al(H2O)6]3+(aq)» reads as a Markdown link.
const TOP_DIRS = [".github", "docker", "docs", "packages"];
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "test-results", "playwright-report"]);
const SKIP_PATHS = [
  "docs/graveyard/",
  "docs/uebergabe/",
  "docs/example-repo/",
  "packages/mcp-server/demo/fachwissen/",
  "packages/mcp-server/test/fixtures/",
];
const TEXT =
  /\.(ts|tsx|mjs|cjs|js|json|ya?ml|md|sh|html|css|txt|toml)$|(^|\/)(Dockerfile|\.dockerignore|\.gitignore|\.env\.example(\.[\w-]+)?)$/;
function walkAll(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (SKIP_DIRS.has(e)) continue;
    const p = join(dir, e);
    const rel = relative(ROOT, p);
    if (SKIP_PATHS.some((s) => `${rel}/` === s || rel.startsWith(s))) continue;
    const st = statSync(p);
    if (st.isDirectory()) {
      if (dir === ROOT && !TOP_DIRS.includes(e)) continue;
      walkAll(p, out);
    } else if (TEXT.test(rel) && st.size < 2_000_000 && !rel.endsWith("pnpm-lock.yaml")) out.push(p);
  }
  return out;
}
const code = walkAll(ROOT).filter((f) => f !== __filename); // this file names the old forms on purpose

interface Finding {
  file: string;
  line: number;
  what: string;
}

function scan(check: (line: string, push: (what: string) => void) => void): Finding[] {
  const out: Finding[] = [];
  for (const f of code) {
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        check(line, (what) => out.push({ file: relative(ROOT, f), line: i + 1, what }));
      });
  }
  return out;
}

const DEMO_EXAMPLES = readdirSync(ROOT).some((f) => f.startsWith(".env.example."));

const show = (fs: Finding[]) => fs.map((x) => `${x.file}:${x.line}: ${x.what}`).join("\n");

describe("references from the code into docs/", () => {
  it("every anchor id is given once", () => {
    const twice = [...whereIs].filter(([, at]) => at.length > 1);
    expect(twice.map(([id, at]) => `${id}: ${at.join(", ")}`)).toEqual([]);
  });

  it("every referenced document exists, and every anchor in it", () => {
    const bad = scan((line, push) => {
      for (const m of line.matchAll(/(?<![\w/.:-])(docs\/[A-Za-z0-9_./-]+\.md)(#tfx-[0-9a-f]{7})?/g)) {
        const doc = m[1]!;
        if (doc.startsWith("docs/uebergabe/") && !existsSync(HANDOVERS)) continue;
        const ids = anchorsOf.get(doc);
        if (!ids) push(`${doc}: no such document`);
        else if (m[2] && !ids.has(m[2].slice(1))) push(`${doc}${m[2]}: no such anchor`);
      }
    });
    expect(show(bad)).toBe("");
  });

  it("an anchor named without its document exists somewhere in docs/", () => {
    const bad = scan((line, push) => {
      for (const m of line.matchAll(/(?<!\.md)#(tfx-[0-9a-f]{7})\b/g)) {
        const id = m[1]!;
        if (whereIs.has(id)) continue;
        // In a handover, which is not in the published repository.
        if (!existsSync(HANDOVERS)) continue;
        push(`#${id}: no such anchor`);
      }
    });
    expect(show(bad)).toBe("");
  });

  it("every link in a Markdown file points at a file that exists, and at its anchor", () => {
    const bad: Finding[] = [];
    for (const f of code.filter((x) => x.endsWith(".md"))) {
      const rel = relative(ROOT, f);
      let fence = false;
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (line.trimStart().startsWith("```")) fence = !fence;
          if (fence) return;
          // Inline code shows a link's form, it is not one: `](…sec-…)`.
          for (const m of line.replace(/`[^`]*`/g, "").matchAll(/\]\(([^)\s]+)\)/g)) {
            const target = m[1]!;
            if (/^[a-z]+:|^#|^mailto:/i.test(target)) continue; // web, same page
            const [path, anchor] = target.split("#");
            const abs = resolve(dirname(f), decodeURIComponent(path!));
            const to = relative(ROOT, abs);
            const push = (what: string) => bad.push({ file: rel, line: i + 1, what });
            // A published document never links a handover: not in the repository.
            if (to.startsWith("docs/uebergabe/")) push(`${target}: link to a handover`);
            else if (!existsSync(abs)) {
              // The Docker build gets none of the example files of the demos
              // (.dockerignore). If one is there, all links are checked.
              if (!DEMO_EXAMPLES && to.startsWith(".env.example.")) continue;
              push(`${target}: no such file`);
            } else if (anchor?.startsWith("tfx-") && !anchorsOf.get(to)?.has(anchor)) {
              push(`${target}: no such anchor`);
            }
          }
        });
    }
    expect(show(bad)).toBe("");
  });

  it("no design or handover is named by its old place", () => {
    const designs = readdirSync(join(DOCS, "entwurf")).map((f) => f.replace(/\.md$/, ""));
    const bad = scan((line, push) => {
      if (/docs\/(entwurf|uebergabe)-/.test(line)) push("docs/entwurf-… or docs/uebergabe-…");
      for (const d of designs) {
        if (new RegExp(`(?<![/\\w-])entwurf-${d}(?![\\w-])`).test(line)) push(`entwurf-${d}`);
      }
      if (/(?<![/\w])uebergabe-20\d\d-/.test(line)) push("uebergabe-<date>");
    });
    expect(show(bad)).toBe("");
  });
});
