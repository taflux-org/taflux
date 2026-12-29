import {
  type Actor,
  BUNDLE_INDEX_FILENAME,
  type BundleMap,
  bundleTreeProblems,
  EDGE_SUGGESTIONS_PATH,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  isWithinPath,
  listSections,
  MANIFEST_FILENAME,
  normalizeBundlePath,
  noteStateOf,
  type Person,
  parseBundleAddress,
  parseEdgeSuggestionPolicy,
  REFERRER_FILENAME,
  sectionLinkTargets,
  serializeEdgeSuggestionPolicy,
  TafluxError,
  WriteRuleError,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "../bundle-registry.js";
import { actingRights, splitByReadable } from "./acting-rights.js";
import { AREAS_DIR, areaOf } from "./bundles.js";
import { inboxRoot } from "./inbox.js";
import { assertNewFolderNames } from "./names.js";
import { isKnowledgeFile, parseForWrite } from "./notes.js";
import { OverlayFs, writeOverlay } from "./overlay-fs.js";
import { composeExtraNote, loadVocabulary, regenerateDerivedFiles } from "./write-path.js";

/**
 * Renaming a bundle or a folder outside the bundles, and deleting an empty
 * bundle (ADR 0088, docs/graveyard/entwurf/ordner-verwalten.md#tfx-9b998ab). Both are
 * the admin's (roles.ts), as creating a bundle is.
 *
 * A bundle keeps its id when renamed. Edges and links into other bundles
 * name the id, links within a bundle start at the bundle's root, so neither
 * changes; what names a path is rewritten in the same commit: the proposed
 * place of notes waiting in an inbox, and the paths the policy of edge
 * suggestions carries for reading.
 */

/** Tracked files under a folder; the working tree only where git cannot say. */
async function filesUnder(fs: FileSystemPort, git: GitPort, folder: string): Promise<string[]> {
  if (git.blobsUnder) return (await git.blobsUnder(folder)).map((b) => b.path);
  return fs.listFiles(folder);
}

/**
 * The general inbox and the personal areas have paths taflux sets itself
 * (ADR 0013, ADR 0078); a rename would leave them where nothing finds them.
 */
function protectedPath(bundles: BundleMap, path: string): boolean {
  const general = inboxRoot(bundles);
  return (
    isWithinPath(path, general) ||
    isWithinPath(general, path) ||
    isWithinPath(path, AREAS_DIR) ||
    isWithinPath(AREAS_DIR, path)
  );
}

/** The policy's text with each bundle's path as it is after `bundles`. */
async function policyAfter(fs: FileSystemPort, bundles: BundleMap, drop?: string): Promise<string | null> {
  const text = await fs.readFile(EDGE_SUGGESTIONS_PATH);
  let policy: ReturnType<typeof parseEdgeSuggestionPolicy>;
  try {
    policy = parseEdgeSuggestionPolicy(text);
  } catch {
    // An unreadable policy stays as it is: rewriting it would be a guess.
    return null;
  }
  if (!policy) return null;
  const fix = (list: { bundle_id: string; path?: string }[]) =>
    list
      .filter((b) => b.bundle_id !== drop)
      .map((b) => ({ bundle_id: b.bundle_id, path: bundles.byId(b.bundle_id)?.path ?? b.path ?? "" }));
  const next = serializeEdgeSuggestionPolicy({
    ...policy,
    excluded_bundles: fix(policy.excluded_bundles),
    within_bundle_only: fix(policy.within_bundle_only),
  });
  return next === text ? null : next;
}

export interface RenameBundleFolderResult {
  dry_run: boolean;
  commit?: string;
  /** Each bundle under the folder with its old and new path. */
  bundles: { bundle_id: string; from: string; to: string }[];
  files: number;
  /** Notes in an inbox whose proposed place now names the new path. */
  inbox_notes: string[];
}

export async function renameBundleFolderOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: { from: string; to: string; dry_run?: boolean },
): Promise<RenameBundleFolderResult> {
  if (actor !== "human") {
    throw new WriteRuleError("renaming a bundle is a person's decision", {
      reason: "bundle_rename_human_only",
    });
  }
  const from = normalizeBundlePath(args.from);
  const to = normalizeBundlePath(args.to);
  const bundles = await loadBundleMap(fs);
  assertRenameAdmitted(bundles, from, to);
  if ((await fs.listFiles(to)).length > 0) {
    throw new WriteRuleError(`"${to}" exists already`, {
      reason: "bundle_rename_target_exists",
      params: { path: to },
    });
  }
  await assertNewFolderNames(fs, to);

  const overlay = new OverlayFs(fs);
  const files = await filesUnder(fs, git, from);
  const newPath = (p: string) => (p === from ? to : `${to}${p.slice(from.length)}`);
  for (const p of files) {
    const text = await fs.readFile(p);
    if (text === null) continue;
    await overlay.writeFile(newPath(p), text);
    await overlay.deleteFile(p);
  }
  const after = await loadBundleMap(overlay);
  // The tree must stay what it was: no bundle in another, none at the root.
  const before = bundleTreeProblems([...bundles.bundlePaths()]).length;
  if (bundleTreeProblems([...after.bundlePaths()]).length > before) {
    throw new WriteRuleError(`"${to}" would put a bundle inside another`, {
      reason: "bundle_rename_inside_bundle",
      params: { path: to },
    });
  }

  // Notes waiting in an inbox, anywhere, that propose a place under `from`.
  const vocab = await loadVocabulary(fs);
  const inboxes = new Set<string>([inboxRoot(after)]);
  for (const b of after.all()) inboxes.add(b.path === "" ? "inbox" : `${b.path}/inbox`);
  const inboxNotes: string[] = [];
  for (const dir of inboxes) {
    for (const p of await overlay.listFiles(dir)) {
      if (!isKnowledgeFile(p)) continue;
      const text = await overlay.readFile(p);
      if (text === null) continue;
      const doc = parseForWrite(text, p);
      const state = noteStateOf(doc);
      const place = state.proposed_location;
      if (place === undefined || !isWithinPath(from, place)) continue;
      const written = await composeExtraNote(
        overlay,
        vocab,
        p,
        doc,
        { ...state, proposed_location: newPath(normalizeBundlePath(place)) },
        state,
        after,
        { actor },
      );
      await overlay.writeFile(p, written.text);
      inboxNotes.push(p);
    }
  }
  const policy = await policyAfter(overlay, after);
  if (policy !== null) await overlay.writeFile(EDGE_SUGGESTIONS_PATH, policy);

  const moved = bundles
    .all()
    .filter((b) => isWithinPath(from, b.path))
    .map((b) => ({ bundle_id: b.bundle_id, from: b.path, to: newPath(b.path) }));
  const result = { bundles: moved, files: files.length, inbox_notes: inboxNotes.sort() };
  if (args.dry_run) return { dry_run: true, ...result };

  const generated = await regenerateDerivedFiles(overlay, after, [...overlay.changes.keys()], undefined, git);
  for (const g of generated) await overlay.writeFile(g.path, g.text);
  const commit = await writeOverlay(fs, git, author, overlay, `taflux: rename_bundle_folder ${from} -> ${to}`);
  return { dry_run: false, commit, ...result };
}

/**
 * The rules of a rename that need no file content: its own step before
 * anything is worked out (docs/arbeitsweise.md#tfx-277dd97). `from` is a
 * bundle, or a folder outside every bundle that holds bundles; a folder
 * inside a bundle is renamed by moving its notes (`move_notes`).
 */
export function assertRenameAdmitted(bundles: BundleMap, from: string, to: string): void {
  const isBundle = bundles.byPath(from) !== undefined;
  const isContainer =
    from !== "" && bundles.bundleOf(`${from}/_`) === undefined && bundles.all().some((b) => isWithinPath(from, b.path));
  if (from === "" || (!isBundle && !isContainer)) {
    throw new WriteRuleError(
      `"${from}" is neither a bundle nor a folder that holds bundles; a folder ` +
        `inside a bundle is renamed by moving its notes`,
      { reason: "bundle_rename_not_found", params: { path: from } },
    );
  }
  if (protectedPath(bundles, from)) {
    throw new WriteRuleError(
      `"${from}" holds the general inbox or the personal areas, whose places taflux sets itself`,
      { reason: "bundle_rename_protected", params: { path: from } },
    );
  }
  if (to === "" || to === from || isWithinPath(from, to) || protectedPath(bundles, to)) {
    throw new WriteRuleError(`"${to}" cannot be the new place of "${from}"`, {
      reason: "bundle_rename_target_invalid",
      params: { path: to },
    });
  }
  // A bundle there already: say that, not that it would be nested.
  if (bundles.byPath(to) !== undefined) {
    throw new WriteRuleError(`"${to}" exists already`, {
      reason: "bundle_rename_target_exists",
      params: { path: to },
    });
  }
  if (bundles.bundleOf(`${to}/_`) !== undefined) {
    throw new WriteRuleError(`"${to}" lies inside a bundle; bundles do not nest`, {
      reason: "bundle_rename_inside_bundle",
      params: { path: to },
    });
  }
}

export interface DeleteBundleResult {
  bundle_id: string;
  path: string;
  commit: string;
  /** The bundle stood in a list of the policy and was taken out of it. */
  policy_changed: boolean;
}

/** What a bundle without notes holds: its manifest and derived files. */
const OWN_FILES = new Set([MANIFEST_FILENAME, BUNDLE_INDEX_FILENAME, REFERRER_FILENAME]);

export async function deleteBundleOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: { bundle_id: string },
): Promise<DeleteBundleResult> {
  if (actor !== "human") {
    throw new WriteRuleError("deleting a bundle is a person's decision", {
      reason: "bundle_delete_human_only",
    });
  }
  const bundles = await loadBundleMap(fs);
  const b = bundles.byId(args.bundle_id);
  if (!b) {
    throw new WriteRuleError(`no bundle has the id "${args.bundle_id}"`, {
      reason: "bundle_delete_not_found",
      params: { bundle: args.bundle_id },
    });
  }
  if (b.path === inboxRoot(bundles)) {
    throw new WriteRuleError("the general inbox cannot be deleted", {
      reason: "bundle_delete_protected",
      params: { bundle: b.path },
    });
  }
  // Fail-closed: anything but the bundle's own files keeps it, a note in
  // its inbox too. Its notes go elsewhere first, one at a time.
  const files = await filesUnder(fs, git, b.path);
  const prefix = b.path === "" ? "" : `${b.path}/`;
  const own = files.filter((p) => OWN_FILES.has(p.slice(prefix.length)));
  const others = files.length - own.length;
  if (others > 0) {
    throw new WriteRuleError(`"${b.path}" still holds ${others} file(s); only an empty bundle is deleted`, {
      reason: "bundle_delete_not_empty",
      params: { bundle: b.path, count: others },
    });
  }
  const overlay = new OverlayFs(fs);
  for (const p of own) await overlay.deleteFile(p);
  // A policy naming an id the bundle map does not know is refused as a
  // whole (ADR 0087, point 6): the bundle leaves its lists in this commit.
  const after = await loadBundleMap(overlay);
  const policy = await policyAfter(overlay, after, b.bundle_id);
  if (policy !== null) await overlay.writeFile(EDGE_SUGGESTIONS_PATH, policy);
  const commit = await writeOverlay(fs, git, author, overlay, `taflux: delete_bundle ${b.path} (${b.bundle_id})`);
  return { bundle_id: b.bundle_id, path: b.path, commit, policy_changed: policy !== null };
}

export interface DeleteMyAreaResult {
  bundle_id: string;
  path: string;
  commit: string;
  /** How many notes went with it. */
  notes: number;
}

/**
 * Deletes the asker's own area with every note in it (ADR 0124). Only she
 * reads it, so nobody else loses anything they could see; the text stays in
 * git's history. An admin's `delete_bundle` still takes only an empty one.
 *
 * `notes` is the number she was shown before she confirmed: an agent may
 * have put a note there since, and she would delete one she never saw.
 */
export async function deleteMyAreaOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  person: Person | undefined,
  args: { notes: number },
): Promise<DeleteMyAreaResult> {
  if (actor !== "human" || !person) {
    throw new WriteRuleError("«My area» is deleted by the person it belongs to, not by an agent", {
      reason: "area_delete_needs_person",
    });
  }
  const bundles = await loadBundleMap(fs);
  const area = areaOf(bundles, person);
  // Fail-closed: a bundle elsewhere that only she reads is no area taflux
  // made; an admin set it up, and it is not hers to delete.
  if (!area || area.path === AREAS_DIR || !isWithinPath(AREAS_DIR, area.path)) {
    throw new WriteRuleError("you have no area", { reason: "area_missing" });
  }
  const files = await filesUnder(fs, git, area.path);
  // Fail-closed: a file git does not hold would be gone for good, without a
  // history to bring it back.
  const tracked = new Set(files);
  const stray = (await fs.listFiles(area.path)).find((p) => !tracked.has(p));
  if (stray !== undefined) {
    throw new TafluxError(
      "uncommitted_change",
      `${stray} was put there outside taflux and not committed. Nothing was ` +
        `deleted. Commit or remove that file first, then try again.`,
      { reason: "uncommitted_change", params: { file: stray } },
    );
  }
  const notes = files.filter((p) => isKnowledgeFile(p)).length;
  if (notes !== args.notes) {
    throw new WriteRuleError(`your area holds ${notes} note(s), not ${args.notes}; nothing was deleted`, {
      reason: "area_changed",
      params: { count: notes },
    });
  }
  const places = await placesPointingInto(fs, bundles, area);
  if (places.length > 0) {
    const { named, hidden } = splitByReadable(places, (await actingRights(fs, actor)).mayRead);
    const shown = named.slice(0, 3).join(", ") + (named.length > 3 ? ", …" : "");
    throw new WriteRuleError(
      `${places.length} place(s) outside your area point at its notes` +
        (named.length > 0 ? ` (${shown})` : "") +
        (hidden > 0 ? `, ${hidden} of them in bundles you may not read` : "") +
        `; nothing was deleted. Remove those references first.`,
      named.length === 0
        ? { reason: "area_referenced_hidden", params: { count: hidden } }
        : hidden === 0
          ? { reason: "area_referenced", params: { count: named.length, refs: shown } }
          : { reason: "area_referenced_partly_hidden", params: { count: places.length, refs: shown, hidden } },
    );
  }
  const overlay = new OverlayFs(fs);
  for (const p of files) await overlay.deleteFile(p);
  const after = await loadBundleMap(overlay);
  const policy = await policyAfter(overlay, after, area.bundle_id);
  if (policy !== null) await overlay.writeFile(EDGE_SUGGESTIONS_PATH, policy);
  const commit = await writeOverlay(
    fs,
    git,
    author,
    overlay,
    `taflux: delete_my_area ${area.path} (${area.bundle_id})`,
  );
  return { bundle_id: area.bundle_id, path: area.path, commit, notes };
}

/**
 * The sections outside a bundle that point into it (`path#sec-…`): by an
 * edge, a link in the text or as the section that replaced them. All three
 * name the bundle's id, so one search over the files finds the candidates;
 * the directory does not list the third kind.
 */
async function placesPointingInto(
  fs: FileSystemPort,
  bundles: BundleMap,
  into: { path: string; bundle_id: string },
): Promise<string[]> {
  const candidates = fs.findFixed
    ? ((await fs.findFixed([into.bundle_id])).get(into.bundle_id) ?? [])
    : await fs.listFiles(".");
  const points = (to: string | undefined): boolean =>
    to !== undefined && parseBundleAddress(to)?.bundleId === into.bundle_id.toLowerCase();
  const places = new Set<string>();
  for (const p of candidates) {
    if (!isKnowledgeFile(p) || bundles.bundlePathOf(p) === into.path) continue;
    const text = await fs.readFile(p);
    if (text === null) continue;
    const doc = parseForWrite(text, p);
    for (const s of noteStateOf(doc).sections) {
      if (points(s.superseded_by) || (s.edges ?? []).some((e) => points(e.to))) places.add(`${p}#${s.id}`);
    }
    for (const s of listSections(doc)) {
      const body = doc.sections.find((x) => x.id === s.id)?.body ?? "";
      if (s.id && sectionLinkTargets(body).some(points)) places.add(`${p}#${s.id}`);
    }
  }
  return [...places].sort();
}
