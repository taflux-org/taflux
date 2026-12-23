/**
 * The one model of a folder tree in the editor
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-a53d534): «Settings → Bundles»
 * (docs/graveyard/entwurf/ordner-verwalten.md#tfx-2774268) and the folders
 * beside the search build their trees here, each from its own data. Also
 * the moves the bundle tree's actions make (#tfx-276bf87), without the
 * interface: renaming, merging and dissolving a folder and creating a
 * subfolder by moving are one `move_notes` each, with pairs worked out
 * here.
 */

export interface TreeBundle {
  path: string;
  /** Absent where only the path is known (`directory_overview`). */
  bundle_id?: string;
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
  /**
   * The notes in this folder and below it, an inbox's left out
   * (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb); only where `buildTree` was
   * given counts.
   */
  count?: number;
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
 * every other row. With `counts` (notes directly in a folder) each node
 * gets `count`; the notes of an inbox folder are not counted, because the
 * inbox folder is no node.
 */
export function buildTree(
  bundles: readonly TreeBundle[],
  plainFolders: readonly string[],
  counts?: ReadonlyMap<string, number>,
): Map<string, TreeNode> {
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
  if (counts) {
    for (const n of nodes.values()) n.count = 0;
    for (const [folder, notes] of counts) {
      if (folder === "" || !nodes.has(folder)) continue;
      for (let node = nodes.get(folder); node; node = node.parent === null ? undefined : nodes.get(node.parent)) {
        node.count = (node.count ?? 0) + notes;
      }
    }
  }
  return nodes;
}

/** A row of the folder tree beside the search. */
export interface FolderRow {
  path: string;
  depth: number;
  count: number;
  kind: TreeNode["kind"];
  /** The name shown, where it is not the last part of the path («My area»). */
  label?: string;
  /** The whole path as shown, where it is not the path itself (the own area, ADR 0078). */
  title?: string;
}

/**
 * The folders beside the search, from `directory_overview`: the readable
 * notes per folder and the readable bundles. Built as the bundle tree is,
 * so both show the same folders the same way: an inbox folder is left
 * out and its notes are not counted (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb);
 * the inbox has its way through the start page. A folder without a
 * readable note is not offered: filtering by it would find nothing.
 */
export function overviewRows(
  folders: readonly { folder: string; notes: number }[],
  bundlePaths: readonly string[],
): FolderRow[] {
  const counts = new Map<string, number>();
  for (const f of folders) counts.set(f.folder, (counts.get(f.folder) ?? 0) + f.notes);
  const nodes = buildTree(
    bundlePaths.map((path) => ({ path })),
    [...counts.keys()].filter((f) => f !== ""),
    counts,
  );
  return visibleRows(nodes, { open: new Set(nodes.keys()), filter: "", showEmpty: true })
    .filter((n) => (n.count ?? 0) > 0)
    .map((n) => ({ path: n.path, depth: n.depth, count: n.count ?? 0, kind: n.kind }));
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

/**
 * A name made comparable: lower case, without accents, and German umlauts
 * as German writes them without (`ae`, `oe`, `ue`, `ss`), because that is how
 * folder and file names are written (ADR 0063, `suggestName`). So «lüftung»
 * finds `lueftungstechnik`, and «lueftung» a title with «Lüftung». `at` says
 * for each character which one of the text it came from, for highlighting.
 * The server compares the same way (`foldName`, retrieval catalog.ts).
 */
export function foldName(text: string): { text: string; at: number[] } {
  let out = "";
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    const folded = foldChar(ch);
    out += folded;
    for (let k = 0; k < folded.length; k++) at.push(i);
    i += ch.length;
  }
  return { text: out, at };
}

const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };
const foldChar = (ch: string): string => {
  const lower = ch.toLowerCase();
  return UMLAUTS[lower] ?? lower.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
};

/** The words of a search among names, folded; a `*` typed by habit says nothing. */
export const nameWords = (query: string): string[] =>
  foldName(query.normalize("NFC").replace(/\*/g, " "))
    .text.split(/\s+/)
    .filter((w) => w !== "");

/** Where the words of a search stand in a folder's path. */
export interface PathMatch {
  /** Start and end (exclusive) of each hit, sorted, overlaps joined. */
  ranges: [number, number][];
  /** A word stands at the start of a folder name in the path. */
  atNameStart: boolean;
}

/**
 * The search rule for folders, the same at every place that offers them
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-6c6ead7): the query split at spaces,
 * case and umlauts left aside (`foldName`); a folder is a hit when every word stands somewhere in
 * its whole path. So «bau» finds `fachwissen/bauingenieurwesen/geotechnik`
 * and «bau wasser» `fachwissen/bauingenieurwesen/wasserbau`. An empty
 * query matches every folder, with nothing to highlight.
 */
export function matchFolderPath(path: string, query: string): PathMatch | null {
  const words = nameWords(query);
  const hay = foldName(path).text;
  if (!words.every((w) => hay.includes(w))) return null;
  const ranges = wordRanges(path, query);
  const atNameStart = ranges.some(([from]) => from === 0 || path[from - 1] === "/");
  return { ranges, atNameStart };
}

/**
 * How many hits a flat list of folders shows
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb).
 */
export const FOLDER_HITS_SHOWN = 25;

/**
 * The hits of a search among folders, in the order a flat list shows
 * them (docs/graveyard/entwurf/ordnerbaum.md#tfx-6c6ead7): first the paths in which
 * a word stands at the start of a folder name, then the rest, each group
 * alphabetical. At most `limit`; `more` says how many were left out, for
 * «x more — keep typing».
 */
export function rankFolderPaths<T>(
  items: readonly T[],
  query: string,
  pathOf: (item: T) => string,
  limit = FOLDER_HITS_SHOWN,
  /** Shown before the others, whatever the match: bundles before folders. */
  first: (item: T) => boolean = () => false,
): { hits: { item: T; match: PathMatch }[]; more: number } {
  const front: { item: T; match: PathMatch }[] = [];
  const rest: { item: T; match: PathMatch }[] = [];
  for (const item of items) {
    const match = matchFolderPath(pathOf(item), query);
    if (match) (match.atNameStart ? front : rest).push({ item, match });
  }
  const byPath = (a: { item: T }, b: { item: T }): number => pathOf(a.item).localeCompare(pathOf(b.item));
  const ranked = [...front.sort(byPath), ...rest.sort(byPath)];
  const all = [...ranked.filter((h) => first(h.item)), ...ranked.filter((h) => !first(h.item))];
  return { hits: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

/**
 * Where any word of a search stands in a text, for highlighting a name
 * (the hit itself is decided by `matchFolderPath` over the whole path):
 * start and end of each, sorted, overlaps joined.
 */
export function wordRanges(text: string, query: string): [number, number][] {
  const words = nameWords(query);
  const { text: hay, at: origin } = foldName(text);
  const found: [number, number][] = [];
  for (const w of words) {
    for (let at = hay.indexOf(w); at >= 0; at = hay.indexOf(w, at + 1)) {
      // Back to the text's own characters: «ü» is two of the folded ones.
      const last = origin[at + w.length - 1];
      let end = at + w.length;
      while (end < origin.length && origin[end] === last) end++;
      found.push([origin[at] ?? 0, origin[end] ?? text.length]);
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ranges: [number, number][] = [];
  for (const r of found) {
    const last = ranges.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else ranges.push([r[0], r[1]]);
  }
  return ranges;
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
