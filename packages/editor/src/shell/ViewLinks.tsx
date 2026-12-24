import type { JSX } from "react";
import { useI18n } from "../lib/i18n.js";
import type { Context } from "../lib/query.js";
import type { ViewButton } from "./StartPage.js";

/**
 * The views, one word each, below the search field of the start page and of
 * the results page alike (ADR 0105). Quiet as links: the field comes first.
 *
 * The current one stays a button for the keyboard and for screen readers, but
 * does nothing: it would lead where one already is.
 */
export function ViewLinks(props: {
  /** What the row is for, in words. */
  label: string;
  ctx: Context;
  views: ViewButton[];
  /** «My area» (ADR 0078): its path, offered once it exists. */
  myArea: string | null | undefined;
  onPick: (c: Context) => void;
}): JSX.Element {
  const { t } = useI18n();
  const { ctx, onPick } = props;
  const link = (c: Context, n?: number): JSX.Element => (
    <button
      type="button"
      key={c}
      className="viewlink"
      aria-current={ctx === c ? "true" : undefined}
      {...(c === "mine" ? { "data-testid": "my-area" } : {})}
      onClick={() => {
        if (ctx !== c) onPick(c);
      }}
    >
      {t(`ctx.${c}` as "ctx.all")}
      {n !== undefined && n > 0 && <span className="n">{n}</span>}
    </button>
  );
  return (
    <nav className="viewlinks" aria-label={props.label}>
      {props.views.map(({ c, n }) => link(c, n))}
      {(typeof props.myArea === "string" || ctx === "mine") && link("mine")}
    </nav>
  );
}
