import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type JSX,
} from "react";
import {
  errorText,
  type Adapter,
  type NoteView,
  type RelationView,
  type RelationsView,
  type SearchHit,
} from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { ALLOWED, useBundleRights, useRightsLookup } from "../lib/bundle-rights.js";
import { Icon } from "../lib/icons.js";
import { jumpIntoView } from "../lib/ui/use-quick-return.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import {
  contradictionTypes,
  loadRelationTerms,
  type RelationTerm,
  type TargetSearch,
} from "../lib/edges.js";
import {
  AddRelation,
  EdgeNoteEditor,
  ResolveContradiction,
} from "./EdgeForms.js";
import { RequestException } from "./ExceptionForms.js";

/**
 * «Zusammenhang»: every edge of the section in work, from `list_relations`
 * (typed edges stored once at their owner, the rest computed; edges other
 * sections own come from the index as incoming).
 *
 * Collapsed by default; collapsed, it only names what needs action:
 * contradictions, supersessions and edge changes awaiting review.
 *
 * Groups when open:
 *   Structure        parent / child / prev / next / sibling, derived from the
 *                    heading levels and read-only.
 *   Mentions         links in this section's body.
 *   Inward mentions  sections that link here.
 *   Curated edges    set by a human or an agent; the only removable ones.
 *                    Each may carry a note (why the two belong together),
 *                    shown under it at both ends and changed at the owner.
 *   Similar          index neighbours, not edges.
 *
 * The similarity lookup only runs while the block is open (concept A5), since
 * each `search_knowledge` call is logged as a delivery. Whether editor reads
 * should count as deliveries is open.
 */
export interface RelationsPanelProps {
  adapter: Adapter;
  note: NoteView;
  activeSectionId: string | null;
  onJump: (file: string, sectionId: string) => void;
  onMutated: () => void;
  onError: (message: string) => void;
  /** Test seam and deep link: render expanded without a click. */
  initiallyOpen?: boolean;
  /** Controlled mode: the host passes the `list_relations` result it already loaded. */
  view?: RelationsView | null;
  reload?: () => Promise<void>;
  /** Incremented by «Add edge»; opens the block with the form. */
  addRequest?: number;
  /** Finds the sections to pick a target from (the server, Schritt 10). */
  targets?: TargetSearch;
  /** Hints that are not errors. */
  onInfo?: (message: string) => void;
  /**
   * Opens the block and brings it into view; `resolve` also opens «Resolve…»
   * at the first open contradiction. Sent once when the section is taken
   * into work from the reading view by «Whole context…» or «Resolve…»:
   * the resolve form lives here, so the way there must land
   * here, not at the top of the section.
   */
  request?: "open" | "resolve";
}

const STRUCTURAL = ["parent", "child", "prev", "next", "sibling"];
/** Until the bundles are read: one function, so a form's effect does not run again on each render. */
const allowedEverywhere = (): typeof ALLOWED => ALLOWED;
const MENTION_RELS = ["mentions", "mentioned_by"];

export function RelationsPanel(props: RelationsPanelProps): JSX.Element {
  const { note, activeSectionId } = props;
  const { t, valueLabel, serverMessage } = useI18n();
  const active = note.sections.find((s) => s.id === activeSectionId);
  const controlled = props.view !== undefined;

  const [open, setOpen] = useState(props.initiallyOpen ?? false);
  const [ownView, setOwnView] = useState<RelationsView | null>(null);
  const [neighbours, setNeighbours] = useState<SearchHit[]>([]);
  const [adding, setAdding] = useState(false);
  // The structural edges stay closed until asked for (ADR 0087).
  const [showStructure, setShowStructure] = useState(false);
  /** «Ausnahme beantragen…» is open (E3b). */
  const [requesting, setRequesting] = useState(false);
  const [terms, setTerms] = useState<RelationTerm[]>([]);
  /** The edge whose note is being edited (`edgeKey`). */
  const [editing, setEditing] = useState<string | null>(null);
  const view = controlled ? (props.view ?? null) : ownView;
  const root = useRef<HTMLDivElement>(null);
  const addTitleId = useId();
  const requestTitleId = useId();
  /** `resolve` was asked for and waits for the edges and terms to arrive. */
  const [resolveWanted, setResolveWanted] = useState(
    props.request === "resolve",
  );

  // Only on mount: the request belongs to the taking that made it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on mount: the request belongs to the taking that made it.
  useEffect(() => {
    if (!props.request) return;
    setOpen(true);
    // After the app's own scroll to the section (80 ms, App.tsx scrollTo).
    const timer = window.setTimeout(
      () => jumpIntoView(root.current, { behavior: "smooth", block: "center" }),
      200,
    );
    return () => window.clearTimeout(timer);
  }, []);

  // The relation terms: for the type list, and to know which type means a
  // contradiction (also while collapsed, for the count in the head). Not a
  // delivery, unlike search_knowledge.
  useEffect(() => {
    let cancelled = false;
    void loadRelationTerms(props.adapter).then((x) => {
      if (!cancelled) setTerms(x);
    });
    return () => {
      cancelled = true;
    };
  }, [props.adapter]);

  useEffect(() => {
    if (props.addRequest) {
      setOpen(true);
      setAdding(true);
    }
  }, [props.addRequest]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the section id: a reload of the note gives `active` a new object, and the relations would be asked again each time. `props.onError` may be an inline function.
  const loadOwn = useCallback(async (): Promise<void> => {
    if (!active) {
      setOwnView(null);
      return;
    }
    try {
      const res = await props.adapter.callTool("list_relations", {
        file: note.file,
        section_id: active.id,
      });
      if (res.isError) return;
      setOwnView(res.structuredContent as unknown as RelationsView);
    } catch (e) {
      props.onError(errorText(e));
    }
  }, [active?.id, note.file]);

  const reload = useCallback(async (): Promise<void> => {
    if (controlled) await props.reload?.();
    else await loadOwn();
  }, [controlled, props.reload, loadOwn]);

  useEffect(() => {
    if (!controlled) void loadOwn();
  }, [controlled, loadOwn]);

  // The neighbours of the text as stored: asked again for another section
  // and when its saved title or text changed, not on a reload of the note
  // that leaves them as they were (a reload gives `active` a new object).
  const { adapter } = props;
  const activeId = active?.id;
  const activeTitle = active?.title;
  const activeBody = active?.body;
  useEffect(() => {
    let cancelled = false;
    async function run(): Promise<void> {
      if (activeId === undefined || !open) {
        setNeighbours([]);
        return;
      }
      try {
        // Not search_knowledge: that is the agents' search, with reranker
        // and a line in the log of deliveries; a person reading is no
        // delivery (ADR 0075).
        const res = await adapter.callTool("similar_sections", {
          query: `${activeTitle} ${activeBody}`.slice(0, 500),
          except: { file: note.file, section_id: activeId },
          limit: 6,
        });
        if (res.isError) return;
        const hits =
          (res.structuredContent?.hits as SearchHit[] | undefined) ?? [];
        const isSelf = (h: SearchHit): boolean =>
          h.file === note.file && h.section_id === activeId;
        if (!cancelled) setNeighbours(hits.filter((h) => !isSelf(h)));
      } catch {
        // The index is optional; no neighbours is not worth an error.
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [adapter, activeId, activeTitle, activeBody, note.file, open]);

  // Confirming an edge (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-cb5d03b,
  // C4): a person who may confirm where the edge is stored decides the
  // proposal with settle_relation (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0).
  // She reads both ends, or
  // the server would not have listed it to her. Offered only where she may
  // confirm: elsewhere the server refuses.
  const rights = useBundleRights(props.adapter, note.file);
  const lookup = useRightsLookup(props.adapter);
  async function confirmEdge(r: RelationView): Promise<void> {
    if (!active) return;
    try {
      const res = await props.adapter.callTool("settle_relation", {
        file: note.file,
        section_id: active.id,
        rel: r.rel,
        target: r.target,
        decision: "confirm",
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("rel.confirmEdgeFailed")));
        return;
      }
      await reload();
      props.onMutated();
    } catch (e) {
      props.onError(errorText(e));
    }
  }

  /**
   * A confirmed edge removed with delete_relation is only a removal wish
   * (ADR 0048, point 2: writing is not judging). Where the person may
   * confirm at the owner, the same click grants it with settle_relation;
   * otherwise it waits for someone who may.
   */
  async function grantRemoval(
    res: { structuredContent?: Record<string, unknown> },
    owner: { file: string; sectionId: string; rel: string },
    mayConfirm: boolean,
  ): Promise<void> {
    if (!mayConfirm) return;
    const target = res.structuredContent?.target;
    const edges = res.structuredContent?.edges as { type: string; to: string; state?: string }[] | undefined;
    if (typeof target !== "string") return;
    if (!edges?.some((e) => e.type === owner.rel && e.to === target && e.state === "removed")) return;
    const done = await props.adapter.callTool("settle_relation", {
      file: owner.file,
      section_id: owner.sectionId,
      rel: owner.rel,
      target,
      decision: "reject",
    });
    if (done.isError) {
      props.onError(
        t("rel.removalWaits", { reason: serverMessage(done, t("rel.removeFailed")) }),
      );
    }
  }

  async function removeEdge(r: RelationView): Promise<void> {
    if (!active) return;
    try {
      const res = await props.adapter.callTool("delete_relation", {
        file: note.file,
        section_id: active.id,
        rel: r.rel,
        target: r.target,
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("rel.removeFailed")));
        return;
      }
      await grantRemoval(
        res,
        { file: note.file, sectionId: active.id, rel: r.rel },
        rights.mayConfirm && rights.signedIn,
      );
      await reload();
      props.onMutated();
    } catch (e) {
      props.onError(errorText(e));
    }
  }

  /**
   * Removes an edge that another section holds and that points here
   * («im Notfall» — otherwise such an edge could only be removed
   * over there). The same tool and rules as at the owner: a proposal goes
   * at once, a confirmed edge where the person may confirm there too
   * (ADR 0048, point 2); nothing is reopened.
   */
  /**
   * Whether removing this incoming edge takes it away at once (ADR 0048,
   * point 2): a proposal goes at once; a confirmed edge only when the
   * person may confirm at its owner, since the editor then settles the
   * removal wish right away (grantRemoval). Otherwise a removal wish waits
   * there. Unknown rights (still loading) count as «waits», so the question
   * never promises a removal that does not happen.
   */
  function removesAtOnce(r: RelationView): boolean {
    if (r.state === "proposed") return true;
    const there = lookup?.(r.file);
    return there?.mayConfirm === true && there.signedIn === true;
  }

  async function removeIncoming(r: RelationView): Promise<void> {
    if (!active) return;
    try {
      const res = await props.adapter.callTool("delete_relation", {
        file: r.file,
        section_id: r.section_id,
        rel: r.rel,
        target: `${note.file}#${active.id}`,
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("rel.removeFailed")));
        return;
      }
      const there = lookup?.(r.file);
      await grantRemoval(
        res,
        { file: r.file, sectionId: r.section_id, rel: r.rel },
        there?.mayConfirm === true && there.signedIn === true,
      );
      await reload();
      props.onMutated();
    } catch (e) {
      props.onError(errorText(e));
    }
  }

  // «Resolve…» from the reading view: open the form at the first open
  // contradiction once the edges are here. Recognised as in the list below:
  // by role, or by a contradiction type of the vocabulary.
  useEffect(() => {
    if (!resolveWanted || !view) return;
    const types = contradictionTypes(terms);
    const first = view.relations.find(
      (r) =>
        (r.role === "contradiction" || types.includes(r.rel)) &&
        r.in_force !== false &&
        r.state !== "removed" &&
        !r.dangling,
    );
    if (!first && terms.length === 0) return; // the terms may still come
    setResolveWanted(false);
    if (first) setEditing(`resolve\u0000${edgeKey(first)}`);
  }, [resolveWanted, view, terms]);

  if (!active) {
    return <div className="empty">{t("rel.select")}</div>;
  }

  const relations = view?.relations ?? [];
  const structure = relations.filter((r) => STRUCTURAL.includes(r.rel));
  const mentions = relations.filter((r) => r.rel === "mentions");
  const inward = relations.filter((r) => r.rel === "mentioned_by");
  const curated = relations.filter(
    (r) => !STRUCTURAL.includes(r.rel) && !MENTION_RELS.includes(r.rel),
  );
  const pending = view?.pending ?? [];
  const contraTypes = contradictionTypes(terms);
  const isContraEdge = (r: RelationView): boolean =>
    r.role === "contradiction" || contraTypes.includes(r.rel);
  // A contradiction between two rules that each hold only in their own
  // bundle is none (ADR 0036): not counted, not marked; it can still be
  // resolved (as «both hold», or dropped). One that blocks only the other
  // side (ADR 0049, `blocks: false`) is not counted here either; it says
  // so under the edge, and can still be resolved from here.
  const isContra = (r: RelationView): boolean =>
    isContraEdge(r) && r.in_force !== false && r.blocks !== false;
  const contradictions = relations.filter(isContra).length;
  const superseded =
    active.state.validity === "superseded" ||
    relations.some((r) => r.rel === "superseded_by");
  const notable = contradictions > 0 || superseded || pending.length > 0;

  // «Ausnahme beantragen…» (ADR 0047; E3b, Entscheide 5, 13 and 14):
  // without maintainer here not offered; without confirmer or without a
  // person (neither signed in nor single-person mode) greyed out, with the
  // reason; a section without a level counts as secret (fail-closed) and
  // gets a hint instead. Only where the vocabulary has an exception type.
  const hasExceptionType = terms.some((x) => x.role === "exception");
  const unclassifiedOrSecret = (active.state.classification ?? "secret") === "secret";
  const askBlocked = !rights.signedIn
    ? t("exc.needsPerson")
    : !rights.mayConfirm
      ? t("exc.needsConfirmer", { groups: rights.confirmers.join(", ") || "—" })
      : null;

  const notReadable = view?.not_readable ?? [];

  return (
    <div className={`related${notable || open ? "" : " plain"}`} ref={root}>
      <button
        type="button"
        className="relhead"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`chev${open ? " open" : ""}`}>
          <Icon name="chev" size={12} />
        </span>
        {t("rel.title")}
        {contradictions > 0 && (
          <span className="rc">
            {" "}
            · {t("rel.contra", { count: contradictions })}
          </span>
        )}
        {superseded && <span className="rc"> · {t("rel.superseded")}</span>}
        {pending.length > 0 && (
          <span className="rel-badge" title={t("rel.pendingHead")}>
            {t("rel.pending", { n: pending.length })}
          </span>
        )}
      </button>

      {open && (
        <div className="relbody">
          {pending.length > 0 && (
            <div className="rel-group rel-pending">
              <div className="eyebrow">{t("rel.pendingHead")}</div>
              {pending.map((r) => (
                <div key={edgeKey(r)} className="rel-item meta">
                  {r.state === "removed"
                    ? t("rel.removalOf")
                    : r.confirmation === "lapsed"
                      ? t("rel.lapsedOf")
                      : t("rel.newEdge")}
                  {r.rel} → {r.title ?? r.target}
                  {r.note && <div className="rel-note">{r.note}</div>}
                </div>
              ))}
            </div>
          )}

          {/* Order: what people curated first, then
              who points here, then this text's own mentions, the index's
              guesses, and the structure from the headings last. */}
          <RelationGroup
            title={t("rel.curated")}
            items={curated}
            selfTitle={active.title}
            onJump={props.onJump}
            onRemove={removeEdge}
            onRemoveIncoming={removeIncoming}
            removesAtOnce={removesAtOnce}
            {...(rights.mayConfirm && rights.signedIn ? { onConfirm: confirmEdge } : {})}
            warnTypes={contraTypes}
            onEditNote={(r) => setEditing(edgeKey(r))}
            isContradiction={isContraEdge}
            onResolve={(r) => setEditing(`resolve\u0000${edgeKey(r)}`)}
            // The forms open as modal windows (ActionModal.tsx). The
            // window names the edge, since the list is behind it.
            renderEditor={(r) =>
              editing === `resolve\u0000${edgeKey(r)}` ? (
                <ActionModal
                  open
                  onClose={() => setEditing(null)}
                  label={t("rel.resolveTitle")}
                  wide
                >
                  <ResolveContradiction
                    adapter={props.adapter}
                    file={note.file}
                    sectionId={active.id}
                    thisTitle={active.title}
                    edge={r}
                    onDone={() => {
                      setEditing(null);
                      void reload();
                      props.onMutated();
                    }}
                    onCancel={() => setEditing(null)}
                    onError={props.onError}
                  />
                </ActionModal>
              ) : editing === edgeKey(r) ? (
                <ActionModal
                  open
                  onClose={() => setEditing(null)}
                  label={t("rel.noteEditHead")}
                >
                  <div className="dialog-title">{t("rel.noteEditHead")}</div>
                  <div className="am-context">
                    {active.title} — {r.rel} → {r.title ?? r.target}
                  </div>
                  <EdgeNoteEditor
                    adapter={props.adapter}
                    file={note.file}
                    sectionId={active.id}
                    edge={r}
                    askReview={
                      active.derived.trust === "confirmed" ||
                      r.trust === "confirmed"
                    }
                    onDone={() => {
                      setEditing(null);
                      void reload();
                      props.onMutated();
                    }}
                    onCancel={() => setEditing(null)}
                    onError={props.onError}
                  />
                </ActionModal>
              ) : null
            }
          />
          {/* An edge may point into any bundle (ADR 0017). What the person may not read is left out by the
              server; that there is more is said here, by type and number,
              so the list is not taken for complete. */}
          {notReadable.length > 0 && (
            <div className="rel-item meta rel-not-readable">
              {t("rel.notReadable", {
                count: notReadable.reduce((n, x) => n + x.count, 0),
                types: notReadable.map((x) => x.rel).join(", "),
              })}
              {/* ADR 0036: a contradiction among them
                  may block confirming this section, and the person cannot
                  see it here. Says who can resolve it, nothing of the
                  other end (the server names nothing of it either). */}
              {notReadable.some((x) => contraTypes.includes(x.rel)) && (
                <div className="rel-not-readable-contradiction">
                  {t("rel.notReadableContradiction")}
                </div>
              )}
            </div>
          )}
          {/* Adding sits with the curated edges it adds to. */}
          <div className="relfoot">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setAdding(true)}
            >
              {t("rel.add")}
            </button>
            {hasExceptionType && rights.mayChange && props.targets && (
              unclassifiedOrSecret ? (
                <span className="meta exc-secret" data-testid="exception-secret-hint">
                  {t("exc.secretHint")}
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={askBlocked !== null}
                    title={askBlocked ?? t("exc.requestTitle")}
                    onClick={() => setRequesting(true)}
                  >
                    {t("exc.request")}
                  </button>
                  {askBlocked && <span className="meta exc-blocked">{askBlocked}</span>}
                </>
              )
            )}
          </div>

          {props.targets && (
            <ActionModal
              open={requesting}
              onClose={() => setRequesting(false)}
              labelledBy={requestTitleId}
              wide
            >
              <div className="dialog-title" id={requestTitleId}>
                {t("exc.requestHead")}
              </div>
              <div className="am-context">{active.title}</div>
              <RequestException
                adapter={props.adapter}
                file={note.file}
                sectionId={active.id}
                ownBundle={rights.bundle}
                targets={props.targets}
                rightsOf={lookup ?? allowedEverywhere}
                onDone={() => {
                  setRequesting(false);
                  void reload();
                  props.onMutated();
                }}
                onCancel={() => setRequesting(false)}
                onError={props.onError}
              />
            </ActionModal>
          )}

          {/* A modal window. */}
          <ActionModal
            open={adding}
            onClose={() => setAdding(false)}
            labelledBy={addTitleId}
            wide
          >
            <div className="dialog-title" id={addTitleId}>
              {t("rel.addTitle")}
            </div>
            <div className="am-context">{active.title}</div>
            <AddRelation
              adapter={props.adapter}
              file={note.file}
              sectionId={active.id}
              terms={terms}
              {...(props.targets ? { targets: props.targets } : {})}
              {...(props.onInfo ? { onInfo: props.onInfo } : {})}
              mayConfirm={rights.mayConfirm && rights.signedIn}
              onDone={() => {
                setAdding(false);
                void reload();
                props.onMutated();
              }}
              onError={props.onError}
            />
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-secondary"
                data-safe=""
                onClick={() => setAdding(false)}
              >
                {t("rel.cancel")}
              </button>
            </div>
          </ActionModal>

          <RelationGroup
            title={t("rel.inward")}
            hint={t("rel.inwardHint")}
            items={inward}
            onJump={props.onJump}
          />
          <RelationGroup
            title={t("rel.mentions")}
            hint={t("rel.mentionsHint")}
            items={mentions}
            onJump={props.onJump}
          />
          <div className="rel-group">
            <div className="eyebrow">{t("rel.similar")}</div>
            {neighbours.length === 0 && (
              <div className="rel-item meta">{t("rel.similarNone")}</div>
            )}
            {neighbours.map((h) => (
              <button
                type="button"
                key={`${h.file}#${h.section_id}`}
                className="relrow"
                onClick={() => props.onJump(h.file, h.section_id)}
              >
                <span className="k">{t("rel.kSimilar")}</span>
                <span>
                  <span className="t">{h.title}</span>
                  <span className="sub">
                    {valueLabel("validity", h.state.validity)} /{" "}
                    {valueLabel("reviewed", h.state.trust)}
                  </span>
                </span>
                <span className="origin">{t("rel.origin.index")}</span>
              </button>
            ))}
          </div>

          {/* The structure follows from where the sections stand (part of,
              siblings, …): computed, not set by anyone. Behind a click, so
              the edges people and agents set come first (ADR 0087,
              point 11). */}
          {structure.length > 0 && (
            <button
              type="button"
              className="linkish rel-structure-toggle"
              aria-expanded={showStructure}
              onClick={() => setShowStructure((v) => !v)}
            >
              {showStructure
                ? t("rel.structureHide")
                : t("rel.structureShow", { count: structure.length })}
            </button>
          )}
          {showStructure && (
            <RelationGroup
              title={t("rel.structure")}
              hint={t("rel.structureHint")}
              items={structure}
              onJump={props.onJump}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function RelationGroup(props: {
  title: string;
  hint?: string;
  items: RelationView[];
  onJump: (file: string, sectionId: string) => void;
  onRemove?: (r: RelationView) => Promise<void>;
  /** Confirms a proposed edge this end owns (C4); absent where she may not. */
  onConfirm?: (r: RelationView) => Promise<void>;
  /** Removes an incoming edge at its owner, after asking. */
  onRemoveIncoming?: (r: RelationView) => Promise<void>;
  /**
   * Whether that removal takes the edge away at once, or leaves a removal
   * wish at the owner; chooses the wording of the question. Absent: «waits».
   */
  removesAtOnce?: (r: RelationView) => boolean;
  /** Relation names drawn as a warning (contradictions). */
  warnTypes?: string[];
  /** Offered on edges this end owns. */
  onEditNote?: (r: RelationView) => void;
  /** The note editor under an edge, when it is open. */
  renderEditor?: (r: RelationView) => JSX.Element | null;
  /** Offered on contradictions, at either end. */
  isContradiction?: (r: RelationView) => boolean;
  /** The section in work, to say in words who wins an exception. */
  selfTitle?: string;
  onResolve?: (r: RelationView) => void;
}): JSX.Element | null {
  const { onResolve, onEditNote, onConfirm, onRemove, onRemoveIncoming } = props;
  const { t, valueLabel } = useI18n();
  /** The incoming edge whose removal is being asked about. */
  const [asking, setAsking] = useState<string | null>(null);
  if (props.items.length === 0) return null;
  const edgeDetails = (r: RelationView): string[] => {
    const details: string[] = [];
    if (r.validity) {
      details.push(
        `${valueLabel("validity", r.validity)} / ${valueLabel("reviewed", r.trust)}`,
      );
    }
    if (r.dangling) details.push(t("rel.dangling"));
    // A settled edge says nothing; an open one says what is open.
    if (r.state && r.state !== "confirmed") details.push(r.state);
    // ADR 0048, point 4: confirmed, but one of the two texts changed since.
    if (r.confirmation === "lapsed") details.push(t("rel.lapsed"));
    if (r.incoming) details.push(t("rel.incoming"));
    return details;
  };
  /**
   * The edge's name, read from this section. An outgoing edge reads as
   * written («ausnahme von» Lange Strecken). An incoming one goes by the
   * vocabulary's name for that end (ADR 0044): «gilt mit Ausnahme von»
   * Anreise. «ausnahme von» there would read as «this is an exception to
   * Anreise».
   * «← term» is left only for an edge whose term the
   * vocabulary does not have.
   */
  const label = (r: RelationView): string => {
    const name = r.rel.replace(/_/g, " ");
    if (!r.incoming) return name;
    return r.reverse ?? t("rel.kIncoming", { rel: name });
  };
  /** Who wins a decided exception, in words (docs/entwurf/vorrang.md#tfx-1e284a9). */
  const winner = (r: RelationView): string | null => {
    if (r.role !== "exception" || r.state === "removed") return null;
    // Asked for, lapsed or rejected, the rule holds (ADR 0047): no winner.
    if (r.exception && r.exception.status !== "approved") return null;
    const name = r.incoming
      ? (r.title ?? r.target)
      : (props.selfTitle ?? t("rel.thisSection"));
    return t("rel.winsHere", { winner: name });
  };
  const isWarning = (r: RelationView): boolean =>
    r.role === "contradiction" ||
    (props.warnTypes ?? ["contradicts"]).includes(r.rel) ||
    r.rel === "superseded_by";
  const owned = (r: RelationView): boolean =>
    !r.incoming && r.state !== "removed";
  /** Removing an exception asked for, or rejected, withdraws the request (E3b, Entscheid 14). */
  const withdraws = (r: RelationView): boolean =>
    r.exception?.status === "requested" || r.exception?.status === "rejected";
  return (
    <div className="rel-group">
      <div className="eyebrow">{props.title}</div>
      {props.hint && <div className="rel-hint">{props.hint}</div>}
      {props.items.map((r) => (
        <Fragment key={edgeKey(r)}>
          <div className={`relrow-wrap${isWarning(r) ? " warn" : ""}`}>
            <button
              type="button"
              className="relrow"
              disabled={r.dangling}
              onClick={() => props.onJump(r.file, r.section_id)}
            >
              <span
                className="k"
                title={r.incoming ? t("rel.incomingTitle") : undefined}
              >
                {label(r)}
              </span>
              <span>
                <span className="t">{r.title ?? r.target}</span>
                <span className="sub">
                  {r.file}#{r.section_id}
                  {edgeDetails(r).map((detail) => ` · ${detail}`)}
                </span>
                {winner(r) && <span className="rel-wins">{winner(r)}</span>}
                {r.exception && (
                  <span
                    className={`rel-note rel-exc rel-exc-${r.exception.status}`}
                    data-testid="exception-status"
                  >
                    {t(`exc.status.${r.exception.status}` as "exc.status.requested")}
                    {r.exception.status === "rejected" && r.exception.rejected_note && (
                      <> {t("exc.rejectedBecause", { note: r.exception.rejected_note })}</>
                    )}
                    {(r.exception.status === "lapsed" || r.exception.status === "rejected") && (
                      <span className="meta rel-exc-hint">
                        {" "}
                        {t(`exc.hint.${r.exception.status}` as "exc.hint.lapsed")}
                      </span>
                    )}
                  </span>
                )}
                {r.note && <span className="rel-note">{r.note}</span>}
                {r.in_force === false && (
                  <span className="rel-note meta rel-not-in-force">
                    {t("rel.notInForce")}
                  </span>
                )}
                {r.blocks === false && (
                  <span className="rel-note meta rel-contradicted-locally">
                    {t("rel.contradictedLocally")}
                  </span>
                )}
              </span>
              {/* The stored value (stored, incoming, …) is English; shown in
                the person's language. */}
              <span className="origin">
                {t(`rel.origin.${r.origin}` as "rel.origin.stored")}
              </span>
            </button>
            {/* Only the owner's own edges can be changed here; an incoming
              edge belongs to the section it starts from. */}
            {onResolve &&
              props.isContradiction?.(r) &&
              r.state !== "removed" &&
              !r.dangling && (
                <button
                  type="button"
                  className="btn btn-small"
                  title={t("rel.resolveTitle")}
                  onClick={() => onResolve(r)}
                >
                  {t("rel.resolve")}
                </button>
              )}
            {onEditNote && owned(r) && (
              <button
                type="button"
                className="btn btn-small"
                title={t("rel.noteEditTitle")}
                onClick={() => onEditNote(r)}
              >
                {t("rel.noteEdit")}
              </button>
            )}
            {onConfirm &&
              owned(r) &&
              (r.state === "proposed" || r.confirmation === "lapsed") &&
              !r.dangling && (
              <button
                type="button"
                className="btn btn-small"
                title={t("rel.confirmEdgeTitle")}
                onClick={() => void onConfirm(r)}
              >
                {t("rel.confirmEdge")}
              </button>
            )}
            {onRemove && owned(r) && (
              <button
                type="button"
                className="btn btn-small"
                title={withdraws(r) ? t("exc.withdrawTitle") : t("rel.removeTitle")}
                onClick={() => void onRemove(r)}
              >
                {withdraws(r) ? t("exc.withdraw") : t("rel.remove")}
              </button>
            )}
            {onRemoveIncoming &&
              r.incoming &&
              r.state !== "removed" &&
              !r.dangling &&
              asking !== edgeKey(r) && (
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => setAsking(edgeKey(r))}
                >
                  {t("rel.removeIncoming")}
                </button>
              )}
          </div>
          {asking === edgeKey(r) && onRemoveIncoming && (
            // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
            <div className="rel-ask" role="group">
              <span>
                {t(
                  props.removesAtOnce?.(r)
                    ? "rel.removeIncomingAsk"
                    : "rel.removeIncomingAskWish",
                  { title: r.title ?? r.target },
                )}
              </span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  setAsking(null);
                  void onRemoveIncoming(r);
                }}
              >
                {t("rel.remove")}
              </button>
              <button type="button" className="btn btn-small" onClick={() => setAsking(null)}>
                {t("rel.cancel")}
              </button>
            </div>
          )}
          {props.renderEditor?.(r)}
        </Fragment>
      ))}
    </div>
  );
}

function edgeKey(r: RelationView): string {
  return `${r.rel}\u0000${r.target}\u0000${r.incoming ? "in" : "out"}`;
}
