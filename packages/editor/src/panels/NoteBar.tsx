import type { JSX, ReactNode } from "react";

/**
 * The one line that stays while a note is read (variant E): the link back, the
 * run or the match bar, and the contents
 * button.
 *
 *     ← Back ……………………………………… | Review 3 of 4 ‹ › | Contents
 *
 * B2: the app bar above is gone on a note page; this row
 * carries its buttons at the end, and at its start the brand (the way home)
 * when there is no way back. One row instead of two, about 50 px.
 *
 * The file's line (path, title, «Move…», «File…», from NotePanel) stands in
 * this row too, between the link back and the run: one row instead of two,
 * so the head takes less height. With the outline as a column beside the
 * note (`side`), the row follows the page's grid: the link back above the
 * outline, the file above the text. The title stands small after the path
 * (NotePanel `FileLine`): large, beside «← Results for «unter»», it would
 * read as the heading of the hit, and where the file's title equals its
 * first heading (as in the demo) as that heading twice.
 *
 * Knows no router (§6): the host passes what to show and what «back» does.
 */
export interface NoteBarProps {
  /**
   * The link back; absent when it would only lead home: the
   * brand in the bar above does that already, «← Start» said it twice.
   */
  backLabel?: string;
  /** The explorer's button, before the way back or the brand. */
  lead?: ReactNode;
  /** Name of the navigation landmark around the link back. */
  backNavLabel: string;
  onBack?: () => void;
  /** The run or match bar, compact. */
  run?: ReactNode;
  /** The contents button and its box. */
  toc?: ReactNode;
  /** The file's lines: path, title and their buttons. */
  file?: ReactNode;
  /**
   * The way home, shown where the link back would be when there is none
   * (a direct link): the brand (B2).
   */
  home?: ReactNode;
  /** The app's buttons (settings, language, account), at the row's end. */
  actions?: ReactNode;
  /** The outline stands as a column beside the note: follow its grid. */
  side?: boolean;
}

export function NoteBar(props: NoteBarProps): JSX.Element {
  return (
    <div className={props.side ? "notebar has-side" : "notebar"}>
      <div className={props.backLabel || props.home ? "nb-in" : "nb-in no-back"}>
        {!(props.backLabel && props.onBack) && props.home && (
          <div className="nb-back nb-home">
            {props.lead}
            {props.home}
          </div>
        )}
        {props.backLabel && props.onBack && (
          <div className="nb-back">
            {props.lead}
            <nav aria-label={props.backNavLabel}>
              <button type="button" className="linkish backlink" onClick={props.onBack} title={props.backLabel}>
                <span aria-hidden="true">← </span>
                <span className="nb-label">{props.backLabel}</span>
              </button>
            </nav>
          </div>
        )}
        {props.file && <div className="nb-file">{props.file}</div>}
        {props.run && <div className="nb-run">{props.run}</div>}
        {props.toc && <div className="nb-toc">{props.toc}</div>}
        {props.actions && <div className="nb-act">{props.actions}</div>}
      </div>
    </div>
  );
}
