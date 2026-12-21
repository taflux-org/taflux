import {
  type Actor,
  assertActorMayWriteBody,
  assertNoHeadingInBody,
  confirmSection,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  getSection,
  getSectionState,
  type IndexPort,
  listSections,
  type NoteState,
  normalizeIds,
  noteStateOf,
  nowIso,
  replaceSectionBody,
  SectionChangedError,
  SectionNotFoundError,
  type SectionState,
  sameSectionText,
  upsertSectionState,
  withoutLinkAddresses,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { NoteStore } from "../relations-sync.js";
import { actingRights } from "./acting-rights.js";
import { assertNoOpenContradiction, mayReadForRefusal, openContradictions } from "./contradictions.js";
import { assertNotSaveAndConfirm } from "./four-eyes.js";
import { derivedOf, parseForWrite, type SectionDerived } from "./notes.js";
import { confirmingPerson } from "./section-state.js";
import { addNewSources, citeInBody, footnotesReport, type SourceInput, withCitedLine } from "./sources.js";
import { withUniqueIds } from "./unique-ids.js";
import { finalizeWrite, loadVocabulary, normalizeLinks, type RewrittenLink } from "./write-path.js";

export interface WriteResult {
  /** The section state after the write. */
  state?: SectionState;
  /** Trust and the other §3.2 values after the write. */
  derived?: SectionDerived;
  file: string;
  section_id: string;
  commit: string;
  body: string;
  assigned_ids: string[];
  /** Links taflux wrote in the unambiguous form (`normalizeLinks`). */
  rewritten_links: RewrittenLink[];
  /** Footnote definitions taflux wrote, replaced or took out (ADR 0100). */
  footnotes?: { inserted: string[]; replaced: string[]; removed: string[] };
  /** Ids of `sources` entries this write added. */
  added_sources?: string[];
}

/**
 * `write_section` (§6.4): replaces a section body in one commit — text and
 * header together (§4). `verified` stays untouched: its old hash no longer
 * matches the new text, so the section shows "confirmed, but not this
 * version" and leaves the cloud index by itself. That is intended
 * («Erneutes Bestätigen muss Arbeit bleiben»).
 *
 *  - An agent rewrite records `previous: <commit>` — the commit that holds the
 *    text it replaced, for the comparison view — unless one is already
 *    recorded (the first replaced text is the last one a human saw).
 *  - A human save clears `previous`: the person has seen the current text.
 *  - The editor's "Save + Mark reviewed" (`confirm`) confirms the new text in
 *    the same commit, through the same library act as `confirm_section`.
 *  - `baseBody`, when given, is the text the writer started from. If the
 *    stored body no longer matches it, nothing is written
 *    (`SectionChangedError`, ADR 0019): someone else saved in between, and
 *    this save would replace their text without anyone noticing. Checked
 *    while the write lock is held (the tool runs under it), so no third save
 *    can slip in between the check and the commit. Optional, so agents and
 *    scripts written before it keep working; the editor always sends it.
 */
export async function writeSection(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  file: string,
  sectionId: string,
  body: string,
  actor: Actor = "agent",
  /** Set by the editor's "Save + Mark reviewed": confirms in the same act. */
  confirm = false,
  /** The body the writer started from; see the function comment. */
  baseBody?: string,
  /** Where a link's section lives, by its id (`normalizeLinks`). */
  index?: IndexPort,
  /** New `sources` entries the text cites (ADR 0100, point 5). */
  newSources?: readonly SourceInput[],
): Promise<WriteResult> {
  const md = await fs.readFile(file);
  if (md === null) {
    throw new SectionNotFoundError(file, sectionId, []);
  }

  const parsed = parseForWrite(md, file);
  const previous = noteStateOf(parsed);
  const { doc: normalized, assigned } = await withUniqueIds(fs, (ids) => normalizeIds(parsed, file, ids));

  if (!getSection(normalized, sectionId)) {
    throw new SectionNotFoundError(
      file,
      sectionId,
      listSections(normalized).map((s) => s.id),
    );
  }

  const previousBody = getSection(normalized, sectionId)?.body ?? "";
  // Before any other rule: a refused stale save must not depend on whether
  // the new text would otherwise have passed.
  // Without the addresses of links (docs/graveyard/entwurf/okf-links.md#tfx-0c5e7a3,
  // E-L4): taflux may have rewritten a link of the stored text
  // (`normalizeLinks`), and a writer that sends its own text as base_body
  // would otherwise be told someone else had changed it.
  if (baseBody !== undefined && !sameSectionText(withoutLinkAddresses(baseBody), withoutLinkAddresses(previousBody))) {
    throw new SectionChangedError(file, sectionId);
  }

  // A heading would become a second section on the next parse; callers use
  // promote_heading instead.
  assertNoHeadingInBody(file, sectionId, body);

  // The footnotes before the text goes into the tree: parsed alone, a
  // reference without its definition would become plain text (ADR 0100).
  const withSources = addNewSources(file, previous, newSources);
  const cited = citeInBody(sectionId, body, withSources.note.sources ?? [], withSources.added, withSources.renames);

  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const linked = await normalizeLinks(
    fs,
    index,
    bundles,
    file,
    replaceSectionBody(normalized, sectionId, cited.body),
    [sectionId],
    (await actingRights(fs, actor)).mayRead,
  );
  const edited = linked.doc;
  const newBody = getSection(edited, sectionId)?.body ?? body;

  // Four-eyes (ADR 0019): the save makes this person the author, so the
  // same step cannot confirm. Refused before anything is written.
  if (confirm && actor === "human") assertNotSaveAndConfirm(bundles, file);
  const state = getSectionState(previous, sectionId);
  assertActorMayWriteBody(file, sectionId, state, actor);

  let note: NoteState = withCitedLine(withSources.note, sectionId, cited.references);
  if (state) {
    const next: SectionState = { ...(getSectionState(note, sectionId) ?? state) };
    if (actor === "human") {
      delete next.previous;
    } else if (previousBody.trim() !== newBody.trim() && next.previous === undefined && git.head) {
      const head = await git.head();
      if (head) next.previous = head;
    }
    note = upsertSectionState(note, next);
  }

  let confirming = false;
  if (confirm && actor === "human" && state) {
    const operator = await confirmingPerson();
    // The same rule as confirm_section: no confirmation while a
    // contradiction to a current section is open.
    const store = new NoteStore(fs);
    store.seed(file, edited, note);
    assertNoOpenContradiction(
      file,
      sectionId,
      await openContradictions(
        fs,
        store,
        bundles,
        undefined,
        vocab,
        file,
        sectionId,
        await mayReadForRefusal(fs, actor),
      ),
    );
    note = confirmSection(note, sectionId, actor, {
      by: operator,
      at: nowIso(),
      body: newBody,
      // The editor shows the level next to the save button; saving with
      // "mark reviewed" settles it as shown, as it did before.
      seenClassification: state.classification,
      selfFile: file,
    });
    confirming = true;
  }

  const { commit, doc: written } = await finalizeWrite(
    fs,
    git,
    author,
    vocab,
    file,
    edited,
    note,
    `taflux: write_section ${file}#${sectionId}`,
    [],
    bundles,
    {
      actor,
      previous,
      savedSection: sectionId,
      ...(confirming ? { confirming: true } : {}),
    },
  );

  const writtenNote = noteStateOf(written);
  const writtenState = getSectionState(writtenNote, sectionId);
  const writtenBody = getSection(written, sectionId)?.body ?? newBody;
  return {
    file,
    section_id: sectionId,
    commit,
    body: writtenBody,
    assigned_ids: assigned,
    rewritten_links: linked.rewritten,
    ...(footnotesReport(cited.changes) ? { footnotes: cited.changes } : {}),
    ...(withSources.added.length > 0 ? { added_sources: withSources.added } : {}),
    ...(writtenState
      ? {
          state: writtenState,
          derived: derivedOf(
            writtenState,
            writtenBody,
            writtenNote,
            written.frontmatter.type as string | undefined,
            vocab,
          ),
        }
      : {}),
  };
}
