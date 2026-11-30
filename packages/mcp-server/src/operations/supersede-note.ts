import {
  IdMinter,
  addEdge,
  formatTo,
  linkHref,
  listSections,
  noteStateOf,
  parseDocument,
  refOfEdge,
  replaceSectionBody,
  rewriteLinks,
  termForRole,
  withSections,
  normalizeBundlePath,
  TafluxError,
  WriteRuleError,
  type Actor,
  type Edge,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  type IndexPort,
  type NoteState,
  type SectionState,
  noteFingerprint,
  NoteChangedError,
} from "@taflux/knowledge-store";
import { directoryOf } from "../directory.js";
import { loadBundleMap } from "../bundle-registry.js";
import { isKnowledgeFile, parseForWrite, readView } from "./notes.js";
import { retargetIncoming } from "./inbox.js";
import { assertNewFolderNames } from "./names.js";
import { actingRights, splitByReadable } from "./acting-rights.js";
import {
  confirmingPerson,
  confirmSectionOp,
} from "./section-state.js";
import {
  composeExtraNote,
  finalizeWrite,
  loadVocabulary,
} from "./write-path.js";

/**
 * `supersede_note` (decided 2026-11-09, built 2026-11-11): moves a note by
 * copying it, where a real move is refused because notes pointing at it may
 * not point into the destination (`file_note` → `file_referenced`).
 *
 * In ONE commit:
 *  - a new note at `to/<basename>` with the text, titles and every section's
 *    metadata (type, bindingness, classification, curation, owner, review
 *    rhythm, sources), each section under a new id. No confirmation is
 *    copied: a confirmation is a person vouching for a text in a place, and
 *    copying it would claim a review nobody made there.
 *  - outgoing edges copied, all of them. Whoever reads the copy but not the
 *    far end sees how many of which type there are, as with any edge into
 *    a bundle one may not read (ADR 0017). Until 2026-11-18 (same day) an
 *    edge was copied only where every reader of the destination could
 *    follow it, and the rest was dropped (`edges_dropped`). That was
 *    stricter than the reason for the rule: an edge leading AWAY from the
 *    copy says nothing about where the note went. `edges_dropped` stays in
 *    the answer for clients written before and is always empty.
 *  - edges and links in other notes rewritten to the new sections where
 *    every reader of their bundle can follow; the rest keeps pointing at the
 *    old note (`kept`). These are pointers taflux writes by itself: in a
 *    wider bundle, one to a narrower place would say where the note went.
 *  - the old note, by one of two outcomes (`mode`):
 *      superseded   the destination is read by everyone who reads the old
 *                   one: each current section becomes `superseded`, with
 *                   the new one as successor. References left behind
 *                   follow it.
 *      placeholder  the destination has a narrower reader circle (decided
 *                   2026-11-09, point 3): leaving the text, or a pointer to
 *                   where it went, in the wider bundle would keep showing
 *                   what was meant to leave it. Every section keeps its id
 *                   (so references do not dangle) but its title and text
 *                   become a placeholder without content, retired, without
 *                   pointer, its edges (and their notes) gone; the note's
 *                   title, description, tags and sources go too.
 *    Deleting the old note instead was turned down: every reference into it
 *    would dangle, silently, in notes whose readers never learn why.
 *  - the new sections get the edge «supersedes» (vocabulary role) to the old
 *    ones — not toward a placeholder, which holds nothing to point at. Like
 *    the copied edges, it leads away from the copy (until 2026-11-18, same
 *    day, only where every reader of the destination could follow).
 *
 * Until 2026-11-18 a third outcome, `retired` (without pointer), stood for
 * an old bundle that did not include the destination. It came from the
 * rule that an edge only points into an included bundle, retired with the
 * inclusions (ADR 0017). The other half of that rule, that every reader
 * can follow, stays for one kind of pointer only: a reference in ANOTHER
 * note rewritten to the new place. In a wider bundle it would say where the
 * note went, which the placeholder exists to hide.
 *
 * With `confirm`, each new section is then confirmed by the person, through
 * `confirm_section` — the only path that writes a `human:` entry — one
 * commit each, with the level they saw (`seen`). The operator is checked
 * before anything is written, so a missing operator stops the whole act, not
 * half of it. A section that cannot be confirmed (an open contradiction it
 * carried over) stays unconfirmed and is named (`not_confirmed`).
 *
 * `dry_run` returns what would happen and writes nothing, so the editor can
 * say it before the person decides.
 *
 * Git keeps the old text in the history: a placeholder hides it from the
 * tree and the index, not from someone who reads the repository's past.
 */

export type SupersedeMode = "superseded" | "placeholder";

export interface SupersedeResult {
  from: string;
  to: string;
  mode: SupersedeMode;
  dry_run: boolean;
  /** Old section id → new section id. */
  sections: { from: string; to: string }[];
  /** Edges and links in other notes that now point at the new note. */
  retargeted: number;
  /**
   * References that stay with the old note: their readers could not follow
   * the new place, or the person may not change their file (Teil B). Only
   * those the person may read are named here; the others are counted in
   * `kept_hidden` (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-db682d2,
   * Teil A, 2026-11-26). Until then every one was named, from any bundle.
   */
  kept: string[];
  /** References kept in files the person may not read: counted, not named. */
  kept_hidden: number;
  /**
   * Outgoing edges not copied. Always empty since 2026-11-18 (every edge is
   * copied, see above); kept for clients written before.
   */
  edges_dropped: { section: string; rel: string; to: string }[];
  /** Whether the new sections carry «supersedes» toward the old ones. */
  supersedes_edge: boolean;
  /** Absent on a dry run. */
  commit?: string;
  /** With `confirm`: new sections confirmed, and those that could not be. */
  confirmed?: string[];
  not_confirmed?: { section: string; reason: string }[];
  /** Like `file_note`: sections whose confirmation a rewritten link ended. */
  reopened?: string[];
}

/** What the old note's text becomes in `placeholder` mode. */
export const DEFAULT_PLACEHOLDER = {
  title: "Moved to a protected area",
  text: "This content was moved to a bundle with a narrower reader circle.",
};

/** One line, 1–200 characters, nothing that would make Markdown structure. */
function assertPlaceholderLine(value: string, max: number): string {
  const v = value.trim();
  if (
    v === "" ||
    v.length > max ||
    /[\r\n]/.test(v) ||
    /^[#>\-*+|`~=]/.test(v) ||
    /\{#/.test(v)
  ) {
    throw new WriteRuleError(
      `the placeholder's title and text are one plain line each ` +
        `(at most ${max} characters, no Markdown structure)`,
      { reason: "supersede_placeholder_invalid" },
    );
  }
  return v;
}

export async function supersedeNoteOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  index: IndexPort | undefined,
  actor: Actor,
  args: {
    from: string;
    to: string;
    dry_run?: boolean;
    confirm?: boolean;
    /** The level the person saw per OLD section id (`seen_classification`). */
    seen?: Record<string, string>;
    placeholder?: { title: string; text: string };
    /** `fingerprint` from read_note, as the person saw it (ADR 0019). */
    base_fingerprint?: string;
  },
): Promise<SupersedeResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `superseding a note chooses its reader circle and retires the old ` +
        `one: a governance decision that belongs to a human`,
      { reason: "supersede_human_only" },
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
  if (
    args.base_fingerprint !== undefined &&
    noteFingerprint(md) !== args.base_fingerprint
  ) {
    throw new NoteChangedError(args.from);
  }
  // Checked first: a refusal after the copy was committed would leave half
  // of what the person asked for.
  if (args.confirm && !args.dry_run) await confirmingPerson();
  const placeholder = args.placeholder
    ? {
        title: assertPlaceholderLine(args.placeholder.title, 200),
        text: assertPlaceholderLine(args.placeholder.text, 500),
      }
    : DEFAULT_PLACEHOLDER;

  const bundles = await loadBundleMap(fs);
  const toNs = normalizeBundlePath(args.to);
  const probe = toNs === "" ? "x.md" : `${toNs}/x.md`;
  if (
    bundles.size > 0 &&
    !bundles.byPath(toNs) &&
    bundles.bundlePathOf(probe) === null
  ) {
    throw new WriteRuleError(
      `"${toNs}" is not inside any bundle — create one first`,
      { reason: "file_outside_bundles", params: { folder: String(toNs) } },
    );
  }
  // A new folder must follow the rule for new names (ADR 0063).
  await assertNewFolderNames(fs, toNs);
  const basename = args.from.replace(/^.*\//, "");
  const destination = toNs === "" ? basename : `${toNs}/${basename}`;
  if ((await fs.readFile(destination)) !== null) {
    throw new WriteRuleError(
      `"${destination}" already exists; superseding never overwrites a note`,
      { reason: "file_target_exists", params: { file: String(destination) } },
    );
  }

  const oldDoc = parseForWrite(md, args.from);
  const oldNote = noteStateOf(oldDoc);
  // Blind-written text has not been seen by anyone: copying it into another
  // bundle would release it there without the quarantine decision.
  if (oldNote.sections.some((s) => s.quarantine)) {
    throw new WriteRuleError(
      `${args.from} holds text in quarantine; release or discard it first`,
      { reason: "supersede_quarantined", params: { file: String(args.from) } },
    );
  }

  const vocab = await loadVocabulary(fs);
  const source = bundles.bundlePathOf(args.from);
  const target = bundles.bundlePathOf(destination);
  const sourceInfo = bundles.bundleOf(args.from);
  const targetInfo = bundles.bundleOf(destination);
  const narrows =
    source !== null &&
    target !== null &&
    !bundles.roles.covers(bundles.readersOf(target), bundles.readersOf(source));
  const mode: SupersedeMode = narrows ? "placeholder" : "superseded";

  // New ids, unique in the whole base: section ids name a section wherever
  // it is referenced from, not only within its file.
  const idsOf = async (rel: string): Promise<string[]> => {
    const text = await fs.readFile(rel);
    return text === null
      ? []
      : listSections(readView(text)).flatMap((s) => (s.id ? [s.id] : []));
  };
  // Since Schritt 7: the directory's ids, plus those of files changed since.
  const taken =
    (await directoryOf(fs)?.sectionIds?.(idsOf)) ?? new Set<string>();
  if (taken.size === 0) {
    for (const rel of await fs.listFiles(".")) {
      if (!isKnowledgeFile(rel)) continue;
      for (const id of await idsOf(rel)) taken.add(id);
    }
  }
  const minter = new IdMinter(destination);
  const idMap = new Map<string, string>();
  for (const s of listSections(oldDoc)) {
    if (!s.id) continue;
    const id = minter.mint(taken);
    taken.add(id);
    idMap.set(s.id, id);
  }
  const newId = (id: string): string => idMap.get(id) ?? id;

  // ---- the new note ----------------------------------------------------
  // The text as it stands, with the heading markers renamed: titles, levels
  // and bodies stay byte for byte. A marker is `{#sec-…}` and occurs nowhere
  // else, so a plain replacement cannot touch text.
  let newText = md;
  for (const [o, n] of idMap)
    newText = newText.split(`{#${o}}`).join(`{#${n}}`);
  let newDoc = parseDocument(newText);
  const fromRoot = sourceInfo?.path;
  for (const sec of listSections(newDoc)) {
    if (!sec.id) continue;
    const body = sec.body;
    // Links to the note's own sections follow them; bundle-relative links
    // (`/path.md#…`) into the old bundle get the form that is right from
    // the new place.
    let next = rewriteLinks(body, args.from, fromRoot, (ref, raw) => {
      if (idMap.has(ref.sectionId) && (ref.file === args.from || !ref.file)) {
        return linkHref(
          { file: destination, sectionId: newId(ref.sectionId) },
          destination,
          { from: null, to: null },
        );
      }
      if (raw.startsWith("/") && ref.file && ref.file !== args.from) {
        const far = bundles.bundleOf(ref.file);
        return linkHref(
          { file: ref.file, sectionId: ref.sectionId },
          destination,
          {
            from: targetInfo
              ? { path: targetInfo.path, bundle_id: targetInfo.bundle_id }
              : null,
            to: far ? { path: far.path, bundle_id: far.bundle_id } : null,
          },
        );
      }
      return undefined;
    });
    // A same-file link may also be written bare, `](sec-…)`.
    for (const [o, n] of idMap) next = next.split(`](${o})`).join(`](#${n})`);
    if (next !== body) newDoc = replaceSectionBody(newDoc, sec.id, next);
  }

  const supersedes = termForRole(vocab, "supersedes");
  const pointBack = mode !== "placeholder" && Boolean(supersedes);
  const dropped: SupersedeResult["edges_dropped"] = [];
  const newSections: SectionState[] = oldNote.sections.map((s) => {
    const edges: Edge[] = [];
    for (const e of s.edges ?? []) {
      if (e.state === "removed") continue;
      const ref = refOfEdge(e, args.from);
      if (!ref) continue;
      if (!ref.bundleId || ref.file === args.from) {
        // Within the note: to the copy of the target section.
        edges.push({ ...e, to: newId(ref.sectionId) });
        continue;
      }
      edges.push({ ...e, to: formatTo(ref, destination) });
    }
    let out: SectionState = {
      id: newId(s.id),
      ...(s.type ? { type: s.type } : {}),
      validity: s.validity,
      ...(s.superseded_by
        ? {
            superseded_by: s.superseded_by.includes(":")
              ? s.superseded_by
              : newId(s.superseded_by),
          }
        : {}),
      ...(s.retention ? { retention: s.retention } : {}),
      tier: s.tier,
      classification: s.classification,
      curation: s.curation,
      ...(s.owner ? { owner: s.owner } : {}),
      ...(s.review_interval ? { review_interval: s.review_interval } : {}),
      ...(s.origin ? { origin: s.origin } : {}),
      ...(s.sources ? { sources: s.sources } : {}),
      ...(s.monitor ? { monitor: s.monitor } : {}),
      ...(edges.length > 0 ? { edges } : {}),
    };
    if (pointBack && s.validity === "current") {
      const back = formatTo(
        {
          ...(sourceInfo ? { bundleId: sourceInfo.bundle_id } : {}),
          file: args.from,
          sectionId: s.id,
        },
        destination,
      );
      out = {
        ...out,
        edges: addEdge(out.edges, supersedes!, back, "confirmed"),
      };
    }
    return out;
  });
  const freshNote: NoteState = withSections(
    {
      sections: [],
      ...(oldNote.defaults ? { defaults: oldNote.defaults } : {}),
      ...(oldNote.sources ? { sources: oldNote.sources } : {}),
    },
    newSections,
  );

  // ---- the old note ----------------------------------------------------
  let oldNext: { doc: typeof oldDoc; note: NoteState };
  if (mode === "placeholder") {
    oldNext = placeholderOf(oldDoc, oldNote, placeholder);
  } else {
    const sections = oldNote.sections.map((s): SectionState => {
      if (s.validity !== "current") return s;
      return {
        ...s,
        validity: "superseded",
        superseded_by: formatTo(
          {
            ...(targetInfo ? { bundleId: targetInfo.bundle_id } : {}),
            file: destination,
            sectionId: newId(s.id),
          },
          args.from,
        ),
        retention: "history",
      };
    });
    oldNext = { doc: oldDoc, note: withSections(oldNote, sections) };
  }

  // ---- references from elsewhere ----------------------------------------
  const rights = await actingRights(fs, actor);
  const retarget = await retargetIncoming(
    fs,
    bundles,
    vocab,
    args.from,
    destination,
    actor,
    rights.mayChange,
    newId,
  );
  const kept = splitByReadable(retarget.blocked, rights.mayRead);

  const plan: SupersedeResult = {
    from: args.from,
    to: destination,
    mode,
    dry_run: Boolean(args.dry_run),
    sections: [...idMap].map(([from, to]) => ({ from, to })),
    retargeted: retarget.count,
    kept: kept.named,
    kept_hidden: kept.hidden,
    edges_dropped: dropped,
    supersedes_edge: pointBack,
    ...(retarget.reopened.length > 0 ? { reopened: retarget.reopened } : {}),
  };
  if (args.dry_run) return plan;

  const oldWrite = await composeExtraNote(
    fs,
    vocab,
    args.from,
    oldNext.doc,
    oldNext.note,
    oldNote,
    bundles,
    { actor },
  );
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    destination,
    newDoc,
    freshNote,
    `taflux: supersede_note ${args.from} -> ${destination} (${mode})`,
    [oldWrite, ...retarget.writes],
    bundles,
    // The new note copies the old one's edges with their stamps (ADR 0047
    // approvals, ADR 0048 confirmations): carried, not written. Until
    // 2026-11-27 such a copy was taken for a new approval and refused.
    { actor, previous: null, carried: [oldNote] },
  );


  const result: SupersedeResult = { ...plan, commit };
  if (!args.confirm) return result;

  // Each through the one path that may write a person's confirmation.
  const confirmed: string[] = [];
  const notConfirmed: { section: string; reason: string }[] = [];
  for (const s of newSections) {
    if (s.validity !== "current") continue;
    const oldIdOf = [...idMap].find(([, n]) => n === s.id)?.[0];
    const seen = oldIdOf ? args.seen?.[oldIdOf] : undefined;
    try {
      await confirmSectionOp(fs, git, author, index, actor, {
        file: destination,
        section_id: s.id,
        ...(seen ? { seen_classification: seen } : {}),
      });
      confirmed.push(s.id);
    } catch (e) {
      const reason =
        e instanceof TafluxError && e.detail?.reason
          ? e.detail.reason
          : e instanceof Error
            ? e.message
            : String(e);
      notConfirmed.push({ section: s.id, reason });
    }
  }
  return {
    ...result,
    confirmed,
    ...(notConfirmed.length > 0 ? { not_confirmed: notConfirmed } : {}),
  };
}

/**
 * The old note as a placeholder without content: every heading at its level
 * and id, its title and text replaced, retired with retention `history`, no
 * edges (an edge note is text too), no sources. The confirmations stay as
 * they are (append-only); they no longer match the text, which is right.
 */
function placeholderOf(
  doc: ReturnType<typeof parseDocument>,
  note: NoteState,
  placeholder: { title: string; text: string },
): { doc: ReturnType<typeof parseDocument>; note: NoteState } {
  const type = doc.frontmatter["type"];
  const lines = [
    "---",
    ...(typeof type === "string" ? [`type: ${type}`] : []),
    `title: ${JSON.stringify(placeholder.title)}`,
    "---",
    "",
  ];
  for (const s of listSections(doc)) {
    if (!s.id) continue;
    lines.push(
      `${"#".repeat(Math.max(1, Math.min(6, s.depth)))} ${placeholder.title} {#${s.id}}`,
      "",
      placeholder.text,
      "",
    );
  }
  const next = parseDocument(lines.join("\n"));
  const sections = note.sections.map((s): SectionState => {
    const kept: SectionState = {
      id: s.id,
      ...(s.type ? { type: s.type } : {}),
      validity: "retired",
      retention: "history",
      tier: s.tier,
      classification: s.classification,
      ...(s.classification_confirmed_at
        ? { classification_confirmed_at: s.classification_confirmed_at }
        : {}),
      curation: s.curation,
      ...(s.owner ? { owner: s.owner } : {}),
      ...(s.verified ? { verified: s.verified } : {}),
    };
    return kept;
  });
  return {
    doc: next,
    note: withSections(
      { sections: [], ...(note.defaults ? { defaults: note.defaults } : {}) },
      sections,
    ),
  };
}
