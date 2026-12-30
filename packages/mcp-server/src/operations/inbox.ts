import {
  type Actor,
  type BundleMap,
  deriveSection,
  type FileSystemPort,
  formatTo,
  type GitAuthor,
  type GitPort,
  INBOX_BUNDLE,
  type IndexPort,
  linkHref,
  listSections,
  NoteChangedError,
  type NoteState,
  normalizeBundlePath,
  noteFingerprint,
  noteStateOf,
  type Person,
  parseLinkTarget,
  personEntry,
  refOfEdge,
  replaceSectionBody,
  rewriteLinks,
  sectionLinkTargets,
  TafluxError,
  upsertSectionState,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { everyReaderCanFollow, loadBundleMap } from "../bundle-registry.js";
import { filesToRead } from "../directory.js";
import { resolveRef } from "../ref-resolver.js";
import { actingRights, splitByReadable } from "./acting-rights.js";
import { assertNewFileName, assertNewFolderNames, assertNoReservedFileName } from "./names.js";
import { isKnowledgeFile, parseForWrite, readView } from "./notes.js";
import { composeExtraNote, loadVocabulary, regenerateDerivedFiles } from "./write-path.js";

/**
 * The inboxes: where new and imported notes wait until a human files them.
 *
 * The folder decides the reader groups, so filing is a human decision.
 * A new note waits in the inbox of its target bundle, `<bundle>/inbox/`
 * (ADR 0013): read by exactly those who
 * may read it once filed. One inbox bundle for every new note would,
 * wide, show every project's notes to everyone, and, narrow, hide a new
 * note from its own author.
 *
 * Without a target only imports and quarantined (blind) notes may land: in
 * the general inbox, the bundle named `inbox`, which has narrow reader
 * groups. Every other new note must name its target.
 */

/** The path of the bundle named `inbox`, or undefined where there is none. */
function generalInbox(bundles?: BundleMap): string | undefined {
  return bundles?.all().find((b) => b.path === INBOX_BUNDLE || b.path.endsWith(`/${INBOX_BUNDLE}`))?.path;
}

/** The general inbox: the bundle named `inbox`, or its fallback folder. */
export function inboxRoot(bundles?: BundleMap): string {
  const named = generalInbox(bundles);
  if (named !== undefined) return named;
  // No inbox bundle: a plain folder in the first bundle, sharing that
  // bundle's readers (the old fallback, unchanged).
  const only = bundles?.all()[0];
  if (only && only.path !== "") return `${only.path}/${INBOX_BUNDLE}`;
  return INBOX_BUNDLE;
}

/** Path of a new note inside the general inbox. */
export function inboxPathFor(file: string, bundles?: BundleMap): string {
  const base = file.replace(/^.*\//, "");
  return `${inboxRoot(bundles)}/${base}`;
}

/**
 * Whether a file waits in an inbox: the general one, or the `inbox/`
 * folder directly inside its own bundle.
 */
export function isInboxFile(file: string, bundles: BundleMap): boolean {
  const general = inboxRoot(bundles);
  if (file.startsWith(`${general}/`)) return true;
  const holder = bundles.bundleOf(file);
  if (!holder) return false;
  const rel = holder.path === "" ? file : file.slice(holder.path.length + 1);
  return rel.startsWith(`${INBOX_BUNDLE}/`);
}

/** The bundle that holds `target` (a bundle or a folder in one) and its inbox. */
function inboxOfTarget(target: string, bundles: BundleMap) {
  const holder = bundles.byPath(target) ?? bundles.bundleOf(`${target}/_`);
  if (!holder) return undefined;
  const folder = holder.path === "" ? INBOX_BUNDLE : `${holder.path}/${INBOX_BUNDLE}`;
  // A bundle nested at <bundle>/inbox would take the note into other
  // reader groups (at the root: the general inbox itself).
  return { holder, folder, own: bundles.bundleOf(`${folder}/_`)?.bundle_id === holder.bundle_id };
}

/**
 * Where a note from the inbox repository of a cloud endpoint waits in the
 * main repository (ADR 0118); undefined: nowhere, it is refused.
 *
 * WHY here and not at the endpoint: the endpoint sees no bundles in its inbox
 * repository, so it stores every new note as `inbox/<name>` and only notes
 * its target. Here the bundles are known, and the rule of ADR 0013 holds: the
 * inbox of the target's bundle, without a usable target the general inbox.
 *
 * Without a bundle named `inbox` such a note is refused, not put into the
 * first bundle as `inboxRoot` would: nobody chose the readers of that bundle.
 */
export function takeoverPath(path: string, proposed: string | undefined, bundles: BundleMap): string | undefined {
  if (bundles.size === 0 || !path.startsWith(`${INBOX_BUNDLE}/`)) {
    return isInboxFile(path, bundles) ? path : undefined;
  }
  const base = path.replace(/^.*\//, "");
  const general = generalInbox(bundles);
  const target = normalizeBundlePath(proposed ?? "");
  const inGeneral = general !== undefined && `${target}/`.startsWith(`${general}/`);
  if (target !== "" && !inGeneral) {
    const inbox = inboxOfTarget(target, bundles);
    if (inbox?.own) return `${inbox.folder}/${base}`;
  }
  return general === undefined ? undefined : `${general}/${base}`;
}

/**
 * Resolves where a create or import writes. Sections added to an existing file
 * stay there; a new file lands in the inbox of its target, or, where
 * `allowGeneral` (imports, blind writes), without a target in the general
 * inbox. In her own area (ADR 0078) a signed-in person's new note lands at
 * once where she aimed it: she alone reads it, so there is nobody to file
 * it for.
 */
export async function resolvePlacement(
  fs: FileSystemPort,
  requestedFile: string,
  targetBundle: string | undefined,
  bundles: BundleMap | undefined,
  opts: {
    allowGeneral: boolean;
    /** The person writing herself, not an agent for her (ADR 0078). */
    person?: Person;
  },
): Promise<{
  file: string;
  proposed_location?: string;
  routed: boolean;
  ignored_target?: string;
  /** In the person's own area, where she aimed it: no inbox (ADR 0078). */
  in_place?: true;
}> {
  // Before the file is looked for: an existing `index.md` is no note either.
  assertNoReservedFileName(requestedFile);
  const exists = (await fs.readFile(requestedFile)) !== null;
  if (exists) {
    // The target is not honoured for an existing file, but a contradicting
    // one is reported so the caller learns about the different reader groups.
    const here = bundles?.bundlePathOf(requestedFile);
    const wanted = targetBundle === undefined ? undefined : normalizeBundlePath(targetBundle);
    const contradicts =
      wanted !== undefined && wanted !== INBOX_BUNDLE && here !== undefined && here !== null && wanted !== here;
    return {
      file: requestedFile,
      routed: false,
      ...(contradicts ? { ignored_target: wanted } : {}),
    };
  }

  // A new note: its name must follow the rule for new names (ADR 0063).
  // Only the name counts; the folder is the inbox, chosen below.
  assertNewFileName(requestedFile);

  const general = inboxRoot(bundles);
  const target = targetBundle === undefined ? "" : normalizeBundlePath(targetBundle);
  const untargeted =
    targetBundle === undefined ||
    targetBundle.trim() === "" ||
    target === INBOX_BUNDLE ||
    target === general ||
    target.startsWith(`${general}/`);

  // A repository without bundles has no reader groups to protect: the old
  // rule, one inbox folder, the target only proposed.
  if (!bundles || bundles.size === 0) {
    return {
      file: inboxPathFor(requestedFile, bundles),
      ...(untargeted ? {} : { proposed_location: target }),
      routed: true,
    };
  }

  if (untargeted) {
    if (!opts.allowGeneral) {
      throw new WriteRuleError(
        `a new note needs a target: name the bundle it is meant for in ` +
          `target_bundle. It then waits in that bundle's inbox, readable by ` +
          `that bundle's readers, until a human files it. list_bundles shows ` +
          `the bundles; choose one with readable: true. Only imports and ` +
          `quarantined notes may go without a target, into the general inbox.`,
        { reason: "target_required" },
      );
    }
    return { file: inboxPathFor(requestedFile, bundles), routed: true };
  }

  // The target may be a bundle or a folder inside one; the inbox is the one
  // of the bundle that holds it.
  const inbox = inboxOfTarget(target, bundles);
  if (!inbox) {
    throw new WriteRuleError(
      `"${target}" is not a bundle and lies in none. list_bundles shows the ` +
        `bundles; choose one with readable: true.`,
      { reason: "target_unknown", params: { target: String(target) } },
    );
  }
  const { holder, folder } = inbox;
  const base = requestedFile.replace(/^.*\//, "");
  if (opts.person && holder.readers.length === 1 && holder.readers[0] === personEntry(opts.person)) {
    // Still `routed`: a name already taken there is refused with a free one,
    // never written into the note that has it.
    return { file: `${target}/${base}`, routed: true, in_place: true };
  }
  const file = `${folder}/${base}`;
  if (!inbox.own) {
    throw new WriteRuleError(
      `"${folder}" belongs to another bundle, so "${target}" has no inbox ` +
        `of its own. Choose a bundle below it, or rename that bundle.`,
      {
        reason: "target_inbox_taken",
        params: { target: String(target), folder: String(folder) },
      },
    );
  }
  return { file, proposed_location: target, routed: true };
}

export interface FileNoteResult {
  from: string;
  to: string;
  commit: string;
  moved: string[];
  /** How many edges and links in other files now carry the new address. */
  retargeted: number;
  /**
   * Sections whose confirmation did not survive their link being rewritten
   * (`file#sec-…`): confirmed by a hash that still covered link addresses.
   * They are back in the review list.
   */
  reopened?: string[];
}

/**
 * Files a note out of the inbox with a real move.
 *
 * Moves are normally done by superseding (create in the target, point the
 * original at it), so references keep working. An unreferenced inbox note has
 * nothing to break, so it is moved directly instead of leaving a tombstone
 * behind. Referenced notes are refused with instructions for supersession or,
 * if the reader groups narrow, deletion.
 */
export async function fileNoteOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    from: string;
    to: string;
    /** `fingerprint` from read_note, as the person saw it (ADR 0019). */
    base_fingerprint?: string;
  },
): Promise<FileNoteResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `filing a note chooses its reader groups, which is a governance decision ` +
        `and belongs to a human. An agent proposes the target at creation time.`,
      { reason: "file_note_human_only" },
    );
  }
  const md = await fs.readFile(args.from);
  if (md === null) {
    throw new TafluxError("not_found", `note not found: ${args.from}`, {
      reason: "note_not_found",
      params: { file: String(args.from) },
    });
  }
  // «Changed in the meantime» (ADR 0019): the person chose the target
  // from the content she saw. If it changed since, nothing moves.
  if (args.base_fingerprint !== undefined && noteFingerprint(md) !== args.base_fingerprint) {
    throw new NoteChangedError(args.from);
  }
  const bundles = await loadBundleMap(fs);
  const toNs = normalizeBundlePath(args.to);
  const probe = toNs === "" ? "x.md" : `${toNs}/x.md`;
  if (bundles.size > 0 && !bundles.byPath(toNs) && bundles.bundlePathOf(probe) === null) {
    throw new WriteRuleError(`"${toNs}" is not inside any bundle — create one first`, {
      reason: "file_outside_bundles",
      params: { folder: String(toNs) },
    });
  }
  // A folder that does not exist yet comes into being here: its name must
  // follow the rule for new names (ADR 0063). The note keeps its own name.
  await assertNewFolderNames(fs, toNs);

  // The repo root has an empty path; joining it with a slash would produce
  // an absolute path.
  const basename = args.from.replace(/^.*\//, "");
  const destination = toNs === "" ? basename : `${toNs}/${basename}`;
  if ((await fs.readFile(destination)) !== null) {
    throw new WriteRuleError(`"${destination}" already exists; filing never overwrites a note`, {
      reason: "file_target_exists",
      params: { file: String(destination) },
    });
  }

  // References are taken along: every edge and link to the note in another
  // file gets the new address, in the same commit. Refused when a referring
  // file's readers could not all follow the new address (the note goes to a
  // narrower bundle): rewriting it there would say where the note went
  // (`everyReaderCanFollow`).
  const vocabForRefs = await loadVocabulary(fs);
  const rights = await actingRights(fs, actor);
  const retarget = await retargetIncoming(fs, bundles, vocabForRefs, args.from, destination, actor, rights.mayChange);
  if (retarget.blocked.length > 0) {
    throw referencedError(args.from, String(toNs), retarget.blocked, rights.mayRead);
  }

  const fromNs = bundles.bundlePathOf(args.from);
  const narrows =
    fromNs !== null &&
    bundles.byPath(toNs) !== undefined &&
    !bundles.roles.covers(bundles.readersOf(toNs), bundles.readersOf(fromNs));

  // The proposal has been acted on: the header is rewritten without it, in
  // the same commit as the move, and passes the gate at its new place.
  let parsed = parseForWrite(md, args.from);
  // The note's own links `/path.md#sec-…` name a place in the bundle it
  // leaves, and a `taflux://…` may name the bundle it enters: both get the
  // form that is right from the new place (ADR 0098, point 2). Only links
  // that resolve to an existing section are touched. A link without `/`
  // stays as it is (docs/graveyard/entwurf/okf-links.md#tfx-e75b9c0): taflux writes
  // none, and what a foreign program wrote is not taflux's to reinterpret.
  {
    const here = bundles.bundleOf(args.from);
    const there = bundles.bundleOf(destination);
    for (const sec of listSections(parsed)) {
      if (!sec.id) continue;
      const body = parsed.sections.find((x) => x.id === sec.id)?.body ?? "";
      const found = new Map<string, string>();
      for (const raw of sectionLinkTargets(body)) {
        if (found.has(raw) || !(raw.startsWith("/") || /^taflux:/i.test(raw))) continue;
        const ref = parseLinkTarget(raw, args.from, here?.path ?? "");
        if (!ref || ref.file === args.from) continue;
        const where = (await resolveRef({ fs, bundles, index }, ref)).file;
        if (where) found.set(raw, where);
      }
      if (found.size === 0) continue;
      const next = rewriteLinks(body, args.from, here?.path ?? "", (ref, raw) => {
        const file = found.get(raw);
        if (file === undefined) return undefined;
        const far = bundles.bundleOf(file);
        return linkHref({ file, sectionId: ref.sectionId }, destination, {
          from: there ? { path: there.path, bundle_id: there.bundle_id } : null,
          to: far ? { path: far.path, bundle_id: far.bundle_id } : null,
        });
      });
      if (next !== body) parsed = replaceSectionBody(parsed, sec.id, next);
    }
  }
  const previous = noteStateOf(parsed);
  const filed: NoteState = { ...previous };
  delete filed.proposed_location;
  const vocab = await loadVocabulary(fs);
  // Compared with the text in the inbox: filing is no change of content.
  const moved = await composeExtraNote(fs, vocab, destination, parsed, filed, previous, bundles, {
    actor,
    contentBefore: md,
  });

  if (!fs.deleteFile) {
    throw new WriteRuleError(`this filesystem cannot delete, so a note cannot be moved out of the inbox`, {
      reason: "inbox_cannot_delete",
    });
  }
  await fs.writeFile(destination, moved.text);
  await fs.deleteFile(args.from);
  for (const r of retarget.writes) await fs.writeFile(r.path, r.text);
  const referrers = retarget.writes.map((r) => r.path);

  const after = await loadBundleMap(fs);
  const generated = await regenerateDerivedFiles(fs, after, [destination, args.from, ...referrers], undefined, git);
  for (const g of generated) await fs.writeFile(g.path, g.text);

  const paths = [args.from, destination, ...referrers, ...generated.map((g) => g.path)];
  const commit = await git.commit(
    paths,
    `taflux: file_note ${args.from} -> ${destination}${narrows ? " (narrows the reader groups)" : ""}`,
    author,
  );

  return {
    from: args.from,
    to: destination,
    commit,
    moved: paths,
    retargeted: retarget.count,
    ...(retarget.reopened.length > 0 ? { reopened: retarget.reopened } : {}),
  };
}

/**
 * The refusal of a move for references it cannot rewrite: their readers
 * could not follow the new place, or the person may not change their file
 * (Teil B). Places the person may not read are counted, never named
 * (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-db682d2, Teil A). One
 * reason per case, so that each text is fixed and the
 * editor picks it by the reason, not by the wording.
 */
export function referencedError(
  file: string,
  folder: string,
  blocked: readonly string[],
  mayRead: (file: string) => boolean,
): WriteRuleError {
  const { named, hidden } = splitByReadable(blocked, mayRead);
  const shown = named.slice(0, 3).join(", ") + (named.length > 3 ? ", …" : "");
  const what =
    hidden === 0
      ? `${named.length} place(s) (${shown})`
      : named.length === 0
        ? `${hidden} place(s) in bundles you may not read`
        : `${named.length} place(s) (${shown}) and ${hidden} more in bundles you may not read`;
  const message =
    `"${file}" is referenced from ${what} that this move cannot rewrite: ` +
    `their readers could not all follow "${folder}", or you may not change ` +
    `those files. Supersede the note instead (supersede_note: a copy in ` +
    `"${folder}", the old note stays and the references with it), or remove ` +
    `those references first.`;
  const base = { file: String(file), count: blocked.length, folder: String(folder) };
  if (hidden === 0) {
    return new WriteRuleError(message, {
      reason: "file_referenced",
      params: { ...base, refs: shown },
    });
  }
  if (named.length === 0) {
    return new WriteRuleError(message, {
      reason: "file_referenced_hidden",
      params: { ...base, hidden },
    });
  }
  return new WriteRuleError(message, {
    reason: "file_referenced_partly_hidden",
    params: { ...base, refs: shown, hidden },
  });
}

/**
 * Every edge and body link in another file that points at a section of
 * `from`, rewritten to its place in `destination`, as the files to write.
 * `mapId` gives the section's id there: the same id for a move, a new one
 * when the note is superseded by a copy (`supersede_note`).
 * Each rewritten file passes the gate as any write does; a file whose
 * readers could not all follow the new place (`everyReaderCanFollow`), or
 * whose gate refuses, is listed in `blocked` and nothing is written for it.
 *
 * The far ends store nothing (an edge is stored once, at its owner), so this
 * scans the owners: every note's typed edges and body links. The index is
 * not needed for that, and not trusted to be complete for it.
 */
export async function retargetIncoming(
  fs: FileSystemPort,
  bundles: BundleMap,
  vocab: Awaited<ReturnType<typeof loadVocabulary>>,
  from: string,
  destination: string,
  actor: Actor,
  /**
   * Whether the person of this call may change a referring file
   * (`actingRights`). A file she may not change is never written; its
   * references count as blocked, as where its readers could not follow
   * (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-a031d5c, Teil B). Until
   * then a move rewrote links in bundles the
   * mover could not even read, and so ended confirmations there.
   */
  mayChange: (file: string) => boolean,
  mapId: (id: string) => string = (id) => id,
  /**
   * Notes already moved in this same change (`move_notes`), old path → new.
   * The directory still names a referring note by its old path; without
   * this, a note moved earlier in the same commit would be skipped and keep
   * a link to the old place.
   */
  moved?: ReadonlyMap<string, string>,
): Promise<{
  writes: { path: string; text: string }[];
  blocked: string[];
  count: number;
  reopened: string[];
}> {
  const md = await fs.readFile(from);
  const out = {
    writes: [] as { path: string; text: string }[],
    blocked: [] as string[],
    count: 0,
    reopened: [] as string[],
  };
  if (md === null) return out;
  const ids = new Set(listSections(readView(md)).map((s) => s.id));
  const own = bundles.bundleOf(from)?.bundle_id;
  const target = bundles.bundleOf(destination);
  const hits = (ref: { file: string; bundleId?: string; sectionId: string }) =>
    ids.has(ref.sectionId) && (ref.file === from || (!ref.file && ref.bundleId === own));

  // Since Schritt 7: only the notes that point at one of these sections.
  for (const listed of await filesToRead(fs, (st) => st.pathsLinkingTo([...ids]))) {
    const rel = moved?.get(listed) ?? listed;
    if (rel === from || rel === destination || !isKnowledgeFile(rel)) continue;
    const text = await fs.readFile(rel);
    if (text === null) continue;
    const root = bundles.bundlePathOf(rel) ?? "";
    const here = bundles.bundleOf(rel);
    let doc = parseForWrite(text, rel);
    const previous = noteStateOf(doc);
    let note: NoteState = previous;
    let changed = 0;
    const where: string[] = [];
    // A rewritten edge or link may only name the new place where every
    // reader of this file can follow (`everyReaderCanFollow`). Edges and
    // links alike: the gate does not read links (ADR 0017).
    const mayPoint = mayChange(rel) && everyReaderCanFollow(bundles, here?.path, target?.path);
    let linkBlocked = false;

    for (const s of previous.sections) {
      let edgeChanged = false;
      const edges = (s.edges ?? []).map((e) => {
        const ref = refOfEdge(e, rel);
        if (!ref || !hits(ref)) return e;
        const to = formatTo(
          {
            ...(target ? { bundleId: target.bundle_id } : {}),
            file: destination,
            sectionId: mapId(ref.sectionId),
          },
          rel,
        );
        // Within one bundle the address does not change.
        if (to === e.to) return e;
        if (!mayPoint) {
          linkBlocked = true;
          if (!where.includes(`${rel}#${s.id}`)) where.push(`${rel}#${s.id}`);
          return e;
        }
        edgeChanged = true;
        changed++;
        return { ...e, to };
      });
      if (edgeChanged) {
        note = upsertSectionState(note, { ...s, edges });
        where.push(`${rel}#${s.id}`);
      }
    }
    for (const sec of listSections(doc)) {
      if (!sec.id) continue;
      const body = doc.sections.find((x) => x.id === sec.id)?.body ?? "";
      let n = 0;
      let blockedHere = false;
      const next = rewriteLinks(body, rel, root, (ref, raw) => {
        // A link without `/` stays as it is (see above).
        if (!(raw.startsWith("/") || /^taflux:/i.test(raw))) return undefined;
        if (!hits(ref)) return undefined;
        const href = linkHref({ file: destination, sectionId: mapId(ref.sectionId) }, rel, {
          from: here ? { path: here.path, bundle_id: here.bundle_id } : null,
          to: target ? { path: target.path, bundle_id: target.bundle_id } : null,
        });
        if (href === raw) return undefined;
        if (!mayPoint) {
          blockedHere = true;
          return undefined;
        }
        n++;
        return href;
      });
      if (blockedHere) {
        linkBlocked = true;
        if (!where.includes(`${rel}#${sec.id}`)) where.push(`${rel}#${sec.id}`);
        continue;
      }
      if (n === 0 || next === body) continue;
      changed += n;
      where.push(`${rel}#${sec.id}`);
      // Confirmed by the exact text only (an older hash): the rewrite
      // ends that confirmation; tell the caller.
      const state = note.sections.find((x) => x.id === sec.id);
      const before = deriveSection(state ?? {}, body).trust;
      const after = deriveSection(state ?? {}, next).trust;
      if (before === "confirmed" && after !== "confirmed") {
        out.reopened.push(`${rel}#${sec.id}`);
      }
      doc = replaceSectionBody(doc, sec.id, next);
    }
    if (linkBlocked) {
      out.blocked.push(...where);
      // Nothing of this file is written, so nothing in it is reopened.
      out.reopened = out.reopened.filter((r) => !r.startsWith(`${rel}#`));
      continue;
    }
    if (changed === 0) continue;
    try {
      const write = await composeExtraNote(fs, vocab, rel, doc, note, previous, bundles, { actor });
      out.writes.push(write);
      out.count += changed;
    } catch (e) {
      if (!(e instanceof WriteRuleError)) throw e;
      out.blocked.push(...where);
    }
  }
  return out;
}
