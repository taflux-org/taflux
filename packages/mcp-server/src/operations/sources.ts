import {
  type Actor,
  assertActorMayWriteBody,
  type DefinitionChanges,
  type FileSystemPort,
  findHeadingsInBody,
  footnotesOf,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  isFootnoteLabel,
  listSections,
  type NoteState,
  normalizeIds,
  noteFingerprint,
  noteStateOf,
  nowIso,
  type ParsedDocument,
  reopenSection,
  replaceSectionBody,
  SectionNotFoundError,
  type SourceEntry,
  TafluxError,
  upsertSectionState,
  WriteRuleError,
  withCanonicalDefinitions,
  withRenamedReferences,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { parseForWrite } from "./notes.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary } from "./write-path.js";

/**
 * Sources and footnotes per section (ADR 0100,
 * docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-6f17b4e).
 *
 *  - `citeInBody` / `withCitedLine`: what `write_section` and
 *    `create_section` do with the footnotes of the text they write;
 *  - `setSourceOp`: `set_source`, a changed entry and all its definitions
 *    in one commit;
 *  - `removeSourceOp`: `remove_source`, people only.
 */

/** A new `sources` entry given with a write (`sources: [{ id, title?, resource }]`). */
export interface SourceInput {
  id: string;
  title?: string | undefined;
  resource: string;
}

/** One line of text, or undefined. */
function oneLine(v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  const t = v.replace(/\s+/g, " ").trim();
  return t === "" ? undefined : t;
}

/**
 * Adds the sources a write brings along to the note. An entry with the same
 * id and the same title and resource is no change; a different one is
 * refused (`source_exists`): the write would otherwise change what other
 * sections cite, which is `set_source`'s job.
 *
 * A blind write (`blind`) learns nothing about the file
 * (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58, point 11): a taken
 * id is renamed to the next free `id-2`, `id-3` … without a word, and the
 * caller renames its references (`renames`).
 */
export function addNewSources(
  file: string,
  note: NoteState,
  given: readonly SourceInput[] | undefined,
  blind = false,
): { note: NoteState; added: string[]; renames: Map<string, string> } {
  const renames = new Map<string, string>();
  const added: string[] = [];
  if (!given || given.length === 0) return { note, added, renames };
  const sources = [...(note.sources ?? [])];
  for (const g of given) {
    if (!isFootnoteLabel(g.id)) {
      throw new WriteRuleError(
        `source id "${g.id}" cannot be a footnote label: use 1 to 64 characters ` +
          `without spaces, brackets, backslash or caret`,
        { reason: "footnote_label_invalid", params: { label: g.id } },
      );
    }
    const resource = oneLine(g.resource);
    if (resource === undefined) {
      throw new WriteRuleError(`source "${g.id}" needs a resource: a URL or a description (OKF §5.1)`, {
        reason: "source_resource_missing",
        params: { source: g.id },
      });
    }
    const title = oneLine(g.title);
    const entry: SourceEntry = { id: g.id, resource, ...(title ? { title } : {}) };
    if (added.includes(g.id) || renames.has(g.id)) continue;
    const existing = sources.find((s) => s.id === g.id);
    if (existing && !blind) {
      if ((existing.title ?? undefined) === entry.title && existing.resource === entry.resource) continue;
      throw new WriteRuleError(
        `${file} already has a source "${g.id}" with another title or resource; ` +
          `cite it as it is, give the new one another id, or change it with set_source`,
        { reason: "source_exists", params: { file, source: g.id } },
      );
    }
    if (existing || sources.some((s) => s.id.toLowerCase() === g.id.toLowerCase())) {
      // Blind, or only the case differs (GFM would match the two labels):
      // the next free id.
      let n = 2;
      let id = `${g.id}-${n}`;
      while (sources.some((s) => s.id.toLowerCase() === id.toLowerCase())) id = `${g.id}-${++n}`;
      if (!blind && existing === undefined) {
        throw new WriteRuleError(
          `${file} already has a source whose id differs from "${g.id}" only in case; ` +
            `footnote labels ignore case, so give it another id`,
          { reason: "source_exists", params: { file, source: g.id } },
        );
      }
      renames.set(g.id, id);
      entry.id = id;
    }
    sources.push(entry);
    added.push(entry.id);
  }
  return { note: { ...note, sources }, added, renames };
}

/** What a write did with the footnotes of a section. */
export interface CitedBody {
  body: string;
  /** Labels the text references, in order. */
  references: string[];
  changes: DefinitionChanges;
}

/**
 * The text a write stores for a section (ADR 0100, point 5): references
 * renamed where a blind write's id was taken, then exactly the canonical
 * definitions. Refused: a reference to an id that is no entry
 * (`footnote_source_unknown`, naming what is missing), and a new source the
 * text does not cite (`source_not_cited`).
 *
 * `citable` limits what may be cited: a blind write cites only what it
 * brought along, and a reference to anything else is refused exactly as an
 * unknown one, so the answer says nothing about the file.
 */
export function citeInBody(
  sectionId: string,
  body: string,
  sources: readonly SourceEntry[],
  added: readonly string[],
  renames: ReadonlyMap<string, string>,
  citable?: ReadonlySet<string>,
): CitedBody {
  const renamed = withRenamedReferences(body, renames);
  const usable = citable ? sources.filter((s) => citable.has(s.id)) : sources;
  const r = withCanonicalDefinitions(renamed, usable);
  if (r.unknown.length > 0) {
    const labels = r.unknown.join(", ");
    throw new WriteRuleError(
      `section "${sectionId}" cites ${r.unknown.map((l) => `[^${l}]`).join(", ")}, ` +
        `which is no source of this note. Give each in \`sources\` with ` +
        `id, title and resource (a URL or a description); taflux writes the ` +
        `footnote definition from it.`,
      { reason: "footnote_source_unknown", params: { section: sectionId, labels } },
    );
  }
  for (const id of added) {
    if (!r.references.includes(id)) {
      throw new WriteRuleError(
        `the new source "${id}" is not cited: put [^${id}] where the text rests on it, or leave it out`,
        { reason: "source_not_cited", params: { source: id } },
      );
    }
  }
  return { body: r.body, references: r.references, changes: r.changes };
}

/**
 * `citeInBody` for a body that `promote_heading` will split at its
 * headings: each part gets the definitions of its own references, before
 * the split. Split first, a part whose reference had its definition in
 * another part would be parsed alone and keep the reference as plain text.
 * Returns the body to split and the references of the part before the
 * first heading and of each heading's part, in order.
 */
export function citeAcrossHeadings(
  sectionId: string,
  body: string,
  sources: readonly SourceEntry[],
): { body: string; parts: string[][] } {
  const headings = findHeadingsInBody(body);
  const first = headings[0]?.start ?? body.length;
  const lead = citeInBody(sectionId, body.slice(0, first), sources, [], new Map());
  const parts: string[][] = [lead.references];
  let out = lead.body.trim() === "" ? "" : `${lead.body}\n\n`;
  headings.forEach((h, i) => {
    const text = body.slice(h.end, headings[i + 1]?.start ?? body.length);
    const part = citeInBody(sectionId, text, sources, [], new Map());
    parts.push(part.references);
    out += `${body.slice(h.start, h.end)}\n\n${part.body.trim() === "" ? "" : `${part.body}\n\n`}`;
  });
  return { body: out.trimEnd(), parts };
}

/**
 * The section line names every source its text cites (ADR 0100, point 3).
 * Ids are only added: a source whose last reference went stays as the
 * provenance of the section (point 7).
 */
export function withCitedLine(note: NoteState, sectionId: string, references: readonly string[]): NoteState {
  const state = getSectionState(note, sectionId);
  if (!state || references.length === 0) return note;
  const line = state.sources ?? [];
  const merged = [...line, ...references.filter((r) => !line.includes(r))];
  if (merged.length === line.length) return note;
  return upsertSectionState(note, { ...state, sources: merged });
}

/** Whether the change report names anything. */
export function footnotesReport(c: DefinitionChanges): DefinitionChanges | undefined {
  return c.inserted.length + c.replaced.length + c.removed.length > 0 ? c : undefined;
}

async function loadForSources(
  fs: FileSystemPort,
  file: string,
  baseFingerprint: string | undefined,
): Promise<{ doc: ParsedDocument; note: NoteState }> {
  const md = await fs.readFile(file);
  if (md === null) {
    throw new TafluxError("not_found", `note not found: ${file}`, {
      reason: "note_not_found",
      params: { file },
    });
  }
  // «Changed in the meantime» (ADR 0019), as for moving a note.
  if (baseFingerprint !== undefined && noteFingerprint(md) !== baseFingerprint) {
    throw new TafluxError(
      "note_changed",
      `${file} was changed by someone else after you read it, so nothing was ` +
        `written. Read it again and decide from the new content.`,
      { reason: "source_note_changed", params: { file } },
    );
  }
  const { doc } = await withUniqueIds(fs, (ids) => normalizeIds(parseForWrite(md, file), file, ids));
  return { doc, note: noteStateOf(doc) };
}

function sourceNotFound(file: string, source: string): never {
  throw new WriteRuleError(`${file} has no source "${source}"`, {
    reason: "source_not_found",
    params: { file, source },
  });
}

export interface SetSourceResult {
  file: string;
  source_id: string;
  commit: string;
  /** Sections citing it by a footnote: new definition, confirmation gone. */
  changed_sections: string[];
  /** Sections naming it only as provenance, reopened (`reason: source`). */
  reopened_sections: string[];
}

/**
 * `set_source` (ADR 0100, point 6): changes `title` and/or `resource` of a
 * `sources` entry and every definition of it in one commit. A section that
 * cites it gets the new definition and so loses its confirmation (its text
 * changed); one that names it only in its line is reopened with
 * `reason: source`. An empty title removes the title.
 *
 * An agent may call it: it only takes trust away. It may not change the
 * text of a section maintained by humans, so a citing section with
 * `curation: human_only` refuses the call
 * (docs/graveyard/entwurf/fussnoten-je-abschnitt.md#tfx-86b6f58, point 10).
 */
export async function setSourceOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: {
    file: string;
    source_id: string;
    title?: string | undefined;
    resource?: string | undefined;
    base_fingerprint?: string | undefined;
  },
): Promise<SetSourceResult> {
  const { doc, note } = await loadForSources(fs, args.file, args.base_fingerprint);
  const sources = note.sources ?? [];
  const old = sources.find((s) => s.id === args.source_id);
  if (!old) sourceNotFound(args.file, args.source_id);

  const next: SourceEntry = { ...old };
  if (args.title !== undefined) {
    const title = oneLine(args.title);
    if (title === undefined) delete next.title;
    else next.title = title;
  }
  if (args.resource !== undefined) {
    const resource = oneLine(args.resource);
    if (resource === undefined) {
      throw new WriteRuleError(`source "${old.id}" needs a resource: a URL or a description (OKF §5.1)`, {
        reason: "source_resource_missing",
        params: { source: old.id },
      });
    }
    next.resource = resource;
  }
  if (next.title === old.title && next.resource === old.resource) {
    throw new WriteRuleError(`source "${old.id}" in ${args.file} already has this title and resource`, {
      reason: "source_unchanged",
      params: { file: args.file, source: old.id },
    });
  }
  const newSources = sources.map((s) => (s.id === old.id ? next : s));

  const citing: string[] = [];
  const provenance: string[] = [];
  for (const section of listSections(doc)) {
    if (!section.id) continue;
    if (footnotesOf(section.body).references.includes(old.id)) citing.push(section.id);
    else if (getSectionState(note, section.id)?.sources?.includes(old.id)) provenance.push(section.id);
  }
  // Before anything is written: one refused section refuses the whole call.
  for (const id of citing) assertActorMayWriteBody(args.file, id, getSectionState(note, id), actor);

  let edited = doc;
  for (const id of citing) {
    const body = getSection(edited, id)?.body ?? "";
    edited = replaceSectionBody(edited, id, withCanonicalDefinitions(body, newSources).body);
  }
  let state: NoteState = { ...note, sources: newSources };
  const reopened: string[] = [];
  const at = nowIso();
  for (const id of provenance) {
    const r = reopenSection(state, id, { at, reason: "source", body: getSection(edited, id)?.body ?? "" });
    state = r.note;
    if (r.reopened) reopened.push(id);
  }

  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    await loadVocabulary(fs),
    args.file,
    edited,
    state,
    `taflux: set_source ${args.file} ${old.id}`,
    [],
    await loadBundleMap(fs),
    { actor, previous: note },
  );
  return { file: args.file, source_id: old.id, commit, changed_sections: citing, reopened_sections: reopened };
}

export interface RemoveSourceResult {
  file: string;
  source_id: string;
  section_id?: string;
  commit: string;
}

/**
 * `remove_source` (ADR 0100, point 7), offered to people only.
 *
 *  - With a section: the id leaves that section's line. Refused while the
 *    text cites it (`source_cited`). The entry stays, so the source can be
 *    chosen again; the confirmation stays, the text is the same.
 *  - Without: the entry leaves the header. Refused while a section names
 *    it, in its line or by a footnote (`source_in_use`).
 */
export async function removeSourceOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: { file: string; source_id: string; section_id?: string },
): Promise<RemoveSourceResult> {
  // Also kept off agent endpoints by the registry (`human_only`); this
  // holds should a new path reach it (fail-closed).
  if (actor !== "human") {
    throw new WriteRuleError(`only a person in the editor may remove a source`, {
      reason: "source_remove_human_only",
    });
  }
  const { doc, note } = await loadForSources(fs, args.file, undefined);
  let next: NoteState;
  if (args.section_id !== undefined) {
    const section = getSection(doc, args.section_id);
    const state = getSectionState(note, args.section_id);
    if (!section || !state) {
      throw new SectionNotFoundError(
        args.file,
        args.section_id,
        listSections(doc).map((s) => s.id),
      );
    }
    if (!(state.sources ?? []).includes(args.source_id)) sourceNotFound(args.file, args.source_id);
    if (footnotesOf(section.body).references.includes(args.source_id)) {
      throw new WriteRuleError(
        `${args.file}#${args.section_id} still cites [^${args.source_id}]; delete the footnote in the text first`,
        { reason: "source_cited", params: { file: args.file, section: args.section_id, source: args.source_id } },
      );
    }
    const rest = (state.sources ?? []).filter((id) => id !== args.source_id);
    const { sources: _dropped, ...without } = state;
    void _dropped;
    next = upsertSectionState(note, rest.length > 0 ? { ...without, sources: rest } : without);
  } else {
    if (!(note.sources ?? []).some((s) => s.id === args.source_id)) sourceNotFound(args.file, args.source_id);
    const naming = listSections(doc)
      .filter(
        (s) =>
          s.id &&
          ((getSectionState(note, s.id)?.sources ?? []).includes(args.source_id) ||
            footnotesOf(s.body).references.includes(args.source_id)),
      )
      .map((s) => s.id);
    if (naming.length > 0) {
      throw new WriteRuleError(
        `${args.file}: source "${args.source_id}" is still named by ${naming.join(", ")}; remove it there first`,
        { reason: "source_in_use", params: { file: args.file, source: args.source_id, sections: naming.join(", ") } },
      );
    }
    const rest = (note.sources ?? []).filter((s) => s.id !== args.source_id);
    const { sources: _all, ...withoutSources } = note;
    void _all;
    next = rest.length > 0 ? { ...withoutSources, sources: rest } : withoutSources;
  }

  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    await loadVocabulary(fs),
    args.file,
    doc,
    next,
    `taflux: remove_source ${args.file}${args.section_id ? `#${args.section_id}` : ""} ${args.source_id}`,
    [],
    await loadBundleMap(fs),
    { actor, previous: note },
  );
  return {
    file: args.file,
    source_id: args.source_id,
    ...(args.section_id !== undefined ? { section_id: args.section_id } : {}),
    commit,
  };
}
