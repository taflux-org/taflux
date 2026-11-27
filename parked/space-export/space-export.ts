import {
  parseDocument,
  removeSection,
  serializeDocument,
} from "./markdown.js";
import {
  parseSidecar,
  resolveEffectiveState,
  serializeSidecar,
  withSections,
} from "./sidecar.js";
import {
  isClassificationConfirmed,
  spaceAdmits,
  type TrustSpace,
} from "./trust-spaces.js";
import type { Sidecar, SectionState } from "./types.js";

/**
 * §Bundle-Export je Vertrauensraum.
 *
 * Produces the working tree a SECOND taflux instance may hold: the same bundle
 * with everything the target space does not admit **removed from the files**,
 * not merely absent from an index.
 *
 * Why this exists, stated plainly, because the rest of the design can look like
 * it already covers this: the separated indexes protect what a *tool* can
 * reach. They do nothing about what is on the disk. An endpoint in a filtering
 * space that mounts the full working tree has the secret text in its
 * filesystem, and the only thing keeping it there is that no registered tool
 * reads it — a rule again, and the wrong kind. Two containers cannot be
 * genuinely separated until the open one can be given a tree that never held
 * the closed content.
 *
 * Four things that are easy to get wrong and are therefore decisions here:
 *
 *  1. **Git history is not carried.** The caller writes into a fresh directory
 *     and inits a new repository. Copying `.git` would ship every earlier
 *     revision of every section — the export would be pointless, and worse,
 *     invisibly so, because the working tree would look correct.
 *  2. **Relations pointing at removed sections go too.** A kept section that
 *     still says `supersedes: sec-c10002` hands over the id of a secret
 *     section, and ids are L3. The prose is gone and the pointer would remain.
 *  3. **A note whose sections are all removed is omitted entirely**, rather than
 *     exported as an empty file. An empty note with a familiar filename is
 *     itself information: `internal/personal/kuendigung-mueller.md, 0 sections`
 *     says a great deal.
 *  4. **The frontmatter travels, the sidecar `defaults` travel.** They are
 *     file-level metadata about a file that still exists. What must NOT travel
 *     is any per-section state of a removed section, which is why the sidecar is
 *     rebuilt from the kept list rather than filtered in place.
 */

/** One note as it exists in the source tree. */
export interface SourceNote {
  /** Bundle-relative path, e.g. `internal/guidelines/x.md`. */
  file: string;
  markdown: string;
  /** Raw sidecar YAML, or null when the note has none. */
  sidecar: string | null;
}

/** One note as it should exist in the exported tree. */
export interface ExportedNote {
  file: string;
  markdown: string;
  /** Rebuilt sidecar YAML. `null` when the source had none. */
  sidecar: string | null;
}

export interface SpaceExportResult {
  notes: ExportedNote[];
  /** Notes left out entirely, with the reason. Useful for an operator report. */
  omittedNotes: { file: string; reason: string }[];
  /** How many sections were removed from notes that were kept. */
  removedSections: number;
  /** How many relation entries were dropped because their target was removed. */
  removedRelations: number;
  /**
   * Anything the caller should look at. Not errors: an export that refused to
   * run because one note was odd would push the operator back to copying the
   * whole tree by hand, which is the outcome this function exists to prevent.
   */
  warnings: string[];
}

/**
 * Filter one bundle's notes down to what `space` admits.
 *
 * Pure: no filesystem, no git. The caller reads, this decides, the caller
 * writes. That keeps the decision testable without a temp directory and keeps
 * the dangerous part — writing a tree that is supposed to contain no secrets —
 * in one small, reviewable place.
 */
export function exportBundleForSpace(
  notes: SourceNote[],
  space: TrustSpace,
): SpaceExportResult {
  const out: ExportedNote[] = [];
  const omittedNotes: { file: string; reason: string }[] = [];
  const warnings: string[] = [];
  let removedSections = 0;
  let removedRelations = 0;

  // Pass 1: decide, per note, which sections survive. Collected across the
  // whole bundle first, because relation targets cross file boundaries — a
  // kept section in note A may point at a removed section in note B, and that
  // cannot be known while looking at A alone.
  const kept = new Set<string>();
  const removed = new Set<string>();
  const perNote = new Map<string, { keep: string[]; drop: string[] }>();

  for (const note of notes) {
    const sidecar = parseSidecar(note.sidecar);
    const keep: string[] = [];
    const drop: string[] = [];
    for (const s of sidecar.sections) {
      const state = resolveEffectiveState(sidecar, s.section);
      // The SAME predicate AND the same derivation the index builder uses
      // (`entriesForNote`): missing classification counts as `secret`, and the
      // confirmation comes from `classification_confirmed_at`, never from
      // `trust`. A second implementation here would be a second thing to keep
      // in step, and the failure mode would be an export that admits what the
      // index refuses — a tree holding text no query could reach, which is
      // exactly the situation this module exists to end.
      const admits = spaceAdmits(space, {
        classification: state.classification ?? "secret",
        classification_confirmed: isClassificationConfirmed(state),
      });
      if (admits) {
        keep.push(s.section);
        kept.add(s.section);
      } else {
        drop.push(s.section);
        removed.add(s.section);
      }
    }
    perNote.set(note.file, { keep, drop });
  }

  // Pass 2: rewrite.
  for (const note of notes) {
    const plan = perNote.get(note.file)!;
    const sidecar = parseSidecar(note.sidecar);

    if (sidecar.sections.length > 0 && plan.keep.length === 0) {
      // Nothing survives. The file itself would be a signal — a filename can
      // carry a name, a topic, a customer.
      omittedNotes.push({
        file: note.file,
        reason: `no section admitted by space "${space.name}"`,
      });
      removedSections += plan.drop.length;
      continue;
    }

    let doc = parseDocument(note.markdown);
    for (const id of plan.drop) {
      const before = doc.sections.length;
      doc = removeSection(doc, id);
      if (doc.sections.length === before) {
        // The sidecar governs a section the markdown does not contain. Not
        // fatal — but say so, because the reverse case (markdown without a
        // sidecar entry) is the dangerous one and is handled below.
        warnings.push(
          `${note.file}: sidecar governs ${id}, which is not in the markdown`,
        );
      }
      removedSections++;
    }

    // The dangerous direction: a heading in the markdown that the sidecar says
    // nothing about. `spaceAdmits` never saw it, so it was never refused — it
    // would travel by default. Refuse to guess and drop it.
    const governed = new Set(sidecar.sections.map((s) => s.section));
    for (const s of [...doc.sections]) {
      if (!governed.has(s.id)) {
        warnings.push(
          `${note.file}: ${s.id} has no sidecar entry; removed from the export ` +
            `because an ungoverned section has no classification to check`,
        );
        doc = removeSection(doc, s.id);
        removedSections++;
      }
    }

    const rebuilt = rebuildSidecar(sidecar, plan.keep, removed);
    removedRelations += rebuilt.droppedRelations;
    if (rebuilt.droppedRelations > 0) {
      warnings.push(
        `${note.file}: dropped ${rebuilt.droppedRelations} relation(s) ` +
          `pointing at sections this space does not admit`,
      );
    }

    out.push({
      file: note.file,
      markdown: serializeDocument(doc),
      sidecar: note.sidecar === null ? null : serializeSidecar(rebuilt.sidecar),
    });
  }

  return { notes: out, omittedNotes, removedSections, removedRelations, warnings };
}

/**
 * Rebuild a sidecar from the kept sections, dropping relations whose target was
 * removed anywhere in the bundle.
 *
 * Built by SELECTION rather than by deletion: the new sidecar starts empty and
 * only kept entries are added. Filtering in place risks a future field being
 * carried along because nobody remembered to strip it; selection means a new
 * field has to be deliberately included to travel.
 */
function rebuildSidecar(
  sidecar: Sidecar,
  keep: string[],
  removedAnywhere: Set<string>,
): { sidecar: Sidecar; droppedRelations: number } {
  const keepSet = new Set(keep);
  let droppedRelations = 0;
  const sections: SectionState[] = [];

  for (const s of sidecar.sections) {
    if (!keepSet.has(s.section)) continue;
    const copy: SectionState = { ...s };

    // A pointer at a removed section is a leak of that section's id, which the
    // matrix treats as L3. The prose is gone; the pointer must go with it.
    if (Array.isArray(copy.relations)) {
      const before = copy.relations.length;
      copy.relations = copy.relations.filter(
        (r) => !targetsRemoved(r, removedAnywhere),
      );
      droppedRelations += before - copy.relations.length;
      if (copy.relations.length === 0) delete copy.relations;
    }
    if (copy.superseded_by && removedAnywhere.has(copy.superseded_by)) {
      // Deleting the pointer rather than the section: the section itself is
      // admitted, and its content stays useful. What goes is the reference to
      // something the reader may not know exists.
      delete copy.superseded_by;
      droppedRelations++;
    }
    // `previous_body` is the pre-edit text of THIS section, kept for diffs. It
    // is admitted content by construction, so it travels — but say it out loud,
    // because "an old copy of the body" is exactly the sort of field that gets
    // overlooked in a filtering pass.
    sections.push(copy);
  }

  return { sidecar: withSections(sidecar, sections), droppedRelations };
}

/** Does this relation point at a section that was removed from the export? */
function targetsRemoved(relation: unknown, removed: Set<string>): boolean {
  if (typeof relation !== "object" || relation === null) return false;
  const target = (relation as { target?: unknown }).target;
  if (typeof target !== "string") return false;
  // Targets may be `sec-x` or `path/to/note.md#sec-x`; compare on the fragment.
  const id = target.includes("#") ? target.slice(target.indexOf("#") + 1) : target;
  return removed.has(id);
}
