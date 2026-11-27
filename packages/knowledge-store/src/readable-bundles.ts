/**
 * The bundles a search may draw from, as a value only one function can make.
 *
 * Why a sealed type and not a plain `string[]`: the index takes this list as a
 * required option, so a call that forgets it does not compile. A plain array
 * would compile with anything — `[]` typed in a hurry, or every bundle id
 * collected "for now" — and the reader circle (`readers` in the manifest)
 * would be bypassed without anyone noticing. The only producer is
 * `readableBundlesFor` in `bundles.ts`, which derives the list from the
 * manifests and the asking principal on every request.
 *
 * `sealReadableBundles` is deliberately not exported from the package index:
 * outside this library the value can only be obtained the intended way.
 */

declare const readableBundlesBrand: unique symbol;

export interface ReadableBundles {
  /**
   * Stable bundle ids (`bundle_id`, not the path, so a moved bundle keeps its
   * permission). `""` stands for files outside every bundle; it is only ever
   * present in a tree that has no bundle at all (see `readableBundlesFor`).
   * Empty means: nothing may be found.
   */
  readonly ids: readonly string[];
  readonly [readableBundlesBrand]: true;
}

/** Internal: the one place a `ReadableBundles` value is created. */
export function sealReadableBundles(ids: Iterable<string>): ReadableBundles {
  const unique = [...new Set(ids)].sort();
  return Object.freeze({ ids: Object.freeze(unique) }) as ReadableBundles;
}
