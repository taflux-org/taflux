import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { isKnowledgePath } from "../bundle-registry.js";
import { ExcludeBundlesError, excludeBundles } from "../demo/exclude.js";
import { KGI_SCENARIO } from "../demo/fixture-ingenieurbuero.js";
import { DEFAULT_SINGLE_PERSON, LARGE_PEOPLE, largeScenario, type SinglePerson } from "../demo/fixture-large.js";
import { mediumScenario } from "../demo/fixture-medium.js";
import { generateDemo, removeDemo } from "../demo/generate.js";
import { readPersonIds } from "../demo/person-ids.js";
import type { Scenario } from "../demo/scenario.js";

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
 * `--size small|medium|large`: the small demo (about 40 short notes, what the
 * tests build), the medium one (four bundles and the general inbox, about
 * 100 notes; for trying out a new installation, demo/fixture-medium.ts) or
 * the large one (docs/graveyard/entwurf/demo-ausbau.md), the default
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-2e9b7f0, point 3). Tests ask for
 * `small` by name.
 *
 * `--exclude-bundles <path>,…`: leave these bundles out (demo/exclude.ts),
 * e.g. `fachwissen`. Stops with the steps that would still need them.
 *
 * `--single-person-mode`: the large demo for one person, for the mode
 * «single person» without an identity provider (ADR 0016,
 * docs/getting-started-demo/02-einzelperson.md): every person of the story
 * becomes this one person, every group her one group, no four-eyes rule.
 * The person: `--person <id>`, `--person-name <name>`, `--group <group>`,
 * by default reto / Reto Brunner / inhaber, as in that guide. At the end
 * the lines for the environment file are printed.
 *
 * The one demo is Keller Graf Ingenieure AG
 * (docs/graveyard/entwurf/demo-ingenieurbuero.md). `--scenario ingenieurbuero` (also
 * `--szenario`) still names it.
 */
const SCENARIOS: Record<string, Scenario> = {
  ingenieurbuero: KGI_SCENARIO,
};
export async function main(argv: string[]): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub !== "init") {
    process.stderr.write(
      `usage: taflux demo init [<dir>] [--force] [--size small|medium|large] [--ids <file>] [--scenario ingenieurbuero]\n` +
        `                        [--exclude-bundles <path>,...]\n` +
        `                        [--single-person-mode [--person <id>] [--person-name <name>] [--group <group>]]\n` +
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
  let size: "small" | "medium" | "large" = "large";
  let idsFile: string | undefined;
  let exclude: string[] = [];
  let singleMode = false;
  const single: { -readonly [K in keyof SinglePerson]: SinglePerson[K] } = {
    ...DEFAULT_SINGLE_PERSON,
  };
  const personFlags: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    // biome-ignore lint/style/noNonNullAssertion: i < rest.length.
    const a = rest[i]!;
    if (a === "--scenario" || a === "--szenario") {
      const name = rest[++i] ?? "";
      const found = SCENARIOS[name];
      if (!found) {
        process.stderr.write(`unknown scenario "${name}"; known: ${Object.keys(SCENARIOS).join(", ")}\n`);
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
      if (v !== "small" && v !== "medium" && v !== "large") {
        process.stderr.write(`unknown size "${v}"; known: small, medium, large\n`);
        return 2;
      }
      size = v;
    } else if (a === "--exclude-bundles") {
      exclude = (rest[++i] ?? "")
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (exclude.length === 0) {
        process.stderr.write("--exclude-bundles needs one or more bundle paths\n");
        return 2;
      }
    } else if (a === "--single-person-mode") singleMode = true;
    else if (a === "--person" || a === "--person-name" || a === "--group") {
      const v = rest[++i] ?? "";
      if (!v) {
        process.stderr.write(`${a} needs a value\n`);
        return 2;
      }
      personFlags.push(a);
      if (a === "--person") single.id = v;
      else if (a === "--person-name") single.name = v;
      else single.group = v;
    } else if (a === "--from") from = rest[++i];
    else if (a === "--force") force = true;
    else if (a === "--tree-only") treeOnly = true;
    else if (a === "--quiet") quiet = true;
    else dir = a;
  }
  const root = resolve(dir);
  if (personFlags.length && !singleMode) {
    process.stderr.write(`${personFlags.join(", ")} only with --single-person-mode\n`);
    return 2;
  }
  if (singleMode && size !== "large") {
    process.stderr.write("--single-person-mode builds the large demo only (--size large)\n");
    return 2;
  }
  if (singleMode && idsFile !== undefined) {
    process.stderr.write("--single-person-mode and --ids exclude each other: one person needs no identity provider\n");
    return 2;
  }
  // The same rules as the sign-in (identifiers in `human:<id>`, groups in
  // schema/roles.md and the environment file).
  if (singleMode) {
    if (!/^[a-z0-9._-]+$/.test(single.id)) {
      process.stderr.write(`--person "${single.id}": lower-case letters, digits, . _ - only\n`);
      return 2;
    }
    if (!/^[a-z0-9._-]+$/.test(single.group) || single.group === "everyone") {
      process.stderr.write(`--group "${single.group}": lower-case letters, digits, . _ -, not everyone\n`);
      return 2;
    }
  }
  // One scenario, three sizes; `--scenario` names the scenario, `--size` the size.
  if (size === "large") {
    scenario = largeScenario(undefined, undefined, singleMode ? { singlePerson: single } : {});
  }
  if (size === "medium") scenario = mediumScenario();
  if (exclude.length) {
    try {
      scenario = excludeBundles(scenario, exclude);
    } catch (e) {
      if (!(e instanceof ExcludeBundlesError)) throw e;
      process.stderr.write(`${e.message}\n`);
      return 2;
    }
  }
  // The identifiers of an identity provider (person-ids.ts); refused as a
  // whole when the file does not name every person.
  if (idsFile !== undefined) {
    try {
      scenario = {
        ...scenario,
        personIds: readPersonIds(await readFile(idsFile, "utf8"), scenario.people, LARGE_PEOPLE),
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
    if (!quiet) process.stdout.write(`Wrote the demo tree (no .git) to ${root}\n`);
    return 0;
  }
  const result = await generateDemo(root, scenario);
  if (quiet) return 0;
  process.stdout.write(
    `Built the demo «${scenario.name}» in ${root}: ` +
      `${result.files.filter(isKnowledgePath).length} knowledge files in ` +
      `${Object.values(scenario.bundles).length} bundles, ${result.commits} commits.\n`,
  );
  process.stdout.write(singleMode ? singlePersonHint(single) : signInHint(idsFile));
  return 0;
}

/** What the environment file needs for the mode «single person». */
function singlePersonHint(p: SinglePerson): string {
  return (
    `\nFor the mode «single person» (docs/getting-started-demo/02-einzelperson.md),\n` +
    `these lines in the environment file:\n\n` +
    `TAFLUX_SINGLE_PERSON_ID=${p.id}\n` +
    `TAFLUX_SINGLE_PERSON_NAME=${p.name}\n` +
    `TAFLUX_SINGLE_PERSON_GROUPS=${p.group}\n` +
    `TAFLUX_GIT_AUTHOR_NAME=${p.name}\n` +
    `TAFLUX_GIT_AUTHOR_EMAIL=<e-mail of ${p.name}>\n`
  );
}

/**
 * With an identity provider the values come from it, not from here: the
 * client secret and the persons' identifiers exist only after it is filled.
 */
function signInHint(idsFile: string | undefined): string {
  return (
    `\nIt needs sign-in (Dev-Login or an identity provider; docker/auth/README.md).\n` +
    `With Rauthy (docs/getting-started-demo/03-mini-firma-rauthy.md):\n` +
    `  1. node docker/auth/rauthy/fill-demo.mjs --ids <file>   (creates the persons,\n` +
    `     prints the client secret as «taflux-editor: <secret>»)\n` +
    `  2. taflux demo init <dir> --force --ids <file>${idsFile ? "   (done)" : ""}\n` +
    `  3. in the environment file: TAFLUX_OIDC_CLIENT_SECRET=<secret from step 1>\n`
  );
}
