import {
  parseReferrerRegister,
  referrerPathFor,
  type FileSystemPort,
  type GitPort,
  type GitAuthor,
  type IndexPort,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { resolveRef } from "../ref-resolver.js";
import { parseRef } from "@taflux/knowledge-store";

export interface BrokenReference {
  bundle: string;
  from_file: string;
  from_section: string;
  rel: string;
  target: string;
}

/**
 * The result of a check run. `repaired` and `commits` are always empty now
 * and kept so the result shape is stable: no path is stored any more, so
 * there is no stale hint to repair (the former repair commit is gone).
 */
export interface ResolveReferrersResult {
  checked: number;
  resolved: number;
  repaired: never[];
  broken: BrokenReference[];
  commits: string[];
}

/**
 * Periodic check of the referrer registers, in which each bundle lists its
 * outgoing references.
 *
 * A reference resolves when its bundle holds the section; the rest are
 * reported as broken.
 */
export async function resolveReferrersOp(
  fs: FileSystemPort,
  _git: GitPort,
  _author: GitAuthor,
  index: IndexPort | undefined,
): Promise<ResolveReferrersResult> {
  const bundles = await loadBundleMap(fs);
  const ctx = { fs, bundles, index };
  const broken: BrokenReference[] = [];
  let checked = 0;
  let resolved = 0;

  for (const bundle of bundles.all()) {
    const text = await fs.readFile(referrerPathFor(bundle.path));
    const register = parseReferrerRegister(text);
    if (!register) continue;
    for (const entry of register.references) {
      checked++;
      const ref = parseRef(
        entry.target,
        entry.from_file,
        bundles.bundlePathOf(entry.from_file) ?? undefined,
      );
      const outcome = ref ? await resolveRef(ctx, ref) : { stage: "dangling" };
      if (outcome.stage !== "dangling") {
        resolved++;
        continue;
      }
      broken.push({
        bundle: bundle.path,
        from_file: entry.from_file,
        from_section: entry.from_section,
        rel: entry.rel,
        target: entry.target,
      });
    }
  }

  return { checked, resolved, repaired: [], broken, commits: [] };
}
