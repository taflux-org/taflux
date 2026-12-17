import { useState, type JSX } from "react";
import {
  errorText,
  type Adapter,
  type UnaddressedSection,
} from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";

/**
 * Text written past taflux: sections without a stored id, added by hand or by
 * a merge, so no write rule has checked them. They are shown to humans only
 * and are in no index.
 *
 * `adopt_unaddressed_sections` assigns ids and moves them into quarantine,
 * where the usual exits apply. Like quarantined text, they are shown as plain
 * text only.
 */
export interface UnaddressedPanelProps {
  adapter: Adapter;
  file: string;
  sections: UnaddressedSection[];
  /** The file lies outside every bundle: adopting is refused there. */
  outsideBundles?: boolean;
  /**
   * The person has the role maintainer here (ADR 0014). Without it the text
   * is shown, «Adopt» is not offered.
   */
  mayChange?: boolean;
  onToast: (message: string, isError?: boolean) => void;
  onAdopted: () => void | Promise<void>;
}

export function UnaddressedPanel(props: UnaddressedPanelProps): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState(false);

  async function adopt(): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("adopt_unaddressed_sections", {
        file: props.file,
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("un.refused")), true);
        return;
      }
      const ids =
        (res.structuredContent?.section_ids as string[] | undefined) ?? [];
      props.onToast(t("un.adopted", { count: ids.length }));
      await props.onAdopted();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="unaddressed">
      <div className="banner q">{t("un.banner")}</div>
      {props.sections.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: shown only, never reordered under kept state; the rows hold no state, so the position is their identity.
        <div key={`${i}-${s.title}`} className="unaddressed-section">
          <div className="unaddressed-title">{s.title}</div>
          {/* One text node, never rendered. */}
          <div className="quarantine-body" data-testid="unaddressed-body">
            {s.body}
          </div>
        </div>
      ))}
      {props.mayChange === false ? null : props.outsideBundles ? (
        <p className="hint warn">{t("un.outside")}</p>
      ) : (
        <div className="act">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            title={t("un.adoptTitle")}
            onClick={() => void adopt()}
          >
            {t("un.adopt")}
          </button>
        </div>
      )}
    </div>
  );
}
