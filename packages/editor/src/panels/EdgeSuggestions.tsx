import { type JSX, useEffect, useId, useRef, useState } from "react";

import { type Adapter, errorReason, errorText, type RelationView, type ToolResult } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import type { EdgeSuggestionItem, EdgeSuggestions } from "../lib/use-edge-suggestions.js";
import { type ResolveChoice, ResolveContradiction } from "./EdgeForms.js";

/**
 * Edges a language model suggests (ADR 0085, ADR 0087). The list holds only
 * what the person may decide: she may confirm at the section that would
 * own the edge and may read both. «Accept» sets the edge through
 * set_relation and confirms it through settle_relation, with their role
 * rules, then takes the suggestion off the list; «Reject» only takes it
 * off. A suggestion the model named an exception or «both hold» for is a
 * contradiction to resolve: «Resolve…» opens the form with that outcome
 * chosen (ADR 0087, point 3).
 * A refused edge leaves the suggestion where it is.
 */

export const keyOf = (i: EdgeSuggestionItem): string => `${i.from.section_id}|${i.to.section_id}|${i.rel}`;

/**
 * Edges without a role, or with the role `related`, say nothing about
 * which text holds (ADR 0048, point 3; ADR 0086): only these are accepted
 * several at once. The others are decided one by one.
 */
export const plainItem = (i: EdgeSuggestionItem): boolean =>
  !i.resolve_as && (i.role === undefined || i.role === "related");

/** What the model named: for a contradiction to resolve, the exception or «both hold». */
export const shownRel = (i: EdgeSuggestionItem): string => i.resolve_as?.rel ?? i.rel;

/** Whether the line offers «Resolve…» instead of «Accept». */
export const resolvesItem = (i: EdgeSuggestionItem): boolean => Boolean(i.resolve_as) || i.role === "contradiction";

export function EdgeSuggestionsWindow(props: {
  adapter: Adapter;
  open: boolean;
  onClose: () => void;
  suggestions: EdgeSuggestions;
  /** After a decision: the list and the start page ask again. */
  onDecided: () => void;
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: props.onClose });
  const decision = useSuggestionDecision(props.adapter, props.onDecided);
  const show = useAreaDisplay(props.adapter);
  const items = props.suggestions.items;
  // Grouped by the bundle of the section that would own the edge: whoever
  // confirms there decides them (ADR 0087, point 11).
  const groups = new Map<string, EdgeSuggestionItem[]>();
  for (const i of items) groups.set(i.bundle, [...(groups.get(i.bundle) ?? []), i]);
  return (
    <ActionModal open={props.open} onClose={props.onClose} labelledBy={titleId} wide>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
      <div className="dialog suggestions" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("es.title")}
        </div>
        <p className="meta">{t("es.lead", { days: props.suggestions.days })}</p>
        {items.length === 0 && <p className="if-empty">{t("es.empty")}</p>}
        {[...groups.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([bundle, list]) => (
            <SuggestionGroup
              key={bundle}
              adapter={props.adapter}
              label={show.place(bundle)}
              items={list}
              decision={decision}
              onOpen={props.onOpen}
            />
          ))}
        {decision.refusal && (
          <p className="meta warn" role="alert">
            {decision.refusal}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn-primary" data-safe="" onClick={props.onClose}>
            {t("es.close")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}

/** One bundle's suggestions: opened and closed, with «accept all without a role». */
function SuggestionGroup(props: {
  adapter: Adapter;
  label: string;
  items: EdgeSuggestionItem[];
  decision: Decision;
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  const plain = props.items.filter(plainItem);
  const busy = props.decision.busy !== null;
  return (
    <div className="es-group" data-testid="suggestion-group">
      <button
        type="button"
        className="linkish es-group-head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "▾" : "▸"} <b>{props.label}</b> <span className="meta">({props.items.length})</span>
      </button>
      {open && (
        <div id={bodyId}>
          {plain.length > 0 && (
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => void props.decision.acceptAll(plain)}
            >
              {t("es.acceptAll", { count: plain.length })}
            </button>
          )}
          <ul className="ep-list">
            {props.items.map((i) => (
              <li
                key={keyOf(i)}
                className={`ep-item${props.decision.failed[keyOf(i)] ? " failed" : ""}`}
                data-testid="edge-suggestion"
              >
                <SuggestionLine
                  adapter={props.adapter}
                  item={i}
                  decision={props.decision}
                  onOpen={props.onOpen}
                  withFrom
                  resolveInline
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export interface Decision {
  busy: string | null;
  refusal: string | null;
  /** Lines «accept all» could not take, with the reason, by `keyOf`. */
  failed: Record<string, string>;
  decide: (i: EdgeSuggestionItem, outcome: "accepted" | "rejected") => Promise<void>;
  acceptAll: (items: EdgeSuggestionItem[]) => Promise<void>;
  /** After the contradiction was resolved: the suggestion off the list. */
  resolved: (i: EdgeSuggestionItem) => Promise<void>;
  /** A refusal from elsewhere (the form «Resolve…»), shown with the others. */
  fail: (message: string) => void;
}

/** Deciding, the same in the window, in the box on the note and when confirming. */
export function useSuggestionDecision(adapter: Adapter, onDecided: () => void): Decision {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [failed, setFailed] = useState<Record<string, string>>({});
  /**
   * A refusal of the log's own tool. A suggestion a better one took the
   * place of says so, and the list is asked again.
   */
  const refused = (res: ToolResult): void => {
    if (errorReason(res) === "suggestion_withdrawn") {
      setRefusal(t("es.withdrawn"));
      onDecided();
      return;
    }
    setRefusal(serverMessage(res, t("es.failed")));
  };
  const settle = async (i: EdgeSuggestionItem, decision: "accept" | "reject"): Promise<boolean> => {
    const res = await adapter.callTool("settle_edge_suggestion", {
      from_section_id: i.from.section_id,
      to_section_id: i.to.section_id,
      rel: i.rel,
      decision,
    });
    if (res.isError) {
      refused(res);
      return false;
    }
    return true;
  };
  const decide = async (i: EdgeSuggestionItem, outcome: "accepted" | "rejected"): Promise<void> => {
    setBusy(keyOf(i));
    setRefusal(null);
    try {
      if (outcome === "accepted") {
        const edge = {
          file: i.from.file,
          section_id: i.from.section_id,
          rel: i.rel,
          target: `${i.to.file}#${i.to.section_id}`,
        };
        const set = await adapter.callTool("set_relation", { ...edge, note: i.note });
        if (set.isError) {
          setRefusal(serverMessage(set, t("es.failed")));
          return;
        }
        if (set.structuredContent?.exists !== true) {
          const confirmed = await adapter.callTool("settle_relation", { ...edge, decision: "confirm" });
          if (confirmed.isError) {
            setRefusal(serverMessage(confirmed, t("es.failed")));
            return;
          }
        }
      }
      if (await settle(i, outcome === "accepted" ? "accept" : "reject")) onDecided();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const acceptAll = async (items: EdgeSuggestionItem[]): Promise<void> => {
    setBusy("all");
    setRefusal(null);
    setFailed({});
    try {
      const res = await adapter.callTool("accept_edge_suggestions", {
        suggestions: items.map((i) => ({
          from_section_id: i.from.section_id,
          to_section_id: i.to.section_id,
          rel: i.rel,
        })),
      });
      if (res.isError) {
        // All or nothing (ADR 0087): nothing was written; the lines that
        // would fail are marked with their reason.
        const failedLines =
          (res.structuredContent?.failed as
            | {
                from_section_id: string;
                to_section_id: string;
                rel: string;
                reason: string;
                params?: Record<string, string | number>;
                message: string;
              }[]
            | undefined) ?? [];
        const marks: Record<string, string> = {};
        for (const f of failedLines) {
          marks[`${f.from_section_id}|${f.to_section_id}|${f.rel}`] = serverMessage(
            {
              content: [],
              isError: true,
              structuredContent: { error: { reason: f.reason, params: f.params ?? {}, message: f.message } },
            },
            f.message,
          );
        }
        setFailed(marks);
        refused(res);
        return;
      }
      onDecided();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const resolved = async (i: EdgeSuggestionItem): Promise<void> => {
    if (await settle(i, "accept")) onDecided();
  };
  return { busy, refusal, failed, decide, acceptAll, resolved, fail: setRefusal };
}

/** The choice «Resolve…» opens with: what the model advised. */
export function resolveChoiceOf(i: EdgeSuggestionItem): ResolveChoice | undefined {
  if (i.resolve_as?.outcome === "exception") return "exception_this";
  if (i.resolve_as?.outcome === "parallel") return "parallel";
  return undefined;
}

/**
 * «Resolve…» for a suggestion: the form of EdgeForms.tsx with the outcome
 * the model advised chosen. On «Resolve» the contradiction is set first
 * (set_relation) and then resolved, as «Resolve as an exception at once»
 * does when adding an edge; over bundle borders an exception becomes a
 * request (ADR 0047). The person may choose another outcome. «The edge
 * was wrong» writes nothing and rejects the suggestion (`onRejected`), as
 * ✕ does (ADR 0087, point 3).
 */
export function ResolveSuggestion(props: {
  adapter: Adapter;
  item: EdgeSuggestionItem;
  onDone: () => void;
  onRejected: () => void;
  onCancel: () => void;
  onError: (message: string) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const i = props.item;
  const edge: RelationView = {
    rel: i.rel,
    target: `${i.to.file}#${i.to.section_id}`,
    file: i.to.file,
    section_id: i.to.section_id,
    origin: "stored",
    role: "contradiction",
    title: i.to.title,
    dangling: false,
  };
  const choice = resolveChoiceOf(i);
  return (
    <ResolveContradiction
      adapter={props.adapter}
      file={i.from.file}
      sectionId={i.from.section_id}
      thisTitle={i.from.title}
      edge={edge}
      {...(choice ? { initial: choice } : {})}
      before={async () => {
        const set = await props.adapter.callTool("set_relation", {
          file: i.from.file,
          section_id: i.from.section_id,
          rel: i.rel,
          target: edge.target,
          note: i.note,
        });
        if (set.isError) {
          props.onError(serverMessage(set, t("es.failed")));
          return false;
        }
        return true;
      }}
      onDrop={props.onRejected}
      onDone={props.onDone}
      onCancel={props.onCancel}
      onError={props.onError}
    />
  );
}

export function SuggestionLine(props: {
  adapter: Adapter;
  item: EdgeSuggestionItem;
  decision: Decision;
  onOpen: (file: string, sectionId: string) => void;
  /** In the window both sections are named; on the note only the other. */
  withFrom?: boolean;
  /**
   * «Resolve…» shows its form in the line: the line already stands in a
   * window, and in a window over a window the two focus traps hand the
   * focus back and forth without end.
   */
  resolveInline?: boolean;
}): JSX.Element {
  const { t, formatDate } = useI18n();
  const show = useAreaDisplay(props.adapter);
  const titleId = useId();
  const [resolving, setResolving] = useState(false);
  const i = props.item;
  const busy = props.decision.busy !== null;
  const failed = props.decision.failed[keyOf(i)];
  // In the line, the form replaces the button that opened it: without
  // this the focus would fall to the page, and a keyboard user would start
  // over at the top. On open it goes to the chosen outcome, on «Cancel»
  // back to «Resolve…», as a window of its own does by itself.
  const formBox = useRef<HTMLDivElement>(null);
  const resolveButton = useRef<HTMLButtonElement>(null);
  const wasResolving = useRef(false);
  useEffect(() => {
    if (!props.resolveInline) return;
    if (resolving) {
      const box = formBox.current;
      (
        box?.querySelector<HTMLElement>("input:checked") ?? box?.querySelector<HTMLElement>("input:not(:disabled)")
      )?.focus();
    } else if (wasResolving.current) {
      resolveButton.current?.focus();
    }
    wasResolving.current = resolving;
  }, [props.resolveInline, resolving]);
  const resolveForm = (
    <ResolveSuggestion
      adapter={props.adapter}
      item={i}
      onDone={() => {
        setResolving(false);
        void props.decision.resolved(i);
      }}
      onRejected={() => {
        setResolving(false);
        void props.decision.decide(i, "rejected");
      }}
      onCancel={() => setResolving(false)}
      onError={(m) => {
        setResolving(false);
        props.decision.fail(m);
      }}
    />
  );
  return (
    <>
      <div className="ep-pair">
        {props.withFrom && (
          <>
            <b>{i.from.title}</b> <span className="meta">({show.place(i.from.file)})</span>{" "}
          </>
        )}
        <span className="ep-rel">{shownRel(i)}</span> <b>{i.to.title}</b>{" "}
        <span className="meta">({show.place(i.to.file)})</span>
      </div>
      <div className="meta">{t("es.reason", { note: i.note })}</div>
      <div className="meta">{t("es.when", { date: formatDate(i.at) })}</div>
      {failed && (
        <div className="meta warn" role="note">
          {failed}
        </div>
      )}
      {props.resolveInline && resolving ? (
        <div ref={formBox}>{resolveForm}</div>
      ) : (
        <div className="ep-actions">
          {resolvesItem(i) ? (
            <button
              type="button"
              ref={resolveButton}
              className="btn-primary btn-tiny"
              disabled={busy}
              onClick={() => setResolving(true)}
            >
              {t("es.resolve")}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary btn-tiny"
              disabled={busy}
              onClick={() => void props.decision.decide(i, "accepted")}
            >
              {t("es.accept")}
            </button>
          )}
          <button
            type="button"
            className="btn-tiny"
            disabled={busy}
            onClick={() => void props.decision.decide(i, "rejected")}
          >
            {t("es.reject")}
          </button>
          {props.withFrom && (
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={() => props.onOpen(i.from.file, i.from.section_id)}
            >
              {t("es.openFrom")}
            </button>
          )}
          <button
            type="button"
            className="btn-tiny"
            disabled={busy}
            onClick={() => props.onOpen(i.to.file, i.to.section_id)}
          >
            {t("es.openTo")}
          </button>
        </div>
      )}
      {!props.resolveInline && (
        <ActionModal open={resolving} onClose={() => setResolving(false)} labelledBy={titleId} wide>
          <div id={titleId} className="sr-only">
            {t("rel.resolveTitle")}
          </div>
          {resolving && resolveForm}
        </ActionModal>
      )}
    </>
  );
}

/**
 * The box under the line of the section that would own the edge, opened
 * by its hint «edge suggested»: the other section, the type and the
 * reason, with the decision, without leaving the text being compared.
 */
export function EdgeSuggestionBox(props: {
  adapter: Adapter;
  items: EdgeSuggestionItem[];
  onDecided: () => void;
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element {
  const decision = useSuggestionDecision(props.adapter, props.onDecided);
  return (
    <div className="review-box suggestion-box" role="note" data-testid="suggestion-box">
      <ul className="heading-list">
        {props.items.map((i) => (
          <li key={keyOf(i)}>
            <SuggestionLine adapter={props.adapter} item={i} decision={decision} onOpen={props.onOpen} />
          </li>
        ))}
      </ul>
      {decision.refusal && (
        <p className="meta warn" role="alert">
          {decision.refusal}
        </p>
      )}
    </div>
  );
}
