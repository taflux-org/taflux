import { resolve, join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, cp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { generateDemo, removeDemo } from "../demo/generate.js";
import type { Scenario } from "../demo/scenario.js";
import { KGI_SCENARIO } from "../demo/fixture-ingenieurbuero.js";
import { grossScenario } from "../demo/fixture-gross.js";
import { readPersonIds } from "../demo/person-ids.js";
import { isKnowledgePath } from "../bundle-registry.js";

const run = promisify(execFile);

/**
 * `taflux demo init [<dir>] [--force]` — builds the demo repository from the
 * fixture through the regular write paths (entwurf §7).
 * `taflux demo init --from <git-url> [<dir>]` — clones a published one.
 *
 * `--force` deletes `<dir>` first: the demo is disposable and always rebuilt
 * from the one fixture, never edited by hand.
 *
 * `--tree-only` writes the files without the `.git` directory.
 *
 * `--ids <file>`: build with the identifiers an identity provider gave the
 * persons (src/demo/person-ids.ts), as written by
 * `docker/auth/rauthy/fill-demo.mjs --ids <file>`.
 *
 * `--size klein|gross`: the small demo (about 40 short notes, what the tests
 * build) or the large one (docs/entwurf/demo-ausbau.md), the default
 * (docs/entwurf/demo-ausbau.md#tfx-2e9b7f0, point 3). Tests ask for
 * `klein` by name.
 *
 * The one demo is Keller Graf Ingenieure AG
 * (docs/entwurf/demo-ingenieurbuero.md). `--scenario ingenieurbuero` (also
 * `--szenario`) still names it. The older demo («spesen»,
 * `docs/example-repo`) was removed on 2026-11-18 with the roles (ADR 0014).
 */
const SCENARIOS: Record<string, Scenario> = {
  ingenieurbuero: KGI_SCENARIO,
};
export async function main(argv: string[]): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub !== "init") {
    process.stderr.write(
      `usage: taflux demo init [<dir>] [--force] [--size klein|gross] [--ids <file>] [--scenario ingenieurbuero]\n` +
        `       taflux demo init --from <git-url> [<dir>]\n`,
    );
    return 2;
  }
  let dir = "demo";
  let from: string | undefined;
  let force = false;
  let treeOnly = false;
  let quiet = false;
  let scenario: Scenario = KGI_SCENARIO;
  let size: "klein" | "gross" = "gross";
  let idsFile: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === "--scenario" || a === "--szenario") {
      const name = rest[++i] ?? "";
      const found = SCENARIOS[name];
      if (!found) {
        process.stderr.write(
          `unknown scenario "${name}"; known: ${Object.keys(SCENARIOS).join(", ")}\n`,
        );
        return 2;
      }
      scenario = found;
    } else if (a === "--ids") {
      idsFile = rest[++i];
      if (!idsFile) {
        process.stderr.write("--ids needs a file\n");
        return 2;
      }
    } else if (a === "--size") {
      const v = rest[++i] ?? "";
      if (v !== "klein" && v !== "gross") {
        process.stderr.write(`unknown size "${v}"; known: klein, gross\n`);
        return 2;
      }
      size = v;
    } else if (a === "--from") from = rest[++i];
    else if (a === "--force") force = true;
    else if (a === "--tree-only") treeOnly = true;
    else if (a === "--quiet") quiet = true;
    else dir = a;
  }
  const root = resolve(dir);
  // One scenario, two sizes; `--scenario` names the scenario, `--size` the size.
  if (size === "gross") scenario = grossScenario();
  // The identifiers of an identity provider (person-ids.ts); refused as a
  // whole when the file does not name every person.
  if (idsFile !== undefined) {
    try {
      scenario = {
        ...scenario,
        personIds: readPersonIds(await readFile(idsFile, "utf8"), scenario.people),
      };
    } catch (e) {
      process.stderr.write(`${idsFile}: ${(e as Error).message}\n`);
      return 2;
    }
  }

  if (from) {
    if (force) await removeDemo(root);
    await run("git", ["clone", "--quiet", from, root]);
    process.stdout.write(`Cloned the demo repository into ${root}\n`);
    return 0;
  }

  if (force) await removeDemo(root);
  if (treeOnly) {
    const tmp = await mkdtemp(join(tmpdir(), "taflux-demo-"));
    try {
      await generateDemo(join(tmp, "repo"), scenario);
      await cp(join(tmp, "repo"), root, {
        recursive: true,
        filter: (src) => !/(^|\/)\.git(\/|$)/.test(src.slice(tmp.length)),
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
    if (!quiet)
      process.stdout.write(`Wrote the demo tree (no .git) to ${root}\n`);
    return 0;
  }
  const result = await generateDemo(root, scenario);
  if (quiet) return 0;
  process.stdout.write(
    `Built the demo «${scenario.name}» in ${root}: ` +
      `${result.files.filter(isKnowledgePath).length} knowledge files in ` +
      `${Object.values(scenario.bundles).length} bundles, ${result.commits} commits.\n` +
      `It needs sign-in (Dev-Login or Rauthy); see docker/auth/README.md.\n`,
  );
  return 0;
}
