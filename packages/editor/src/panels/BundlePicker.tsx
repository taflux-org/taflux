import { useEffect, useState } from "react";
import type { Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";

/**
 * Picks the bundle a new note is meant for.
 *
 * Since 2026-11-17 (docs/entwurf/eingang-je-bundle.md) the note waits in
 * that bundle's own inbox, read by that bundle's readers, until a human
 * files it. Offered are only the bundles the signed-in person may read: a
 * note in another would be hidden from its own author. And since 2026-11-18
 * only those where the person may change (role maintainer, ADR 0014).
 *
 * The general inbox, with its narrow reader circle, is offered only where
 * the server takes a note without a target (`allowGeneral`: the import). A
 * new note always names its bundle. The wording names readers rather than
 * folders, because the bundle is the permission boundary.
 */

export interface BundleOption {
  path: string;
  bundle_id: string;
  readers: string[];
  readable?: boolean;
  general_inbox?: boolean;
  /** The signed-in person has the role maintainer there (ADR 0014). */
  may_change?: boolean;
}

/** The value for «general inbox»; the server takes it as «no target». */
export const GENERAL_INBOX = "inbox";

export interface BundlePickerProps {
  adapter: Adapter;
  /** A bundle path, GENERAL_INBOX, or "" for «not chosen yet». */
  value: string;
  onChange: (path: string) => void;
  label?: string;
  /** Offer the general inbox (only the import may go without a target). */
  allowGeneral?: boolean;
  /** Called with the bundles offered, once they are loaded. */
  onLoaded?: (offered: BundleOption[]) => void;
}

export function BundlePicker(props: BundlePickerProps): JSX.Element {
  const { t } = useI18n();
  const [bundles, setBundles] = useState<BundleOption[]>([]);
  const { onLoaded } = props;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await props.adapter.callTool("list_bundles", {});
        if (res.isError || cancelled) return;
        const listed =
          (res.structuredContent?.["bundles"] as BundleOption[] | undefined) ??
          [];
        setBundles(listed);
        onLoaded?.(offeredOf(listed));
      } catch {
        // Without a bundle list nothing can be chosen; the import still
        // offers the general inbox.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter, onLoaded]);

  const offered = offeredOf(bundles);
  const general = bundles.find((b) => b.general_inbox);
  const chosen = offered.find((b) => b.path === props.value);

  return (
    <label className="bundle-picker">
      <span className="eyebrow">{props.label ?? t("bp.meantFor")}</span>
      <select
        className="search-box"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        aria-label={props.label ?? t("bp.dest")}
      >
        {!props.allowGeneral && (
          <option value="" disabled>
            {t("bp.choose")}
          </option>
        )}
        {props.allowGeneral && (
          <option value={GENERAL_INBOX}>{t("bp.inboxOption")}</option>
        )}
        {offered.map((b) => (
          <option key={b.bundle_id} value={b.path}>
            {b.path || t("bp.root")}
          </option>
        ))}
      </select>
      <span className="meta">
        {chosen
          ? t("bp.readBy", { readers: chosen.readers.join(", ") })
          : props.value === GENERAL_INBOX
            ? t("bp.waits", {
                readers: general?.readers.join(", ") || "?",
              })
            : t("bp.chooseWhy")}
      </span>
    </label>
  );
}

/**
 * The bundles a new note may name: readable, changeable by the person (role
 * maintainer, ADR 0014), and not the general inbox.
 */
export function offeredOf(bundles: readonly BundleOption[]): BundleOption[] {
  return bundles.filter(
    (b) => b.readable !== false && b.may_change !== false && !b.general_inbox,
  );
}
