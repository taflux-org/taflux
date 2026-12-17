import type { RefObject, JSX } from "react";
import { useI18n } from "../i18n.js";
import { useInlinePanel } from "./useInlinePanel.js";

/**
 * The separate step before a new term enters the vocabulary.
 *
 * A term is never curated straight from the combobox: whatever the person did
 * there (Enter, the hint entry, Set) only opens this box. The decision is a
 * second, explicit click.
 *
 * `similar` is the extension point for the semantic search: curated terms that
 * look like the new one ("aaa" next to "guideline"). They are listed before
 * the curate button, and using one of them is offered as an equal choice.
 * Empty or absent, the section is not shown.
 *
 * The box stays inline, below the field, as before. It is not modal: no focus
 * trap, the rest of the page stays usable. Focus starts on Cancel (the safe
 * choice), Escape cancels, and focus returns to `returnFocus` afterwards.
 */

export interface SimilarTerm {
  term: string;
  note?: string;
}

export interface CurateTermConfirmProps {
  term: string;
  /** Nothing is curated yet, which changes the wording. */
  noneCurated: boolean;
  busy: boolean;
  similar?: readonly SimilarTerm[];
  onCurate: () => void;
  onUseExisting?: (term: string) => void;
  onCancel: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
}

export function CurateTermConfirm(props: CurateTermConfirmProps): JSX.Element {
  const { t } = useI18n();
  // Shared inline-box behaviour: focus on Cancel (data-safe), Escape
  // cancels, focus returns to the field.
  const panel = useInlinePanel({
    open: true,
    onClose: props.onCancel,
    returnFocus: () => props.returnFocus?.current ?? null,
  });

  const similar = props.similar ?? [];

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div
      className="dialog curate-confirm"
      aria-label={t("ax.unknownLabel")}
      {...panel}
    >
      <div className="meta">
        {props.noneCurated
          ? t("ax.curateNone", { term: props.term })
          : t("ax.curateUnknown", { term: props.term })}{" "}
        {t("ax.curateTail")}
      </div>
      {similar.length > 0 && (
        <div className="curate-similar">
          <div className="meta">{t("ax.similarHead")}</div>
          <ul>
            {similar.map((s) => (
              <li key={s.term}>
                <button
                  type="button"
                  className="btn-tiny"
                  disabled={props.busy}
                  onClick={() => props.onUseExisting?.(s.term)}
                >
                  {t("ax.useInstead", { term: s.term })}
                </button>
                {s.note && <span className="meta"> {s.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary btn-tiny"
          disabled={props.busy}
          onClick={props.onCurate}
        >
          {t("ax.curateBtn", { term: props.term })}
        </button>
        <button
          type="button"
          data-safe=""
          className="btn-tiny"
          disabled={props.busy}
          onClick={props.onCancel}
        >
          {t("ax.cancel")}
        </button>
      </div>
    </div>
  );
}
