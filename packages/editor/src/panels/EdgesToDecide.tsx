import { useId, useState } from "react";

import { errorText, type Adapter, type RelationView } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import type { EdgeSuggestionItem } from "../lib/use-edge-suggestions.js";
import { ResolveContradiction } from "./EdgeForms.js";
import {
  ResolveSuggestion,
  keyOf,
  resolvesItem,
  shownRel,
  useSuggestionDecision,
} from "./EdgeSuggestions.js";

/**
 * The edges that still need a decision, in the block «Confirm» of a
 * section (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-e669334):
 * those already in the note (proposed by an agent or a person, or a wish
 * to remove one) and the suggestions of the language model this section
 * would own. One piece for the reading view and the section in work, so
 * both send the same and refuse the same way.
 *
 * Each action works at once:
 *  - «Confirm» and ✕ «Reject»: settle_relation for an edge in the note
 *    (a rejection is kept for exactly these two texts, so nobody proposes
 *    it again); for a suggestion the same as «Accept» and «Reject» in its
 *    list. Deleting without a trace (delete_relation) is not offered;
 *  - a contradiction, and a suggestion the model named an exception or
 *    «both hold» for, gets «Resolve…» instead of «Confirm»: a confirmed
 *    open contradiction would block the confirmation of the section
 *    (assertNoOpenContradiction);
 *  - an edge without a role already in the note is confirmed with the
 *    section anyway (ADR 0048, point 3): it stands here as «confirmed
 *    with the section», without buttons.
 * «Confirm section» below confirms the section only; edges still open
 * here do not keep it from that, except an open contradiction.
 */
export function EdgesToDecide(props: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  sectionTitle: string;
  /** The edges of the note waiting for a decision (`list_relations`, `pending`). */
  pending: RelationView[];
  /** The model's suggestions this section would own. */
  suggestions: EdgeSuggestionItem[];
  /** Confirmer here (ADR 0014): without it the buttons are greyed out. */
  mayConfirm: boolean;
  /** After any decision: relations and suggestions are asked again. */
  onChanged: () => void;
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element | null {
  const { t, serverMessage } = useI18n();
  const decision = useSuggestionDecision(props.adapter, props.onChanged);
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [resolving, setResolving] = useState<RelationView | EdgeSuggestionItem | null>(null);
  const titleId = useId();
  if (props.pending.length === 0 && props.suggestions.length === 0) return null;

  const edgeKey = (r: RelationView) => `${r.rel}|${r.target}|${r.state ?? ""}`;
  /** An edge without a role, or with the role `related`: confirmed with the section. */
  const plain = (r: RelationView) => r.role === undefined || r.role === "related";
  const settle = async (r: RelationView, decision: "confirm" | "reject"): Promise<void> => {
    setBusy(edgeKey(r));
    setRefusal(null);
    try {
      const res = await props.adapter.callTool("settle_relation", {
        file: props.file,
        section_id: props.sectionId,
        rel: r.rel,
        target: r.target,
        decision,
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("rel.confirmEdgeFailed")));
        return;
      }
      props.onChanged();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const anyBusy = busy !== null || decision.busy !== null;
  const disabledTitle = props.mayConfirm ? {} : { title: t("sec.mayNotConfirm") };
  const isSuggestion = (x: RelationView | EdgeSuggestionItem): x is EdgeSuggestionItem =>
    "from" in x;

  return (
    <div className="review-box edges-to-decide" role="note" data-testid="edges-to-decide">
      <div className="eyebrow">{t("sec.decideHead")}</div>
      <ul className="decide-list">
        {props.pending.map((r) => (
          <li key={edgeKey(r)} className="decide-row">
            <div className="decide-text">
              <span>
                {r.state === "removed" ? t("sec.pendingRemove") : t("sec.pendingAdd")}{" "}
                <strong>{r.rel}</strong>{" "}
                <button
                  type="button"
                  className="linkish"
                  onClick={() => props.onOpen(r.file, r.section_id)}
                >
                  {r.title ?? r.target}
                </button>
              </span>
              {r.note && <div className="rel-note">{r.note}</div>}
            </div>
            <div className="decide-actions">
              {plain(r) ? (
                <span className="meta">{t("sec.withSection")}</span>
              ) : r.role === "contradiction" && r.state !== "removed" ? (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={anyBusy || !props.mayConfirm}
                  {...disabledTitle}
                  onClick={() => setResolving(r)}
                >
                  {t("es.resolve")}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={anyBusy || !props.mayConfirm}
                    {...disabledTitle}
                    onClick={() => void settle(r, "confirm")}
                  >
                    {t("sec.edgeConfirm")}
                  </button>
                  <button
                    type="button"
                    className="btn-tiny"
                    disabled={anyBusy || !props.mayConfirm}
                    aria-label={t("sec.edgeReject")}
                    title={props.mayConfirm ? t("sec.edgeReject") : t("sec.mayNotConfirm")}
                    onClick={() => void settle(r, "reject")}
                  >
                    ✕
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
        {props.suggestions.map((i) => (
          <li key={keyOf(i)} className="decide-row" data-testid="decide-suggestion">
            <div className="decide-text">
              <span>
                {t("sec.suggested")} <strong>{shownRel(i)}</strong>{" "}
                <button
                  type="button"
                  className="linkish"
                  onClick={() => props.onOpen(i.to.file, i.to.section_id)}
                >
                  {i.to.title}
                </button>
              </span>
              <div className="rel-note">{t("es.reason", { note: i.note })}</div>
              {decision.failed[keyOf(i)] && (
                <div className="meta warn">{decision.failed[keyOf(i)]}</div>
              )}
            </div>
            <div className="decide-actions">
              {resolvesItem(i) ? (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={anyBusy}
                  onClick={() => setResolving(i)}
                >
                  {t("es.resolve")}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={anyBusy}
                  onClick={() => void decision.decide(i, "accepted")}
                >
                  {t("sec.edgeConfirm")}
                </button>
              )}
              <button
                type="button"
                className="btn-tiny"
                disabled={anyBusy}
                aria-label={t("sec.edgeReject")}
                title={t("sec.edgeReject")}
                onClick={() => void decision.decide(i, "rejected")}
              >
                ✕
              </button>
            </div>
          </li>
        ))}
      </ul>
      {(refusal ?? decision.refusal) && (
        <p className="meta warn" role="alert">
          {refusal ?? decision.refusal}
        </p>
      )}
      <ActionModal
        open={resolving !== null}
        onClose={() => setResolving(null)}
        labelledBy={titleId}
        wide
      >
        <div id={titleId} className="sr-only">
          {t("rel.resolveTitle")}
        </div>
        {resolving &&
          (isSuggestion(resolving) ? (
            <ResolveSuggestion
              adapter={props.adapter}
              item={resolving}
              onDone={() => {
                const item = resolving;
                setResolving(null);
                void decision.resolved(item);
              }}
              onRejected={() => {
                const item = resolving;
                setResolving(null);
                void decision.decide(item, "rejected");
              }}
              onCancel={() => setResolving(null)}
              onError={(m) => {
                setResolving(null);
                setRefusal(m);
              }}
            />
          ) : (
            <ResolveContradiction
              adapter={props.adapter}
              file={props.file}
              sectionId={props.sectionId}
              thisTitle={props.sectionTitle}
              edge={resolving}
              onDone={() => {
                setResolving(null);
                props.onChanged();
              }}
              onCancel={() => setResolving(null)}
              onError={(m) => {
                setResolving(null);
                setRefusal(m);
              }}
            />
          ))}
      </ActionModal>
    </div>
  );
}
