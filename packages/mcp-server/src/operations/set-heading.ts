import {
  type Actor,
  assertActorMayWriteBody,
  deriveSection,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  type IndexPort,
  listSections,
  normalizeIds,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  parseDocument,
  reopenSection,
  SectionChangedError,
  SectionNotFoundError,
  type SectionState,
  sectionChecksum,
  setHeading,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { withoutQuarantine } from "../quarantine-guard.js";
import { assertAsRead } from "./as-read.js";
import { parseForWrite } from "./notes.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

/**
 * `set_heading`: changes the title and/or the level of a section heading.
 *
 * Without `confirm` nothing is written: the result is a preview of what the
 * change does to the structure, because a level change moves more than one
 * heading and can give other sections a new parent. With `confirm: true` it
 * is written in one commit.
 *
 * - The id stays, so edges and `superseded_by` stay valid.
 * - A level change moves the section's subtree along (outline indent); the
 *   subsections keep their parent. Sections after the subtree can still get
 *   a new parent (e.g. a following h3 under a section raised from h3 to h2);
 *   the preview lists every section whose parent changes.
 * - Review: a changed title or level reopens the edited section if it was
 *   confirmed (`reopened: { reason: heading }`); it is its own wording and
 *   place that changed, and the title is not part of the text hash B.
 *   Shifted subsections keep their status: their text and their parent are
 *   unchanged.
 * - Structure (parent, child, siblings) is computed from the headings on
 *   read; there is no stored mirror to follow.
 * - An agent may not change headings of sections maintained by humans, the
 *   same rule as for their bodies.
 */

export interface HeadingParentChange {
  section_id: string;
  title: string;
  from: { section_id: string; title: string } | null;
  to: { section_id: string; title: string } | null;
}

export interface SetHeadingResult {
  file: string;
  section_id: string;
  /** True: nothing was written. */
  preview: boolean;
  title: { from: string; to: string } | null;
  levels: { section_id: string; title: string; from: number; to: number }[];
  parents: HeadingParentChange[];
  /** Sections whose review is reopened by this change. */
  reopens: string[];
  commit?: string;
  state?: SectionState;
  /** Of the section as written, for the next change to it (ADR 0132). */
  checksum?: string;
}

/** Parent section of every section, from heading levels (as relations do). */
function parentsOf(doc: ParsedDocument): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const stack: { id: string; depth: number }[] = [];
  for (const s of listSections(doc)) {
    if (!s.id) continue;
    let top = stack.at(-1);
    while (top !== undefined && top.depth >= s.depth) {
      stack.pop();
      top = stack.at(-1);
    }
    out.set(s.id, top !== undefined ? top.id : null);
    stack.push({ id: s.id, depth: s.depth });
  }
  return out;
}

export async function setHeadingOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  _index: IndexPort | undefined,
  actor: Actor,
  args: {
    file: string;
    section_id: string;
    title?: string;
    level?: number;
    confirm?: boolean;
    /** The title as the caller read it (ADR 0019). */
    base_title?: string;
    /** The heading level as the caller read it (ADR 0019). */
    base_level?: number;
    checksum?: string;
  },
): Promise<SetHeadingResult> {
  const md = await fs.readFile(args.file);
  if (md === null) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, args.file), args.file, ids));
  const before = getSection(doc, args.section_id);
  if (!before) {
    throw new SectionNotFoundError(
      args.file,
      args.section_id,
      listSections(doc).map((s) => s.id),
    );
  }
  assertAsRead(args.file, before, { checksum: args.checksum });
  // «Changed in the meantime» (ADR 0019): someone renamed or moved the
  // heading after the caller read it. Checked for the preview too, so the
  // preview never describes a change from a state that is gone. Titles are
  // compared trimmed, as `titleChanges` below compares them.
  if (
    (args.base_title !== undefined && args.base_title.trim() !== before.title) ||
    (args.base_level !== undefined && args.base_level !== before.depth)
  ) {
    throw new SectionChangedError(args.file, args.section_id);
  }

  const titleChanges = args.title !== undefined && args.title.trim() !== before.title;
  const levelChanges = args.level !== undefined && args.level !== before.depth;
  if (!titleChanges && !levelChanges) {
    throw new WriteRuleError(
      `set_heading: ${args.file}#${args.section_id} already has this title and level; nothing to change.`,
      { reason: "heading_unchanged" },
    );
  }

  // A subsection in quarantine would move along. An agent is refused here,
  // before the preview and before the library names its title in an error
  // (ADR 0128). The refusal says that something waits, and nothing about it.
  const hidden = actor === "human" ? new Set<string>() : withoutQuarantine(doc).hidden;
  if (levelChanges && hidden.size > 0) {
    const all = listSections(doc);
    const at = all.findIndex((s) => s.id === args.section_id);
    for (const s of all.slice(at + 1)) {
      if (s.depth <= before.depth) break;
      if (hidden.has(s.id)) {
        throw new WriteRuleError(
          `the level of ${args.file}#${args.section_id} cannot be changed now: text below it waits for a person, ` +
            `who has to decide about it in the editor first. Nothing was written.`,
          { reason: "quarantined_locked" },
        );
      }
    }
  }

  const { doc: nextDoc, levels } = setHeading(doc, args.section_id, {
    // biome-ignore lint/style/noNonNullAssertion: titleChanges is false when args.title is undefined.
    ...(titleChanges ? { title: args.title! } : {}),
    // biome-ignore lint/style/noNonNullAssertion: levelChanges is false when args.level is undefined.
    ...(levelChanges ? { level: args.level! } : {}),
  });
  // biome-ignore lint/style/noNonNullAssertion: setHeading keeps the section's id, and it was found above.
  const after = getSection(nextDoc, args.section_id)!;

  // Who gets a new parent: compare before and after for every section.
  const titles = new Map(listSections(nextDoc).map((s) => [s.id, s.title]));
  const ref = (id: string | null | undefined) => (id ? { section_id: id, title: titles.get(id) ?? id } : null);
  const visible = (d: ParsedDocument): ParsedDocument =>
    hidden.size === 0 ? d : { ...d, sections: d.sections.filter((s) => !hidden.has(s.id)) };
  const was = parentsOf(visible(doc));
  const now = parentsOf(visible(nextDoc));
  const parents: HeadingParentChange[] = [];
  for (const [id, p] of now) {
    const q = was.get(id) ?? null;
    if (p !== q) {
      parents.push({
        section_id: id,
        title: titles.get(id) ?? id,
        from: ref(q),
        to: ref(p),
      });
    }
  }

  const note = noteStateOf(doc);
  const state = getSectionState(note, args.section_id);
  const reopens = state && deriveSection(state, before.body).okf !== "unverified" ? [args.section_id] : [];

  const result: SetHeadingResult = {
    file: args.file,
    section_id: args.section_id,
    preview: !args.confirm,
    title: titleChanges ? { from: before.title, to: after.title } : null,
    levels: levels.map((l) => ({
      section_id: l.id,
      title: titles.get(l.id) ?? l.title,
      from: l.from,
      to: l.to,
    })),
    parents,
    reopens,
  };
  if (!args.confirm) return result;

  // Every heading that changes is a write to its section.
  const touched = new Set([args.section_id, ...levels.map((l) => l.id)]);
  for (const id of touched) {
    assertActorMayWriteBody(args.file, id, getSectionState(note, id), actor);
  }

  let nextNote = note;
  if (reopens.length > 0) {
    nextNote = reopenSection(nextNote, args.section_id, {
      at: nowIso(),
      reason: "heading",
      body: after.body,
    }).note;
  }

  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);

  const what = [titleChanges ? "title" : "", levelChanges ? `level ${before.depth}->${args.level}` : ""]
    .filter(Boolean)
    .join(", ");
  const { commit, markdown } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    args.file,
    nextDoc,
    nextNote,
    `taflux: set_heading ${args.file}#${args.section_id} (${what})`,
    [],
    bundles,
    { actor, previous: note },
  );

  const written = parseDocument(markdown);
  return {
    ...result,
    title: titleChanges
      ? {
          from: before.title,
          to: getSection(written, args.section_id)?.title ?? after.title,
        }
      : null,
    commit,
    checksum: sectionChecksum(getSection(written, args.section_id)?.title ?? after.title, after.body),
    // biome-ignore lint/style/noNonNullAssertion: the commit gate refuses a section without a state line, so the written file has one for it.
    state: getSectionState(noteStateOf(written), args.section_id)!,
  };
}
