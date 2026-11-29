import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseDocument as parseYamlDoc } from "yaml";

import { BundleFileSystem } from "./fs-adapter.js";
import { SystemGit } from "./git-adapter.js";
import { GitTreeFileSystem } from "./indexer/git-tree-fs.js";

import { oncePerCall, withReadOnlyCall } from "./per-call.js";
import {
  SummaryStore,
  sameSummary,
  titleOf,
  type NoteSummary,
} from "./note-summaries.js";
import {
  BundleMap,
  RoleRegistry,
  EVERYONE,
  KNOWN_PRINCIPALS,
  MANIFEST_FILENAME,
  INBOX_BUNDLE,
  parseManifest,
  serializeManifest,
  manifestPathFor,
  bundleIndexPathFor,
  normalizeBundlePath,
  newBundleId,
  generateBundleIndex,
  parseDocument,
  listSections,
  collectOutgoingReferences,
  serializeReferrerRegister,
  referrerPathFor,
  isWithinPath,
  type BundleInfo,
  type BundleManifest,
  type FileSystemPort,
  type GitPort,
} from "@taflux/knowledge-store";

/**
 * The bundle tree as the server sees it, derived from the files: a folder is a
 * bundle exactly when it has a manifest. For the working tree of a repository
 * the manifests at its last commit (ADR 0060), kept per commit; otherwise
 * read per operation.
 */

const MANIFEST_RE = /(^|\/)\.taflux\.yaml$/;
const RESERVED_RE = /(^|\/)(index|log)\.md$|(^|\/)schema\//;
const VIEWS_RE = /(^|\/)_views\//;

export function isKnowledgePath(rel: string): boolean {
  return rel.endsWith(".md") && !RESERVED_RE.test(rel) && !VIEWS_RE.test(rel);
}

/**
 * The curated group registry in `schema/roles.md`, human-curated like the
 * vocabulary. Until there are user identities, group members are the two
 * principals `agent` and `human`. Without the file there is one group,
 * `everyone`, containing both.
 */
export const SCHEMA_ROLES_PATH = "schema/roles.md";

export async function loadRoleRegistry(
  fs: FileSystemPort,
): Promise<RoleRegistry> {
  const text = await fs.readFile(SCHEMA_ROLES_PATH);
  if (!text) return new RoleRegistry();
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return new RoleRegistry();
  const parsed = parseYamlDoc(m[1] ?? "").toJS() as unknown;
  if (!parsed || typeof parsed !== "object") return new RoleRegistry();
  const raw = (parsed as Record<string, unknown>)["groups"];
  if (!raw || typeof raw !== "object") return new RoleRegistry();
  const groups: Record<string, string[]> = {};
  for (const [name, members] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    if (Array.isArray(members)) {
      groups[name] = members.filter((v): v is string => typeof v === "string");
    }
  }
  return new RoleRegistry(groups, [...KNOWN_PRINCIPALS]);
}

/** Reads every manifest in the tree into one map. */
/**
 * Whether a pointer that taflux writes BY ITSELF into a file of bundle
 * `from` may name bundle `to`: every reader of `from` can follow it.
 *
 * WHO decides matters here (ADR 0017, 2026-11-18). An edge a person sets on
 * purpose may point into any bundle; whoever may not read the far end sees
 * that it is there, not where. A reference in ANOTHER note that taflux
 * rewrites as a side effect, when a note moves or is superseded, is
 * different: when the note goes to a narrower bundle, such a reference in a
 * wider bundle would say where it went, which the placeholder exists to
 * hide (supersede_note, decided 2026-11-09, point 3). So those references
 * are rewritten only where every reader can follow; the rest keeps the old
 * address. Edges that lead AWAY from the copy (its own edges, «supersedes»
 * back) say nothing about where it went and are copied like any edge
 * (until 2026-11-18, same day, they were held to this rule too). Until 2026-11-18 this was half
 * of `BundleMap.mayReference`, whose other half (the target must be an
 * included bundle) went with the inclusions.
 */
export function everyReaderCanFollow(
  bundles: BundleMap,
  from: string | null | undefined,
  to: string | null | undefined,
): boolean {
  if (from === null || from === undefined) return true;
  if (to === null || to === undefined) return true;
  if (from === to) return true;
  return bundles.roles.covers(bundles.readersOf(to), bundles.readersOf(from));
}

/**
 * One read of the bundle map per call of a READ-ONLY tool (Schritt 10,
 * decided 2026-11-21). Reading it lists every file of the folder on disk
 * to find the manifests; a call did that up to four times (boundary check,
 * reader check, the tool, the hidden-precedence count), 11 ms each at 2000
 * notes and ten times that at 20 000.
 *
 * Only inside `withBundleMapOnce`, which tools.ts puts around read-only
 * tools: a writer may change a manifest during its own call and must see
 * that (the reader circle is checked inside its write lock). Between two
 * calls nothing is kept: a manifest changed between them takes effect at
 * the next call, as before ("resolved on every call, never cached").
 */
export function withBundleMapOnce<T>(f: () => Promise<T>): Promise<T> {
  return withReadOnlyCall(f);
}

export async function loadBundleMap(fs: FileSystemPort): Promise<BundleMap> {
  return oncePerCall(fs, "bundleMap", async () =>
    (fs instanceof BundleFileSystem ? await committedBundleMap(fs.rootPath) : undefined) ??
    readBundleMap(fs),
  );
}

/**
 * The bundle map of the working tree's repository at its last commit
 * (ADR 0060, decided 2026-11-29): the manifests and `schema/roles.md` as
 * committed, not as on disk. A manifest or the roles changed by hand take
 * effect with their commit, as a note changed by hand is not written over
 * until committed (uncommitted guard, 2026-11-21).
 *
 * Kept per repository and commit: for a new commit only what changed since
 * the kept one is asked of git (`git diff --name-only`), and the map is
 * read again only when a manifest or the roles are among it. Until
 * 2026-11-29 every write searched the whole folder for manifests (`find`),
 * several times: 0.3 s at 100 000 notes.
 *
 * Undefined, and the disk read as before, when the folder is not the top of
 * a repository with a commit (a test folder, a folder inside a repository).
 */
const committedMaps = new Map<string, { commit: string; map: Promise<BundleMap> }>();
const execFileP = promisify(execFile);

async function committedBundleMap(root: string): Promise<BundleMap | undefined> {
  const head = await headOf(root);
  if (!head) return undefined;
  const kept = committedMaps.get(root);
  if (kept?.commit === head) return kept.map;
  let map: Promise<BundleMap> | undefined;
  if (kept) {
    try {
      const { stdout } = await execFileP("git", ["-C", root, "diff", "--name-only", "--no-renames", "-z", kept.commit, head], {
        maxBuffer: 256 * 1024 * 1024,
      });
      const changed = stdout.split("\0").filter((p) => p !== "");
      if (!changed.some((p) => MANIFEST_RE.test(p) || p === SCHEMA_ROLES_PATH)) map = kept.map;
    } catch {
      map = undefined; // the kept commit is gone (history rewritten): read anew
    }
  }
  map ??= readBundleMap(new GitTreeFileSystem(new SystemGit(root), head));
  const entry = { commit: head, map };
  committedMaps.set(root, entry);
  // A failed read is not kept.
  map.catch(() => {
    if (committedMaps.get(root) === entry) committedMaps.delete(root);
  });
  return map;
}

/**
 * The commit HEAD names, read from `.git` without a git process (a write
 * asks several times; `git rev-parse` costs 15 ms each). Undefined when
 * `.git` is not a folder here, HEAD names no commit yet, or the layout is
 * not the plain one (then the disk is read, as before).
 */
async function headOf(root: string): Promise<string | undefined> {
  const dotGit = join(root, ".git");
  try {
    const head = (await readFile(join(dotGit, "HEAD"), "utf8")).trim();
    if (/^[0-9a-f]{40,64}$/.test(head)) return head;
    const ref = /^ref: (refs\/[^\s]+)$/.exec(head)?.[1];
    if (!ref) return undefined;
    try {
      const sha = (await readFile(join(dotGit, ref), "utf8")).trim();
      if (/^[0-9a-f]{40,64}$/.test(sha)) return sha;
    } catch {
      // not a loose ref: look in packed-refs
    }
    const packed = await readFile(join(dotGit, "packed-refs"), "utf8").catch(() => "");
    for (const line of packed.split("\n")) {
      const [sha, name] = line.split(" ");
      if (name === ref && sha && /^[0-9a-f]{40,64}$/.test(sha)) return sha;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function readBundleMap(fs: FileSystemPort): Promise<BundleMap> {
  // Only the manifests, where the file system can (Schritt 10).
  const files = fs.listNamed
    ? await fs.listNamed(".taflux.yaml")
    : await fs.listFiles(".");
  // A view of one commit (the index service's `GitTreeFileSystem`) reads
  // every manifest and the roles with one git process instead of one each
  // (2026-11-23: 17 of the 31 git processes of a small pass at the demo).
  // The texts are the same `readFile` gives; other file systems have no
  // `prefetch`.
  const prefetch = (fs as { prefetch?: (paths: readonly string[]) => Promise<void> }).prefetch;
  if (prefetch) {
    await prefetch.call(fs, [...files.filter((f) => MANIFEST_RE.test(f)), SCHEMA_ROLES_PATH]);
  }
  const bundles: BundleInfo[] = [];
  for (const rel of files) {
    if (!MANIFEST_RE.test(rel)) continue;
    const text = await fs.readFile(rel);
    const manifest = parseManifest(text);
    if (!manifest) continue;
    const dir = rel.replace(MANIFEST_RE, "");
    bundles.push({
      path: normalizeBundlePath(dir),
      bundle_id: manifest.bundle_id,
      readers: manifest.readers,
      ...(manifest.maintainers ? { maintainers: manifest.maintainers } : {}),
      ...(manifest.confirmers ? { confirmers: manifest.confirmers } : {}),
      ...(manifest.four_eyes !== undefined
        ? { four_eyes: manifest.four_eyes }
        : {}),
      ...(manifest.scope !== undefined ? { scope: manifest.scope } : {}),
    });
  }
  return new BundleMap(bundles, await loadRoleRegistry(fs));
}

/** The note's one-line `description`, shown in index entries (OKF §8). */
export function descriptionOfMarkdown(text: string | null): string | undefined {
  if (!text) return undefined;
  const d = parseDocument(text).frontmatter["description"];
  return typeof d === "string" && d.trim() ? d.trim() : undefined;
}

export function titleOfMarkdown(rel: string, text: string | null): string {
  if (!text) return rel;
  const doc = parseDocument(text);
  const fmTitle = doc.frontmatter["title"];
  if (typeof fmTitle === "string" && fmTitle.trim()) return fmTitle;
  const h1 = listSections(doc).find((s) => s.depth === 1);
  return h1?.title ?? rel;
}

export interface ExtraWrite {
  path: string;
  text: string;
}

/**
 * The knowledge files of one bundle folder (nested bundles included; the
 * generators leave them out) with what `index.md` and the referrer register
 * need from each (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md).
 *
 * The files and their content hashes come from `git ls-tree` (no file is
 * read); a summary is parsed only for a content whose hash the store does
 * not know yet. `touched` are the files this write changes: their text
 * comes from `pending`, or from the disk where the caller has written it
 * already (a filed note, its old place deleted). Without `blobsUnder` the
 * folder is listed and every file read, as before, but each content is
 * still parsed only once.
 */
async function summariesOfFolder(
  fs: FileSystemPort,
  ns: string,
  bundleId: string,
  store: SummaryStore,
  opts: {
    git?: Pick<GitPort, "blobsUnder"> | undefined;
    touched?: readonly string[] | undefined;
    pending?: ReadonlyMap<string, string> | undefined;
  },
): Promise<{ file: string; summary: NoteSummary | null }[]> {
  const hashes = new Map<string, string | undefined>();
  if (opts.git?.blobsUnder) {
    for (const { path, blob } of await opts.git.blobsUnder(ns)) {
      if (isKnowledgePath(path)) hashes.set(path, blob);
    }
  } else {
    for (const path of await fs.listFiles(ns === "" ? "." : ns)) {
      if (isKnowledgePath(path)) hashes.set(path, undefined);
    }
  }
  // What this write changes overrides the last commit.
  const changed = new Set([...(opts.touched ?? []), ...(opts.pending?.keys() ?? [])]);
  for (const path of changed) {
    if (!isKnowledgePath(path) || !isWithinPath(ns, path)) continue;
    hashes.set(path, undefined);
  }
  const out: { file: string; summary: NoteSummary | null }[] = [];
  const inUse = new Set<string>();
  for (const [file, hash] of [...hashes].sort((a, b) => a[0].localeCompare(b[0]))) {
    const got = await store.get(bundleId, hash, async () =>
      opts.pending?.has(file) ? opts.pending.get(file)! : fs.readFile(file),
    );
    // Gone from the disk (moved, deleted in this write): not listed.
    if (got === null) {
      if (changed.has(file)) continue;
      out.push({ file, summary: null });
      continue;
    }
    inUse.add(got.hash);
    out.push({ file, summary: got.summary });
  }
  await store.save(bundleId, inUse);
  return out;
}

export interface ExtraWrite {
  path: string;
  text: string;
}

interface DerivedOptions {
  /** Texts of this commit that are not on disk yet. */
  pending?: ReadonlyMap<string, string> | undefined;
  /** For `blobsUnder`; without it the folder is read. */
  git?: Pick<GitPort, "blobsUnder"> | undefined;
  /** Files this write changes that are already on disk (or gone from it). */
  touched?: readonly string[] | undefined;
  store?: SummaryStore | undefined;
}

/**
 * Regenerates the generated `index.md` of the given bundles. Only those are
 * rewritten, and only if changed, to keep unrelated files out of commits.
 */
export async function regenerateBundleIndexes(
  fs: FileSystemPort,
  bundles: BundleMap,
  bundlePaths: Iterable<string>,
  pendingOrOpts?: ReadonlyMap<string, string> | DerivedOptions,
): Promise<ExtraWrite[]> {
  const opts = derivedOptions(pendingOrOpts);
  const wanted = [...new Set([...bundlePaths].map(normalizeBundlePath))];
  if (wanted.length === 0 || bundles.size === 0) return [];
  const store = opts.store ?? (await SummaryStore.forFs(fs));
  const all = bundles.all();
  const out: ExtraWrite[] = [];
  for (const ns of wanted) {
    const bundle = bundles.byPath(ns);
    if (!bundle) continue;
    const notes = (
      await summariesOfFolder(fs, ns, bundle.bundle_id, store, opts)
    ).map(({ file, summary }) => ({
      file,
      title: titleOf(file, summary),
      ...(summary?.description ? { description: summary.description } : {}),
    }));
    const generated = generateBundleIndex({ bundle, notes, allBundles: all });
    const current = await fs.readFile(generated.file);
    if (current === generated.markdown) continue;
    out.push({ path: generated.file, text: generated.markdown });
  }
  return out;
}

/**
 * Regenerates the referrer registers of the given bundles.
 *
 * Within a repository the index answers "who points here"; across bundles
 * (which may live in other repositories) each bundle publishes its outgoing
 * references and a periodic run resolves them.
 */
export async function regenerateReferrerRegisters(
  fs: FileSystemPort,
  bundles: BundleMap,
  bundlePaths: Iterable<string>,
  pendingOrOpts?: ReadonlyMap<string, string> | DerivedOptions,
): Promise<ExtraWrite[]> {
  const opts = derivedOptions(pendingOrOpts);
  const wanted = [...new Set([...bundlePaths].map(normalizeBundlePath))];
  if (wanted.length === 0 || bundles.size === 0) return [];
  const store = opts.store ?? (await SummaryStore.forFs(fs));
  const out: ExtraWrite[] = [];
  for (const ns of wanted) {
    const bundle = bundles.byPath(ns);
    if (!bundle) continue;
    const notes = (
      await summariesOfFolder(fs, ns, bundle.bundle_id, store, opts)
    ).flatMap(({ file, summary }) =>
      summary ? [{ file, state: { sections: summary.sections } }] : [],
    );
    const references = collectOutgoingReferences(
      bundle,
      notes,
      (file) => bundles.bundlePathOf(file),
      (id) => bundles.byId(id),
    );
    const text = serializeReferrerRegister({
      bundle_id: bundle.bundle_id,
      references,
    });
    const path = referrerPathFor(ns);
    const current = await fs.readFile(path);
    // An empty register is written too, so absence always means "not built".
    if (current === text) continue;
    out.push({ path, text });
  }
  return out;
}

function derivedOptions(
  x: ReadonlyMap<string, string> | DerivedOptions | undefined,
): DerivedOptions {
  if (x === undefined) return {};
  if (x instanceof Map) return { pending: x };
  return x as DerivedOptions;
}

/**
 * The generated files of every bundle a write touches
 * (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md).
 *
 * When `pending` holds the whole change and none of its notes changes what
 * `index.md` and the register take from it (title, description, edges),
 * that bundle's generated files stay as they are and nothing else is
 * read: confirming, editing a text, reopening. Then the cost does not
 * depend on the size of the bundle. A generated file that is missing is
 * written in any case.
 */
export async function regenerateDerived(
  fs: FileSystemPort,
  bundles: BundleMap,
  touchedPaths: readonly string[],
  opts: DerivedOptions & { onlyPending?: boolean } = {},
): Promise<ExtraWrite[]> {
  const byBundle = new Map<string, string[]>();
  for (const p of touchedPaths) {
    const ns = bundles.bundlePathOf(p);
    if (ns === null) continue;
    byBundle.set(ns, [...(byBundle.get(ns) ?? []), p]);
  }
  if (byBundle.size === 0) return [];
  const store = opts.store ?? (await SummaryStore.forFs(fs));
  const wanted: string[] = [];
  for (const [ns, paths] of byBundle) {
    const bundle = bundles.byPath(ns)!;
    if (opts.onlyPending && opts.pending && (await unchangedForDerived(fs, ns, bundle.bundle_id, paths, opts.pending, store))) {
      continue;
    }
    wanted.push(ns);
  }
  if (wanted.length === 0) return [];
  const o = { ...opts, store };
  return [
    ...(await regenerateBundleIndexes(fs, bundles, wanted, o)),
    ...(await regenerateReferrerRegisters(fs, bundles, wanted, o)),
  ];
}

/**
 * Whether a write leaves a bundle's generated files as they are: every
 * changed note of it existed and still exists, with the same title,
 * description and edges, and both generated files are there.
 */
async function unchangedForDerived(
  fs: FileSystemPort,
  ns: string,
  bundleId: string,
  paths: readonly string[],
  pending: ReadonlyMap<string, string>,
  store: SummaryStore,
): Promise<boolean> {
  for (const p of paths) {
    if (!isKnowledgePath(p)) return false;
    const next = pending.get(p);
    if (next === undefined) return false;
    // The text on disk is the last commit's: this write has not written yet.
    const before = await store.get(bundleId, undefined, () => fs.readFile(p));
    if (before === null) return false;
    const after = await store.get(bundleId, undefined, async () => next);
    if (!after || !sameSummary(before.summary, after.summary)) return false;
  }
  if ((await fs.readFile(bundleIndexPathFor(ns))) === null) return false;
  if ((await fs.readFile(referrerPathFor(ns))) === null) return false;
  return true;
}

/** The manifest that turns a folder into a new bundle. */
export interface NewBundleFiles {
  manifestPath: string;
  manifestText: string;
  bundle: BundleInfo;
}

export function newBundleFiles(
  bundlePath: string,
  existing: BundleMap,
  readers: string[] = [],
  /** Roles beside reading (ADR 0014); written only when given. */
  roles: { maintainers?: string[]; confirmers?: string[] } = {},
): NewBundleFiles {
  const ns = normalizeBundlePath(bundlePath);
  const taken = new Set(existing.all().map((b) => b.bundle_id));
  const effectiveReaders = readers.length ? readers : [EVERYONE];
  const bundle: BundleInfo = {
    path: ns,
    bundle_id: newBundleId(taken),
    readers: effectiveReaders,
    ...(roles.maintainers ? { maintainers: roles.maintainers } : {}),
    ...(roles.confirmers ? { confirmers: roles.confirmers } : {}),
  };
  // Readers are always written explicitly, so the manifest is understandable
  // on its own without knowing the default.
  const manifest: BundleManifest = {
    bundle_id: bundle.bundle_id,
    readers: effectiveReaders,
    ...(roles.maintainers ? { maintainers: roles.maintainers } : {}),
    ...(roles.confirmers ? { confirmers: roles.confirmers } : {}),
  };
  return {
    manifestPath: manifestPathFor(ns),
    manifestText: serializeManifest(manifest),
    bundle,
  };
}

export { EVERYONE, MANIFEST_FILENAME, INBOX_BUNDLE, bundleIndexPathFor };
