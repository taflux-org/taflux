/**
 * The tree of «Settings → Bundles» (docs/graveyard/entwurf/ordner-verwalten.md#tfx-2774268)
 * and the moves its actions make (#tfx-276bf87), without the interface:
 * renaming, merging and dissolving a folder and creating a subfolder by
 * moving are one `move_notes` each, with pairs worked out here.
 */

export interface TreeBundle {
  path: string;
  bundle_id: string;
  notes?: number;
  notes_in_subtree?: number;
  general_inbox?: boolean;
}

export interface TreeNode {
  path: string;
  /** The last part of the path; the bundle root has none. */
  name: string;
  /** A bundle, a folder inside one, or a folder outside every bundle. */
  kind: "bundle" | "folder" | "container";
  bundle?: TreeBundle;
  /** For a folder inside a bundle: that bundle. */
  owner?: TreeBundle;
  parent: string | null;
  children: string[];
  depth: number;
}

export const INBOX_FOLDER = "inbox";

export const dirOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const within = (ancestor: string, path: string): boolean =>
  ancestor === "" || path === ancestor || path.startsWith(`${ancestor}/`);

/** The bundle a path lies in: the longest bundle path that holds it. */
export function ownerOf<B extends TreeBundle>(path: string, bundles: readonly B[]): B | undefined {
  let best: B | undefined;
  for (const b of bundles) {
    if (within(b.path, path) && (!best || b.path.length > best.path.length)) best = b;
  }
  return best;
}

/**
 * Whether a folder is the inbox of a bundle (`<bundle>/inbox`). Not shown
 * in the tree: the inbox has its way through the start page.
 */
export function isInboxFolder(path: string, bundles: readonly TreeBundle[]): boolean {
  const owner = ownerOf(path, bundles);
  if (!owner) return false;
  const rel = owner.path === "" ? path : path.slice(owner.path.length + 1);
  return rel === INBOX_FOLDER || rel.startsWith(`${INBOX_FOLDER}/`);
}

/**
 * Bundles and folders as one tree. The bundle root of an old repository
 * (path "") stands at the top as a row of its own, not as the parent of
 * every other row.
 */
export function buildTree(bundles: readonly TreeBundle[], plainFolders: readonly string[]): Map<string, TreeNode> {
  const nodes = new Map<string, TreeNode>();
  for (const b of bundles) {
    nodes.set(b.path, {
      path: b.path,
      name: nameOf(b.path),
      kind: "bundle",
      bundle: b,
      parent: null,
      children: [],
      depth: 0,
    });
  }
  const others = bundles.filter((b) => b.path !== "");
  for (const f of plainFolders) {
    if (nodes.has(f) || isInboxFolder(f, bundles)) continue;
    const owner = ownerOf(f, others);
    nodes.set(f, {
      path: f,
      name: nameOf(f),
      kind: owner ? "folder" : "container",
      ...(owner ? { owner } : {}),
      parent: null,
      children: [],
      depth: 0,
    });
  }
  // Folders on the way to a bundle that the server did not list.
  for (const p of [...nodes.keys()]) {
    for (let d = dirOf(p); d !== ""; d = dirOf(d)) {
      if (nodes.has(d)) continue;
      const owner = ownerOf(d, others);
      if (owner && isInboxFolder(d, bundles)) break;
      nodes.set(d, {
        path: d,
        name: nameOf(d),
        kind: owner ? "folder" : "container",
        ...(owner ? { owner } : {}),
        parent: null,
        children: [],
        depth: 0,
      });
    }
  }
  for (const n of nodes.values()) {
    if (n.path === "") continue;
    for (let d = dirOf(n.path); d !== ""; d = dirOf(d)) {
      if (nodes.has(d)) {
        n.parent = d;
        break;
      }
    }
  }
  const sorted = [...nodes.values()].sort((a, b) => a.path.localeCompare(b.path));
  // biome-ignore lint/style/noNonNullAssertion: every parent path has a node: the loop above adds the folders on the way.
  for (const n of sorted) if (n.parent !== null) nodes.get(n.parent)!.children.push(n.path);
  // biome-ignore lint/style/noNonNullAssertion: every parent path has a node: the loop above adds the folders on the way.
  const depthOf = (n: TreeNode): number => (n.parent === null ? 0 : depthOf(nodes.get(n.parent)!) + 1);
  for (const n of nodes.values()) n.depth = depthOf(n);
  return nodes;
}

/** A bundle without any note, in its folders or its inbox. */
export const isEmptyBundle = (n: TreeNode): boolean => n.kind === "bundle" && n.bundle?.notes_in_subtree === 0;

/**
 * The rows to show, in order. With a filter: every row whose name holds
 * it, with the rows above it, all open. Without: the top rows, and below
 * an open row its children.
 */
export function visibleRows(
  nodes: Map<string, TreeNode>,
  opts: { open: ReadonlySet<string>; filter: string; showEmpty: boolean },
): TreeNode[] {
  const q = opts.filter.trim().toLowerCase();
  const shown = (n: TreeNode): boolean => opts.showEmpty || !isEmptyBundle(n);
  let keep: Set<string> | null = null;
  if (q !== "") {
    keep = new Set();
    for (const n of nodes.values()) {
      if (!shown(n) || !n.name.toLowerCase().includes(q)) continue;
      // biome-ignore lint/style/noNonNullAssertion: every parent path has a node: the loop above adds the folders on the way.
      for (let p: string | null = n.path; p !== null; p = nodes.get(p)!.parent) keep.add(p);
    }
  }
  const out: TreeNode[] = [];
  const walk = (paths: readonly string[]): void => {
    for (const p of paths) {
      // biome-ignore lint/style/noNonNullAssertion: the paths come from the children lists, and each child has a node.
      const n = nodes.get(p)!;
      if (!shown(n) || (keep && !keep.has(p))) continue;
      out.push(n);
      if (keep || opts.open.has(p)) walk(n.children);
    }
  };
  walk(
    [...nodes.values()]
      .filter((n) => n.parent === null)
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((n) => n.path),
  );
  return out;
}

/** The part of `name` the filter matched, for highlighting. */
export function matchOf(name: string, filter: string): [string, string, string] | null {
  const q = filter.trim().toLowerCase();
  if (q === "") return null;
  const at = name.toLowerCase().indexOf(q);
  if (at < 0) return null;
  return [name.slice(0, at), name.slice(at, at + q.length), name.slice(at + q.length)];
}

export interface Move {
  from: string;
  to: string;
}

/** Notes into one folder, each keeping its file name. */
export const movesInto = (files: readonly string[], folder: string): Move[] =>
  files.map((f) => ({ from: f, to: `${folder}/${nameOf(f)}` }));

/**
 * Every note under `folder` to the same place under `target`, subfolders
 * kept: renaming (`target` the new name), merging (`target` another
 * folder) and dissolving (`target` the folder above).
 */
export const movesUnder = (files: readonly string[], folder: string, target: string): Move[] =>
  files
    .filter((f) => within(folder, f))
    .map((f) => ({ from: f, to: `${target}${f.slice(folder.length)}`.replace(/^\//, "") }));

/** The way back: each move turned round. */
export const reversed = (moves: readonly Move[]): Move[] => moves.map((m) => ({ from: m.to, to: m.from }));
