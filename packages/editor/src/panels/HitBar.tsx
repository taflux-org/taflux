import type { JSX } from "react";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";

/**
 * ↑ ↓ between a note's hits (entwurf-seitenmodell.md §4.3). Only the two
 * buttons: which hit it is, one sees in the note, where it lights up; a
 * screen reader is told «Match 2 of 5 in this note».
 *
 * Shown on a note page reached from the results page when the note holds more
 * than one hit. ↑ / ↓ go to the previous / next hit section of this note: the
 * host scrolls there and highlights it briefly, and does NOT take it into
 * work — one often reads first. The bar knows no router (§6): it reports
 * what was asked, and the app shell decides what that means.
 *
 * The buttons stop at the ends instead of wrapping: a jump from the last hit
 * back to the first, far above, would look like a slip.
 */
export interface HitBarProps {
  /** 1-based position of the current hit. */
  position: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  /** Inside the note's head: no box of its own. */
  compact?: boolean;
}

/** Alt on Windows and Linux, ⌥ on a Mac — for the tooltip only. */
function altKey(): string {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  return mac ? "⌥" : "Alt+";
}

export function HitBar(props: HitBarProps): JSX.Element {
  const { t } = useI18n();
  const alt = altKey();
  return (
    <section className={`hitbar${props.compact ? " inbar" : ""}`} aria-label={t("hit.region")}>
      <span className="sr-only" aria-live="polite">
        {t("hit.position", { n: props.position, total: props.total })}
      </span>
      <span className="hitnav">
        <button
          type="button"
          className="iconbtn"
          aria-label={t("hit.prev")}
          aria-keyshortcuts="Alt+ArrowUp"
          title={`${t("hit.prev")} (${alt}↑)`}
          disabled={props.position <= 1}
          onClick={props.onPrev}
        >
          <Icon name="chevUp" size={14} />
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-label={t("hit.next")}
          aria-keyshortcuts="Alt+ArrowDown"
          title={`${t("hit.next")} (${alt}↓)`}
          disabled={props.position >= props.total}
          onClick={props.onNext}
        >
          <Icon name="chevDown" size={14} />
        </button>
      </span>
    </section>
  );
}
