import { type JSX, useState } from "react";
import { type Adapter, errorText } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import type { BundleNode } from "./BundleTable.js";

/**
 * The roles of one bundle (ADR 0014): the form an admin (`admins` in
 * schema/repo.md) opens from its row in «Settings → Bundles and roles». The
 * server checks again (`set_bundle_roles`), the editor only does not offer
 * what would be refused.
 *
 * Roles are groups of the identity provider, typed as a list separated by
 * commas. «Bestätigen» left empty means: the groups that may change also
 * confirm (the default). The four-eyes principle is switched per bundle in
 * the same form (ADR 0019): who changed a section last may not confirm it.
 */

const list = (text: string): string[] =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function BundleRolesForm(props: {
  adapter: Adapter;
  bundle: BundleNode;
  /** The groups the server knows, named below the fields. */
  groups: readonly string[];
  onDone: () => Promise<void>;
  onClose: () => void;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const { bundle, onToast } = props;
  const wasLocal = bundle.scope === "local";
  const [draft, setDraft] = useState({
    readers: bundle.readers.join(", "),
    maintainers: (bundle.maintainers ?? []).join(", "),
    confirmers: bundle.confirmers_declared ? (bundle.confirmers ?? []).join(", ") : "",
    fourEyes: bundle.four_eyes === true,
    local: wasLocal,
  });
  const [busy, setBusy] = useState(false);

  async function save(): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_bundle_roles", {
        bundle: bundle.path,
        readers: list(draft.readers),
        maintainers: list(draft.maintainers),
        // Empty: the groups that may change also confirm.
        confirmers: list(draft.confirmers),
        four_eyes: draft.fourEyes,
        // Sent only when changed: a manifest without the key stays
        // without it (`shared` is its value then).
        ...(draft.local !== wasLocal ? { scope: draft.local ? "local" : "shared" } : {}),
      });
      if (res.isError) {
        onToast(serverMessage(res, t("roles.saveFailed")), true);
        return;
      }
      onToast(t("roles.saved", { path: bundle.path || "/" }));
      await props.onDone();
    } catch (e) {
      onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  const field = (key: "readers" | "maintainers" | "confirmers", label: string): JSX.Element => (
    <label className="roles-field">
      <span className="eyebrow">{label}</span>
      <input
        className="search-box"
        aria-label={label}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </label>
  );

  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const title = t("roles.editFor", { path: bundle.path || "/" });
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog roles-edit" aria-label={title} {...panel}>
      <div className="dialog-title">{title}</div>
      {field("readers", t("roles.th.readers"))}
      {field("maintainers", t("roles.th.maintainers"))}
      {field("confirmers", t("roles.th.confirmers"))}
      <p className="meta">{t("roles.confirmersEmpty")}</p>
      <label className="roles-four-eyes">
        <input
          type="checkbox"
          checked={draft.fourEyes}
          onChange={(e) => setDraft({ ...draft, fourEyes: e.target.checked })}
        />{" "}
        {t("roles.th.fourEyes")}
      </label>
      <p className="meta">{t("roles.fourEyesHint")}</p>
      <label className="roles-scope">
        <input
          type="checkbox"
          checked={draft.local}
          onChange={(e) => setDraft({ ...draft, local: e.target.checked })}
        />{" "}
        {t("roles.scopeLocalToggle")}
      </label>
      <p className="meta">{t("roles.scopeHint")}</p>
      <p className="meta">{t("roles.groups", { groups: props.groups.join(", ") || "—" })}</p>
      <div className="dialog-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || list(draft.maintainers).length === 0}
          onClick={() => void save()}
        >
          {t("roles.save")}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={props.onClose}>
          {t("roles.cancel")}
        </button>
      </div>
    </div>
  );
}
