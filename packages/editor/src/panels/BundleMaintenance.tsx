import { type JSX, useId, useState } from "react";
import { type Adapter, errorText } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * «Prüfen…» beside a bundle (ADR 0064), for admins only: when the rolling
 * check last looked at this bundle and what it found, and the three things
 * an admin can do for one bundle — check it now, read it again («neu
 * einlesen»), compute its vectors anew. Numbers about the operation, not
 * about content; which notes differ stands in the index service's log.
 */

/** The last check of a bundle, as list_bundles gives it to admins. */
export interface BundleCheckShown {
  checked_at: string;
  differing: number;
  repaired: number;
  doubled: number;
}

export function BundleMaintenance(props: {
  adapter: Adapter;
  path: string;
  check: BundleCheckShown | undefined;
  onClose: () => void;
  /** After any of the three: the tree reloads, with the new result. */
  onDone: () => Promise<void>;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, serverMessage, formatDate } = useI18n();
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });

  const run = async (
    tool: "check_bundle" | "rebuild_index" | "recompute_vectors",
    done: (out: Record<string, unknown>) => string | null,
  ): Promise<void> => {
    setBusy(true);
    try {
      const res = await props.adapter.callTool(tool, { bundle: props.path });
      if (res.isError) {
        props.onToast(serverMessage(res, t("bm.failed")), true);
        return;
      }
      const message = done(res.structuredContent ?? {});
      if (message) props.onToast(message);
      await props.onDone();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog bundle-maintenance" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {t("bm.title", { path: props.path || t("bt.root") })}
      </div>
      <p className="meta" data-testid="bundle-check">
        {checkLine(props.check, t, formatDate)}
      </p>
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() => void run("check_bundle", () => null)}
        >
          {busy ? t("bm.busy") : t("bm.check")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          title={t("bm.reindexTitle")}
          onClick={() => void run("rebuild_index", () => t("bm.reindexed", { path: props.path }))}
        >
          {t("bm.reindex")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          title={t("bm.reembedTitle")}
          onClick={() =>
            void run("recompute_vectors", (out) =>
              t("bm.reembedded", { path: props.path, count: Number(out.computed ?? 0) }),
            )
          }
        >
          {t("bm.reembed")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" disabled={busy} onClick={props.onClose}>
          {t("bm.close")}
        </button>
      </div>
    </div>
  );
}

/** «Zuletzt geprüft …» in one line; each count its own plural text. */
export function checkLine(
  check: BundleCheckShown | undefined,
  t: ReturnType<typeof useI18n>["t"],
  formatDate: (iso: string) => string,
): string {
  if (!check) return t("bm.never");
  const date = formatDate(check.checked_at);
  if (check.differing === 0 && check.doubled === 0) return t("bm.lastOk", { date });
  const parts: string[] = [];
  if (check.differing > 0) parts.push(t("bm.differ", { count: check.differing }));
  if (check.repaired > 0) parts.push(t("bm.repaired", { count: check.repaired }));
  if (check.doubled > 0) parts.push(t("bm.doubled", { count: check.doubled }));
  return `${t("bm.last", { date })} ${parts.join(" · ")}`;
}
