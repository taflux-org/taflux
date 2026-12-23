import type { JSX, ReactNode } from "react";

/**
 * The head that stays while a note is read, in two rows above one line:
 *
 *     ← Results                         ‹ › | Contents | Settings DE (P)
 *     Title of the note  [pen] [move]   acme › plan › a.md   Read: team
 *     ─────────────────────────────────────────────────────────────────
 *
 * The first row leads somewhere: back (or home by the brand, after a direct
 * link), to the next hit or entry of a run, to a section, to the app's own
 * buttons. The second says what one reads: the file's line from NotePanel.
 * So neither row has to hold the other's words, and the title can be as
 * large as a page's title is. No explorer button: the path leads there, and
 * so does its key.
 *
 * Knows no router (§6): the host passes what to show and what «back» does.
 */
export interface NoteBarProps {
  /**
   * The link back, in a word or two; absent when it would only lead home:
   * the brand does that already, «← Start» said it twice.
   */
  backLabel?: string;
  /** Where exactly it leads, as its tooltip. */
  backTitle?: string;
  /** Name of the navigation landmark around the link back. */
  backNavLabel: string;
  onBack?: () => void;
  /** The run or match bar, compact. */
  run?: ReactNode;
  /** The contents button and its box. */
  toc?: ReactNode;
  /** The file's line: title, its buttons, path and readers. */
  file?: ReactNode;
  /**
   * The way home, shown where the link back would be when there is none
   * (a direct link): the brand (B2).
   */
  home?: ReactNode;
  /** The app's buttons (settings, language, account), at the row's end. */
  actions?: ReactNode;
  /** The outline stands as a column beside the note: as wide as both. */
  side?: boolean;
}

export function NoteBar(props: NoteBarProps): JSX.Element {
  return (
    <div className={props.side ? "notebar has-side" : "notebar"}>
      <div className="nb-in">
        {props.backLabel && props.onBack ? (
          <nav className="nb-back" aria-label={props.backNavLabel}>
            <button
              type="button"
              className="linkish backlink"
              onClick={props.onBack}
              title={props.backTitle ?? props.backLabel}
            >
              <span aria-hidden="true">← </span>
              <span className="nb-label">{props.backLabel}</span>
            </button>
          </nav>
        ) : (
          props.home && <div className="nb-back nb-home">{props.home}</div>
        )}
        {props.run && <div className="nb-run">{props.run}</div>}
        {props.toc && <div className="nb-toc">{props.toc}</div>}
        {props.actions && <div className="nb-act">{props.actions}</div>}
      </div>
      {props.file && <div className="nb-file">{props.file}</div>}
    </div>
  );
}
