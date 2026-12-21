import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import {
  deriveSection,
  getSection,
  noteStateOf,
  parseDocument,
  parseVocabulary,
  runCommitGate,
} from "@taflux/knowledge-store";
import { describe, expect, it } from "vitest";
import { consumerView } from "../../knowledge-store/test/okf-consumer.js";
import { loadBundleMap } from "../src/bundle-registry.js";
import {
  FACHWISSEN_EDGE_NOTE,
  FACHWISSEN_EDGE_TYPE,
  type FachwissenArticle,
  fachwissenContentDir,
  readFachwissen,
} from "../src/demo/fachwissen.js";
import { FACHWISSEN_EDITOR, GROSS_BUNDLES, GROSS_PEOPLE, GROSS_SCAFFOLD } from "../src/demo/fixture-gross.js";
import { generateDemo } from "../src/demo/generate.js";
import type { Scenario } from "../src/demo/scenario.js";
import { BundleFileSystem } from "../src/fs-adapter.js";

/**
 * The bundle `fachwissen` of the large demo
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-18da7e3): articles of the German
 * Wikipedia, written and confirmed by Max Mustermann in ONE commit, past
 * the tools but through the same building blocks and the commit gate
 * (src/demo/fachwissen.ts).
 *
 * The articles here are invented test data in the format of
 * scripts/fachwissen-holen.mjs, not text from Wikipedia.
 */

const ARTICLES: Record<string, string> = {
  "brandschutz/brandabschnitt.md": `---
title: "Brandabschnitt"
source: https://de.wikipedia.org/wiki/Brandabschnitt
revision: "111"
history: https://de.wikipedia.org/w/index.php?title=Brandabschnitt&action=history
retrieved: 2026-12-06
license: CC BY-SA 4.0
links: ["Rauchmelder", "Sprinkleranlage"]
---
Ein Brandabschnitt ist ein Teil eines Gebäudes, der durch Wände und Decken so abgetrennt ist, dass sich ein Brand nicht über ihn hinaus ausbreitet.

## Bemessung

Wie gross ein Brandabschnitt sein darf, hängt von der Nutzung und der Brandlast ab. Grössere Abschnitte verlangen meist eine Sprinkleranlage.

## Durchdringungen

Leitungen, die eine Brandabschnittswand queren, werden mit geprüften Abschottungen verschlossen.
`,
  "brandschutz/brandmeldeanlage/melder/rauchmelder.md": `---
title: "Rauchmelder"
source: https://de.wikipedia.org/wiki/Rauchmelder
revision: "222"
history: https://de.wikipedia.org/w/index.php?title=Rauchmelder&action=history
retrieved: 2026-12-06
license: CC BY-SA 4.0
links: ["Brandabschnitt"]
---
Ein Rauchmelder erkennt Rauch in der Raumluft und warnt mit einem lauten Ton.

## Arten

Optische Melder erkennen Streulicht an Rauchteilchen, Ionisationsmelder die veränderte Leitfähigkeit der Luft.
`,
  "brandschutz/loeschanlage/sprinkleranlage.md": `---
title: "Sprinkleranlage"
source: https://de.wikipedia.org/wiki/Sprinkleranlage
revision: "333"
history: https://de.wikipedia.org/w/index.php?title=Sprinkleranlage&action=history
retrieved: 2026-12-06
license: CC BY-SA 4.0
links: ["Brandabschnitt", "Nicht geholt"]
---
Eine Sprinkleranlage löscht einen Brand mit Wasser aus Düsen an der Decke, die sich bei Hitze öffnen.
`,
};

const RAUCHMELDER = ARTICLES["brandschutz/brandmeldeanlage/melder/rauchmelder.md"]!;

async function articleDir(files: Record<string, string>, notice = true): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "taflux-fachwissen-"));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(dir, dirname(name)), { recursive: true });
    await writeFile(join(dir, name), text, "utf8");
  }
  if (notice) await writeFile(join(dir, "LIZENZ.txt"), "CC BY-SA 4.0\n", "utf8");
  return dir;
}

function scenarioWith(by: string, articles: readonly FachwissenArticle[]): Scenario {
  // One article with a link in the text, one with edges, the third with
  // neither: in path order (FACHWISSEN_TEXT_LINKS and _EDGE_ARTICLES in the
  // demo).
  return {
    name: "fachwissen-probe",
    bundles: GROSS_BUNDLES,
    scaffold: GROSS_SCAFFOLD,
    steps: [
      { kind: "clock", at: "2026-10-01T08:00:00.000Z" },
      {
        kind: "articles",
        by,
        bundle: GROSS_BUNDLES.fachwissen.path,
        articles,
        textLinks: 1,
        edgeArticles: 1,
      },
    ],
    author: { name: "taflux demo", email: "demo@taflux.invalid" },
    seed: "taflux-demo-fachwissen-probe/1",
    start: "2026-10-01T08:00:00Z",
    blindClient: "demo-blindwriter",
    people: GROSS_PEOPLE,
  };
}

const commitCount = (root: string): number =>
  Number(execFileSync("git", ["-C", root, "rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim());

describe("bundle fachwissen of the large demo", () => {
  it("reads articles with source, revision and licence; refuses one without, and articles without the notice", async () => {
    const articles = readFachwissen(await articleDir(ARTICLES));
    expect(articles.map((a) => [a.file, a.title, a.source, a.revision]).slice(0, 2)).toEqual([
      ["brandschutz/brandabschnitt.md", "Brandabschnitt", "https://de.wikipedia.org/wiki/Brandabschnitt", "111"],
      [
        "brandschutz/brandmeldeanlage/melder/rauchmelder.md",
        "Rauchmelder",
        "https://de.wikipedia.org/wiki/Rauchmelder",
        "222",
      ],
    ]);
    expect(articles[0]!.body.startsWith("Ein Brandabschnitt ist")).toBe(true);
    expect(articles[0]!.links).toEqual(["Rauchmelder", "Sprinkleranlage"]);
    await expect(
      articleDir({ "x.md": RAUCHMELDER.replace('links: ["Brandabschnitt"]', "links: Brandabschnitt") }).then(
        readFachwissen,
      ),
    ).rejects.toThrow(/links is a list/);

    // The licence travels with the texts: without the notice, or without
    // licence, source or revision in a file, nothing is read.
    await expect(articleDir(ARTICLES, false).then(readFachwissen)).rejects.toThrow(/LIZENZ\.txt/);
    const without = (field: string) =>
      articleDir({ "x.md": RAUCHMELDER.replace(new RegExp(`^${field}:.*\\n`, "m"), "") });
    await expect(without("license").then(readFachwissen)).rejects.toThrow(/license/);
    await expect(without("source").then(readFachwissen)).rejects.toThrow(/source/);
    await expect(without("revision").then(readFachwissen)).rejects.toThrow(/revision/);
    await expect(articleDir({ "Grosse Datei.md": RAUCHMELDER }).then(readFachwissen)).rejects.toThrow(/ADR 0063/);
    await expect(articleDir({ "Brand Schutz/x.md": RAUCHMELDER }).then(readFachwissen)).rejects.toThrow(/ADR 0063/);
    // Three folders below the bundle at most (brandschutz/<sub>/<subsub>).
    await expect(articleDir({ "a/b/c/d/x.md": RAUCHMELDER }).then(readFachwissen)).rejects.toThrow(
      /more than 3 folders/,
    );
    // Nothing fetched yet: the demo is built without the bundle's notes.
    expect(readFachwissen(undefined)).toEqual([]);
  });

  it("writes all articles in one commit, every section confirmed by Max Mustermann, with the article as its source", async () => {
    const root = join(await mkdtemp(join(tmpdir(), "taflux-fachwissen-demo-")), "repo");
    const articles = readFachwissen(await articleDir(ARTICLES));
    const built = await generateDemo(root, scenarioWith(FACHWISSEN_EDITOR, articles));
    // The scaffold, then the articles: one commit for all of them.
    expect(built.commits).toBe(2);
    expect(commitCount(root)).toBe(2);
    const changed = execFileSync("git", ["-C", root, "show", "--name-only", "--format=", "HEAD"], {
      encoding: "utf8",
    })
      .trim()
      .split("\n");
    expect(changed).toEqual(
      expect.arrayContaining([
        "fachwissen/brandschutz/brandabschnitt.md",
        "fachwissen/brandschutz/brandmeldeanlage/melder/rauchmelder.md",
        "fachwissen/brandschutz/loeschanlage/sprinkleranlage.md",
      ]),
    );
    expect(changed.every((f) => f.startsWith("fachwissen/"))).toBe(true);

    const fs = new BundleFileSystem(root);
    const bundles = await loadBundleMap(fs);
    const vocab = parseVocabulary(await readFile(join(root, "schema/vocabulary.md"), "utf8"));
    const sections = {
      "brandschutz/brandabschnitt.md": 3,
      "brandschutz/brandmeldeanlage/melder/rauchmelder.md": 2,
      "brandschutz/loeschanlage/sprinkleranlage.md": 1,
    };
    for (const [name, count] of Object.entries(sections)) {
      const file = `fachwissen/${name}`;
      const doc = parseDocument(await readFile(join(root, file), "utf8"));
      // The file as committed passes the commit gate.
      expect(() => runCommitGate(file, doc, vocab, { bundles })).not.toThrow();
      const note = noteStateOf(doc);
      expect(note.sections, file).toHaveLength(count);
      // The article is the note's source: page and revision.
      const article = articles.find((a) => a.file === name)!;
      expect(note.sources?.[0]?.taflux).toMatchObject({ doc: article.source, version: article.revision });
      for (const s of note.sections) {
        // Confirmed by him, for exactly this text, and no longer marked as
        // unread import; written by him too (no four-eyes rule here).
        expect(s.verified?.map((v) => v.by)).toEqual([`human:${FACHWISSEN_EDITOR}`]);
        expect(deriveSection(s, getSection(doc, s.id)!.body).trust).toBe("confirmed");
        expect(s.origin).toBeUndefined();
        expect(s.last_change?.by).toBe(`human:${FACHWISSEN_EDITOR}`);
        expect(s.classification).toBe("public");
      }
      // ADR 0095: an OKF v0.3 reader reads the confirmed article as such
      // (the generator's own write path keeps `generated` on confirming).
      expect(consumerView(await readFile(join(root, file), "utf8")).tier, file).toBe("human-reviewed");
    }
    const read = async (f: string) => parseDocument(await readFile(join(root, `fachwissen/${f}`), "utf8"));
    // The lead became the first section, under the article's title.
    const abschnitt = await read("brandschutz/brandabschnitt.md");
    const melder = await read("brandschutz/brandmeldeanlage/melder/rauchmelder.md");
    const sprinkler = await read("brandschutz/loeschanlage/sprinkleranlage.md");
    expect(abschnitt.sections[0]!.title).toBe("Brandabschnitt");
    const firstId = (d: typeof abschnitt) => d.sections[0]!.id!;

    // 1st article: a line «Siehe auch» with a link to its first link's
    // first section, at the end of its first section; no edge.
    expect(getSection(abschnitt, firstId(abschnitt))!.body.trimEnd()).toMatch(
      new RegExp(
        `\\n\\nSiehe auch: \\[Rauchmelder\\]\\(/brandschutz/brandmeldeanlage/melder/rauchmelder\\.md#${firstId(melder)}\\)$`,
      ),
    );
    expect(noteStateOf(abschnitt).sections[0]!.edges).toBeUndefined();
    // 2nd article: an edge «betrifft» to the first section of its link,
    // confirmed with the text, with the note that says it was made; the
    // text is as fetched.
    expect(noteStateOf(melder).sections[0]!.edges).toEqual([
      {
        type: FACHWISSEN_EDGE_TYPE,
        to: `taflux://${GROSS_BUNDLES.fachwissen.id}/${firstId(abschnitt)}`,
        state: "confirmed",
        note: FACHWISSEN_EDGE_NOTE,
      },
    ]);
    expect(getSection(melder, firstId(melder))!.body).not.toContain("Siehe auch");
    // 3rd article: both limits reached, neither link nor edge, though its
    // link would resolve («Nicht geholt» would not).
    expect(noteStateOf(sprinkler).sections[0]!.edges).toBeUndefined();
    expect(getSection(sprinkler, firstId(sprinkler))!.body).not.toContain("Siehe auch");
  });

  it("refuses a person who is no confirmer of the bundle, and writes nothing", async () => {
    const root = join(await mkdtemp(join(tmpdir(), "taflux-fachwissen-demo-")), "repo");
    const articles = readFachwissen(await articleDir(ARTICLES));
    // Petra Schmid may read fachwissen (everyone) but holds no role there.
    await expect(generateDemo(root, scenarioWith("petra.schmid", articles))).rejects.toThrow(
      /petra\.schmid is no maintainer of fachwissen/,
    );
    expect(commitCount(root)).toBe(1);
    expect(await readdir(join(root, "fachwissen"))).toEqual([".taflux.yaml"]);
    // The other side, in the same test: Max Mustermann holds both roles.
    const map = await loadBundleMap(new BundleFileSystem(root));
    const max = { id: FACHWISSEN_EDITOR, ...GROSS_PEOPLE[FACHWISSEN_EDITOR]! };
    expect(map.personHasRole("fachwissen", "maintainer", max)).toBe(true);
    expect(map.personHasRole("fachwissen", "confirmer", max)).toBe(true);
  });

  it("the articles in demo/fachwissen read without error", () => {
    // Empty until someone runs scripts/fachwissen-holen.mjs.
    expect(() => readFachwissen(fachwissenContentDir())).not.toThrow();
  });

  it("only the demo generator writes articles past the tools", () => {
    // writeArticles confirms in a person's name without the tools' role
    // check; outside the demo it would be a way around it.
    const src = join(import.meta.dirname, "..", "src");
    const users: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n) && /\bwriteArticles\b/.test(readFileSync(p, "utf8"))) {
          users.push(relative(src, p).split("\\").join("/"));
        }
      }
    };
    walk(src);
    expect(users.sort()).toEqual(["demo/fachwissen.ts", "demo/generate.ts"]);
  });
});
