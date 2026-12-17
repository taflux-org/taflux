import type { JSX } from "react";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";

/**
 * «Review 3 of 12 ← →» (entwurf-seitenmodell.md §4.4), for a run through
 * the review stack or the quarantine.
 *
 * ← / → move to the previous / next entry WITHOUT confirming or releasing it;
 * the host skips entries dealt with elsewhere. No keyboard shortcut on
 * purpose: Alt+← / Alt+→ are the browser's Back and Forward.
 */
export interface SessionBarProps {
  kind: "review" | "quarantine";
  /** 1-based position in the run. */
  position: number;
  total: number;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  /**
   * Inside the note's one line (variant E): the position also as a short
   * «2 / 5», which narrow screens show instead of the full text. The full
   * text stays for screen readers.
   */
  compact?: boolean;
}

export function SessionBar(props: SessionBarProps): JSX.Element {
  const { t } = useI18n();
  const review = props.kind === "review";
  return (
    <div
      className={`hitbar sessionbar${props.compact ? " inbar" : ""}`}
      role="region"
      aria-label={review ? t("session.region") : t("session.regionQuarantine")}
    >
      <span className="hitpos" aria-live="polite">
        <span className="pos-full">
          {review
            ? t("session.reviewPos", { n: props.position, total: props.total })
            : t("session.quarantinePos", {
                n: props.position,
                total: props.total,
              })}
        </span>
        {props.compact && (
          <span className="pos-short" aria-hidden="true">
            {props.position} / {props.total}
          </span>
        )}
      </span>
      <span className="hitnav">
        <button
          type="button"
          className="iconbtn"
          aria-label={t("session.prev")}
          title={t("session.prev")}
          disabled={!props.canPrev}
          onClick={props.onPrev}
        >
          <Icon name="chevLeft" size={14} />
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-label={t("session.next")}
          title={t("session.next")}
          disabled={!props.canNext}
          onClick={props.onNext}
        >
          <Icon name="chevRight" size={14} />
        </button>
      </span>
    </div>
  );
}
