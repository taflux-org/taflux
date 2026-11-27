import { Document } from "yaml";

import {
  BUNDLE_INDEX_FILENAME,
  OKF_VERSION,
  isWithinPath,
  normalizeBundlePath,
  type BundleInfo,
} from "./bundles.js";

/**
 * The generated `index.md` of a bundle, following OKF §6 (sections of
 * `* [Title](url) - description` entries).
 *
 * - **Every bundle gets one**, although OKF §3 makes it optional: the
 *   `okf_version` lives in the bundle-root index (§11), and every bundle must
 *   be able to become a repository of its own.
 * - **It is generated, never hand-edited**, so it cannot go stale.
 * - **Nested bundles are listed as subdirectories, not as content.** Each
 *   bundle's index is a root index (the only kind allowed frontmatter, §6/§11),
 *   and generated material stays within one bundle, so no other bundle's
 *   content leaks into this bundle's history.
 */

export interface BundleIndexInput {
  bundle: BundleInfo;
  /** Every knowledge note in the tree, with its title and one-line summary. */
  notes: { file: string; title: string; description?: string }[];
  /** All bundlePaths, so nested ones can be named rather than absorbed. */
  allBundles: readonly BundleInfo[];
  /** Generated view files, listed as the second entry point. */
  views?: string[];
}

export interface GeneratedBundleIndex {
  file: string;
  markdown: string;
}

/** The notes that belong to this bundle and not to a nested one. */
export function notesOfBundle(
  bundle: string,
  notes: readonly { file: string; title: string; description?: string }[],
  allBundles: readonly BundleInfo[],
): { file: string; title: string; description?: string }[] {
  const ns = normalizeBundlePath(bundle);
  const nested = allBundles
    .map((b) => normalizeBundlePath(b.path))
    .filter((p) => p !== ns && isWithinPath(ns, p));
  return notes
    .filter((n) => {
      if (!isWithinPath(ns, n.file)) return false;
      return !nested.some((inner) => isWithinPath(inner, n.file));
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** A bundle-relative link from this bundle's index to one of its files. */
function relativeLink(bundle: string, file: string): string {
  const ns = normalizeBundlePath(bundle);
  return ns === "" ? file : file.slice(ns.length + 1);
}

/**
 * Generates one bundle's `index.md`. Deterministic, so regenerating it on
 * every write does not churn the history.
 */
export function generateBundleIndex(
  input: BundleIndexInput,
): GeneratedBundleIndex {
  const ns = normalizeBundlePath(input.bundle.path);
  const own = notesOfBundle(ns, input.notes, input.allBundles);
  const nested = input.allBundles
    .map((b) => ({ ...b, path: normalizeBundlePath(b.path) }))
    .filter((b) => b.path !== ns && isWithinPath(ns, b.path))
    // Direct child bundles only: no other bundle may lie in between. Plain
    // folders in between do not count, so `projekte/alpha` is listed at the
    // root when `projekte` is a plain folder.
    .filter(
      (b) =>
        !input.allBundles.some((other) => {
          const p = normalizeBundlePath(other.path);
          return (
            p !== ns &&
            p !== b.path &&
            isWithinPath(ns, p) &&
            isWithinPath(p, b.path)
          );
        }),
    )
    .sort((a, b) => a.path.localeCompare(b.path));

  // OKF §8: a bundle-root index may carry only the `okf_version` key; any
  // other key breaks conformance (§11.3). taflux's own data lives in
  // `.taflux.yaml`.
  const yamlText = new Document({ okf_version: OKF_VERSION })
    .toString()
    .trimEnd();

  const lines: string[] = [`---`, yamlText, `---`, ``];

  // The "generated" note goes into the body, since §8 allows no extra key.
  lines.push(`# Notes`, ``);
  if (own.length === 0) {
    lines.push(`* _No notes in this bundle yet._`, ``);
  } else {
    for (const n of own) {
      // §8 asks for the note's description; the path is the fallback.
      const link = relativeLink(ns, n.file);
      lines.push(`* [${n.title}](${link}) - ${n.description ?? link}`);
    }
    lines.push(``);
    lines.push(`_Generated from the tree; never edited by hand._`);
    lines.push(``);
  }

  if (nested.length > 0) {
    lines.push(`# Subdirectories`, ``);
    for (const b of nested) {
      const sub = relativeLink(ns, b.path) + "/";
      lines.push(
        `* [${b.path}](${sub}) - its own bundle (\`${b.bundle_id}\`), with its own ` +
          `reader circle and its own index`,
      );
    }
    lines.push(``);
  }

  // Until 2026-11-18 an «Included bundles» list stood here; inclusions are
  // retired (ADR 0017). An index.md generated then still carries it, and
  // `rebuild_derived` writes it anew without.

  const views = (input.views ?? []).filter((v) => isWithinPath(ns, v)).sort();
  if (views.length > 0) {
    lines.push(`# Views`, ``);
    for (const v of views) {
      const link = relativeLink(ns, v);
      lines.push(`* [${link}](${link}) - generated view`);
    }
    lines.push(``);
  }

  return {
    file: ns === "" ? BUNDLE_INDEX_FILENAME : `${ns}/${BUNDLE_INDEX_FILENAME}`,
    markdown: lines.join("\n").replace(/\n+$/, "\n"),
  };
}
