import { useCallback, useEffect, useId, useState, type JSX } from "react";

import { errorText, type Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * «Ausnahmen, die nicht mehr gelten» from the start page (ADR 0047; E3b,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheide 3,
 * 11 and 19).
 *
 * For whoever may confirm in the project: its exceptions from rules in
 * other bundles that lapsed (a text changed since the approval) or were
 * rejected there (with the reason, not who gave it). An open request is
 * not listed. Each says what to do; «Open» opens the section.
 */

export interface LapsedException {
  file: string;
  section_id: string;
  title: string;
  bundle?: string;
  rel: string;
  target: string;
  status: "lapsed" | "rejected";
  rejected_note?: string;
  target_title?: string;
}

/** One page; «Show more» asks for the next. */
const PAGE = 50;

export function LapsedExceptions(props: {
  adapter: Adapter;
  open: boolean;
  onClose: () => void;
  /** «Open»: the window closes and the section opens. */
  onOpen: (file: string, sectionId: string) => void;
}): JSX.Element {
  const { adapter } = props;
  const { t, serverMessage } = useI18n();
  const [items, setItems] = useState<LapsedException[] | null>(null);
  const [total, setTotal] = useState(0);
  const [refusal, setRefusal] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      try {
        const res = await adapter.callTool("list_lapsed_exceptions", { limit: PAGE, offset });
        if (res.isError) {
          setRefusal(serverMessage(res, t("lex.loadFailed")));
          if (offset === 0) setItems([]);
          return;
        }
        const c = res.structuredContent ?? {};
        const page = (c.items as LapsedException[] | undefined) ?? [];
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

  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: props.onClose });
  const shown = items?.length ?? 0;

  return (
    <ActionModal open={props.open} onClose={props.onClose} labelledBy={titleId} wide>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
      <div className="dialog lapsed-exceptions" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("lex.title")}
        </div>
        <p className="meta">{t("lex.lead")}</p>

        {items === null && <p className="meta">{t("lex.loading")}</p>}
        {items !== null && items.length === 0 && !refusal && (
          <p className="if-empty">{t("lex.empty")}</p>
        )}

        {items !== null && items.length > 0 && (
          <ul className="ep-list">
            {items.map((i) => (
              <li
                key={`${i.file}#${i.section_id}|${i.target}`}
                className="ep-item"
                data-testid="lapsed-exception"
              >
                <div className="ep-pair">
                  <b>{i.title}</b>
                  {i.bundle !== undefined && <span className="meta"> ({i.bundle || t("bt.root")})</span>}
                  {" — "}
                  <span className="ep-rel">{i.rel.replace(/_/g, " ")}</span>
                  {" → "}
                  <b>{i.target_title ?? i.target}</b>
                </div>
                <div className="meta">
                  <b>{t(`exc.status.${i.status}` as "exc.status.lapsed")}</b>
                  {i.status === "rejected" && i.rejected_note && (
                    <> {t("exc.rejectedBecause", { note: i.rejected_note })}</>
                  )}
                </div>
                <div className="meta">{t(`exc.hint.${i.status}` as "exc.hint.lapsed")}</div>
                <div className="ep-actions">
                  <button
                    type="button"
                    className="btn-tiny"
                    data-safe=""
                    onClick={() => props.onOpen(i.file, i.section_id)}
                  >
                    {t("lex.open")}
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
          {total > shown && (
            <button type="button" className="btn-tiny" onClick={() => void load(shown)}>
              {t("lex.more", { count: total - shown })}
            </button>
          )}
          <button type="button" className="btn-primary" data-safe="" onClick={props.onClose}>
            {t("lex.close")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}
