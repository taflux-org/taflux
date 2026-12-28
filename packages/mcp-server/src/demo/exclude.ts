/**
 * `taflux demo init --exclude-bundles <path>,…`: the demo without some of
 * its bundles, for example without `fachwissen` (1700 articles) where the
 * model would need an hour to read them in.
 *
 * Left out are a bundle's manifest and every step that writes in it or only
 * touches what it holds. A step that ties what stays to what is left out
 * (an edge, a resolution, a `{{key}}` in a text) stops the build: a demo
 * that points at sections it does not have is worse than none.
 *
 * The medium size (fixture-medium.ts) leaves out most bundles on purpose: it
 * drops such an edge or resolution (`dropTies`). A `{{key}}` in a text still
 * stops the build: the sentence around it would make no sense without it.
 */
import type { Scenario, Step } from "./scenario.js";

export class ExcludeBundlesError extends Error {}

/** The keys of sections a step touches, apart from the ones it creates. */
function touched(step: Step): string[] {
  switch (step.kind) {
    case "section":
      return [step.note, ...(step.after ? [step.after] : [])];
    case "state":
    case "confirm":
    case "write":
    case "process":
    case "reopen":
    case "request":
    case "research":
      return [step.key];
    case "relate":
    case "edge-note":
      return [step.key, step.to];
    case "resolve":
      return [step.key, step.other];
    case "defaults":
      return [step.note];
    default:
      return [];
  }
}

/** The `{{key}}` references in the text a step writes. */
function placeholders(step: Step): string[] {
  const body = step.kind === "note" || step.kind === "section" || step.kind === "write" ? step.body : "";
  // biome-ignore lint/style/noNonNullAssertion: group 1 of the pattern is not optional, so a match always has it.
  return [...body.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]!.trim());
}

function describe(step: Step): string {
  const key = "key" in step ? ` ${step.key}` : "";
  const to =
    step.kind === "relate" || step.kind === "edge-note"
      ? ` -> ${step.to}`
      : step.kind === "resolve"
        ? ` <-> ${step.other}`
        : "";
  return `${step.kind}${key}${to}`;
}

export function excludeBundles(
  scenario: Scenario,
  paths: readonly string[],
  options: { dropTies?: boolean } = {},
): Scenario {
  if (paths.length === 0) return scenario;
  const known = Object.values(scenario.bundles).map((b) => b.path);
  const unknown = paths.filter((p) => !known.includes(p));
  if (unknown.length) {
    throw new ExcludeBundlesError(
      `no bundle ${unknown.map((p) => `"${p}"`).join(", ")} in the demo; ` + `known: ${known.join(", ")}`,
    );
  }
  const inExcluded = (file: string) => paths.some((p) => file.startsWith(`${p}/`));

  // The sections that would be written in an excluded bundle.
  const gone = new Set<string>();
  for (const step of scenario.steps) {
    if (step.kind === "note" && inExcluded(step.file)) gone.add(step.key);
    if (step.kind === "import" && inExcluded(step.file)) {
      gone.add(step.key);
      step.section_keys.forEach((k) => {
        gone.add(k);
      });
    }
    if (step.kind === "section" && gone.has(step.note)) gone.add(step.key);
  }

  const kept: Step[] = [];
  const problems: string[] = [];
  for (const step of scenario.steps) {
    if (step.kind === "articles" || step.kind === "scope") {
      if (!paths.includes(step.bundle)) kept.push(step);
      continue;
    }
    if ((step.kind === "note" || step.kind === "section" || step.kind === "import") && gone.has(step.key)) {
      continue;
    }
    const keys = touched(step);
    const out = keys.filter((k) => gone.has(k));
    if (out.length > 0 && out.length === keys.length) continue;
    const isTie = step.kind === "relate" || step.kind === "edge-note" || step.kind === "resolve";
    if (out.length > 0 && isTie && options.dropTies) continue;
    if (out.length > 0) {
      problems.push(`${describe(step)} (needs ${out.join(", ")})`);
      continue;
    }
    const refs = placeholders(step).filter((k) => gone.has(k));
    if (refs.length) {
      problems.push(`${describe(step)} (its text links to ${refs.join(", ")})`);
      continue;
    }
    kept.push(step);
  }
  if (problems.length) {
    throw new ExcludeBundlesError(
      `cannot leave out ${paths.join(", ")}: ${problems.length} step(s) of what ` +
        `stays need it:\n  ${problems.join("\n  ")}`,
    );
  }

  // Clock steps that no longer precede anything are harmless; keep them.
  return {
    ...scenario,
    bundles: Object.fromEntries(Object.entries(scenario.bundles).filter(([, b]) => !paths.includes(b.path))),
    scaffold: Object.fromEntries(Object.entries(scenario.scaffold).filter(([file]) => !inExcluded(file))),
    steps: kept,
  };
}
