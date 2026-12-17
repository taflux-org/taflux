import {
  parseDocument,
  addressableView,
  getSection,
  noteStateOf,
  deriveSection,
  isWithinPath,
  type BundleMap,
  type FileSystemPort,
  type IndexPort,
  type Ref,
  type Trust,
  type Validity,
} from "@taflux/knowledge-store";

import { isKnowledgePath } from "./bundle-registry.js";

/**
 * Resolving section addresses.
 *
 * A stored edge names `sec-…` (same file) or `bnd_…:sec-…`; no path is
 * stored, so a `git mv` cannot leave a stale one behind and there is nothing
 * to repair. Resolution, cheapest first:
 *
 *   1. file: the reference already names its file (same file, or a path given
 *      as input);
 *   2. id_index: the index knows where the id lives;
 *   3. bundle: scan the files of the named bundle for the heading marker;
 *   4. dangling: reported, never guessed.
 *
 * The former stages `hint` and the repair commit (`repairReferences`) are gone
 * with the stored path hint.
 */

export type ResolutionStage = "file" | "id_index" | "bundle" | "dangling";

export interface ResolvedRef {
  ref: Ref;
  stage: ResolutionStage;
  /** Present when the far end was found: where it lives. */
  file?: string;
  title?: string;
  validity?: Validity;
  trust?: Trust;
}

export interface ResolveContext {
  fs: FileSystemPort;
  bundles: BundleMap;
  index?: IndexPort | undefined;
}

/** Title and derived state of `sectionId` if it exists in `file`, else null. */
async function sectionLivesIn(
  fs: FileSystemPort,
  file: string,
  sectionId: string,
): Promise<{ title: string; validity?: Validity; trust?: Trust } | null> {
  if (!file) return null;
  const md = await fs.readFile(file);
  if (md === null) return null;
  const parsed = parseDocument(md);
  const section = getSection(addressableView(parsed), sectionId);
  if (!section) return null;
  const state = noteStateOf(parsed).sections.find((s) => s.id === sectionId);
  return {
    title: section.title,
    ...(state
      ? {
          validity: state.validity,
          trust: deriveSection(state, section.body).trust,
        }
      : {}),
  };
}

/** Resolves one reference to the file that holds it. */
export async function resolveRef(
  ctx: ResolveContext,
  ref: Ref,
): Promise<ResolvedRef> {
  const found = (
    stage: ResolutionStage,
    file: string,
    info: {
      title: string;
      validity?: Validity;
      trust?: Trust;
    },
  ): ResolvedRef => ({
    ref: { ...ref, file },
    stage,
    file,
    title: info.title,
    ...(info.validity ? { validity: info.validity } : {}),
    ...(info.trust ? { trust: info.trust } : {}),
  });

  if (ref.file) {
    const info = await sectionLivesIn(ctx.fs, ref.file, ref.sectionId);
    if (info) return found("file", ref.file, info);
  }

  const bundle = ref.bundleId ? ctx.bundles.byId(ref.bundleId) : undefined;
  if (ctx.index?.lookupSection) {
    // With the bundle, the index reads only its partitions (ADR 0074).
    const located = await ctx.index.lookupSection(ref.sectionId, bundle?.bundle_id);
    if (
      located &&
      (!bundle || ctx.bundles.bundlePathOf(located.file) === bundle.path)
    ) {
      const info = await sectionLivesIn(ctx.fs, located.file, ref.sectionId);
      if (info) return found("id_index", located.file, info);
    }
  }

  if (bundle) {
    const files = (await ctx.fs.listFiles(bundle.path || "."))
      .filter((f) => isKnowledgePath(f) && isWithinPath(bundle.path, f))
      // Files of a nested bundle belong to that bundle, not this one.
      .filter((f) => ctx.bundles.bundlePathOf(f) === bundle.path)
      .sort();
    for (const f of files) {
      const info = await sectionLivesIn(ctx.fs, f, ref.sectionId);
      if (info) return found("bundle", f, info);
    }
  }

  return { ref, stage: "dangling" };
}
