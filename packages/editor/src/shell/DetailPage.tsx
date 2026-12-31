import { type JSX, type ReactNode, type RefObject, useCallback, useMemo } from "react";
import type { Adapter, UnaddressedSection } from "../lib/adapter.js";
import { corpusNoteOf, type Row, reviewRows } from "../lib/corpus.js";
import type { TargetCandidate } from "../lib/edges.js";
import { useI18n } from "../lib/i18n.js";
import { showSection } from "../lib/ui/scroll-to-section.js";
import type { EdgeSuggestions } from "../lib/use-edge-suggestions.js";
import { askNote, type OpenNote } from "../lib/use-open-note.js";
import { NoteBar } from "../panels/NoteBar.js";
import { NotePanel } from "../panels/NotePanel.js";
import { SectionLinkContext } from "../panels/Prose.js";
import { TocOverlay, TocSide } from "../panels/TocOverlay.js";
import { UnaddressedPanel } from "../panels/UnaddressedPanel.js";
import type { Jump } from "./nav.js";

/**
 * The pages that show one thing alone: a note, a file with text written
 * outside taflux, a section no readable note holds. A quarantine entry is
 * `QuarantineDetail` (panels/QuarantinePanel.tsx). No list beside them and
 * no search above them; the way back is the link, or the browser's Back.
 */

/** The parts of the note's head row that come from the shell. */
export interface NoteHeadParts {
  /** The link back; absent when there is none (a direct link). */
  back?: { label: string; title: string; onBack: () => void };
  /** The brand, as the way home when there is no way back. */
  home: ReactNode;
  /** The run's bar or the match bar. */
  run?: ReactNode;
  /** The app's buttons: settings, language, account. */
  actions: ReactNode;
}

export function NoteDetail(props: {
  adapter: Adapter;
  open: OpenNote;
  /** The section in view. */
  sectionId: string;
  /** The section is in work, not only scrolled to. */
  editing: boolean;
  /** The review view: the note shows its review blocks. */
  reviewing: boolean;
  /** Wide enough for the outline as a column beside the note. */
  wide: boolean;
  tocOpen: boolean;
  setTocOpen: (open: boolean) => void;
  unsavedSectionId: () => string | null;
  hits: string[] | null;
  suggestions: EdgeSuggestions;
  noteHead: RefObject<HTMLDivElement | null>;
  head: NoteHeadParts;
  jump: Jump;
  guard: (go: () => void) => void;
  setEditing: (editing: boolean) => void;
  reloadAll: () => void;
  afterMutation: (file?: string) => void;
  onToast: (message: string, isError?: boolean) => void;
  onConfirmed: (sectionId: string) => void;
  onFileInbox: () => void;
  onShowFolder: (path: string) => void;
  onOpenRoles: () => void;
  onMoved: (to: string, ids?: Record<string, string>) => void;
}): JSX.Element {
  const { adapter, open, sectionId, editing, wide, hits, jump, head } = props;
  const { t } = useI18n();
  const note = open.note;
  const contradicted = open.contradicted;
  const activeId = editing ? sectionId : null;

  /**
   * The waiting sections of the note with their row of the review list, in
   * every view: the reading view labels them by category and counts them
   * at the top. Whether a contradiction touches a section comes from the
   * server with the note (`note_context`).
   */
  const noteRows = useMemo(() => {
    const items = open.file === note.file ? open.review : [];
    const out: Record<string, Row> = {};
    for (const r of reviewRows(items, { notes: [corpusNoteOf(note)] }, contradicted)) {
      out[r.id] = r;
    }
    return out;
  }, [note, open, contradicted]);

  // The sections a new edge can point at, found as the person types (the
  // edge form), asked from the server.
  const searchTargets = useCallback(
    async (
      query: string,
      self: { file: string; id: string },
      only?: { current?: boolean },
    ): Promise<TargetCandidate[]> => {
      const words = query.split(/\s+/).filter(Boolean);
      if (words.length === 0) return [];
      const res = await adapter.callTool("find_sections", {
        target_words: words,
        except: { file: self.file, section_id: self.id },
        ...(only?.current ? { filters: { validity: ["current"] } } : {}),
        limit: 8,
      });
      if (res.isError) return [];
      const rows = (res.structuredContent?.rows ?? []) as Row[];
      return rows.map((r) => ({
        file: r.file,
        id: r.id,
        title: r.title,
        noteTitle: r.noteTitle,
        folder: r.folder,
      }));
    },
    [adapter],
  );

  // A link to a section in a text being read: show that section, wherever
  // it lives. In another note the server says which (a link carries no
  // file when it points into another bundle).
  const followLink = (target: string): void => {
    if (note.sections.some((x) => x.id === target)) {
      jump(note.file, target, "follow-edge");
      return;
    }
    void askNote(adapter, { section_id: target }).then((found) => {
      if (found === "unavailable") props.onToast(t("nav.noteNotReady"), true);
      else if (found) jump(found.file, target, "follow-edge");
      else props.onToast(t("nav.unknownSection"), true);
    });
  };

  // The outline of the note, for the button and the side column. An outline
  // of one entry shows nothing the page does not already: neither button
  // nor column then.
  const tocSections = note.sections.map((x) => ({ id: x.id, title: x.title, depth: x.depth }));
  const tocReview = new Set(note.sections.filter((x) => noteRows[x.id] !== undefined).map((x) => x.id));
  const hasToc = tocSections.length > 1;
  const tocSide = wide && hasToc;
  // The outline button: at the right end of the head's row, where the run's
  // buttons are.
  const tocButton = hasToc ? (
    <TocOverlay
      sections={tocSections}
      open={props.tocOpen}
      onOpenChange={props.setTocOpen}
      onPick={showSection}
      activeId={activeId}
      unsavedId={props.tocOpen ? props.unsavedSectionId() : null}
      reviewIds={tocReview}
      contraIds={contradicted}
      hitIds={new Set(hits ?? [])}
    />
  ) : undefined;

  return (
    <SectionLinkContext.Provider value={followLink}>
      <NotePanel
        key={note.file}
        adapter={adapter}
        note={note}
        noteTitle={note.title}
        activeSectionId={activeId}
        tocSide={
          tocSide ? (
            <TocSide
              sections={tocSections}
              onPick={showSection}
              activeId={activeId}
              unsavedId={null}
              reviewIds={tocReview}
              contraIds={contradicted}
              hitIds={new Set(hits ?? [])}
            />
          ) : undefined
        }
        // In a run too, since its entries open for reading.
        onStopEditing={() => props.guard(() => props.setEditing(false))}
        onFinishEditing={() => props.setEditing(false)}
        waitingIds={tocReview}
        suggestions={props.suggestions}
        onSuggestionDecided={props.reloadAll}
        waitingRows={noteRows}
        contradictedIds={contradicted}
        mentions={open.mentions}
        runSectionId={props.reviewing ? sectionId : null}
        edgeBriefs={open.edges}
        successors={open.successors}
        searchTargets={searchTargets}
        // Two rows at the top of the note's scrolling area, which stay: the
        // ways on, then what one reads (NoteBar). So the outline is in reach
        // wherever one is.
        stickyHead={(fileLine) => (
          <div className="notehead" ref={props.noteHead}>
            <NoteBar
              {...(head.back
                ? { backLabel: head.back.label, backTitle: head.back.title, onBack: head.back.onBack }
                : { home: head.home })}
              backNavLabel={t("back.nav")}
              run={head.run}
              file={fileLine}
              actions={head.actions}
              {...(tocButton && !tocSide ? { toc: tocButton } : {})}
              side={tocSide}
            />
          </div>
        )}
        onSectionFocus={(id, stay) => jump(note.file, id, "focus-section", undefined, undefined, stay)}
        onJump={(file, id) => jump(file, id, "follow-edge")}
        onMutated={() => props.afterMutation(note.file)}
        onToast={props.onToast}
        reviewing={props.reviewing}
        outsideBundles={open.outsideBundles}
        uncommitted={open.uncommitted}
        {...(props.reviewing ? { reviewRows: noteRows } : {})}
        onConfirmed={props.onConfirmed}
        onFileInbox={props.onFileInbox}
        onShowFolder={props.onShowFolder}
        onOpenRoles={props.onOpenRoles}
        onMoved={props.onMoved}
      />
    </SectionLinkContext.Provider>
  );
}

/**
 * A file with text written outside taflux: shown, to be adopted. Keyed by its
 * file where it is used, so another file starts afresh.
 */
export function ForeignFileDetail(props: {
  adapter: Adapter;
  item: { file: string; title: string; outside_bundles?: true };
  /** Its text written outside taflux, read when it is opened. */
  sections: UnaddressedSection[];
  onToast: (message: string, isError?: boolean) => void;
  onAdopted: () => void;
}): JSX.Element {
  const { item } = props;
  return (
    <div className="detail">
      <div className="dhead">
        <div>
          <h1>{item.title}</h1>
          <div className="p">{item.file}</div>
        </div>
      </div>
      <div className="dwrap">
        <UnaddressedPanel
          adapter={props.adapter}
          file={item.file}
          sections={props.sections}
          outsideBundles={item.outside_bundles ?? false}
          onToast={props.onToast}
          onAdopted={props.onAdopted}
        />
      </div>
    </div>
  );
}

/** A note address whose section no readable note holds. */
export function UnknownSectionDetail(props: { onToSearch: () => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="detail">
      <div className="empty" data-testid="unknown-section">
        <p>{t("nav.unknownSection")}</p>
        <button type="button" className="linkish" onClick={props.onToSearch}>
          {t("nav.toSearch")}
        </button>
      </div>
    </div>
  );
}

/** The server cannot open notes right now; the page comes by itself once it can. */
export function NoteNotReadyDetail(): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="detail">
      <div className="empty" role="status" data-testid="note-not-ready">
        <p>{t("nav.noteNotReady")}</p>
      </div>
    </div>
  );
}

/**
 * An entry or a note that is not (yet) there: the note is still loading,
 * or the entry was dealt with elsewhere.
 */
export function PendingDetail(props: { loading: boolean }): JSX.Element {
  const { t } = useI18n();
  return <div className="detail">{props.loading && <p className="hintline">{t("app.loading")}</p>}</div>;
}

/**
 * The link back on a page without a note's head row: a quarantine entry,
 * an unaddressed file, a note still loading or not found. A receipt shows
 * its one section; the list is not beside the entry, so the way to the rest
 * of quarantine is here (`onAllQuarantine`).
 */
export function PageBack(props: {
  label: string;
  title: string;
  onBack: () => void;
  onAllQuarantine?: () => void;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <nav className="pageback" aria-label={t("back.nav")}>
      <button type="button" className="linkish backlink" onClick={props.onBack} title={props.title}>
        <span aria-hidden="true">← </span>
        {props.label}
      </button>
      {props.onAllQuarantine && (
        <span className="pageback-note">
          {t("list.receipt")}{" "}
          <button type="button" className="linkish" onClick={props.onAllQuarantine}>
            {t("list.receiptAll")}
          </button>
        </span>
      )}
    </nav>
  );
}
