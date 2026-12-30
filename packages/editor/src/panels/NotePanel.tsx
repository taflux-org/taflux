import { Fragment, type JSX, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  type Adapter,
  errorReason,
  errorText,
  type HiddenPrecedence,
  type NoteView,
  type RelationView,
  type ReviewItem,
  type SectionState,
  type SectionView,
} from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { type Rights, useBundleRights, useRightsLookup } from "../lib/bundle-rights.js";
import {
  blockedSummary,
  type ContradictionHint,
  contradictionEdge,
  contradictionHint,
} from "../lib/contradiction-hint.js";
import type { EdgeBrief } from "../lib/corpus.js";
import { axisValue, BASE_AXES, type BaseAxis, baseValuesOf, type MentionBrief, type Row } from "../lib/corpus.js";
import { contradictionTypes, loadRelationTerms, type RelationTerm, type TargetSearch } from "../lib/edges.js";
import { type CaretAnchor, type CaretRequest, captureAnchor } from "../lib/editor/caretAnchor.js";
import type { SectionPlacement } from "../lib/editor/Toolbar.js";
import { noteSources } from "../lib/footnotes.js";
import { type I18n, useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { EnsureLeaveGuard, useLeaveGuard } from "../lib/leave-guard.js";
import { AXIS_FIELD, type AxisKey } from "../lib/query.js";
import { CATEGORIES, type Category } from "../lib/review.js";
import { afterConfirm, initialOpen, isBlock, nextOpenAfter, type WindowInput } from "../lib/review-window.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { flashSection } from "../lib/ui/flash.js";
import { NotePath } from "../lib/ui/NotePath.js";
import { jumpIntoView } from "../lib/ui/use-quick-return.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import type { EdgeSuggestionItem, EdgeSuggestions } from "../lib/use-edge-suggestions.js";
import type { Successor } from "../lib/use-open-note.js";
import { AccessButton } from "./AccessButton.js";
import { AxesPanel } from "./AxesPanel.js";
import { CloudHint } from "./CloudNotice.js";
import { useConfirmSection, useSectionRelations } from "./ConfirmSection.js";
import { CreateSection, type SectionAnchor } from "./CreateSection.js";
import { ResolveContradiction } from "./EdgeForms.js";
import { EdgeSuggestionBox } from "./EdgeSuggestions.js";
import { EdgesToDecide } from "./EdgesToDecide.js";
import { FileDefaults } from "./FileDefaults.js";
import { HeadingEditor } from "./HeadingEditor.js";
import { type MarkdownActions, MarkdownField, undoKey } from "./MarkdownField.js";
import { MergeView } from "./MergeView.js";
import { MoreMenu } from "./MoreMenu.js";
import { MoveNote } from "./MoveNote.js";
import { Prose } from "./Prose.js";
import { QuarantineDetail } from "./QuarantinePanel.js";
import { RelationGroup, RelationsPanel } from "./RelationsPanel.js";
import { NoteSources, SectionSources } from "./Sources.js";
import { UnaddressedPanel } from "./UnaddressedPanel.js";

/**
 * A note: every section rendered as reading text, exactly one of them in work
 * (with axes, relations and actions), so the page reads like a document rather
 * than a form («Konzept 18»).
 *
 * - **Confirming shows what it confirms.** The section in work loads its
 *   pending edge changes when opened and shows them above the button, which
 *   stays disabled until they are loaded. The click itself sends
 *   `confirm_section` with the level shown next to it (`seen_classification`,
 *   entwurf E8): confirming the text also settles the level the person saw.
 * - **No bulk confirm.** «Confirm and continue» only opens the next section.
 * - **Saving and confirming are separate** (see `MarkdownField`). While the
 *   text is unsaved, plain «Confirm» is not offered, because confirming vouches
 *   for the stored text.
 * - **Adding a section** goes through one dialog (`CreateSection`), reached
 *   from visible buttons in the action bar, the toolbar's «Section» menu and
 *   the hint shown when a heading is typed. Splitting a body by a typed
 *   heading is not the way in; a pasted heading still meets the promote step on save.
 * - **Deleting asks first** and shows the server's refusal in full.
 * - **Confirming is the signed-in person's** (ADR 0014): without the role
 *   confirmer the buttons are off and say why.
 */
export interface NotePanelProps {
  adapter: Adapter;
  note: NoteView;
  /** The section in work. `null`: the note is only read. */
  activeSectionId: string | null;
  /**
   * Hands the section in work back, so the note is only read. Absent where a
   * section is always in work (review).
   */
  onStopEditing?: () => void;
  /**
   * Back to reading without asking: for when the text was just saved or
   * discarded, so there is nothing to ask about. Not guarded:
   * the leave guard learns of the save only after a render, and would ask
   * about text that is already stored.
   */
  onFinishEditing?: () => void;
  /** Takes a section into work. `stay`: without scrolling, at a click in its text. */
  onSectionFocus: (id: string, stay?: boolean) => void;
  onMutated: () => void;
  onToast: (message: string, isError?: boolean) => void;
  /** Title from the corpus (frontmatter title, else the listing). */
  noteTitle?: string;
  /** Shows a bundle or folder in the explorer. */
  onShowFolder?: ((path: string) => void) | undefined;
  /** To «Bundles and roles» in the settings. */
  onOpenRoles?: (() => void) | undefined;
  /** In the review view: the queue rows of this note, by section id. */
  reviewRows?: Record<string, Row>;
  /**
   * Sections waiting for review (any reason). Read, they show as review
   * blocks (before, «Review» beside the pen took them into
   * work, where «Confirm» stood).
   */
  waitingIds?: ReadonlySet<string>;
  /**
   * The edge suggestions the person may decide (ADR 0085): the section
   * that would own the edge carries the hint in its line; the hint opens
   * the box with the decision.
   */
  suggestions?: EdgeSuggestions;
  /** After a decision there: the list and the start page ask again. */
  onSuggestionDecided?: () => void;
  /**
   * The queue rows of the waiting sections, by id, in every view: their
   * category gives the label in the line and the counts at the top.
   */
  waitingRows?: Readonly<Record<string, Row>>;
  /** Sections touched by an open contradiction (red «!», «Resolve…»). */
  contradictedIds?: ReadonlySet<string>;
  /** Curated edges per section, for the one line in the reading view. */
  edgeBriefs?: ReadonlyMap<string, EdgeBrief[]>;
  /** Per superseded section, the one that takes its place. */
  successors?: ReadonlyMap<string, Successor>;
  /** Who links to each section, for «Details ▸». */
  mentions?: ReadonlyMap<string, MentionBrief[]>;
  /** In the review view the primary button reads «Confirm and continue». */
  reviewing?: boolean;
  /**
   * A review run is on and this is its current entry:
   * only it stands open as a review block, so «Review 2 of 7» means one
   * thing; the window of open blocks is off. It gets the focus and is
   * brought wholly into view.
   */
  runSectionId?: string | null;
  /** Called after a confirmation succeeded — the host opens the next row. */
  onConfirmed?: (sectionId: string) => void;
  onJump?: (file: string, sectionId: string) => void;
  /**
   * The host's sticky head, placed at the top of the note's scrolling area
   * (variant E: app bar, link back, run and contents in
   * one group). The host gets the panel's file line (title, its buttons,
   * path, readers) and puts it inside the group, so it stays in view
   * with the rest, and the outline is in reach. The panel only lays it out;
   * it knows nothing of what else is in the group (§6). Without it (the
   * harness, MCP Apps) the head is title large, path below, sticky itself.
   */
  stickyHead?: (fileLine: ReactNode) => ReactNode;
  /** `ids`: old section id → new one, when the note was superseded. */
  onMoved?: (to: string, ids?: Record<string, string>) => void;
  /**
   * «File…» for a note that waits in an inbox: the host opens
   * its filing window at this note. Without it (tests, the harness, MCP
   * Apps) the panel does not ask whether the note waits in an inbox.
   */
  onFileInbox?: () => void;
  /** The file lies outside every bundle (from the human listing). */
  outsideBundles?: boolean;
  /**
   * The file differs from the last commit: changed outside taflux and not
   * committed. The server refuses every write to it until then.
   */
  uncommitted?: boolean;
  /** Test seam for the section dialog's text (Milkdown needs a real DOM). */
  readNewSectionBody?: () => string;
  /**
   * Finds the sections a new edge may point at, as the person types (the
   * server, Schritt 10, Stufe 4).
   */
  searchTargets?: TargetSearch;
  /**
   * The outline button with its box, placed beside the path, «Move…» and
   * «Defaults…», and the same outline as a column for
   * wide screens. The host builds both; the panel only places them.
   */
  toc?: ReactNode;
  tocSide?: ReactNode;
}

/**
 * Every way out of the section in work goes through the leave guard
 * (`lib/leave-guard.tsx`): another section, adding one, a jump along an edge,
 * moving the note. The app wraps its own ways out (list, search, views) with
 * the same guard; rendered on its own, the panel brings one.
 */
export function NotePanel(props: NotePanelProps): JSX.Element {
  return (
    <EnsureLeaveGuard>
      <NotePanelBody {...props} />
    </EnsureLeaveGuard>
  );
}

function NotePanelBody(props: NotePanelProps): JSX.Element {
  const { note } = props;
  const { t } = useI18n();
  const { guard } = useLeaveGuard();
  /**
   * What the person may do in this note's bundle (ADR 0014): without the role
   * maintainer, nothing that changes is
   * offered — no section in work, no «New section», «Move…», «File…» —
   * and the page is a reading page. Without the role confirmer «Confirm»
   * is greyed out (ConfirmSection.tsx). The server checks every call.
   */
  const rights = useBundleRights(props.adapter, note.file);
  const show = useAreaDisplay(props.adapter);
  const inboxEntry = useInboxEntry(props.onFileInbox ? props.adapter : null, note.file);
  const frontmatterTitle = note.frontmatter.title;
  const title = props.noteTitle ?? (typeof frontmatterTitle === "string" ? frontmatterTitle : note.file);
  /**
   * The floating «Edit» button over a resting section: where it sits (in the
   * section card) and the click that put it there. At most one.
   */
  const [floating, setFloating] = useState<FloatingEdit | null>(null);
  // The section in work as of this render, read by the effect below when its
  // update is applied. React runs a pending effect of an earlier render
  // before it renders the next change: with the pen pressed right after the
  // note opened, the opening's effect would compare the pen's request with
  // «nothing in work» and drop it, and the cursor would not reach the text.
  // Set before `caretFor`, so that state's updates see this render's value.
  const activeNow = useRef(props.activeSectionId);
  activeNow.current = props.activeSectionId;
  /**
   * Where the cursor goes in the editor of the section just taken into work:
   * at the click for «Edit», at the start for heading and pen. Sections
   * opened another way (list, search, queue) get no focus: there one often
   * reads first.
   */
  const [caretFor, setCaretFor] = useState<{
    sectionId: string;
    caret: Exclude<CaretRequest, null | undefined>;
  } | null>(null);

  // Another section in work, or the note reloaded: the button's place is gone.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another section in work or a reload of the note (`note`) is the trigger: the floating button's place is gone.
  useEffect(() => {
    setFloating(null);
  }, [props.activeSectionId, note]);

  // A cursor request belongs to the taking that made it. Once another section
  // is in work it is spent: coming back by the list must not focus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another section in work is the trigger: it spends the cursor request.
  useEffect(() => {
    setCaretFor((c) => (c && c.sectionId !== activeNow.current ? null : c));
  }, [props.activeSectionId]);

  // The button goes on Escape, on a press anywhere but on it, and when text
  // gets selected. A click in a resting text right after the press puts it
  // up again where that click was.
  useEffect(() => {
    if (!floating) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setFloating(null);
    };
    const onPress = (e: PointerEvent): void => {
      const target = e.target as Element | null;
      if (target?.closest?.(".float-edit")) return;
      setFloating(null);
    };
    const onSelect = (): void => {
      const selection = document.getSelection();
      if (selection && !selection.isCollapsed) setFloating(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("selectionchange", onSelect);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("selectionchange", onSelect);
    };
  }, [floating]);

  // ---- reading: details, review blocks and their window (§6) ---
  const base = useMemo(() => baseValuesOf(note.sections), [note.sections]);
  /**
   * Confirmed here and not yet gone from the reloaded queue. Until the
   * reload lands the section still counts as waiting there; it must not
   * open again in the meantime, nor be counted at the top.
   */
  const [confirmedHere, setConfirmedHere] = useState<ReadonlySet<string>>(() => new Set());
  const waitingIds = props.waitingIds;
  useEffect(() => {
    // Gone from the queue: forget it, so it can wait again later (an edit).
    setConfirmedHere((c) => {
      const keep = [...c].filter((id) => waitingIds?.has(id));
      return keep.length === c.size ? c : new Set(keep);
    });
  }, [waitingIds]);
  const windowInput: WindowInput = useMemo(() => {
    const readable = note.sections.filter((s) => !s.state.quarantine);
    const ids = new Set(readable.map((s) => s.id));
    return {
      order: readable.map((s) => s.id),
      waiting: new Set([...(waitingIds ?? [])].filter((id) => ids.has(id) && !confirmedHere.has(id))),
      contradicted: new Set([...(props.contradictedIds ?? [])].filter((id) => ids.has(id))),
    };
  }, [note.sections, waitingIds, props.contradictedIds, confirmedHere]);
  /**
   * Per contradicted section whose other end is readable: what this person
   * can do about it, with the rights of BOTH bundles
   * (lib/contradiction-hint.ts). Empty until the list of bundles is here.
   */
  const rightsAt = useRightsLookup(props.adapter);
  const contraHints = useMemo(() => {
    const out = new Map<string, ContradictionHint>();
    if (!rightsAt) return out;
    for (const id of windowInput.contradicted) {
      const edge = contradictionEdge(props.edgeBriefs?.get(id) ?? []);
      if (!edge) continue;
      out.set(id, contradictionHint(edge, rightsAt(note.file), rightsAt(edge.file), t));
    }
    return out;
  }, [rightsAt, windowInput.contradicted, props.edgeBriefs, note.file, t]);
  /**
   * Opens by itself what the person can settle (ADR 0125): with the role
   * confirmer every waiting section, as maintainer only one with an agent's
   * proposal. The others she opens herself with «Details». An open
   * contradiction stands open for everyone.
   */
  const ownInput: WindowInput = useMemo(() => {
    if (rights.mayConfirm) return windowInput;
    const proposed = new Set(note.sections.filter((s) => (s.state.proposed_changes ?? []).length > 0).map((s) => s.id));
    return {
      ...windowInput,
      waiting: new Set([...windowInput.waiting].filter((id) => rights.mayChange && proposed.has(id))),
    };
  }, [windowInput, note.sections, rights.mayConfirm, rights.mayChange]);
  const runId = props.runSectionId ?? null;
  const run = runId !== null;
  /** With the role confirmer at once, before the queue is here. */
  const runOpens = runId !== null && (rights.mayConfirm || isBlock(ownInput, runId));
  const hasBlocks = windowInput.waiting.size > 0 || windowInput.contradicted.size > 0;
  /**
   * The open review blocks. `null` until there is something waiting: the
   * queue may arrive after the note, and the window opens once, when it
   * does (rule 1 «beim Öffnen»), not again on every reload.
   */
  const [openBlocks, setOpenBlocks] = useState<ReadonlySet<string> | null>(() =>
    runId !== null ? new Set(runOpens ? [runId] : []) : hasBlocks ? initialOpen(ownInput) : null,
  );
  /** Review blocks the person closed: they stay closed (rule 4). */
  const [closedBlocks, setClosedBlocks] = useState<ReadonlySet<string>>(() => new Set());
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a run ends or the note gets review blocks; `openBlocks` and `windowInput` are read as they are then, so blocks the person changed are not opened again.
  useEffect(() => {
    if (run) return;
    if (openBlocks === null && hasBlocks) {
      setOpenBlocks(initialOpen(ownInput));
    }
  }, [run, hasBlocks]);
  // The rights arrive after the note, and count as all until then
  // (lib/bundle-rights.ts): what opened by itself is chosen anew.
  const rightsKey = `${rights.mayChange} ${rights.mayConfirm}`;
  const [openedFor, setOpenedFor] = useState(rightsKey);
  if (openedFor !== rightsKey) {
    setOpenedFor(rightsKey);
    if (!run && hasBlocks) setOpenBlocks(initialOpen(ownInput));
  }
  // In a run only the current entry stands open; each step starts afresh.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each step of a run (`props.runSectionId`, `run`) is the trigger: only the current entry stands open.
  useEffect(() => {
    if (runId === null) return;
    setOpenBlocks(new Set(runOpens ? [runId] : []));
    setClosedBlocks(new Set());
  }, [props.runSectionId, run, runOpens]);
  /** Details of sections that do not wait, opened by the person. */
  const [openDetails, setOpenDetails] = useState<ReadonlySet<string>>(() => new Set());
  const [justConfirmed, setJustConfirmed] = useState<string | null>(null);
  useEffect(() => {
    if (!justConfirmed) return;
    const timer = window.setTimeout(() => setJustConfirmed(null), 4000);
    return () => window.clearTimeout(timer);
  }, [justConfirmed]);
  /** Where the focus goes once the confirmed block has closed (rule 6). */
  const [focusNext, setFocusNext] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (!focusNext) return;
    // After the closing has been laid out: first close, then measure and
    // scroll, else the closing block above pushes the next one out of view.
    const timer = window.setTimeout(() => revealBlock(focusNext.id), 0);
    return () => window.clearTimeout(timer);
  }, [focusNext]);
  // A run's entry: focused and wholly in view, at each step. The app does
  // not scroll there itself for a run (App.tsx `jump`).
  //
  // Not when the entry was taken with the pen, its heading or «Edit»: that
  // taking carries a cursor request, and the person wants to write. With
  // both, the editor's cursor and this reveal would race: whichever
  // focused last would win (the text or the heading), and the page would
  // scroll besides. The heading is for a step without a cursor (‹ ›,
  // «Confirm and continue»): there a second Enter must not confirm the
  // next entry.
  const caretForRun = caretFor?.sectionId === runId;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new entry reveals; `caretForRun` is read as it was then.
  useEffect(() => {
    if (!runId || caretForRun) return;
    const timer = window.setTimeout(() => revealBlock(runId, { always: true }), 0);
    return () => window.clearTimeout(timer);
    // Only a new entry reveals; `caretForRun` is read as it was then.
  }, [runId]);

  /**
   * Reading is where a note rests: when a section leaves work —
   * saved, discarded, closed, or another section taken — its details and
   * its review block close again, so the page looks as before «Edit». Not
   * the current entry of a review run: its open block is the run's step.
   */
  const wasActive = useRef<string | null>(props.activeSectionId);
  useEffect(() => {
    const left = wasActive.current;
    wasActive.current = props.activeSectionId;
    if (!left || left === props.activeSectionId || left === runId) return;
    setOpenDetails((d) => {
      if (!d.has(left)) return d;
      const next = new Set(d);
      next.delete(left);
      return next;
    });
    setOpenBlocks((o) => {
      if (!o?.has(left)) return o;
      const next = new Set(o);
      next.delete(left);
      return next;
    });
    setClosedBlocks((c) => (c.has(left) ? c : new Set([...c, left])));
  }, [props.activeSectionId, runId]);

  const expandedOf = (id: string): boolean =>
    isBlock(windowInput, id) ? (openBlocks?.has(id) ?? false) : openDetails.has(id);
  const toggle = (id: string): void => {
    if (isBlock(windowInput, id)) {
      const isOpen = openBlocks?.has(id) ?? false;
      setOpenBlocks((o) => {
        const next = new Set(o ?? []);
        if (isOpen) next.delete(id);
        else next.add(id);
        return next;
      });
      setClosedBlocks((c) => {
        const next = new Set(c);
        if (isOpen) next.add(id);
        else next.delete(id);
        return next;
      });
      return;
    }
    setOpenDetails((d) => {
      const next = new Set(d);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const confirmedInBlock = (id: string): void => {
    setConfirmedHere((c) => new Set([...c, id]));
    setJustConfirmed(id);
    if (!run) {
      const after = afterConfirm(ownInput, openBlocks ?? new Set(), closedBlocks, id);
      setOpenBlocks(after.open);
      const target = nextOpenAfter(windowInput.order, after.open, id);
      if (target) setFocusNext({ id: target });
    }
    props.onConfirmed?.(id);
  };
  /** Takes a section into work, landing at its context or at «Resolve…». */
  const [relationsFor, setRelationsFor] = useState<{
    sectionId: string;
    at: "open" | "resolve";
  } | null>(null);
  useEffect(() => {
    setRelationsFor((r) => (r && r.sectionId !== props.activeSectionId ? null : r));
  }, [props.activeSectionId]);

  /** The open section dialog: relative to which section, and how. */
  const [creating, setCreating] = useState<{
    anchorId: string | null;
    placement: SectionPlacement;
  } | null>(null);
  /**
   * A section just created, opened once the reloaded note contains it.
   * Opening it right away would show «section not found» until the reload
   * lands.
   */
  const [openWhenLoaded, setOpenWhenLoaded] = useState<string | null>(null);
  const onSectionFocus = props.onSectionFocus;
  useEffect(() => {
    if (!openWhenLoaded) return;
    if (!note.sections.some((s) => s.id === openWhenLoaded)) return;
    setOpenWhenLoaded(null);
    onSectionFocus(openWhenLoaded);
  }, [note.sections, openWhenLoaded, onSectionFocus]);

  // Offered as the successor of a superseded section: only what applies.
  const siblingIds = note.sections
    .filter((s) => s.state.validity === "current" && !s.state.quarantine)
    .map((s) => ({ id: s.id, title: s.title }));

  const anchorIndex = creating?.anchorId ? note.sections.findIndex((s) => s.id === creating.anchorId) : -1;
  const anchorSection = anchorIndex >= 0 ? note.sections[anchorIndex] : undefined;
  const anchor: SectionAnchor | undefined = anchorSection
    ? {
        id: anchorSection.id,
        title: anchorSection.title,
        depth: anchorSection.depth,
        ...(anchorSection.state.type ? { type: anchorSection.state.type } : {}),
        ...(anchorSection.state.classification ? { classification: anchorSection.state.classification } : {}),
      }
    : undefined;

  // A modal window (ActionModal.tsx). The window says where the section
  // will appear («after X», «below X»), so
  // nothing is lost by it standing over the page. Escape does not close it:
  // in its second step it holds the new text.
  const dialog = (
    <ActionModal
      open={creating !== null}
      onClose={() => setCreating(null)}
      label={t("new.head")}
      wide
      closeOnEscape={false}
    >
      {creating && (
        <CreateSection
          key={`${creating.anchorId ?? ""}:${creating.placement}`}
          adapter={props.adapter}
          file={note.file}
          {...(anchor ? { anchor } : {})}
          placement={creating.placement}
          onClose={() => setCreating(null)}
          onCreated={(id) => {
            setCreating(null);
            setOpenWhenLoaded(id);
            props.onMutated();
          }}
          onToast={props.onToast}
          {...(props.readNewSectionBody ? { readBody: props.readNewSectionBody } : {})}
        />
      )}
    </ActionModal>
  );

  /** «+ New section» at the end: after the last top-level section. */
  const lastTopLevel = lastTopLevelSection(note.sections);

  /**
   * The file's own title (frontmatter `title`), with the pen beside it
   * where it is changed. Without one it says so —
   * «untitled», quiet — rather than leaving a gap or falling back on the
   * file name: the user decided a missing title is shown, so one can see it
   * is missing and set it.
   */
  const ownTitle = typeof frontmatterTitle === "string" && frontmatterTitle.trim() ? frontmatterTitle : null;
  const defaultsButton = (
    <FileDefaults
      adapter={props.adapter}
      file={note.file}
      {...(note.defaults ? { defaults: note.defaults } : {})}
      {...(ownTitle ? { noteTitle: ownTitle } : {})}
      onSaved={props.onMutated}
      onToast={props.onToast}
    />
  );
  // One line: what the file is (its title, with the pen for title and
  // defaults, and moving it), then where it lies and who may read it.
  const fileLine = (
    <div className="note-file">
      {props.stickyHead &&
        (ownTitle ? (
          <h1 className="nf-title">{ownTitle}</h1>
        ) : (
          <h1 className="nf-title untitled">{t("note.untitled")}</h1>
        ))}
      {rights.mayChange && (
        <div className="nf-acts">
          {defaultsButton}
          <MoveNote
            adapter={props.adapter}
            file={note.file}
            sections={note.sections
              .filter((s) => !s.state.quarantine)
              .map((s) => ({
                id: s.id,
                title: s.title,
                body: s.body,
                ...(s.state.classification ? { classification: s.state.classification } : {}),
              }))}
            onToast={props.onToast}
            {...(note.fingerprint ? { noteFingerprint: note.fingerprint } : {})}
            onStale={() => props.onMutated()}
            // Moving remounts the panel under the new path.
            guard={guard}
            onMoved={(to, ids) => {
              props.onMoved?.(to, ids);
              props.onMutated();
            }}
          />
        </div>
      )}
      <div className="nf-path">
        <NotePath file={note.file} bundle={rights.bundle} place={show.place} onShow={props.onShowFolder} withFile />
      </div>
      {/* In the head, which stays while one scrolls and edits: so reading
          and editing show who can see the text. */}
      <AccessButton rights={rights} groups={show.groups} place={show.place} onOpenRoles={props.onOpenRoles} />
      {props.toc && <span className="tocwrap">{props.toc}</span>}
    </div>
  );

  const { onStopEditing, onFinishEditing } = props;
  const unaddressed = note.unaddressed ?? [];
  const contraOf = (id: string) => {
    const hint = contraHints.get(id);
    return hint ? { resolveLacks: hint.lacks, contraNote: hint } : {};
  };

  return (
    <div className="detail">
      {props.stickyHead ? (
        props.stickyHead(fileLine)
      ) : (
        <div className="dhead">
          <div className="dhead-in">
            <div className="dhead-main">
              <h1 className="note-title">{title}</h1>
              {fileLine}
            </div>
          </div>
        </div>
      )}

      <div className={props.tocSide ? "dwrap has-side" : "dwrap"}>
        {props.tocSide}
        <NoteSummary
          base={base}
          sections={note.sections}
          waiting={windowInput.waiting}
          contradicted={windowInput.contradicted}
          {...(props.waitingRows ? { rows: props.waitingRows } : {})}
          rights={rights}
        />
        {props.uncommitted && (
          <div className="banner q" role="note" data-testid="uncommitted">
            {t("note.uncommitted")}
          </div>
        )}
        {/* A note that waits in an inbox says so, not only by its path
            (…/inbox/…) to a person who came by search. Everyone who reads it sees the
            hint; «File…» is greyed out, with the reason, for whoever may
            not change it here (filing needs maintainer at both places; the
            window offers only destinations where she may change). */}
        {/* Shown once the rights are here (`rights.bundle` set): until
            then they read «allowed», and the button would flash enabled
            for whoever may not file. */}
        {inboxEntry && props.onFileInbox && rights.bundle !== undefined && (
          <div className="banner q" role="note" data-testid="inbox-note">
            {rights.generalInbox
              ? t("nb.inboxGeneral")
              : t("nb.inboxBundle", { bundle: show.place(rights.bundle || "/") })}
            {inboxEntry.proposed_location && (
              <> {t("nb.inboxProposed", { path: show.place(inboxEntry.proposed_location) })}</>
            )}{" "}
            <button
              type="button"
              className="btn btn-small"
              disabled={!rights.mayChange}
              title={
                rights.mayChange
                  ? undefined
                  : t("nb.inboxFileBlocked", {
                      groups: rights.maintainers.join(", ") || "—",
                    })
              }
              onClick={props.onFileInbox}
            >
              {t("nb.inboxFile")}
            </button>
          </div>
        )}
        {/* The requested section is gone: the file changed after the list was
            loaded. Say so instead of silently showing nothing in work. */}
        {props.activeSectionId !== null && !note.sections.some((s) => s.id === props.activeSectionId) && (
          <div className="banner q" role="note">
            {t("note.idMissing", { id: props.activeSectionId })}
          </div>
        )}
        {/* Text written outside taflux, shown so a person can adopt it. */}
        {unaddressed.length > 0 && (
          <details className="unaddressed-note" open={note.sections.length === 0}>
            <summary>{t("un.summary", { count: unaddressed.length })}</summary>
            <UnaddressedPanel
              adapter={props.adapter}
              file={note.file}
              sections={unaddressed}
              outsideBundles={props.outsideBundles ?? false}
              mayChange={rights.mayChange}
              onToast={props.onToast}
              onAdopted={() => props.onMutated()}
            />
          </details>
        )}
        <NoteSources
          adapter={props.adapter}
          file={note.file}
          sources={noteSources(note.frontmatter)}
          sections={note.sections.map((s) => ({ id: s.id, body: s.body, lineIds: s.state.sources ?? [] }))}
          mayChange={rights.mayChange}
          onChanged={props.onMutated}
          onToast={props.onToast}
        />
        {note.sections.map((s, index) => (
          <div
            key={s.id}
            // No indentation and no guide line per level: next to the
            // review block's own stripe the lines would read as one more
            // frame, and the indent would shift the text of deeper sections
            // for no gain — the heading sizes already say
            // the level, and the outline shows the tree (concept §Editor).
            className="sec-wrap"
          >
            {s.state.quarantine ? (
              // Blind-written text: shown and decided on as in the
              // quarantine list, wherever the note is opened from — never
              // rendered as Markdown, never edited in place (it showed as an
              // ordinary open section with
              // «Bestätigen», and nothing said it was in quarantine).
              <section className="nsec focus" id={`sec-card-${s.id}`}>
                <div className="shead">
                  <h2 {...headingLevel(s.depth)}>{s.title}</h2>
                </div>
                <QuarantineDetail
                  compact
                  adapter={props.adapter}
                  item={{
                    file: note.file,
                    section_id: s.id,
                    title: s.title,
                    body: s.body,
                    ...(s.seen_hash ? { seen_hash: s.seen_hash } : {}),
                    quarantined_by: s.state.quarantine.by,
                    quarantined_at: s.state.quarantine.at,
                    ...(s.state.classification ? { classification: s.state.classification } : {}),
                  }}
                  onToast={props.onToast}
                  onDone={() => props.onMutated()}
                />
              </section>
            ) : s.id === props.activeSectionId && rights.mayChange ? (
              <SectionWork
                adapter={props.adapter}
                file={note.file}
                note={note}
                section={s}
                siblingIds={siblingIds}
                {...(props.searchTargets ? { searchTargets: props.searchTargets } : {})}
                review={props.reviewRows?.[s.id]}
                reviewing={props.reviewing ?? false}
                trail={[title, ...ancestorsOf(note.sections, index)]}
                {...(onStopEditing ? { onStopEditing: () => onStopEditing() } : {})}
                {...(onFinishEditing ? { onFinished: () => onFinishEditing() } : {})}
                onMutated={props.onMutated}
                onToast={props.onToast}
                onConfirmed={() => props.onConfirmed?.(s.id)}
                onJump={(file, id) => guard(() => (props.onJump ? props.onJump(file, id) : props.onSectionFocus(id)))}
                caret={caretFor?.sectionId === s.id ? caretFor.caret : null}
                {...(relationsFor?.sectionId === s.id ? { relationsRequest: relationsFor.at } : {})}
                suggestionItems={props.suggestions?.items.filter((i) => i.from.section_id === s.id) ?? []}
                {...(props.onSuggestionDecided ? { onSuggestionDecided: props.onSuggestionDecided } : {})}
                // The new section is opened once it exists, which closes
                // this one: unsaved text is settled first.
                onAddSection={(placement) => guard(() => setCreating({ anchorId: s.id, placement }))}
              />
            ) : (
              <RestingSection
                adapter={props.adapter}
                file={note.file}
                section={s}
                rights={rights}
                waiting={windowInput.waiting.has(s.id)}
                suggestionItems={props.suggestions?.items.filter((i) => i.from.section_id === s.id) ?? []}
                onSuggestionDecided={() => props.onSuggestionDecided?.()}
                {...(props.waitingRows?.[s.id] ? { row: props.waitingRows[s.id] } : {})}
                contradicted={windowInput.contradicted.has(s.id)}
                {...contraOf(s.id)}
                blockedHidden={note.contradicted_hidden?.includes(s.id) ?? false}
                adminGroups={note.admin_groups ?? []}
                hiddenEdges={note.precedence_hidden?.[s.id] ?? []}
                expanded={expandedOf(s.id)}
                // Opening details ends the work on another section first:
                // one section at a time is open in any way,
                // and unsaved text there is asked about as on every way out.
                onToggle={() =>
                  props.activeSectionId !== null && onFinishEditing
                    ? guard(() => {
                        onFinishEditing();
                        toggle(s.id);
                      })
                    : toggle(s.id)
                }
                justConfirmed={justConfirmed === s.id}
                reviewing={props.reviewing ?? false}
                base={base}
                edges={props.edgeBriefs?.get(s.id) ?? []}
                successor={props.successors?.get(s.id)}
                mentions={props.mentions?.get(s.id) ?? []}
                onConfirmed={() => confirmedInBlock(s.id)}
                onMutated={props.onMutated}
                onToast={props.onToast}
                onWork={(at) =>
                  guard(() => {
                    setRelationsFor({
                      sectionId: s.id,
                      at: at === "resolve" ? "resolve" : "open",
                    });
                    props.onSectionFocus(s.id);
                  })
                }
                onJump={(file, id) => guard(() => (props.onJump ? props.onJump(file, id) : props.onSectionFocus(id)))}
                onTake={() =>
                  guard(() => {
                    setCaretFor({ sectionId: s.id, caret: "start" });
                    props.onSectionFocus(s.id);
                  })
                }
                floating={floating?.sectionId === s.id ? floating : null}
                onFloat={setFloating}
                onFloatTake={() => {
                  const click = floating;
                  setFloating(null);
                  guard(() => {
                    // No anchor (the browser could not say where): the start.
                    setCaretFor({
                      sectionId: s.id,
                      caret: click?.anchor ?? "start",
                    });
                    props.onSectionFocus(s.id, click?.anchor != null);
                  });
                }}
              />
            )}
          </div>
        ))}

        {/* An anchor that vanished in a reload: appending at the end instead
            would place the section somewhere nobody asked for — so the
            window is not shown (only an empty note has no anchor). */}
        {(creating?.anchorId === null || anchorSection) && dialog}

        <hr className="hairline" />
        {!creating && rights.mayChange && (
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() =>
                guard(() =>
                  setCreating({
                    anchorId: lastTopLevel?.id ?? null,
                    placement: "sibling",
                  }),
                )
              }
            >
              {t("new.button")}
            </button>
          </div>
        )}
        <LastChangeLine adapter={props.adapter} file={note.file} note={note} />
      </div>
    </div>
  );
}

/**
 * «Zuletzt geändert von»: read from git, not kept in
 * the file. The name is git's author as the setting `git_author` was at
 * that commit: a name, a pseudonym (the person's id) or only a role. Asked
 * when the note is shown and after each change to it; nothing while it
 * loads or when git has no history.
 */
function LastChangeLine(props: {
  adapter: Adapter;
  file: string;
  /** Changes with every reload of the note: then ask again. */
  note: unknown;
}): JSX.Element | null {
  const { t, formatDate } = useI18n();
  const [last, setLast] = useState<{
    by: string;
    at: string;
    actor?: string;
  } | null>(null);
  const { adapter, file, note } = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `note` is the trigger: it changes with every reload of the note, and the last change is asked again.
  useEffect(() => {
    let gone = false;
    setLast(null);
    void adapter
      .callTool("read_note", { file, last_change: true })
      .then((res) => {
        const l = res.structuredContent?.last_change as { by?: unknown; at?: unknown; actor?: unknown } | undefined;
        if (gone || res.isError || !l) return;
        if (typeof l.by !== "string" || typeof l.at !== "string") return;
        setLast({
          by: l.by,
          at: l.at,
          ...(typeof l.actor === "string" ? { actor: l.actor } : {}),
        });
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [adapter, file, note]);
  if (!last) return null;
  return (
    <p className="meta last-change" data-testid="last-change">
      {t(last.actor === "agent" ? "note.lastChangeAgent" : "note.lastChange", {
        date: formatDate(last.at),
        by: last.by,
      })}
    </p>
  );
}

/**
 * Index of the last section in the subtree of `sections[i]`: the sections
 * after it that are deeper, up to the next one on its level or above.
 */
export function subtreeEnd(sections: readonly { depth: number }[], i: number): number {
  // biome-ignore lint/style/noNonNullAssertion: callers pass the index of a section of `sections`.
  const depth = sections[i]!.depth;
  let end = i;
  for (let next = sections[end + 1]; next && next.depth > depth; next = sections[end + 1]) end++;
  return end;
}

/**
 * Where the note's levels start. A note usually opens with its title as the
 * one shallowest heading (an h1); the levels are counted below it, else
 * every h2 would count as sitting under the title (the trail «Note › Title ›»
 * would repeat it). Returns the depth of the top level and how many leading
 * sections stand above it (0 or 1).
 */
function levelBase(sections: readonly { depth: number }[]): {
  top: number;
  skip: number;
} {
  const first = sections[0];
  const rest = sections.slice(1);
  if (first && rest.length > 0 && rest.every((s) => s.depth > first.depth)) {
    return { top: Math.min(...rest.map((s) => s.depth)), skip: 1 };
  }
  return { top: Math.min(...sections.map((s) => s.depth)), skip: 0 };
}

/**
 * The titles of the headings above section `index`, outermost first. The
 * note's title is not among them: the host puts the note's name in front.
 */
export function ancestorsOf(sections: readonly { depth: number; title: string }[], index: number): string[] {
  const { skip } = levelBase(sections);
  const out: string[] = [];
  let depth = sections[index]?.depth ?? 0;
  for (let i = index - 1; i >= skip; i--) {
    // biome-ignore lint/style/noNonNullAssertion: i runs from index - 1 down to skip, which is not below 0; within sections.
    const s = sections[i]!;
    if (s.depth < depth) {
      out.unshift(s.title);
      depth = s.depth;
    }
  }
  return out;
}

/** The last section on the note's top level (its smallest heading level). */
export function lastTopLevelSection<T extends { depth: number }>(sections: readonly T[]): T | undefined {
  if (sections.length === 0) return undefined;
  const top = Math.min(...sections.map((s) => s.depth));
  return [...sections].reverse().find((s) => s.depth === top);
}

/** The values that have an explanation of their own (`vh.<value>`). */
const HINTED_VALUES = new Set([
  "current",
  "superseded",
  "retired",
  "binding",
  "recommended",
  "informational",
  "human_only",
  "human_on_doubt",
  "ai_curated",
  "confirmed",
  "confirmed_other_text",
  "unconfirmed",
]);

/**
 * What a value of an axis means, for its tooltip: «offen» in
 * the line under a title said nothing, and nothing explained it.
 */
export function valueHint(i18n: Pick<I18n, "t" | "valueLabel">, axis: string, value: string): string | undefined {
  const label = i18n.valueLabel(axis, value);
  if (axis === "kind") return i18n.t("vh.kind", { value: label });
  if (axis === "classification") {
    return i18n.t("vh.classification", { value: label });
  }
  return HINTED_VALUES.has(value) ? i18n.t(`vh.${value}` as "vh.current") : undefined;
}

/**
 * What a section being read shows in its one line: where it differs from
 * the note's base values («Grundwerte»): what most sections of this note
 * have, not fixed defaults, so a note that is all «confidential» does not
 * say «confidential» at every section.
 *
 * Trust is named only for a section that does not wait for review: a
 * waiting one carries its label instead (short, `rb.tag.*`).
 */
function useDeviations(section: SectionView, base: BaseValues, waiting: boolean): Deviation[] {
  return deviationsOf(section, base, waiting, useI18n());
}

/** One entry of the line under a section's title. */
export interface Deviation {
  text: string;
  warn: boolean;
  /** What the value means, as a tooltip. */
  hint?: string;
  /** A hint that opens something below the line (ADR 0080). */
  onClick?: () => void;
  open?: boolean;
}

/** `useDeviations` without React, for tests. */
export function deviationsOf(
  section: Pick<SectionView, "state" | "derived">,
  base: BaseValues,
  waiting: boolean,
  i18n: Pick<I18n, "t" | "valueLabel">,
): Deviation[] {
  const { valueLabel } = i18n;
  const out: Deviation[] = [];
  for (const axis of BASE_AXES) {
    const v = axisValue(section.state, axis);
    if (v === undefined || v === base[axis]) continue;
    const hint = valueHint(i18n, axis, v);
    out.push({
      text: valueLabel(axis, v),
      // Not current is a warning wherever it stands; the rest are facts.
      warn: axis === "validity" && v !== "current",
      ...(hint ? { hint } : {}),
    });
  }
  // A superseded section is not to be reviewed any more: its label
  // «Superseded by …» says what matters, a red «not confirmed» beside it
  // asked for work nobody should do.
  if (section.derived.trust !== "confirmed" && !waiting && section.state.validity !== "superseded") {
    const hint = valueHint(i18n, "reviewed", section.derived.trust);
    out.push({
      text: valueLabel("reviewed", section.derived.trust),
      warn: true,
      ...(hint ? { hint } : {}),
    });
  }
  return out;
}

export type BaseValues = Partial<Record<BaseAxis, string>>;

/** The part of the note's scrolling area that is not under its sticky head. */
function visibleArea(el: HTMLElement): { top: number; bottom: number } {
  let scroller: HTMLElement | null = el.parentElement;
  while (scroller && scroller !== document.body) {
    const y = getComputedStyle(scroller).overflowY;
    if (y === "auto" || y === "scroll") break;
    scroller = scroller.parentElement;
  }
  const frame =
    scroller && scroller !== document.body ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const head = document.querySelector(".notebar")?.getBoundingClientRect();
  return {
    top: Math.max(frame.top, head ? head.bottom : frame.top),
    bottom: Math.min(frame.bottom, window.innerHeight),
  };
}

/**
 * Puts the focus on a section's heading and its whole card in view (rule 6
 * of the window): heading, line, metadata, proposals,
 * text and buttons, so one can decide on it. Taller than the window: its
 * heading at the top, below the line that stays (`scroll-margin-top`).
 * Already wholly in view: no scrolling, unless `always` (a run's step,
 * as the place of the head may differ from the last step).
 *
 * The focus goes to the heading, not to «Confirm»: a second Enter must not
 * confirm a second section. `preventScroll`, because the scrolling is
 * decided here, by measuring.
 */
function revealBlock(id: string, opts: { always?: boolean } = {}): void {
  const card = document.getElementById(`sec-card-${id}`);
  if (!card) return;
  const heading = card.querySelector<HTMLElement>(".shead h2");
  if (heading) {
    // `tabIndex = -1` marks it as focused by the page, not by the person;
    // styles.css draws no outline for that (the flash below shows where).
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  flashSection(id);
  const box = card.getBoundingClientRect();
  const area = visibleArea(card);
  const whole = box.top >= area.top && box.bottom <= area.bottom;
  if (whole && !opts.always) return;
  const fits = box.height <= area.bottom - area.top;
  jumpIntoView(card, {
    behavior: "smooth",
    block: whole || fits ? "nearest" : "start",
  });
}

/**
 * What the person can do about waiting sections, by role: «read, then Confirm;
 * to correct, Edit» only for whoever has
 * both roles. The others are told what is theirs, and who does the rest.
 */
function howto(rights: Rights, t: ReturnType<typeof useI18n>["t"]): string {
  const list = (groups: string[]): string => groups.join(", ") || "—";
  if (rights.mayChange && rights.mayConfirm) return t("rb.howto");
  if (rights.mayChange) {
    return rights.signedIn ? t("rb.howtoChange", { groups: list(rights.confirmers) }) : t("rb.howtoChangeNoSignIn");
  }
  if (rights.mayConfirm) return t("rb.howtoConfirm", { groups: list(rights.maintainers) });
  return t("rb.howtoRead", {
    confirmers: list(rights.confirmers),
    maintainers: list(rights.maintainers),
  });
}

/** Where «understood» is kept: for the tab's session. */
const HELP_SEEN_KEY = "taflux.reviewHelpSeen";

function helpSeen(): boolean {
  try {
    return window.sessionStorage.getItem(HELP_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * The top of a note being read: its base values, and — when something waits
 * — once for the whole note why, with counts, not twenty times for twenty
 * waiting sections. A section carries only its label; the sentence stands here, the reasons behind «▸».
 *
 * «Understood» shortens the line to the counts, for the session of this tab
 * («für die Sitzung»; the counts still help).
 */
function NoteSummary(props: {
  base: BaseValues;
  sections: readonly SectionView[];
  waiting: ReadonlySet<string>;
  contradicted: ReadonlySet<string>;
  rows?: Readonly<Record<string, Row>>;
  /** What the person may do here: the hint says what is theirs to do. */
  rights: Rights;
}): JSX.Element | null {
  const { t, valueLabel } = useI18n();
  const [seen, setSeen] = useState(helpSeen);
  const [why, setWhy] = useState(false);
  const whyId = useId();
  const counts = new Map<Category, number>();
  for (const s of props.sections) {
    const contra = props.contradicted.has(s.id);
    if (!contra && !props.waiting.has(s.id)) continue;
    const c: Category = contra ? "contradiction" : (props.rows?.[s.id]?.category ?? "never");
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const present = CATEGORIES.filter((c) => counts.has(c));
  // Blocked sections named once; the hint by role only for the others
  // (lib/contradiction-hint.ts, blockedSummary).
  const { line: blockedLine, othersWait } = blockedSummary(props.sections, props.waiting, props.contradicted, t);
  const baseAxes = BASE_AXES.filter((a) => props.base[a] !== undefined);
  // One section: its own line says it all.
  const showBase = props.sections.length > 1 && baseAxes.length > 0;
  if (!showBase && present.length === 0) return null;
  const understand = (): void => {
    setSeen(true);
    try {
      window.sessionStorage.setItem(HELP_SEEN_KEY, "1");
    } catch {
      // Without storage it holds until the note is left.
    }
  };
  return (
    <div className="nsummary">
      {showBase && (
        <div className="nbase">
          {t("rb.base")}:{" "}
          {baseAxes.map((a, i) => (
            <Fragment key={a}>
              {i > 0 && " · "}
              {/* «internal» alone reads like a statement on who may read. */}
              {a === "classification" ? (
                <span title={t("cl.what")}>{valueLabel(a, props.base[a])}</span>
              ) : (
                valueLabel(a, props.base[a])
              )}
            </Fragment>
          ))}
        </div>
      )}
      {present.length > 0 && (
        <div className="nwait" role="note">
          <Icon name="clock" size={14} />
          <span>
            <b>{t("rb.waiting")}</b>{" "}
            {present
              .map((c) =>
                t(`rb.count.${c}` as "rb.count.never", {
                  // biome-ignore lint/style/noNonNullAssertion: present holds only categories that counts has.
                  count: counts.get(c)!,
                }),
              )
              .join(", ")}
            .{blockedLine && <> {blockedLine}</>}
            {!seen && (
              <>
                {" "}
                {othersWait && <>{howto(props.rights, t)} </>}
                <button
                  type="button"
                  className="linkish"
                  aria-expanded={why}
                  aria-controls={whyId}
                  onClick={() => setWhy((w) => !w)}
                >
                  {t("rb.why")} {why ? "▾" : "▸"}
                </button>{" "}
                <button type="button" className="linkish" onClick={understand}>
                  {t("rb.understood")}
                </button>
              </>
            )}
          </span>
          {!seen && why && (
            <ul className="nwhy" id={whyId}>
              {present.map((c) => (
                <li key={c}>
                  <b>{t(`cat.${c}` as "cat.never")}:</b> {t(`cat.hint.${c}` as "cat.hint.never")}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The floating «Edit» button: in which card, where, after which click. */
interface FloatingEdit {
  sectionId: string;
  /** Position in the section card, in px. */
  left: number;
  top: number;
  /** The click as text around it; null when the browser could not say. */
  anchor: CaretAnchor | null;
}

/**
 * A section heading shows its level: h1 clearly largest, then h2, then h3,
 * from h4 on body size in bold (styles.css, `.lvl-*`). Absolute, not relative
 * to the note: a heading looks the same whatever else the note holds, and
 * does not change when someone adds an h1 above it. Size says the level, not
 * the parent, so it stays true in a filtered list too — unlike indentation,
 * which was turned down for that reason.
 *
 * Every section heading is an `h2` element under the note title (`h1`);
 * `aria-level` gives assistive technology the real level instead.
 */
export function headingLevel(depth: number): {
  className: string;
  "aria-level": number;
} {
  const level = Math.max(1, Math.min(6, depth));
  return {
    className: `lvl-${Math.min(level, 4)}`,
    "aria-level": Math.min(6, level + 1),
  };
}

/** What a click in a resting text must leave alone. */
const INTERACTIVE = "a, button, input, select, textarea, label, summary, [role='button'], [contenteditable='true']";

/** Drawn this far, a press is a drag (selecting), not a click. */
const DRAG_PX = 4;

/**
 * A section being read. The heading and the pen take it into work directly.
 *
 * A click in its text does not: it shows a small «Edit» button next to the
 * click, and only that button takes the section — with the cursor where the
 * click was (see caretAnchor.ts). Taking a section on any click in its text
 * would turn reading into editing on a stray click: the layout changes under
 * the pointer, and with unsaved text elsewhere the leave question pops up.
 * The click is left alone entirely when it selects text, drags, double-clicks
 * (selecting a word) or lands on a link or a button.
 *
 * **Details and the review block.**
 * Under the title stands one line: where the section differs from the
 * note's base values, its edges, and — if it waits — a short label. «Details
 * ▸» opens, read-only, its metadata and a light context from the loaded
 * corpus (no server call). For a waiting section the same opening is its
 * review block: the context plus what an agent proposes, the text an agent
 * replaced, and «Confirm» and «Edit»: one step, not three through the
 * section in work.
 *
 * Metadata are only shown here, never changed, the classification neither;
 * changing them is work («Edit»). Correcting is part of reviewing, so «Edit»
 * stands next to «Confirm».
 */
function RestingSection(props: {
  adapter: Adapter;
  file: string;
  section: SectionView;
  /**
   * What the person may do here (ADR 0014). Without the role maintainer
   * nothing takes the section into work: no pen, no «Edit», no click on
   * the heading or in the text, no «Whole context…».
   */
  rights: Rights;
  onTake: () => void;
  /** Waits for review. */
  waiting: boolean;
  /** Edges a language model suggests from this section (ADR 0085). */
  suggestionItems: EdgeSuggestionItem[];
  onSuggestionDecided: () => void;
  /** Its queue row, for the label (category) and the reason. */
  row?: Row;
  /** Touched by an open contradiction: marked red, «Resolve…» for «Confirm». */
  contradicted: boolean;
  /**
   * What this person lacks to resolve that contradiction, in both bundles
   * (lib/contradiction-hint.ts); null: she may. Absent: unknown, then only
   * the rights here count.
   */
  resolveLacks?: string | null;
  /** Beside the section: which one it contradicts, and what she can do. */
  contraNote?: { blocked: string; how: string };
  /**
   * An open contradiction with a section this person may not read keeps it
   * from being confirmed (ADR 0037): said before the button, which is
   * greyed out.
   */
  blockedHidden: boolean;
  /** Whom to ask then: the admin groups. */
  adminGroups: readonly string[];
  /** Edges to sections this person may not read, by kind (for «Details»). */
  hiddenEdges: readonly HiddenPrecedence[];
  /** Details (or, if waiting, the review block) are open. */
  expanded: boolean;
  onToggle: () => void;
  /** Confirmed a moment ago from here: «confirmed ✓» in the line. */
  justConfirmed: boolean;
  /** In a review run: «Confirm and continue». */
  reviewing: boolean;
  base: BaseValues;
  /** Curated edges of this section, both directions. */
  edges: EdgeBrief[];
  /** What takes its place, when it is superseded and may be read. */
  successor?: Successor | undefined;
  /** Sections whose text links here. */
  mentions: MentionBrief[];
  onJump?: (file: string, sectionId: string) => void;
  /** Takes it into work at its context, or at «Resolve…». */
  onWork: (at: "context" | "resolve") => void;
  onConfirmed: () => void;
  onMutated: () => void;
  onToast: (message: string, isError?: boolean) => void;
  floating: FloatingEdit | null;
  onFloat: (edit: FloatingEdit | null) => void;
  onFloatTake: () => void;
}): JSX.Element {
  const { section } = props;
  const { t } = useI18n();
  const mayChange = props.rights.mayChange;
  const block = props.waiting || props.contradicted;
  const openBlock = block && props.expanded;
  const listed = useDeviations(
    section,
    props.base,
    // In the own area «not confirmed» asks for nothing (ADR 0078).
    block || props.justConfirmed || props.rights.ownArea === true,
  );
  const [suggestOpen, setSuggestOpen] = useState(false);
  const deviations: Deviation[] =
    props.suggestionItems.length > 0
      ? [
          ...listed,
          {
            text: t("es.mark"),
            warn: true,
            hint: t("es.markHint"),
            onClick: () => setSuggestOpen((o) => !o),
            open: suggestOpen,
          },
        ]
      : listed;
  const card = useRef<HTMLElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  const detailsId = useId();
  /** «Resolve…» is open, as a window over the page. */
  const [resolving, setResolving] = useState(false);

  // Only an open review block asks for its edges (proposals): with five to
  // eight open that is five to eight calls, not one per section (§6.5.7).
  const relations = useSectionRelations({
    adapter: props.adapter,
    file: props.file,
    sectionId: section.id,
    onError: (m) => props.onToast(m, true),
    enabled: openBlock && !props.contradicted,
  });
  const confirmer = useConfirmSection({
    adapter: props.adapter,
    file: props.file,
    section,
    onToast: props.onToast,
    onMutated: props.onMutated,
    onConfirmed: props.onConfirmed,
  });

  function onTextClick(e: React.MouseEvent<HTMLDivElement>): void {
    const from = pressed.current;
    pressed.current = null;
    // Reading only: a click in the text is reading, no «Edit» appears.
    if (!mayChange) return;
    // A double click selects a word; the second click hides the button.
    if (e.detail > 1) {
      props.onFloat(null);
      return;
    }
    if ((e.target as Element).closest(INTERACTIVE)) return;
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed) return;
    // Moved between press and release: a drag. Missing coordinates (some
    // synthetic events) count as no drag.
    const moved = from ? Math.hypot(e.clientX - from.x, e.clientY - from.y) : 0;
    if (moved > DRAG_PX) return;
    const box = card.current?.getBoundingClientRect();
    if (!box || !text.current) return;
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    // Above and right of the click, so the clicked word stays visible; below
    // when there is no room above; inside the card at the right edge.
    const BUTTON_W = 120;
    const BUTTON_H = 34;
    props.onFloat({
      sectionId: section.id,
      left: Math.max(0, Math.min(x + 10, box.width - BUTTON_W)),
      top: y - BUTTON_H - 8 >= 0 ? y - BUTTON_H - 8 : y + 14,
      anchor: captureAnchor(text.current, e.clientX, e.clientY),
    });
  }

  const pending = relations.view?.pending ?? [];
  const proposals = section.state.proposed_changes ?? [];
  /**
   * Superseded: said at the section, with its
   * successor, and the title greyed. Not struck through: an old version is read
   * to compare, and must stay readable.
   */
  const superseded = section.state.validity === "superseded";
  // As stored with the state. The edge says the same where there is one;
  // superseding by hand can go without it.
  const successor = superseded
    ? (props.successor ?? props.edges.find((e) => e.dir === "in" && e.role === "supersedes" && e.title))
    : undefined;
  const label = props.justConfirmed
    ? null
    : props.waiting && !props.contradicted
      ? t(`rb.tag.${props.row?.category ?? "never"}` as "rb.tag.never")
      : null;

  return (
    <section className={`nsec resting${openBlock ? " rblock" : ""}`} id={`sec-card-${section.id}`} ref={card}>
      <div className="shead">
        <h2
          {...headingLevel(section.depth)}
          {...(superseded ? { className: "superseded" } : {})}
          {...(mayChange ? { onClick: props.onTake } : {})}
        >
          {section.title}
        </h2>
        {mayChange && (
          <button
            type="button"
            className="editmark"
            // A tooltip of our own after 500 ms; the browser's `title`
            // waited up to two seconds.
            data-tip={t("sec.take")}
            aria-label={t("sec.take")}
            onClick={props.onTake}
          >
            <Icon name="pen" size={15} />
          </button>
        )}
      </div>
      <div className="dev">
        {props.contradicted && <ContraMark />}
        {superseded && (
          <span className="rtag superseded" data-testid="superseded-tag">
            {successor ? (
              <>
                {t("sec.supersededBy")}{" "}
                <button type="button" className="linkish" onClick={() => props.onJump?.(successor.file, successor.id)}>
                  {successor.title}
                </button>
              </>
            ) : (
              t("sec.superseded")
            )}
          </span>
        )}
        {label && <span className="rtag">{label}</span>}
        {props.justConfirmed && (
          <span className="rdone" role="status">
            {t("rb.confirmedMark")}
          </span>
        )}
        {deviations.map((d, i) => (
          <span key={d.text} className={d.warn ? "w" : ""}>
            {i || superseded || label || props.justConfirmed ? " · " : ""}
            {d.onClick ? (
              <button
                type="button"
                className="linkish dhint"
                aria-expanded={d.open === true}
                {...(d.hint ? { title: d.hint } : {})}
                onClick={d.onClick}
              >
                {d.text} {d.open ? "▾" : "▸"}
              </button>
            ) : (
              <span {...(d.hint ? { title: d.hint } : {})}>{d.text}</span>
            )}
          </span>
        ))}
        {props.edges.length > 0 && (
          <EdgeLine
            edges={props.edges}
            lead={deviations.length > 0 || superseded || Boolean(label) || props.justConfirmed}
            {...(props.onJump ? { onJump: props.onJump } : {})}
          />
        )}
        <button
          type="button"
          className="linkish dtoggle"
          aria-expanded={props.expanded}
          aria-controls={detailsId}
          onClick={props.onToggle}
        >
          {t("rb.details")} {props.expanded ? "▾" : "▸"}
        </button>
      </div>
      {suggestOpen && props.suggestionItems.length > 0 && (
        <EdgeSuggestionBox
          adapter={props.adapter}
          items={props.suggestionItems}
          onDecided={() => {
            setSuggestOpen(false);
            props.onSuggestionDecided();
          }}
          onOpen={(file, id) => props.onJump?.(file, id)}
        />
      )}
      {props.expanded && (
        <div className="rdetails" id={detailsId}>
          <MetaLines
            section={section}
            base={props.base}
            // The level is stamped with the confirmation
            // (`seen_classification`): a value standing only at the top of
            // the page is not «seen» at a button further down.
            showLevel={openBlock}
          />
          <LightContext
            section={section}
            edges={props.edges}
            mentions={props.mentions}
            {...(props.onJump ? { onJump: props.onJump } : {})}
            {...(mayChange ? { onWhole: () => props.onWork("context") } : {})}
          />
          <HiddenEdgesLine hidden={props.hiddenEdges} />
          {openBlock && proposals.length > 0 && (
            <div className="proposed-changes">
              <ul>
                {proposals.map((p) => (
                  <li key={`${p.key}-${p.at}`}>
                    <ProposalLine proposal={p} />
                  </li>
                ))}
              </ul>
              {mayChange && <p className="rel-hint">{t("rb.answerInWork")}</p>}
            </div>
          )}
          {openBlock && (
            <EdgesToDecide
              adapter={props.adapter}
              file={props.file}
              sectionId={section.id}
              sectionTitle={section.title}
              pending={pending}
              suggestions={props.suggestionItems}
              mayConfirm={props.rights.mayConfirm}
              onChanged={() => {
                void relations.reload();
                props.onSuggestionDecided();
                props.onMutated();
              }}
              onOpen={(file, id) => props.onJump?.(file, id)}
            />
          )}
          {openBlock && section.previous_body !== undefined && (
            <details className="previous-body">
              <summary>{t("prev.summary")}</summary>
              <pre>{section.previous_body}</pre>
            </details>
          )}
        </div>
      )}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a click into the text takes the section into work at that place; the keyboard does the same through «Edit» and the pen, which are buttons. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a click into the text takes the section into work at that place; the keyboard does the same through «Edit» and the pen, which are buttons. */}
      <div
        ref={text}
        className="resting-text"
        onMouseDown={(e) => {
          pressed.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={onTextClick}
      >
        <Prose text={section.body} />
      </div>
      {openBlock && props.blockedHidden && !props.contradicted && <BlockedHiddenNote adminGroups={props.adminGroups} />}
      {openBlock && props.contradicted && props.contraNote && (
        <p className="rwarn blocked-hidden" role="note" data-testid="contra-note">
          <strong>{t("sec.blockedHiddenHead")}</strong> {props.contraNote.blocked} {props.contraNote.how}
        </p>
      )}
      {/* Without a right here there is nothing to press (ADR 0125): the note
          says at the top who confirms and who changes. */}
      {openBlock && (confirmer.allowed || mayChange) && (
        <div className="act rb-act">
          {props.contradicted ? (
            // Not confirmable while the contradiction is open (the server
            // refuses at both ends); the way out is to resolve it, which
            // needs both roles in BOTH bundles (ADR 0014, roles.ts): hidden
            // without maintainer here, greyed out with the reason otherwise
            // (what is missing, and where, in both bundles).
            mayChange ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!props.rights.mayConfirm || !!props.resolveLacks}
                title={props.resolveLacks ?? (props.rights.mayConfirm ? undefined : t("sec.mayNotResolve"))}
                onClick={() => setResolving(true)}
              >
                <ContraMark />
                {t("rel.resolve")}
              </button>
            ) : null
          ) : (
            confirmer.allowed && (
              <button
                type="button"
                className="btn btn-primary"
                // Pending edges must be on screen before they can be confirmed.
                disabled={confirmer.busy || !relations.loaded || props.blockedHidden}
                title={props.blockedHidden ? t("sec.blockedHiddenTitle") : undefined}
                onClick={() => void confirmer.confirm()}
              >
                {props.reviewing ? t("sec.confirmNext") : t("sec.confirm")}
              </button>
            )
          )}
          {mayChange && (
            <button type="button" className="btn btn-secondary" onClick={props.onTake}>
              {t("rb.edit")}
            </button>
          )}
          {!props.contradicted && confirmer.allowed && !props.blockedHidden && (
            <CloudHint levels={[section.state.classification]} rights={props.rights} />
          )}
        </div>
      )}
      {resolving && (
        <ResolveFromReading
          adapter={props.adapter}
          file={props.file}
          section={section}
          onClose={() => setResolving(false)}
          onDone={() => {
            setResolving(false);
            props.onMutated();
          }}
          onFallback={() => {
            setResolving(false);
            props.onWork("resolve");
          }}
          onToast={props.onToast}
        />
      )}
      {props.floating && (
        // Does not take focus: a click in text is reading, and a focus jump
        // would interrupt a screen reader. The keyboard way is the pen.
        <button
          type="button"
          className="float-edit"
          style={{ left: props.floating.left, top: props.floating.top }}
          // No title: the label already says it, and the browser's tooltip
          // would only cover the text a second time.
          onClick={props.onFloatTake}
        >
          <Icon name="pen" size={14} />
          <span>{t("sec.editHere")}</span>
        </button>
      )}
    </section>
  );
}

/**
 * «Resolve…» from the reading view, as a modal window over the page. The form
 * is the same one (EdgeForms.tsx); this only finds
 * the first open contradiction, as the context block does: by role, or by a
 * contradiction type of the vocabulary.
 *
 * If none is found once edges and terms are here (another window resolved
 * it meanwhile), the old way is taken: into work, at the context, where
 * the person sees what is left.
 */
function ResolveFromReading(props: {
  adapter: Adapter;
  file: string;
  section: SectionView;
  onClose: () => void;
  onDone: () => void;
  onFallback: () => void;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element | null {
  const { t } = useI18n();
  const relations = useSectionRelations({
    adapter: props.adapter,
    file: props.file,
    sectionId: props.section.id,
    onError: (m) => props.onToast(m, true),
  });
  const [terms, setTerms] = useState<RelationTerm[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadRelationTerms(props.adapter).then((x) => {
      if (!cancelled) setTerms(x);
    });
    return () => {
      cancelled = true;
    };
  }, [props.adapter]);
  const types = terms ? contradictionTypes(terms) : [];
  const edge = relations.view?.relations.find(
    (r) => (r.role === "contradiction" || types.includes(r.rel)) && r.state !== "removed" && !r.dangling,
  );
  const settled = relations.loaded && terms !== null;
  const onFallback = props.onFallback;
  useEffect(() => {
    if (settled && !edge) onFallback();
  }, [settled, edge, onFallback]);
  if (!edge) return null;
  return (
    <ActionModal open onClose={props.onClose} label={t("rel.resolveTitle")} wide>
      <ResolveContradiction
        adapter={props.adapter}
        file={props.file}
        sectionId={props.section.id}
        thisTitle={props.section.title}
        edge={edge}
        onDone={props.onDone}
        onCancel={props.onClose}
        onError={(m) => props.onToast(m, true)}
      />
    </ActionModal>
  );
}

/**
 * The red «!» in a triangle of an open contradiction:
 * in the line under the title (also closed), before «Resolve…» and in the
 * outline. The word is there for a screen reader and in the tooltip.
 */
/**
 * Before «Confirm» (ADR 0037): an open contradiction with a
 * section this person may not read. Names nothing of the other end (the
 * server sends nothing of it); whom to ask is the admin group, who sees in
 * «Contradictions» who can resolve it.
 */
function BlockedHiddenNote(props: { adminGroups: readonly string[] }): JSX.Element {
  const { t } = useI18n();
  return (
    <p className="rwarn blocked-hidden" role="note" data-testid="blocked-hidden">
      <strong>{t("sec.blockedHiddenHead")}</strong> {t("sec.blockedHidden")}
      {props.adminGroups.length > 0 && <> {t("sec.blockedHiddenAsk", { groups: props.adminGroups.join(", ") })}</>}
    </p>
  );
}

const HIDDEN_KIND_LABEL = {
  contradicts: "hid.contradicts",
  contradicted_locally: "hid.contradictedLocally",
  has_exception: "hid.hasException",
  exception_to: "hid.exceptionTo",
  exception_requested: "hid.exceptionRequested",
  exception_lapsed: "hid.exceptionLapsed",
  exception_rejected: "hid.exceptionRejected",
  refines: "hid.refines",
  refined_by: "hid.refinedBy",
  parallel: "hid.parallel",
} as const;

/**
 * Under «Details» (ADR 0037): how many edges lead to sections this person
 * may not read, by kind.
 */
function HiddenEdgesLine(props: { hidden: readonly HiddenPrecedence[] }): JSX.Element | null {
  const { t } = useI18n();
  const count = props.hidden.reduce((n, h) => n + h.count, 0);
  if (count === 0) return null;
  const kinds = props.hidden.map((h) => t(HIDDEN_KIND_LABEL[h.kind])).join(", ");
  return (
    <div className="meta hidden-edges" data-testid="hidden-edges">
      {t("hid.line", { count, kinds })}
    </div>
  );
}

export function ContraMark(): JSX.Element {
  const { t } = useI18n();
  return (
    <span className="contra" data-tip={t("rb.contra")}>
      <Icon name="warn" size={14} />
      <span className="sr-only">{t("rb.contra")}</span>
    </span>
  );
}

/** An agent's proposed axis change, as text («Classification → secret»). */
function ProposalLine(props: { proposal: NonNullable<SectionState["proposed_changes"]>[number] }): JSX.Element {
  const { keyLabel, valueLabel } = useI18n();
  const p = props.proposal;
  const key = KEY_OF_FIELD[p.key];
  return (
    <>
      {key ? keyLabel(key) : p.key}: {p.from ? (key ? valueLabel(key, p.from) : p.from) : "—"} →{" "}
      <strong>{key ? valueLabel(key, p.to) : p.to}</strong>
      {p.reason ? ` — ${p.reason}` : ""}
    </>
  );
}

/**
 * A section's metadata while reading, in at most two lines: the axes, then
 * owner and last review. Values equal to the note's base values are grey;
 * the classification is never grey in an open review block (see above).
 */
/** A `title` for a hint, when there is one. */
function hintTitle(hint: string | undefined): { title?: string } {
  return hint ? { title: hint } : {};
}

function MetaLines(props: { section: SectionView; base: BaseValues; showLevel: boolean }): JSX.Element {
  const i18n = useI18n();
  const { t, axisLabel, valueLabel, formatDate } = i18n;
  const { state, derived } = props.section;
  const owner = derived.owner ?? state.owner;
  const trustHint = valueHint(i18n, "reviewed", derived.trust);
  // An axis the section has no value for is left out, except the level: in
  // a review block «Classification: —» says that none was seen.
  const axes = BASE_AXES.filter(
    (a) => axisValue(state, a) !== undefined || (a === "classification" && props.showLevel),
  );
  return (
    <div className="rmeta">
      <div>
        {axes.map((axis, i) => {
          const v = axisValue(state, axis);
          const same = v !== undefined && v === props.base[axis] && !(axis === "classification" && props.showLevel);
          return (
            <span key={axis} className={same ? "same" : ""} data-axis={axis}>
              {i ? " · " : ""}
              {axis === "classification" ? <span title={i18n.t("cl.what")}>{axisLabel(axis)}</span> : axisLabel(axis)}:{" "}
              {v === undefined ? "—" : <span {...hintTitle(valueHint(i18n, axis, v))}>{valueLabel(axis, v)}</span>}
            </span>
          );
        })}
      </div>
      <div>
        {t("fd.owner")}: {owner ?? "—"} ·{" "}
        {/* Whether a person confirmed this text: «last reviewed» alone
            reads as if it were. */}
        <span data-axis="reviewed">
          {axisLabel("reviewed")}: <span {...hintTitle(trustHint)}>{valueLabel("reviewed", derived.trust)}</span>
        </span>{" "}
        · {axisLabel("lastReviewed")}: {formatDate(derived.last_reviewed)}
      </div>
    </div>
  );
}

/**
 * The context of a section being read, without a server call: its curated
 * edges both ways (with note and who takes precedence) and who links to it,
 * from the loaded corpus. «Whole context…» takes it into work, where the
 * index's similar sections, the structure and the edge tools are.
 */
function LightContext(props: {
  section: SectionView;
  edges: EdgeBrief[];
  mentions: MentionBrief[];
  onJump?: (file: string, sectionId: string) => void;
  /** «Whole context…»: into work. Absent without the role maintainer. */
  onWhole?: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const jump = props.onJump ?? (() => {});
  const curated: RelationView[] = props.edges.map((e) => ({
    rel: e.type,
    target: e.id,
    file: e.file,
    section_id: e.id,
    origin: e.dir === "in" ? "incoming" : "stored",
    state: e.proposed ? "proposed" : "confirmed",
    // The name read from here (ADR 0044): without it the label fell back
    // to «← ausnahme von» under «Details» while the line above said «gilt
    // mit Ausnahme von».
    ...(e.dir === "in" ? { incoming: true, reverse: e.name } : {}),
    ...(e.note ? { note: e.note } : {}),
    ...(e.role ? { role: e.role } : {}),
    // Not in the corpus: in a space this reader does not see.
    title: e.title || t("sec.edgeElsewhere"),
    dangling: !e.file,
  }));
  const inward: RelationView[] = props.mentions.map((m) => ({
    rel: "mentioned_by",
    target: m.id,
    file: m.file,
    section_id: m.id,
    origin: "text",
    title: m.title,
    dangling: false,
  }));
  return (
    <div className="rcontext">
      <RelationGroup title={t("rel.curated")} items={curated} selfTitle={props.section.title} onJump={jump} />
      <RelationGroup title={t("rel.inward")} items={inward} onJump={jump} />
      {props.onWhole && (
        <button type="button" className="linkish" onClick={props.onWhole}>
          {t("rb.context")}
        </button>
      )}
    </div>
  );
}

/** How many edges the line names before «+n more». */
const EDGE_LINE_MAX = 3;

/**
 * The curated edges of a resting section, in the line under its title:
 * «Zusammenhang» lives in the section in work, but whether a
 * rule has an exception or a contradiction matters while reading. Outgoing
 * as «type title», incoming as «← type title»; a title jumps there.
 */
function EdgeLine(props: {
  edges: EdgeBrief[];
  lead: boolean;
  onJump?: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { onJump } = props;
  const { t } = useI18n();
  const shown = props.edges.slice(0, EDGE_LINE_MAX);
  const more = props.edges.length - shown.length;
  // The other section's title in the language's quotes (ADR 0044):
  // «gilt mit Ausnahme von «Stand»» — without them the name and the title
  // ran together («gilt mit Ausnahme von Stand»).
  const [open, close] = t("sec.edgeQuoted", { title: "\u0001" }).split("\u0001");
  return (
    <span className="edgeline">
      {/* Read before the edges, not shown: an `aria-label` on a span is
          not read out. */}
      <span className="sr-only">{t("sec.edgesLabel")} </span>
      {props.lead ? " · " : ""}
      {shown.map((e, i) => (
        <span key={`${e.dir}${e.type}${e.id}`}>
          {i ? ", " : ""}
          {/* Read from this section (ADR 0044): an incoming edge goes by
              the vocabulary's `reverse` («gilt mit Ausnahme von», «abgelöst
              durch»), not «← ausnahme von» or «← hat Ausnahme», which are not
              understood. */}
          {e.name}{" "}
          {e.title && onJump ? (
            <>
              {open}
              <button type="button" className="linkish" onClick={() => onJump(e.file, e.id)}>
                {e.title}
              </button>
              {close}
            </>
          ) : e.title ? (
            <span>{`${open}${e.title}${close}`}</span>
          ) : (
            <span>{t("sec.edgeElsewhere")}</span>
          )}
          {e.proposed ? ` (${t("sec.edgeProposed")})` : ""}
        </span>
      ))}
      {more > 0 ? ` ${t("sec.edgesMore", { n: more })}` : ""}
    </span>
  );
}

function ReviewCallout(props: { row: Row }): JSX.Element {
  const i18n = useI18n();
  const { t } = i18n;
  const category = props.row.category;
  return (
    <div className="callout">
      <Icon name="warn" size={17} />
      <span>
        <b>{t("sec.reviewCallout")}</b>{" "}
        {category ? (
          <>
            {t(`cat.${category}` as "cat.never")}. {t(`cat.hint.${category}` as "cat.hint.never")}
          </>
        ) : null}
        {props.row.review?.reason ? (
          <span className="callout-reason"> {reviewReasonText(props.row.review, i18n)}</span>
        ) : null}
      </span>
    </div>
  );
}

/** Field → the query key that names it (`bindingness` for `tier`). */
const KEY_OF_FIELD: Record<string, AxisKey> = Object.fromEntries(
  Object.entries(AXIS_FIELD).map(([key, field]) => [field, key as AxisKey]),
);

/** Why a section is up for review, in the interface language. */
export function reviewReasonText(item: ReviewItem, i18n: I18n): string {
  const { t, keyLabel, valueLabel } = i18n;
  switch (item.reason_code) {
    case "proposal": {
      const changes = (item.proposed_changes ?? []).map((p) => {
        const key = KEY_OF_FIELD[p.key];
        return key ? `${keyLabel(key)} → ${valueLabel(key, p.to)}` : `${p.key} → ${p.to}`;
      });
      return t("rq.proposal", { changes: changes.join(", ") });
    }
    case "import":
    case "outdated":
    case "pending_edges":
    case "never":
    case "reopened":
      return t(`rq.${item.reason_code}`);
    default:
      return item.reason;
  }
}

function SectionWork(props: {
  adapter: Adapter;
  file: string;
  note: NoteView;
  section: SectionView;
  siblingIds: { id: string; title: string }[];
  review?: Row;
  reviewing: boolean;
  onMutated: () => void;
  onToast: (message: string, isError?: boolean) => void;
  onConfirmed: () => void;
  onJump: (file: string, sectionId: string) => void;
  onAddSection: (placement: SectionPlacement) => void;
  /** Where the cursor goes: at the click, at the start, or no focus. */
  caret?: CaretRequest;
  searchTargets?: TargetSearch;
  /** Note title, then the headings above this section. */
  trail?: string[];
  /** Back to reading (absent in review). */
  onStopEditing?: () => void;
  /** Back to reading after a save or a discard, without asking. */
  onFinished?: () => void;
  /** Taken from the reading view to its context, or to «Resolve…». */
  relationsRequest?: "open" | "resolve";
  /** Edges a language model suggests from this section (ADR 0085). */
  suggestionItems?: EdgeSuggestionItem[];
  onSuggestionDecided?: () => void;
}): JSX.Element {
  const { section } = props;
  const { t, serverMessage } = useI18n();
  const cardRef = useRef<HTMLElement>(null);
  const noteSourcesOf = useMemo(() => noteSources(props.note.frontmatter), [props.note.frontmatter]);
  const rights = useBundleRights(props.adapter, props.file);

  // Escape hands the section back, unless the key belongs to a field, an
  // open menu or a box (those close themselves first).
  const stop = props.onStopEditing;
  useEffect(() => {
    if (!stop) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (
        el?.isContentEditable ||
        el?.closest?.(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"], .dialog',
        )
      ) {
        return;
      }
      if (document.querySelector('[data-state="open"]')) return;
      stop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [stop]);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [merging, setMerging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Confirming and the edges it waits for: the same piece the review block
  // of the reading view uses (ConfirmSection.tsx).
  const relations = useSectionRelations({
    adapter: props.adapter,
    file: props.file,
    sectionId: section.id,
    onError: (m) => props.onToast(m, true),
  });
  const relView = relations.view;
  const relLoaded = relations.loaded;
  const loadRelations = relations.reload;
  const confirmer = useConfirmSection({
    adapter: props.adapter,
    file: props.file,
    section,
    onToast: props.onToast,
    onMutated: props.onMutated,
    onConfirmed: props.onConfirmed,
  });
  // The question replaces the «…» button, so focus goes back to the button
  // rendered anew after «No».
  const actBar = useRef<HTMLDivElement>(null);
  const deletePanel = useInlinePanel<HTMLSpanElement>({
    open: confirmDelete,
    onClose: () => setConfirmDelete(false),
    returnFocus: () => actBar.current?.querySelector<HTMLElement>(".more") ?? null,
  });
  const [addRequest, setAddRequest] = useState(0);
  const actions = useRef<MarkdownActions | null>(null);

  // While the text is unsaved, this section is what the leave guard asks
  // about. Cleared when it is saved, discarded or the section goes away.
  const { register } = useLeaveGuard();
  useEffect(() => {
    if (!dirty) return;
    register({
      sectionId: section.id,
      title: section.title,
      save: () => actions.current?.save() ?? Promise.resolve(false),
      discard: () => actions.current?.discard({ quiet: true }),
      reveal: () => {
        const card = document.getElementById(`sec-card-${section.id}`);
        jumpIntoView(card, { behavior: "smooth", block: "center" });
        // Without scrolling again: the line above already brought it here.
        card?.querySelector<HTMLElement>(".ProseMirror")?.focus({ preventScroll: true });
      },
    });
    return () => register(null);
  }, [dirty, section.id, section.title, register]);

  // Suggestions for the type field. Failures are ignored: the field still
  // accepts free text, and the server decides whether a type is curated.
  const [knownTypes, setKnownTypes] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await props.adapter.callTool("list_vocabulary", {});
        if (res.isError || cancelled) return;
        const terms = (res.structuredContent?.terms as { kind: string; term: string }[] | undefined) ?? [];
        setKnownTypes(terms.filter((x) => x.kind === "type").map((x) => x.term));
      } catch {
        // Suggestions are optional.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter]);

  async function writeState(patch: Record<string, string>, done: string): Promise<boolean> {
    // The values shown for the changed keys (ADR 0019); see AxesPanel.
    const seen = section.state as unknown as Record<string, unknown>;
    const base: Record<string, string | null> = {};
    for (const key of Object.keys(patch)) {
      const v = seen[key];
      base[key] = typeof v === "string" ? v : null;
    }
    return call("set_section_state", { patch, base }, done);
  }

  async function call(tool: string, args: Record<string, unknown>, done: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool(tool, {
        file: props.file,
        section_id: section.id,
        ...args,
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("sec.writeFailed")), true);
        if (errorReason(res) === "section_changed") props.onMutated();
        return false;
      }
      props.onToast(done);
      return true;
    } catch (e) {
      props.onToast(errorText(e), true);
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Refused while anything points here; the refusal names the referrers. */
  async function deleteSection(): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("delete_section", {
        file: props.file,
        section_id: section.id,
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("sec.deleteFailed")), true);
        return;
      }
      props.onToast(t("sec.deleted"));
      setConfirmDelete(false);
      props.onMutated();
    } finally {
      setBusy(false);
    }
  }

  async function saveMerge(body: string): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("write_section", {
        file: props.file,
        section_id: section.id,
        body,
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("mg.saveFailed")), true);
        return;
      }
      setMerging(false);
      props.onMutated();
    } finally {
      setBusy(false);
    }
  }

  const confirmed = section.derived.trust === "confirmed";
  // ADR 0037: an open contradiction with an unreadable section blocks it.
  const blockedHidden = props.note.contradicted_hidden?.includes(section.id) ?? false;
  const pending = relView?.pending ?? [];
  const proposals = section.state.proposed_changes ?? [];
  const levelProposals = proposals.filter((p) => p.key === "classification");
  const otherProposals = proposals.filter((p) => p.key !== "classification");

  /** Writes `patch` and reloads on success. */
  const writeAndReload = (patch: Record<string, string>, done: string): void =>
    void writeState(patch, done).then((ok) => ok && props.onMutated());

  /**
   * «Erneut prüfen lassen»: a person asks for a fresh review, for instance by
   * a colleague. Deliberately tucked into the «⋯» menu: it is rare, and it
   * takes a confirmed section out of the cloud index until someone confirms
   * it again. Offered only for confirmed sections — the operator is named by
   * then, and an unconfirmed section is already waiting for a review.
   */
  const requestReview = (): void =>
    void call("request_review", {}, t("sec.reviewRequested")).then((ok) => ok && props.onMutated());

  const moreItems = [
    ...(confirmed ? [{ label: t("sec.requestReview"), run: requestReview }] : []),
    { label: t("sec.addEdge"), run: () => setAddRequest((n) => n + 1) },
    { label: t("sec.delete"), danger: true, run: () => setConfirmDelete(true) },
  ];

  /**
   * Saving and discarding end the work: the section goes back to reading
   * (the reading view is where a note rests). Only when the save stored the text: a refusal, or the
   * question about a heading in the body, leaves the person with it.
   */
  const finish = (ok: boolean): void => {
    if (ok) props.onFinished?.();
  };
  /**
   * The way out sits beside the primary button, always: with
   * unsaved text «Cancel and close» (back to the saved text and to
   * reading, no question), without it «Close»: a «Close» only top right, far
   * from Save, reads as a missing way back. Top right stays a quiet ×. In review (no way back to
   * reading) discarding keeps the section in work, so ⌘Z brings it back.
   */
  const exit = props.onStopEditing;
  const renderPrimaryActions = (): JSX.Element => {
    if (dirty) {
      return (
        <>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void actions.current?.save().then(finish)}
          >
            {t("sec.save")}
          </button>
          {/* Not offered where the four-eyes principle holds (ADR 0019):
              whoever saves is the author, and another person confirms. */}
          {!confirmed && !rights.fourEyes && !rights.ownArea && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || blockedHidden}
              title={blockedHidden ? t("sec.blockedHiddenTitle") : t("md.saveConfirmTitle")}
              onClick={() => void actions.current?.saveAndConfirm().then(finish)}
            >
              {t("sec.saveConfirm")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            title={props.onFinished ? t("md.discardLeaveTitle") : t("md.discardTitle", { undo: undoKey() })}
            onClick={() => {
              if (props.onFinished) {
                actions.current?.discard({ quiet: true });
                props.onToast(t("md.discardedGone"));
                props.onFinished();
                return;
              }
              actions.current?.discard();
            }}
          >
            {props.onFinished ? t("sec.cancelClose") : t("md.discard")}
          </button>
          {!confirmed && !rights.fourEyes && !rights.ownArea && !blockedHidden && (
            <CloudHint levels={[section.state.classification]} rights={rights} />
          )}
        </>
      );
    }
    const close = exit && (
      <button type="button" className="btn btn-secondary" title={t("sec.closeTitle")} onClick={exit}>
        {t("sec.close")}
      </button>
    );
    if (confirmed) {
      return (
        <>
          <button type="button" className="btn btn-primary" disabled>
            {t("sec.saved")}
          </button>
          {close}
        </>
      );
    }
    // The own area asks for no confirmation (ADR 0078): only «Close».
    if (rights.ownArea) return <>{close}</>;
    return (
      <>
        {confirmer.allowed && (
          <button
            type="button"
            className="btn btn-primary"
            // Pending edges must be on screen before they can be confirmed.
            disabled={busy || confirmer.busy || !relLoaded || blockedHidden}
            title={blockedHidden ? t("sec.blockedHiddenTitle") : undefined}
            onClick={() => void confirmer.confirm()}
          >
            {props.reviewing ? t("sec.confirmNext") : t("sec.confirm")}
          </button>
        )}
        {close}
        {confirmer.allowed && !blockedHidden && <CloudHint levels={[section.state.classification]} rights={rights} />}
      </>
    );
  };

  return (
    <section className="nsec focus" id={`sec-card-${section.id}`} ref={cardRef}>
      {props.trail && props.trail.length > 1 && (
        // Where this section sits: «Reisen › Bahn ›» above «Lange Strecken».
        <div className="crumbs">
          {/* Read before the trail, not shown: an `aria-label` on a div is
              not read out. */}
          <span className="sr-only">{t("sec.trail")} </span>
          <span className="crumbs-path">{props.trail.join(" › ")} ›</span>
        </div>
      )}
      <div className="shead">
        <h2 {...headingLevel(section.depth)}>{section.title}</h2>
        {props.onStopEditing && (
          // A quiet ×; the button with words sits beside Save.
          <button
            type="button"
            className="sec-close"
            aria-label={t("sec.closeX")}
            title={t("sec.closeTitle")}
            onClick={props.onStopEditing}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
        <HeadingEditor
          adapter={props.adapter}
          file={props.file}
          sectionId={section.id}
          title={section.title}
          level={section.depth}
          confirmed={confirmed}
          onChanged={(commit) => {
            props.onToast(`${t("he.changed")} · ${commit.slice(0, 7)}`);
            props.onMutated();
          }}
          onStale={() => props.onMutated()}
          onError={(m) => props.onToast(m, true)}
        />
      </div>
      <div className="m">
        {section.state.type ? `${section.state.type} · ` : ""}h{section.depth} · <code>#{section.id}</code>
      </div>

      <div className="secbody">
        <div className="seccol">
          {props.review && <ReviewCallout row={props.review} />}

          {levelProposals.map((p) => (
            <LevelProposal
              key={`${p.key}-${p.at}`}
              proposal={p}
              current={section.state.classification}
              busy={busy}
              onAnswer={(classification, done) => writeAndReload({ classification }, done)}
            />
          ))}

          {otherProposals.length > 0 && (
            <div className="proposed-changes">
              <strong>{t("ask.other")}</strong>
              <ul>
                {otherProposals.map((p) => (
                  <li key={`${p.key}-${p.at}`}>
                    <code>{p.key}</code>: {p.from ?? "—"} → <strong>{p.to}</strong>
                    {p.reason ? ` — ${p.reason}` : ""}
                  </li>
                ))}
              </ul>
              {/* Only `classification` proposals can be answered so far. */}
              <p className="rel-hint">{t("ask.otherHint")}</p>
            </div>
          )}

          {section.previous_body !== undefined &&
            (merging ? (
              <MergeView
                previousBody={section.previous_body}
                proposedBody={section.body}
                busy={busy}
                onCancel={() => setMerging(false)}
                onResolve={(body) => void saveMerge(body)}
              />
            ) : (
              <details className="previous-body">
                <summary>{t("prev.summary")}</summary>
                <pre>{section.previous_body}</pre>
                <p className="rel-hint">{t("prev.hint")}</p>
                <button type="button" className="btn-tiny" onClick={() => setMerging(true)}>
                  {t("prev.merge")}
                </button>
              </details>
            ))}

          {/* Editable right away, without an edit button or a frame. */}
          <MarkdownField
            adapter={props.adapter}
            file={props.file}
            sectionId={section.id}
            initialBody={section.body}
            level={section.depth}
            confirmed={confirmed}
            onDirtyChange={setDirty}
            onAddSection={props.onAddSection}
            caret={props.caret ?? null}
            onStale={() => props.onMutated()}
            sources={noteSourcesOf}
            noteSections={props.note.sections}
            {...(props.note.fingerprint ? { fingerprint: props.note.fingerprint } : {})}
            onSourceChanged={() => {
              props.onToast(t("src.changed"));
              props.onMutated();
            }}
            renderActions={(a) => {
              actions.current = a;
              return null;
            }}
            onDiscarded={() => props.onToast(t("md.discarded", { undo: undoKey() }))}
            onSaved={(commit) => {
              props.onToast(`${t("sec.saved")} · ${commit.slice(0, 7)}`);
              props.onMutated();
            }}
            onError={(m) => props.onToast(m, true)}
          />
          <SectionSources
            adapter={props.adapter}
            file={props.file}
            sectionId={section.id}
            lineIds={section.state.sources ?? []}
            body={section.body}
            sources={noteSourcesOf}
            sections={props.note.sections}
            {...(props.note.fingerprint ? { fingerprint: props.note.fingerprint } : {})}
            dirty={dirty}
            onChanged={props.onMutated}
            onToast={props.onToast}
          />
        </div>

        <div className="secmeta">
          <AxesPanel
            knownTypes={knownTypes}
            adapter={props.adapter}
            file={props.file}
            state={section.state}
            derived={section.derived}
            title={section.title}
            siblingIds={props.siblingIds}
            {...(props.searchTargets ? { searchTargets: props.searchTargets } : {})}
            onChanged={() => props.onMutated()}
            onStale={() => props.onMutated()}
            onError={(m) => props.onToast(m, true)}
            onNotice={(m) => props.onToast(m)}
          />
        </div>
      </div>

      {/* The edges that need a decision, each decided at once; those
          without a role are confirmed with the section (EdgesToDecide.tsx). */}
      <EdgesToDecide
        adapter={props.adapter}
        file={props.file}
        sectionId={section.id}
        sectionTitle={section.title}
        pending={pending}
        suggestions={props.suggestionItems ?? []}
        mayConfirm={rights.mayConfirm}
        onChanged={() => {
          void loadRelations();
          props.onSuggestionDecided?.();
          props.onMutated();
        }}
        onOpen={props.onJump}
      />

      <RelationsPanel
        adapter={props.adapter}
        note={props.note}
        activeSectionId={section.id}
        view={relView}
        reload={loadRelations}
        addRequest={addRequest}
        {...(props.searchTargets ? { targets: props.searchTargets } : {})}
        onJump={props.onJump}
        onMutated={props.onMutated}
        onError={(m) => props.onToast(m, true)}
        onInfo={(m) => props.onToast(m)}
        {...(props.relationsRequest ? { request: props.relationsRequest } : {})}
      />

      {blockedHidden && !confirmed && <BlockedHiddenNote adminGroups={props.note.admin_groups ?? []} />}
      <div className="act" ref={actBar}>
        {renderPrimaryActions()}
        {confirmDelete ? (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
          <span className="inline-confirm" aria-label={t("sec.deleteAsk")} {...deletePanel}>
            <span className="meta">{t("sec.deleteAsk")}</span>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void deleteSection()}>
              {t("sec.deleteYes")}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              data-safe=""
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              {t("sec.deleteNo")}
            </button>
          </span>
        ) : (
          <>
            {/* Adding a section is frequent enough to be seen, not hidden
                behind «…» where nobody found it. */}
            <span className="act-add">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => props.onAddSection("sibling")}
              >
                {t("sec.addSibling")}
              </button>
              {section.depth < 6 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => props.onAddSection("child")}
                >
                  {t("sec.addChild")}
                </button>
              )}
            </span>
            <MoreMenu title={t("sec.more")} items={moreItems} />
          </>
        )}
      </div>
    </section>
  );
}

/**
 * An agent's request to change the classification. Refusing also writes the
 * current level: a human answer settles the question and lets the section back
 * into the filtering spaces.
 */
function LevelProposal(props: {
  proposal: NonNullable<SectionState["proposed_changes"]>[number];
  current: SectionState["classification"];
  busy: boolean;
  onAnswer: (classification: string, done: string) => void;
}): JSX.Element {
  const { proposal } = props;
  const { t, valueLabel } = useI18n();
  const keep = proposal.from ?? props.current;
  const grantLabel = t("ask.grant", {
    to: valueLabel("classification", proposal.to),
  });
  return (
    <div className="proposed-changes">
      <strong>
        {t("ask.level", {
          from: valueLabel("classification", keep ?? "—"),
          to: valueLabel("classification", proposal.to),
        })}
      </strong>
      {proposal.reason ? <p className="rel-hint">{proposal.reason}</p> : null}
      <p className="rel-hint">{t("ask.levelHint")}</p>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={props.busy}
          onClick={() => props.onAnswer(proposal.to, grantLabel)}
        >
          {grantLabel}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={props.busy || !keep}
          onClick={() => {
            if (!keep) return;
            props.onAnswer(keep, t("ask.refuse", { keep: valueLabel("classification", keep) }));
          }}
        >
          {t("ask.refuse", { keep: valueLabel("classification", keep ?? "?") })}
        </button>
      </div>
    </div>
  );
}

/**
 * The inbox entry of this file, if it waits in one (list_inbox). Asked
 * of the server rather than read off the path: the server's rule
 * (`isInboxFile`) stays the only one. Null adapter: not asked.
 */
function useInboxEntry(adapter: Adapter | null, file: string): { file: string; proposed_location?: string } | null {
  const [entry, setEntry] = useState<{ file: string; proposed_location?: string } | null>(null);
  useEffect(() => {
    setEntry(null);
    if (!adapter) return;
    let cancelled = false;
    void adapter
      .callTool("list_inbox", {})
      .then((res) => {
        if (cancelled || res.isError) return;
        const list = res.structuredContent?.inbox as { file: string; proposed_location?: string }[] | undefined;
        setEntry(list?.find((e) => e.file === file) ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [adapter, file]);
  return entry;
}
