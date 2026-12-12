import { useId, useState } from "react";

import { errorText, type Adapter } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import type { EdgeSuggestionItem, EdgeSuggestions } from "../lib/use-edge-suggestions.js";

/**
 * Edges a language model suggests (ADR 0085). The list holds only what
 * the person may decide: she may confirm at the section that would own
 * the edge and may read both. «Accept» sets the edge through set_relation
 * and confirms it through settle_relation, with their role rules, then
 * takes the suggestion off the list; «Reject» only takes it off. Both for
 * everyone; a refused edge leaves the suggestion where it is.
 */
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
  const items = props.suggestions.items;
  return (
    <ActionModal open={props.open} onClose={props.onClose} labelledBy={titleId} wide>
      <div className="dialog suggestions" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("es.title")}
        </div>
        <p className="meta">{t("es.lead", { days: props.suggestions.days })}</p>
        {items.length === 0 && <p className="if-empty">{t("es.empty")}</p>}
        {items.length > 0 && (
          <ul className="ep-list">
            {items.map((i) => (
              <li key={keyOf(i)} className="ep-item" data-testid="edge-suggestion">
                <SuggestionLine
                  adapter={props.adapter}
                  item={i}
                  decision={decision}
                  onOpen={props.onOpen}
                  withFrom
                />
              </li>
            ))}
          </ul>
        )}
        {decision.refusal && (
          <p className="meta warn" role="alert">
            {decision.refusal}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn-primary" data-safe="" onClick={props.onClose}>
            {t("es.close")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}

const keyOf = (i: EdgeSuggestionItem): string =>
  `${i.from.section_id}|${i.to.section_id}|${i.rel}`;

interface Decision {
  busy: string | null;
  refusal: string | null;
  decide: (i: EdgeSuggestionItem, outcome: "accepted" | "rejected") => Promise<void>;
}

/** Deciding, the same in the window and in the box on the note. */
function useSuggestionDecision(adapter: Adapter, onDecided: () => void): Decision {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const decide = async (
    i: EdgeSuggestionItem,
    outcome: "accepted" | "rejected",
  ): Promise<void> => {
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
        const confirmed = await adapter.callTool("settle_relation", { ...edge, decision: "confirm" });
        if (confirmed.isError) {
          setRefusal(serverMessage(confirmed, t("es.failed")));
          return;
        }
      }
      const res = await adapter.callTool("settle_edge_suggestion", {
        from_section_id: i.from.section_id,
        to_section_id: i.to.section_id,
        rel: i.rel,
        decision: outcome === "accepted" ? "accept" : "reject",
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("es.failed")));
        return;
      }
      onDecided();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return { busy, refusal, decide };
}

function SuggestionLine(props: {
  adapter: Adapter;
  item: EdgeSuggestionItem;
  decision: Decision;
  onOpen: (file: string, sectionId: string) => void;
  /** In the window both sections are named; on the note only the other. */
  withFrom?: boolean;
}): JSX.Element {
  const { t, formatDate } = useI18n();
  const show = useAreaDisplay(props.adapter);
  const i = props.item;
  const busy = props.decision.busy !== null;
  return (
    <>
      <div className="ep-pair">
        {props.withFrom && (
          <>
            <b>{i.from.title}</b> <span className="meta">({show.place(i.from.file)})</span>{" "}
          </>
        )}
        <span className="ep-rel">{i.rel}</span> <b>{i.to.title}</b>{" "}
        <span className="meta">({show.place(i.to.file)})</span>
      </div>
      <div className="meta">{t("es.reason", { note: i.note })}</div>
      <div className="meta">{t("es.when", { date: formatDate(i.at) })}</div>
      <div className="ep-actions">
        <button
          className="btn-primary btn-tiny"
          disabled={busy}
          onClick={() => void props.decision.decide(i, "accepted")}
        >
          {t("es.accept")}
        </button>
        <button
          className="btn-tiny"
          disabled={busy}
          onClick={() => void props.decision.decide(i, "rejected")}
        >
          {t("es.reject")}
        </button>
        {props.withFrom && (
          <button
            className="btn-tiny"
            disabled={busy}
            onClick={() => props.onOpen(i.from.file, i.from.section_id)}
          >
            {t("es.openFrom")}
          </button>
        )}
        <button
          className="btn-tiny"
          disabled={busy}
          onClick={() => props.onOpen(i.to.file, i.to.section_id)}
        >
          {t("es.openTo")}
        </button>
      </div>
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
