import {
  type Actor,
  type BundleMap,
  composeHeader,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  generatedFor,
  getSectionState,
  type NoteState,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  parseDocument,
  parseVocabulary,
  runCommitGate,
  sectionFingerprint,
  serializeDocument,
  type Vocabulary,
  withHeader,
} from "@taflux/knowledge-store";
import { generatedHumanActor, lastChangeActor, verifierActor } from "../attribution.js";
import { regenerateDerived } from "../bundle-registry.js";
import { mark } from "../timing.js";

/**
 * The shared write path: vocabulary loading, the commit gate, one commit per
 * write with rollback, and regeneration of derived files. The write rules
 * themselves live in @taflux/knowledge-store.
 */

export const SCHEMA_VOCAB_PATH = "schema/vocabulary.md";

/** The vocabulary file's content when it does not exist yet. */
export const EMPTY_VOCABULARY = "---\ntype: schema\n---\n";

/** The curated vocabulary; empty if the file is missing. */
export async function loadVocabulary(fs: FileSystemPort): Promise<Vocabulary> {
  const text = await fs.readFile(SCHEMA_VOCAB_PATH);
  return parseVocabulary(text ?? EMPTY_VOCABULARY);
}

/** A further file written in the same commit (far notes, vocabulary). */
export interface ExtraWrite {
  path: string;
  text: string;
}

/**
 * The current content of `paths`, so a failed commit can be undone. `null`
 * means the file did not exist and must be removed again; otherwise a retry
 * after a failed commit would create a second note.
 *
 * Correct only because every caller runs inside the repository's write lock
 * (`write-lock.ts`, taken around every writing tool and the expiry run).
 * Without it the snapshot could be read while another write was changing
 * the file, and the rollback would restore that foreign, possibly empty,
 * text (a note left with 0 bytes on disk).
 */
export async function snapshotPaths(fs: FileSystemPort, paths: readonly string[]): Promise<Map<string, string | null>> {
  const snap = new Map<string, string | null>();
  for (const p of [...new Set(paths)]) snap.set(p, await fs.readFile(p));
  return snap;
}

async function restorePaths(fs: FileSystemPort, snap: Map<string, string | null>): Promise<void> {
  for (const [p, previous] of snap) {
    if (previous === null) {
      if (fs.deleteFile) await fs.deleteFile(p);
    } else {
      await fs.writeFile(p, previous);
    }
  }
}

/**
 * Commits `paths`, restoring the snapshot if the commit fails, so every write
 * is exactly one commit or nothing.
 */
export async function commitOrRollback(
  fs: FileSystemPort,
  git: GitPort,
  paths: string[],
  message: string,
  author: GitAuthor,
  snap: Map<string, string | null>,
): Promise<string> {
  try {
    return await git.commit(paths, message, author);
  } catch (err) {
    await restorePaths(fs, snap);
    throw err;
  }
}

/**
 * What the server knows about a write, set by the server process — never by a
 * request. The gate's authorship stage reads it (entwurf §4, Nachsatz (b)).
 */
export interface WriteMeta {
  actor: Actor;
  /** The note state before this write; null for a new file. */
  previous: NoteState | null;
  /** `confirm_section`: the only path that may add a `human:` entry. */
  confirming?: boolean;
  /** Internal runs: the only path that may add a `process:` entry. */
  internalRun?: boolean;
  /**
   * request_exception, decide_exception, resolve_contradiction across
   * bundles: the only paths that may write an approval entry (ADR 0047),
   * in the name of the person of the call (signed in, or the single
   * person, ADR 0016).
   */
  approving?: boolean;
  /**
   * settle_relation, resolve_contradiction: the only paths that may write
   * the confirmation of an edge or a rejected edge (ADR 0048), in the name
   * of the person of the call.
   */
  settling?: boolean;
  /**
   * Notes whose approval and confirmation stamps this write copies
   * (supersede_note: the old note), so the gate takes them as carried.
   */
  carried?: NoteState[];
  /**
   * The OKF actor written to `generated.by`. Defaults: the operator for the
   * human channel, `taflux-agent/mcp` for agents.
   */
  generatedBy?: string;
  /**
   * The section whose text this write saves (write_section): it gets a
   * fresh `last_change` even when unchanged, if its entry is stale.
   */
  savedSection?: string;
  /**
   * The note's text before this write, when it is not at the path being
   * written (a note filed out of the inbox). `generated` compares with it
   * (ADR 0095); without it, with the file at the path, and a note new there
   * would get a new `generated` though its content did not change.
   */
  contentBefore?: string;
}

/**
 * `generated` for a write of `doc` to `file` (ADR 0095): kept when the
 * content is as before, else this write's actor and instant. Every path
 * that composes the header of an existing note goes through it or through
 * `generatedFor` (also demo/fachwissen.ts, bin/expire-quarantine.ts and the
 * merge of terms in vocabulary.ts): one that set `generated` anew on a
 * confirmation would make an OKF v0.3 reader read the confirmed note as
 * unverified.
 */
export async function generatedOfWrite(
  fs: FileSystemPort,
  file: string,
  doc: ParsedDocument,
  meta: Pick<WriteMeta, "actor" | "generatedBy" | "contentBefore">,
): Promise<{ by: string; at: string }> {
  const candidate = { by: await generatedActorFor(fs, meta), at: nowIso() };
  const old = meta.contentBefore ?? (await fs.readFile(file));
  return generatedFor(old === null ? null : parseDocument(old), doc, candidate);
}

/**
 * Sets `last_change` (ADR 0020, four-eyes principle) on every section whose
 * content — title, text or classification — this write changes, compared
 * with the file as it is on disk before the write.
 *
 *  - Changed, with a person (also an agent's person): `last_change` names
 *    her, with the fingerprint of the new content.
 *  - Changed, without a person (no sign-in, an internal run): the entry is
 *    removed. Nobody is known as the author, and an old name must not stay
 *    on content that person did not write.
 *  - Unchanged: the entry stays as it is, also when it no longer matches
 *    (changed past taflux). A write elsewhere in the file must not make its
 *    writer the author of someone else's hand edit; the mismatch is what
 *    blocks a confirmation in a four-eyes bundle.
 *  - Unchanged, but this write saves exactly this section's text
 *    (`saved`, from write_section) and the entry is missing or no longer
 *    matches: the person has seen the text and saved it as it is, so she
 *    becomes its author. This is the way out the four-eyes refusal names
 *    («save it through taflux»); without it, saving a hand edit unchanged
 *    would leave the section unconfirmable for good.
 *
 * Compared by fingerprint, which takes the text in canonical form: the
 * re-serialization of a hand-written file is no change of content.
 */
export async function stampLastChange(
  fs: FileSystemPort,
  file: string,
  doc: ParsedDocument,
  note: NoteState,
  saved?: string,
): Promise<NoteState> {
  const before = new Map<string, string>();
  const old = await fs.readFile(file);
  if (old !== null) {
    const oldDoc = parseDocument(old);
    const oldNote = noteStateOf(oldDoc);
    for (const sec of oldDoc.sections) {
      if (!sec.id) continue;
      const st = getSectionState(oldNote, sec.id);
      before.set(sec.id, sectionFingerprint(sec.title, sec.body, st?.classification ?? ""));
    }
  }
  // Titles and bodies as they will be written: an edited AST is reparsed.
  const now = parseDocument(serializeDocument(doc));
  const person = lastChangeActor();
  const at = nowIso();
  let changed = false;
  const sections = note.sections.map((st) => {
    const sec = now.sections.find((x) => x.id === st.id);
    if (!sec) return st;
    const fp = sectionFingerprint(sec.title, sec.body, st.classification);
    if (before.get(st.id) === fp) {
      const stale = st.last_change === undefined || st.last_change.hash !== fp;
      if (!(st.id === saved && stale)) return st;
    }
    changed = true;
    const { last_change: _dropped, ...rest } = st;
    void _dropped;
    return person ? { ...rest, last_change: { by: person, at, hash: fp } } : rest;
  });
  return changed ? { ...note, sections } : note;
}

/** `generated.by` for a write (OKF §7 actor convention). */
export async function generatedActorFor(
  _fs: FileSystemPort,
  meta: Pick<WriteMeta, "actor" | "generatedBy">,
): Promise<string> {
  if (meta.generatedBy) return meta.generatedBy;
  if (meta.actor === "human") {
    // With sign-in: the person, or `human:unnamed` (attribution.ts).
    const signedIn = generatedHumanActor();
    if (signedIn) return signedIn;
    // Without sign-in nobody is named (ADR 0014: the operator is gone).
    // `generated` is not a trust claim (§5.2 keeps author and confirmer
    // apart), so this does not block an ordinary write.
    return "human:unnamed";
  }
  return "taflux-agent/mcp";
}

/**
 * Finishes a write: composes the header (derived fields recomputed,
 * `generated` set to this write when it changes the content, ADR 0095),
 * runs the commit gate, writes the note,
 * `extras` and regenerated files, and commits them together — text and
 * header in ONE commit (§4).
 */
export async function finalizeWrite(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  vocab: Vocabulary,
  file: string,
  doc: ParsedDocument,
  note: NoteState,
  message: string,
  extras: ExtraWrite[],
  bundles: BundleMap | undefined,
  meta: WriteMeta,
): Promise<{ commit: string; markdown: string; doc: ParsedDocument }> {
  const generated = await generatedOfWrite(fs, file, doc, meta);
  const stamped = await stampLastChange(fs, file, doc, note, meta.savedSection);
  const finalDoc = withHeader(doc, composeHeader(doc, stamped, vocab, generated));
  const markdown = serializeDocument(finalDoc);
  const person = lastChangeActor();
  mark("compose");

  runCommitGate(file, finalDoc, vocab, {
    ...(bundles ? { bundles } : {}),
    treeFiles: await sidecarCandidates(fs, bundles, [file, ...extras.map((e) => e.path)]),
    previous: meta.previous,
    authorship: {
      actor: meta.actor,
      ...(meta.confirming ? { confirming: true } : {}),
      ...(meta.internalRun ? { internalRun: true } : {}),
      ...(meta.approving ? { approving: true } : {}),
      // biome-ignore lint/style/noNonNullAssertion: verifierActor() reads the environment; the same call just before returned a value.
      ...(meta.approving && verifierActor() ? { approver: verifierActor()! } : {}),
      ...(meta.settling ? { settling: true } : {}),
      // biome-ignore lint/style/noNonNullAssertion: verifierActor() reads the environment; the same call just before returned a value.
      ...(meta.settling && verifierActor() ? { settler: verifierActor()! } : {}),
      ...(meta.carried ? { carried: meta.carried } : {}),
      ...(person ? { person } : {}),
    },
  });

  mark("gate");
  // Far notes, vocabulary changes and generated indexes go into the same
  // commit, so no reader ever sees a half-applied write.
  const pending = new Map<string, string>([[file, markdown], ...extras.map((e) => [e.path, e.text] as const)]);
  const regenerated = bundles
    ? await regenerateDerivedFiles(fs, bundles, [file, ...extras.map((e) => e.path)], pending, git)
    : [];
  mark("derived-files");

  const paths = [file, ...extras.map((e) => e.path), ...regenerated.map((g) => g.path)];
  const snap = await snapshotPaths(fs, paths);
  await fs.writeFile(file, markdown);
  for (const extra of extras) await fs.writeFile(extra.path, extra.text);
  for (const g of regenerated) await fs.writeFile(g.path, g.text);
  mark("write-files");

  const commit = await commitOrRollback(fs, git, paths, message, author, snap);
  mark("commit");
  return { commit, markdown, doc: finalDoc };
}

/**
 * A far note rewritten in the same commit (e.g. the far end of an edge,
 * reopened). It passes the gate too: every file a commit touches does.
 */
export async function composeExtraNote(
  fs: FileSystemPort,
  vocab: Vocabulary,
  file: string,
  doc: ParsedDocument,
  note: NoteState,
  previous: NoteState,
  bundles: BundleMap | undefined,
  meta: Pick<WriteMeta, "actor" | "generatedBy" | "internalRun" | "approving" | "settling" | "contentBefore">,
): Promise<ExtraWrite> {
  const generated = await generatedOfWrite(fs, file, doc, meta);
  const stamped = await stampLastChange(fs, file, doc, note);
  const finalDoc = withHeader(doc, composeHeader(doc, stamped, vocab, generated));
  const person = lastChangeActor();
  runCommitGate(file, finalDoc, vocab, {
    ...(bundles ? { bundles } : {}),
    previous,
    authorship: {
      actor: meta.actor,
      ...(meta.internalRun ? { internalRun: true } : {}),
      ...(meta.approving ? { approving: true } : {}),
      // biome-ignore lint/style/noNonNullAssertion: verifierActor() reads the environment; the same call just before returned a value.
      ...(meta.approving && verifierActor() ? { approver: verifierActor()! } : {}),
      ...(meta.settling ? { settling: true } : {}),
      // biome-ignore lint/style/noNonNullAssertion: verifierActor() reads the environment; the same call just before returned a value.
      ...(meta.settling && verifierActor() ? { settler: verifierActor()! } : {}),
      ...(person ? { person } : {}),
    },
  });
  return { path: file, text: serializeDocument(finalDoc) };
}

/**
 * The regenerated `index.md` and referrer register of each touched bundle.
 * Only touched bundles, so commits do not include unrelated files. `pending`
 * holds texts of this commit that are not on disk yet. With `pending` the
 * whole change, a bundle whose notes keep their title, description and
 * edges is left as it is without reading more
 * (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md).
 */
export async function regenerateDerivedFiles(
  fs: FileSystemPort,
  bundles: BundleMap,
  touchedPaths: string[],
  pending?: ReadonlyMap<string, string>,
  git?: Pick<GitPort, "blobsUnder">,
): Promise<ExtraWrite[]> {
  return regenerateDerived(fs, bundles, touchedPaths, {
    ...(pending ? { pending, onlyPending: true } : { touched: touchedPaths }),
    ...(git ? { git } : {}),
  });
}

/**
 * The files the commit gate looks at for sidecar files (`.meta.yaml`,
 * stage 1): those in the bundles this write changes (ADR 0060). Listing
 * every file of the folder on every write would cost 0.18 s at 100 000
 * notes. A sidecar elsewhere is not this write's
 * doing; the consistency check reads every file. A written file outside
 * any bundle, or a write without a bundle map, lists its own folder.
 */
async function sidecarCandidates(
  fs: FileSystemPort,
  bundles: BundleMap | undefined,
  written: readonly string[],
): Promise<string[]> {
  const folders = new Set<string>();
  for (const rel of written) {
    const own = bundles?.bundleOf(rel);
    folders.add(own ? own.path || "." : rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : ".");
  }
  const out = new Set<string>();
  for (const f of folders) for (const rel of await fs.listFiles(f)) out.add(rel);
  return [...out];
}
