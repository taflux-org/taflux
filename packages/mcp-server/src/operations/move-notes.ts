import {
  noteFingerprint,
  noteStateOf,
  normalizeBundlePath,
  TafluxError,
  WriteRuleError,
  type Actor,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "../bundle-registry.js";
import { actingRights, splitByReadable } from "./acting-rights.js";
import { isInboxFile, referencedError, retargetIncoming } from "./inbox.js";
import { assertNewFolderNames } from "./names.js";
import { isKnowledgeFile, parseForWrite } from "./notes.js";
import { OverlayFs, writeOverlay } from "./overlay-fs.js";
import { composeExtraNote, loadVocabulary, regenerateDerivedFiles } from "./write-path.js";

/**
 * `move_notes` (ADR 0088): several notes to other folders of the SAME
 * bundle, in one commit, all or nothing (ADR 0026). Creating a subfolder by
 * moving, renaming, merging and dissolving a folder are this move with a
 * target the editor works out (docs/entwurf/ordner-verwalten.md#tfx-276bf87).
 *
 * Only within one bundle: who may read a note never changes here. Between
 * bundles a note is moved one at a time (`supersede_note`), with the
 * warnings a narrower reader circle needs.
 *
 * Every move is first worked out in memory (`OverlayFs`), one after the
 * other, so a later move sees the links an earlier one rewrote. Nothing is
 * written before every move has passed; a preview (`dry_run`) writes
 * nothing.
 */

export interface MoveRequest {
  from: string;
  to: string;
  /** `fingerprint` from read_note, as the person saw it (ADR 0019). */
  base_fingerprint?: string;
}

export interface MoveProblem {
  from: string;
  to: string;
  reason: string;
  params?: Record<string, string | number>;
  message: string;
}

export interface MoveNotesResult {
  dry_run: boolean;
  /** Absent for a preview, and when a move was refused. */
  commit?: string;
  /** The notes moved, with their new fingerprint (for «undo»). */
  moved: { from: string; to: string; fingerprint: string }[];
  /** Other notes whose links now carry the new address. */
  rewritten: string[];
  /** Sections whose confirmation ended because a link in them changed. */
  reopened: string[];
  /** Folders without a file afterwards: they no longer exist. */
  emptied: string[];
  /** For a preview: what would refuse the move, per note. */
  problems: MoveProblem[];
}

const MAX_MOVES = 5000;

const dirOf = (file: string): string =>
  file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "";
const baseOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1);

function problemOf(m: MoveRequest, err: unknown): MoveProblem {
  if (err instanceof TafluxError) {
    return {
      from: m.from,
      to: m.to,
      reason: err.detail?.reason ?? err.code,
      ...(err.detail?.params ? { params: err.detail.params as Record<string, string | number> } : {}),
      message: err.message,
    };
  }
  throw err;
}

export async function moveNotesOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: { moves: MoveRequest[]; dry_run?: boolean },
): Promise<MoveNotesResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      "moving notes changes where knowledge lives; a person does that",
      { reason: "move_notes_human_only" },
    );
  }
  const moves = args.moves.map((m) => ({
    ...m,
    from: normalizeBundlePath(m.from),
    to: normalizeBundlePath(m.to),
  }));
  const first = moves[0];
  if (first === undefined || moves.length > MAX_MOVES) {
    throw new WriteRuleError(
      `give between 1 and ${MAX_MOVES} notes to move`,
      { reason: "move_notes_empty", params: { max: MAX_MOVES } },
    );
  }

  const bundles = await loadBundleMap(fs);
  const rights = await actingRights(fs, actor);
  const problems: MoveProblem[] = [];
  const add = (m: MoveRequest, err: unknown): void => {
    problems.push(problemOf(m, err));
  };

  // 1. Each move alone: the rules that do not depend on the others. Its
  // own step before anything is worked out, so a test reaches each rule.
  const owner = bundles.bundleOf(first.from)?.bundle_id;
  const froms = new Set<string>();
  const tos = new Set<string>();
  for (const m of moves) {
    try {
      assertMoveAdmitted(m, {
        owner,
        bundleOf: (p) => bundles.bundleOf(p)?.bundle_id,
        isInbox: (p) => isInboxFile(p, bundles),
        mayChange: rights.mayChange,
        froms,
        tos,
      });
      froms.add(m.from);
      tos.add(m.to);
      const text = await fs.readFile(m.from);
      if (text === null) {
        throw new TafluxError("not_found", `note not found: ${m.from}`, {
          reason: "note_not_found",
          params: { file: m.from },
        });
      }
      if (m.base_fingerprint !== undefined && noteFingerprint(text) !== m.base_fingerprint) {
        throw new WriteRuleError(
          `${m.from} was changed by someone else after you read it, so it was not moved`,
          { reason: "note_changed", params: { file: m.from } },
        );
      }
      if ((await fs.readFile(m.to)) !== null) {
        throw new WriteRuleError(`"${m.to}" already exists; a move never overwrites a note`, {
          reason: "file_target_exists",
          params: { file: m.to },
        });
      }
      await assertNewFolderNames(fs, dirOf(m.to));
    } catch (err) {
      add(m, err);
    }
  }

  // 2. Worked out in memory, one move after the other.
  const overlay = new OverlayFs(fs);
  const vocab = await loadVocabulary(fs);
  const moved = new Map<string, string>();
  const rewritten = new Set<string>();
  const reopened: string[] = [];
  if (problems.length === 0) {
    for (const m of moves) {
      try {
        const retarget = await retargetIncoming(
          overlay,
          bundles,
          vocab,
          m.from,
          m.to,
          actor,
          rights.mayChange,
          (id) => id,
          moved,
        );
        if (retarget.blocked.length > 0) {
          throw referencedError(m.from, dirOf(m.to), retarget.blocked, rights.mayRead);
        }
        // biome-ignore lint/style/noNonNullAssertion: step 1 found every note to move in fs, and no two moves share a note (assertMoveAdmitted).
        const text = (await overlay.readFile(m.from))!;
        const doc = parseForWrite(text, m.from);
        const state = noteStateOf(doc);
        // «Last changed» compares with the text at the path being written.
        // At the new path there is none yet, so every section would be
        // stamped as changed by the person moving it: a change nobody made,
        // and under four eyes she could no longer confirm them. The old
        // text is put there first, so only a section whose text a
        // rewritten link changed gets a new stamp.
        await overlay.writeFile(m.to, text);
        const written = await composeExtraNote(overlay, vocab, m.to, doc, state, state, bundles, {
          actor,
        });
        await overlay.writeFile(m.to, written.text);
        await overlay.deleteFile(m.from);
        for (const w of retarget.writes) {
          await overlay.writeFile(w.path, w.text);
          rewritten.add(w.path);
        }
        reopened.push(...retarget.reopened);
        moved.set(m.from, m.to);
      } catch (err) {
        add(m, err);
        break;
      }
    }
  }

  // Folders that no longer hold a file.
  const emptied: string[] = [];
  if (problems.length === 0) {
    const folders = new Set(moves.map((m) => dirOf(m.from)));
    for (const f of [...folders].sort()) {
      for (let d = f; d !== ""; d = dirOf(d)) {
        if (emptied.includes(d)) continue;
        if ((await overlay.listFiles(d)).length === 0) emptied.push(d);
        else break;
      }
    }
  }

  const movedList = async () =>
    Promise.all(
      moves.map(async (m) => ({
        from: m.from,
        to: m.to,
        fingerprint: noteFingerprint((await overlay.readFile(m.to)) ?? ""),
      })),
    );
  // Rewritten notes that were moved themselves are named at their new place.
  const others = [...rewritten].filter((p) => !tos.has(p)).sort();
  const { named } = splitByReadable(reopened, rights.mayRead);

  if (args.dry_run) {
    return {
      dry_run: true,
      moved: problems.length === 0 ? await movedList() : [],
      rewritten: others,
      reopened: named,
      emptied,
      problems,
    };
  }
  if (problems.length > 0) {
    throw new WriteRuleError(
      `${problems.length} of the ${moves.length} notes cannot be moved, so none ` +
        `was: ` +
        problems.map((p) => `${p.from}: ${p.message}`).join("; "),
      { reason: "move_notes_refused", params: { count: problems.length } },
    );
  }

  // 3. Written at once, with the bundle's derived files, in one commit.
  const after = await loadBundleMap(overlay);
  const generated = await regenerateDerivedFiles(overlay, after, [...overlay.changes.keys()], undefined, git);
  for (const g of generated) await overlay.writeFile(g.path, g.text);
  const commit = await writeOverlay(
    fs,
    git,
    author,
    overlay,
    `taflux: move_notes ${moves.length} note(s)` +
      (moves.length === 1 ? ` ${first.from} -> ${first.to}` : ""),
  );
  return {
    dry_run: false,
    commit,
    moved: await movedList(),
    rewritten: others,
    reopened: named,
    emptied,
    problems: [],
  };
}

/**
 * The rules for one move that need no file content: its own step before
 * the move is worked out (docs/arbeitsweise.md#tfx-277dd97). Fail-closed:
 * a note whose bundle cannot be told is refused.
 */
export function assertMoveAdmitted(
  m: MoveRequest,
  ctx: {
    owner: string | undefined;
    bundleOf: (path: string) => string | undefined;
    isInbox: (path: string) => boolean;
    mayChange: (file: string) => boolean;
    froms: ReadonlySet<string>;
    tos: ReadonlySet<string>;
  },
): void {
  if (!isKnowledgeFile(m.from) || !isKnowledgeFile(m.to)) {
    throw new WriteRuleError(`only notes are moved: "${m.from}"`, {
      reason: "move_notes_not_a_note",
      params: { file: m.from },
    });
  }
  if (m.from === m.to) {
    throw new WriteRuleError(`"${m.from}" is already there`, {
      reason: "move_notes_same_place",
      params: { file: m.from },
    });
  }
  if (baseOf(m.from) !== baseOf(m.to)) {
    throw new WriteRuleError(
      `a move keeps the note's file name; "${m.to}" names it otherwise`,
      { reason: "move_notes_name_changes", params: { file: m.from } },
    );
  }
  const own = ctx.bundleOf(m.from);
  if (own === undefined || own !== ctx.owner || ctx.bundleOf(m.to) !== own) {
    throw new WriteRuleError(
      `"${m.from}" and "${m.to}" are not in the same bundle as the other notes; ` +
        `moving between bundles changes who may read a note: one note at a ` +
        `time, with supersede_note`,
      { reason: "move_notes_other_bundle", params: { file: m.from } },
    );
  }
  if (ctx.isInbox(m.from) || ctx.isInbox(m.to)) {
    throw new WriteRuleError(
      `"${m.from}": out of an inbox and into one is filing (file_note), not moving`,
      { reason: "move_notes_inbox", params: { file: m.from } },
    );
  }
  if (!ctx.mayChange(m.from)) {
    throw new WriteRuleError(`you may not change notes in the bundle of "${m.from}"`, {
      reason: "move_notes_not_maintainer",
      params: { file: m.from },
    });
  }
  if (ctx.froms.has(m.from) || ctx.tos.has(m.to)) {
    throw new WriteRuleError(`"${m.from}" or its target is named twice`, {
      reason: "move_notes_duplicate",
      params: { file: m.from },
    });
  }
}
