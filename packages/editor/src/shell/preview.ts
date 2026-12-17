import type { QuarantineItem } from "../lib/adapter.js";
import type { Row } from "../lib/corpus.js";
import type { I18n } from "../lib/i18n.js";
import type { Context } from "../lib/query.js";
import { quarantineKey } from "../panels/ResultList.js";
import type { PreviewItem } from "../panels/SearchField.js";

/**
 * The rows of the search panel: the literal hits of the text typed, at
 * every key stroke.
 */
export function previewItems(
  ctx: Context,
  quarantine: QuarantineItem[],
  rows: Row[],
  i18n: Pick<I18n, "t" | "valueLabel">,
  place: (path: string) => string,
): PreviewItem[] {
  const { t, valueLabel } = i18n;
  if (ctx === "quarantine") {
    return quarantine.map((x) => ({
      key: quarantineKey(x),
      title: x.title,
      sub: `${t("mark.blindBy")} ${x.quarantined_by ?? t("quar.unknownSource")}`,
      right: t("mark.noIndex"),
    }));
  }
  return rows.map((r) => ({
    key: `${r.file}#${r.id}`,
    title: r.title,
    // The own area by name, never its id (ADR 0078); an untitled note's
    // title is its path.
    sub: `${place(r.noteTitle)} · ${place(r.folder)}#${r.id}`,
    // A quarantined section is in no index and waits for a person: say so
    // here too, not «open · current».
    right: r.state.quarantine
      ? `${t("ctx.quarantine")} · ${t("mark.noIndex")}`
      : `${valueLabel("reviewed", r.derived.trust)} · ${valueLabel("validity", r.state.validity)}`,
  }));
}
