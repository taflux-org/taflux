import { SegmentGroup } from "@ark-ui/react/segment-group";
import type { JSX } from "react";
import { useI18n } from "../lib/i18n.js";
import { LIST_DETAILS, type ListDetail } from "../lib/preferences.js";

/**
 * How much the list shows, right above it, where one sees what a choice does
 * (ADR 0105). Three steps and nothing between them, so no slider. The letters
 * could be taken for a size of type: tooltip and screen reader say the rest.
 */
export function DetailSwitch(props: { value: ListDetail; onChange: (d: ListDetail) => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <SegmentGroup.Root
      className="detailswitch"
      orientation="horizontal"
      aria-label={t("detail.title")}
      value={props.value}
      onValueChange={(d) => {
        const next = LIST_DETAILS.find((x) => x === d.value);
        if (next) props.onChange(next);
      }}
    >
      {LIST_DETAILS.map((d) => (
        <SegmentGroup.Item key={d} value={d} className="detailswitch-i" title={t(`detail.${d}` as "detail.s")}>
          <SegmentGroup.ItemText>
            <span aria-hidden="true">{d.toUpperCase()}</span>
            <span className="sr-only">{t(`detail.${d}` as "detail.s")}</span>
          </SegmentGroup.ItemText>
          <SegmentGroup.ItemHiddenInput />
        </SegmentGroup.Item>
      ))}
    </SegmentGroup.Root>
  );
}
