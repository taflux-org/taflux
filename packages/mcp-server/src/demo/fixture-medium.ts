/**
 * Demo «Ingenieurbüro», medium size (`taflux demo init --size medium`): four
 * bundles of the large size and its general inbox, about 100 notes. For trying out a new
 * installation: with a model on the processor or at a provider, reading in
 * the large size (1700 articles) takes long, and the small one has too
 * little to search in.
 *
 * WHY these four bundles: they show every rule that matters after an
 * installation.
 *  - `brandschutz`: everyone reads it, four eyes, holds across bundles.
 *  - `projekte/sonnenhalde`, `projekte/rietli`: two teams, each reads only
 *    its own; both hold a few `confidential` sections, which must never
 *    reach the cloud endpoint. Rietli contradicts a rule of `brandschutz`,
 *    and that contradiction is still open.
 *  - `fachwissen`: part of the Wikipedia articles, for the search.
 * And `inbox`, the general inbox: a note from a cloud endpoint that names no
 * target is taken over only where this bundle exists (ADR 0118).
 *
 * The texts, persons and steps are those of the large size; nothing is
 * written twice. Edges to a bundle that is not here are left out.
 */
import { excludeBundles } from "./exclude.js";
import { LARGE_BUNDLES, LARGE_PEOPLE, type LargeBundle, largeScenario } from "./fixture-large.js";
import type { Scenario, Step } from "./scenario.js";

export const MEDIUM_BUNDLES: readonly string[] = [
  LARGE_BUNDLES.brandschutz.path,
  LARGE_BUNDLES.sonnenhalde.path,
  LARGE_BUNDLES.rietli.path,
  LARGE_BUNDLES.fachwissen.path,
  LARGE_BUNDLES.inbox.path,
];

/** The folders of `fachwissen` whose articles are taken, without folders below them. */
export const MEDIUM_ARTICLE_FOLDERS: readonly string[] = [
  "brandschutz/brandlehre",
  "brandschutz/brandlehre/verbrennungslehre",
  "brandschutz/loeschwasserversorgung",
  "brandschutz/organisation-brandschutz",
];

const REPO_TEXT = `# Repository

Demo «Ingenieurbüro» von taflux, mittlere Fassung
(\`taflux demo init --size medium\`), zum Ausprobieren einer neuen
Installation. Alle Namen und Inhalte sind erfunden, ausser im Bundle
\`fachwissen\`.

Die Notizen in \`fachwissen\` sind Artikel der deutschsprachigen Wikipedia
(https://de.wikipedia.org) unter der Lizenz CC BY-SA 4.0
(https://creativecommons.org/licenses/by-sa/4.0/deed.de). Quelle und
Version jedes Artikels stehen im Kopf seiner Notiz (\`sources\`), die
Autorinnen und Autoren in der Versionsgeschichte des Artikels. Die Texte
sind gekürzt, sonst unverändert, und einige sind miteinander verlinkt.
`;

/** Every group a bundle names, and the administrators of `schema/repo.md`. */
export function mediumGroups(): string[] {
  const kept: LargeBundle[] = Object.values(LARGE_BUNDLES).filter((b) => MEDIUM_BUNDLES.includes(b.path));
  const named = kept.flatMap((b) => [...b.readers, ...b.maintainers, ...(b.confirmers ?? [])]);
  return [...new Set(["administration", ...named])].filter((g) => g !== "everyone").sort();
}

/**
 * The persons in at least one of these groups, with these groups only. The
 * others write and confirm nothing here; at a real identity provider they
 * would be accounts nobody needs.
 */
export function mediumPeople(): Scenario["people"] {
  const groups = new Set(mediumGroups());
  return Object.fromEntries(
    Object.entries(LARGE_PEOPLE)
      .map(([id, p]) => [id, { ...p, groups: p.groups.filter((g) => groups.has(g)) }] as const)
      .filter(([, p]) => p.groups.length > 0),
  );
}

export function mediumScenario(): Scenario {
  const large = largeScenario();
  const rest = Object.values(LARGE_BUNDLES)
    .map((b) => b.path)
    .filter((p) => !MEDIUM_BUNDLES.includes(p));
  const cut = excludeBundles(large, rest, { dropTies: true });
  const head = (text: string): string => text.slice(0, text.indexOf("\n---\n") + 5);
  const rolesText = cut.scaffold["schema/roles.md"] ?? "";
  return {
    ...cut,
    scaffold: {
      ...cut.scaffold,
      "schema/repo.md": `${head(cut.scaffold["schema/repo.md"] ?? "")}\n${REPO_TEXT}`,
      "schema/roles.md": `---
type: schema
groups:
${mediumGroups()
  .map((g) => `  ${g}: []`)
  .join("\n")}
---
${rolesText.slice(head(rolesText).length)}`,
    },
    steps: cut.steps.map((step): Step => {
      if (step.kind !== "articles") return step;
      const folderOf = (file: string) => file.split("/").slice(0, -1).join("/");
      return {
        ...step,
        articles: step.articles.filter((a) => MEDIUM_ARTICLE_FOLDERS.includes(folderOf(a.file))),
        // Both kinds of reference; without a limit all would be text links.
        textLinks: 10,
        edgeArticles: 10,
      };
    }),
    seed: "taflux-demo-ingenieurbuero-medium/1",
    people: mediumPeople(),
  };
}
