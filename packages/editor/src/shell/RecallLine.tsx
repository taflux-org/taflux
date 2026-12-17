import type { JSX } from "react";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";

/**
 * What waits for review, outside the review view: a reminder the person can
 * dismiss, instead of a permanent badge in the app bar.
 */
export function RecallLine(props: { count: number; onOpen: () => void; onDismiss: () => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="recall" role="status">
      <span>
        {t("toast.recall")} — <b>{props.count}</b>
      </span>
      <button type="button" className="linkish" onClick={props.onOpen}>
        {t("toast.open")}
      </button>
      <button type="button" className="iconbtn" aria-label={t("toast.dismiss")} onClick={props.onDismiss}>
        <Icon name="x" size={13} />
      </button>
    </div>
  );
}
