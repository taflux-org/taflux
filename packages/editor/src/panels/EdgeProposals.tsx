import { useCallback, useEffect, useId, useState, type JSX } from "react";

import { errorText, type Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * «Kanten zu bestätigen» from the start page (C5,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0). Not
 * in the view «Zu prüfen»: that view and its run confirm the TEXT of a
 * section, and a link there would put two acts behind one button.
 *
 * The server lists only links the person may decide (confirmer where the
 * link is stored, both ends readable) and decides with settle_relation:
 * no section goes back to review.
 */

export interface EdgeProposal {
  file: string;
  section_id: string;
  title: string;
  bundle?: string;
  rel: string;
  target: string;
  /** `lapsed`: confirmed, but one of the two texts changed since (ADR 0048). */
  state: "proposed" | "removed" | "lapsed";
  note?: string;
  target_file: string;
  target_section_id: string;
  target_title: string;
  target_bundle?: string;
}

/** One page; «Show more» asks for the next. */
const PAGE = 50;

export function EdgeProposals(props: {
  adapter: Adapter;
  open: boolean;
  onClose: () => void;
  /** After each decision: the start page counts again. */
  onDecided: () => void;
  /** «Open»: the window closes and the owning section opens. */
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { adapter } = props;
  const { t, serverMessage } = useI18n();
  const [items, setItems] = useState<EdgeProposal[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  /** From `offset` on: 0 starts over, more appends the next page. */
  const load = useCallback(
    async (offset: number) => {
      try {
        const res = await adapter.callTool("list_edge_proposals", {
          limit: PAGE,
          offset,
        });
        if (res.isError) {
          setRefusal(serverMessage(res, t("ep.loadFailed")));
          if (offset === 0) setItems([]);
          return;
        }
        const c = res.structuredContent ?? {};
        const page = (c.items as EdgeProposal[] | undefined) ?? [];
        setItems((before) => (offset === 0 || !before ? page : [...before, ...page]));
        setTotal((c.total as number | undefined) ?? 0);
      } catch (e) {
        setRefusal(errorText(e));
        if (offset === 0) setItems([]);
      }
    },
    [adapter, serverMessage, t],
  );

  useEffect(() => {
    if (!props.open) return;
    setItems(null);
    setRefusal(null);
    void load(0);
  }, [props.open, load]);

  const keyOf = (i: EdgeProposal): string =>
    `${i.file}#${i.section_id}|${i.rel}|${i.target}`;

  const decide = async (i: EdgeProposal, decision: "confirm" | "reject"): Promise<void> => {
    setBusy(keyOf(i));
    setRefusal(null);
    try {
      const res = await adapter.callTool("settle_relation", {
        file: i.file,
        section_id: i.section_id,
        rel: i.rel,
        target: i.target,
        decision,
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ep.failed")));
        return;
      }
      props.onDecided();
      // From the start: the decided link is gone, the pages shift.
      await load(0);
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: props.onClose });
  const shown = items?.length ?? 0;

  return (
    <ActionModal open={props.open} onClose={props.onClose} labelledBy={titleId} wide>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
      <div className="dialog edge-proposals" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("ep.title")}
        </div>
        <p className="meta">{t("ep.lead")}</p>

        {items === null && <p className="meta">{t("ep.loading")}</p>}
        {items !== null && items.length === 0 && !refusal && (
          <p className="if-empty">{t("ep.empty")}</p>
        )}

        {items !== null && items.length > 0 && (
          <ul className="ep-list">
            {items.map((i) => {
              const key = keyOf(i);
              const removal = i.state === "removed";
              return (
                <li key={key} className="ep-item" data-testid="edge-proposal">
                  <div className="ep-pair">
                    <b>{i.title}</b>
                    {i.bundle !== undefined && <span className="meta"> ({i.bundle || t("bt.root")})</span>}
                    {" — "}
                    <span className="ep-rel">{i.rel}</span>
                    {" → "}
                    <b>{i.target_title}</b>
                    {i.target_bundle !== undefined && (
                      <span className="meta"> ({i.target_bundle || t("bt.root")})</span>
                    )}
                  </div>
                  {i.note && <div className="meta ep-note">{i.note}</div>}
                  {removal && <div className="meta ep-removal">{t("ep.removal")}</div>}
                  {i.state === "lapsed" && <div className="meta ep-lapsed">{t("ep.lapsed")}</div>}
                  <div className="ep-actions">
                    <button
                      type="button"
                      className="btn-primary btn-tiny"
                      disabled={busy !== null}
                      onClick={() => void decide(i, removal ? "reject" : "confirm")}
                    >
                      {removal ? t("ep.remove") : t("ep.confirm")}
                    </button>
                    <button
                      type="button"
                      className="btn-tiny"
                      disabled={busy !== null}
                      onClick={() => void decide(i, removal ? "confirm" : "reject")}
                    >
                      {removal ? t("ep.keep") : t("ep.reject")}
                    </button>
                    <button
                      type="button"
                      className="btn-tiny"
                      data-safe=""
                      disabled={busy !== null}
                      onClick={() => props.onOpen(i.file, i.section_id)}
                    >
                      {t("ep.open")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {refusal && (
          <p className="meta warn" role="alert">
            {refusal}
          </p>
        )}

        <div className="dialog-actions">
          {total > shown && (
            <button
              type="button"
              className="btn-tiny"
              disabled={busy !== null}
              onClick={() => void load(shown)}
            >
              {t("ep.more", { count: total - shown })}
            </button>
          )}
          <button type="button" className="btn-primary" data-safe="" onClick={props.onClose}>
            {t("ep.close")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}
