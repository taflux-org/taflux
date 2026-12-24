import type { JSX } from "react";
import { useI18n } from "../lib/i18n.js";
import type { ListDetail } from "../lib/preferences.js";
import type { Context } from "../lib/query.js";
import { DetailSwitch } from "./DetailSwitch.js";
import type { ViewButton } from "./StartPage.js";
import { ViewLinks } from "./ViewLinks.js";

/** Makes a change that alters the height of the rows; the one at the top stays where it is. */
function keepingPlace(change: () => void): void {
  const box = document.querySelector<HTMLElement>(".results .rows");
  // Below what stays in view at the top of the list.
  const fixed = box ? Number.parseFloat(getComputedStyle(box).scrollPaddingTop) || 0 : 0;
  const edge = (box?.getBoundingClientRect().top ?? 0) + fixed;
  const row =
    box && box.scrollTop > 0
      ? [...box.querySelectorAll<HTMLElement>(".rrow")].find((r) => r.getBoundingClientRect().bottom > edge + 40)
      : undefined;
  const before = row?.getBoundingClientRect().top ?? 0;
  change();
  if (!box || !row) return;
  requestAnimationFrame(() => {
    box.scrollTop += row.getBoundingClientRect().top - before;
  });
}

/**
 * The second row of the results page's bar: which view, and how much the list
 * shows. On the bar's ground, because it works on the list and is no part of
 * it: grey is what one operates, light is what was found (ADR 0105).
 */
export function ViewBar(props: {
  ctx: Context;
  views: ViewButton[];
  /** «My area» (ADR 0078): its path, offered once it exists. */
  myArea: string | null | undefined;
  onPickView: (c: Context) => void;
  detail: ListDetail;
  onDetail: (d: ListDetail) => void;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="viewbar">
      <div className="viewbar-in">
        <ViewLinks
          label={t("app.viewPick")}
          ctx={props.ctx}
          views={props.views}
          myArea={props.myArea}
          onPick={props.onPickView}
        />
        {/* The quarantine has rows of one kind only. */}
        {props.ctx !== "quarantine" && (
          <DetailSwitch value={props.detail} onChange={(d) => keepingPlace(() => props.onDetail(d))} />
        )}
      </div>
    </div>
  );
}
