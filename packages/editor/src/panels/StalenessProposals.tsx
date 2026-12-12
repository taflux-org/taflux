import { useId, useState } from "react";

import { errorText, type Adapter } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import type { Staleness, StalenessItem } from "../lib/use-staleness.js";

/**
 * «Recently created and maybe outdated» (ADR 0080): a new section whose
 * text is close to an older one. Whoever may confirm the older section
 * decides: «Mark as superseded» sets the edge (the new supersedes the
 * older) through set_relation, with its role rules; «Not outdated» takes
 * the proposal off the list. Both for everyone. Whoever created the new
 * section sees it too and may open both.
 */
export function StalenessProposals(props: {
  adapter: Adapter;
  open: boolean;
  onClose: () => void;
  staleness: Staleness;
  /** After a decision: the list and the start page ask again. */
  onDecided: () => void;
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { adapter } = props;
  const { t, formatDate } = useI18n();
  const show = useAreaDisplay(adapter);
  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: props.onClose });
  const { busy, refusal, decide } = useStalenessDecision(
    adapter,
    props.staleness.rel,
    props.onDecided,
  );

  const items = props.staleness.items;
  return (
    <ActionModal open={props.open} onClose={props.onClose} labelledBy={titleId} wide>
      <div className="dialog staleness" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("sp.title")}
        </div>
        <p className="meta">{t("sp.lead", { days: props.staleness.days })}</p>
        {items.length === 0 && <p className="if-empty">{t("sp.empty")}</p>}
        {items.length > 0 && (
          <ul className="ep-list">
            {items.map((i) => (
              <li key={keyOf(i)} className="ep-item" data-testid="staleness-proposal">
                <div className="ep-pair">
                  <b>{i.older.title}</b>{" "}
                  <span className="meta">({show.place(i.older.file)})</span>{" "}
                  <span className="ep-rel">{t("sp.mayBeOutdatedBy")}</span>{" "}
                  <b>{i.new.title}</b>{" "}
                  <span className="meta">({show.place(i.new.file)})</span>
                </div>
                <div className="meta">
                  {t("sp.when", { date: formatDate(i.at) })}
                  {i.mine ? ` · ${t("sp.mine")}` : ""}
                </div>
                <div className="ep-actions">
                  {i.may_decide && (
                    <>
                      <button
                        className="btn-primary btn-tiny"
                        disabled={busy !== null}
                        onClick={() => void decide(i, "superseded")}
                      >
                        {t("sp.supersede")}
                      </button>
                      <button
                        className="btn-tiny"
                        disabled={busy !== null}
                        onClick={() => void decide(i, "dismissed")}
                      >
                        {t("sp.dismiss")}
                      </button>
                    </>
                  )}
                  <button
                    className="btn-tiny"
                    disabled={busy !== null}
                    onClick={() => props.onOpen(i.older.file, i.older.section_id)}
                  >
                    {t("sp.openOlder")}
                  </button>
                  <button
                    className="btn-tiny"
                    disabled={busy !== null}
                    onClick={() => props.onOpen(i.new.file, i.new.section_id)}
                  >
                    {t("sp.openNew")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {refusal && (
          <p className="meta warn" role="alert">
            {refusal}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn-primary" data-safe="" onClick={props.onClose}>
            {t("sp.close")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}

const keyOf = (i: StalenessItem): string => `${i.new.section_id}|${i.older.section_id}`;

/**
 * Deciding on a proposal, the same in the window and in the box on the
 * note: «Mark as superseded» sets the edge (the new supersedes the older)
 * through set_relation, with its role rules, then takes the proposal off
 * the list; «Not outdated» only takes it off. A refused edge leaves it.
 */
function useStalenessDecision(
  adapter: Adapter,
  rel: string | null,
  onDecided: () => void,
): {
  busy: string | null;
  refusal: string | null;
  decide: (i: StalenessItem, outcome: "dismissed" | "superseded") => Promise<void>;
} {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const decide = async (
    i: StalenessItem,
    outcome: "dismissed" | "superseded",
  ): Promise<void> => {
    setBusy(keyOf(i));
    setRefusal(null);
    try {
      if (outcome === "superseded") {
        if (!rel) {
          setRefusal(t("sp.noRel"));
          return;
        }
        const edge = await adapter.callTool("set_relation", {
          file: i.new.file,
          section_id: i.new.section_id,
          rel,
          target: `${i.older.file}#${i.older.section_id}`,
        });
        if (edge.isError) {
          setRefusal(serverMessage(edge, t("sp.failed")));
          return;
        }
      }
      const res = await adapter.callTool("settle_staleness_proposal", {
        section_id: i.new.section_id,
        candidate_section_id: i.older.section_id,
        outcome,
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("sp.failed")));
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

/**
 * The box under the line of an older section on the note (ADR 0080),
 * opened by its hint «maybe outdated»: which newer section resembles it,
 * and — for whoever may confirm it — the decision, without leaving the
 * text being compared.
 */
export function StalenessBox(props: {
  adapter: Adapter;
  items: StalenessItem[];
  rel: string | null;
  onDecided: () => void;
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const show = useAreaDisplay(props.adapter);
  const { busy, refusal, decide } = useStalenessDecision(
    props.adapter,
    props.rel,
    props.onDecided,
  );
  return (
    <div className="review-box staleness-box" role="note" data-testid="staleness-box">
      <ul className="heading-list">
        {props.items.map((i) => (
          <li key={keyOf(i)}>
            {t("sp.resembles")} <b>{i.new.title}</b>{" "}
            <span className="meta">({show.place(i.new.file)})</span>
            <div className="ep-actions">
              {i.may_decide && (
                <>
                  <button
                    className="btn-primary btn-tiny"
                    disabled={busy !== null}
                    onClick={() => void decide(i, "superseded")}
                  >
                    {t("sp.supersede")}
                  </button>
                  <button
                    className="btn-tiny"
                    disabled={busy !== null}
                    onClick={() => void decide(i, "dismissed")}
                  >
                    {t("sp.dismiss")}
                  </button>
                </>
              )}
              <button
                className="btn-tiny"
                disabled={busy !== null}
                onClick={() => props.onOpen(i.new.file, i.new.section_id)}
              >
                {t("sp.openNew")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {!props.items.some((i) => i.may_decide) && (
        <p className="rel-hint">{t("sp.notYours")}</p>
      )}
      {refusal && (
        <p className="meta warn" role="alert">
          {refusal}
        </p>
      )}
    </div>
  );
}
