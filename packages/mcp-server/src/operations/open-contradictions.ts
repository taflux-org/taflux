import {
  EVERYONE,
  TafluxError,
  contradictionInForce,
  readableBundlesFor,
  termForRole,
  type BundleInfo,
  type BundleMap,
  type FileSystemPort,
  type Person,
  type Principal,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { loadVocabulary } from "./write-path.js";

/**
 * The admin's list «Contradictions» (ADR 0037, decided 2026-11-23): how
 * many open contradictions stand between which bundles, which groups can
 * resolve them, and, where none can, what would let one.
 *
 * Groups, not persons: taflux knows a person only from her sign-in, and
 * the groups of a bundle are declared without members (ADR 0011). A group
 * «can resolve» when it may read both bundles and holds both roles
 * (maintainer and confirmer, as `resolve_contradiction` needs) in both. A
 * person in several groups may manage where no single group does; the list
 * says so rather than claim nobody can.
 *
 * Of each end the asker sees file, id and title only when she may read
 * it, as everywhere else (ADR 0010): an admin administers the bundles, she
 * does not read them all. Bundle paths and group names she sees anyway in
 * «Roles per bundle».
 *
 * From the directory, one query; refused without it (directory_unavailable),
 * as the editor's lists.
 */

export interface ContradictionEnd {
  bundle: string;
  /** Only when the asker may read this end. */
  file?: string;
  section_id?: string;
  title?: string;
}

/** One way to let a group resolve the contradictions of a pair. */
export interface ContradictionHint {
  group: string;
  /** Where it lacks roles. */
  bundle: string;
  missing: ("reader" | "maintainer" | "confirmer")[];
}

export interface ContradictionPair {
  /** Bundle paths, sorted; one path for a contradiction within a bundle. */
  bundles: string[];
  count: number;
  /** Groups that may resolve them; empty when none alone may. */
  resolvers: string[];
  /** Only when `resolvers` is empty: what would let a group resolve them. */
  hints?: ContradictionHint[];
  /**
   * Only for a pair of two bundles that both share their rules: setting
   * both to «holds only here» would make the contradictions none (ADR 0036)
   * — when the rules are really meant only there.
   */
  scope_local_possible?: true;
  /** The first ones, each end as far as the asker may read it. */
  items: { a: ContradictionEnd; b: ContradictionEnd }[];
}

export interface OpenContradictionsResult {
  pairs: ContradictionPair[];
  total: number;
  /** The commit the directory had read when it answered. */
  indexed_commit: string;
}

/** Items listed per pair; the count says how many there are. */
export const ITEMS_PER_PAIR = 20;

const ROLES = ["reader", "maintainer", "confirmer"] as const;

function groupsIn(b: BundleInfo, role: (typeof ROLES)[number]): string[] {
  return role === "reader"
    ? b.readers
    : role === "maintainer"
      ? b.maintainers ?? []
      : b.confirmers ?? [];
}

function holds(b: BundleInfo, role: (typeof ROLES)[number], group: string): boolean {
  const list = groupsIn(b, role);
  return list.includes(EVERYONE) || list.includes(group);
}

function missingIn(b: BundleInfo, group: string): ContradictionHint["missing"] {
  return ROLES.filter((r) => !holds(b, r, group));
}

/** Resolvers and, without any, hints, for one pair of bundles. */
export function whoMayResolve(
  a: BundleInfo,
  b: BundleInfo,
): { resolvers: string[]; hints: ContradictionHint[] } {
  const groups = new Set<string>();
  for (const x of [a, b]) {
    for (const r of ROLES) for (const g of groupsIn(x, r)) if (g !== EVERYONE) groups.add(g);
  }
  const sorted = [...groups].sort();
  const resolvers = sorted.filter(
    (g) => missingIn(a, g).length === 0 && missingIn(b, g).length === 0,
  );
  if (resolvers.length) return { resolvers, hints: [] };
  // A group that may already resolve on one side: what it lacks on the other.
  const hints: ContradictionHint[] = [];
  for (const g of sorted) {
    const ma = missingIn(a, g);
    const mb = missingIn(b, g);
    if (ma.length === 0 && mb.length) hints.push({ group: g, bundle: b.path, missing: mb });
    else if (mb.length === 0 && ma.length) hints.push({ group: g, bundle: a.path, missing: ma });
  }
  return { resolvers, hints };
}

export async function listOpenContradictionsOp(deps: {
  fs: FileSystemPort;
  directory?: Directory;
  who: Person | Principal;
}): Promise<OpenContradictionsResult> {
  const lists = await deps.directory?.lists?.();
  if (!lists) {
    throw new TafluxError(
      "directory_unavailable",
      "The directory is not ready (no pass of the index service yet, or " +
        "its database is not reachable). Nothing was read; ask again later.",
      { reason: "directory_unavailable" },
    );
  }
  const bundles: BundleMap = await loadBundleMap(deps.fs);
  const readable = new Set(readableBundlesFor(bundles, deps.who).ids);
  const vocab = await loadVocabulary(deps.fs);
  const contra = termForRole(vocab, "contradiction");
  // Path, id and title come only for readable ends (masked in the query).
  const rows = contra ? await lists.store.contradictionEdges([contra], [...readable]) : [];

  const byPair = new Map<string, ContradictionPair & { a: BundleInfo; b: BundleInfo }>();
  let total = 0;
  for (const r of rows) {
    const inForce = contradictionInForce(
      { bundleId: r.src_bundle || undefined, scope: r.src_scope === "local" ? "local" : "shared" },
      { bundleId: r.dst_bundle || undefined, scope: r.dst_scope === "local" ? "local" : "shared" },
    );
    if (!inForce) continue;
    const ba = bundles.byId(r.src_bundle);
    const bb = bundles.byId(r.dst_bundle);
    // Outside every bundle: no roles to name, nobody may confirm there.
    if (!ba || !bb) continue;
    const [first, second] = ba.path <= bb.path ? [ba, bb] : [bb, ba];
    const key = `${first.path}\u0000${second.path}`;
    let pair = byPair.get(key);
    if (!pair) {
      pair = {
        bundles: first.path === second.path ? [first.path] : [first.path, second.path],
        count: 0,
        resolvers: [],
        items: [],
        a: first,
        b: second,
      };
      byPair.set(key, pair);
    }
    pair.count++;
    total++;
    if (pair.items.length < ITEMS_PER_PAIR) {
      const end = (
        b: BundleInfo,
        file: string,
        id: string,
        title: string,
      ): ContradictionEnd =>
        readable.has(b.bundle_id) && file && id
          ? { bundle: b.path, file, section_id: id, title }
          : { bundle: b.path };
      pair.items.push({
        a: end(ba, r.src_path, r.src_id, r.src_title),
        b: end(bb, r.dst_path, r.dst_id, r.dst_title),
      });
    }
  }

  const pairs: ContradictionPair[] = [];
  for (const p of byPair.values()) {
    const { resolvers, hints } = whoMayResolve(p.a, p.b);
    const separate = p.a.bundle_id !== p.b.bundle_id;
    pairs.push({
      bundles: p.bundles,
      count: p.count,
      resolvers,
      ...(resolvers.length === 0 ? { hints } : {}),
      // Any contradiction still counted here is in force, so not both ends
      // are local already; scope is a section's or its bundle's.
      ...(separate ? { scope_local_possible: true as const } : {}),
      items: p.items,
    });
  }
  // The ones nobody can resolve first, then by size.
  pairs.sort(
    (x, y) =>
      Number(x.resolvers.length > 0) - Number(y.resolvers.length > 0) ||
      y.count - x.count ||
      x.bundles.join("/").localeCompare(y.bundles.join("/")),
  );
  return {
    pairs,
    total,
    indexed_commit: (await lists.store.indexedCommit()) ?? lists.marker,
  };
}
