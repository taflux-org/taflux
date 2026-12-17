import { useCallback, useEffect, useState, type JSX } from "react";
import { errorText, type Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { forgetBundleRights } from "../lib/bundle-rights.js";
import { useAreaDisplay } from "../lib/area-display.js";

/**
 * Roles per bundle (ADR 0014), in the settings under
 * «Menschen und Rollen».
 *
 * Every person sees who may read, change and confirm in each bundle they
 * may read. Only an admin (`admins` in schema/repo.md) can change it; the
 * server checks again (`set_bundle_roles`), the editor only does not offer
 * what would be refused.
 *
 * Roles are groups of the identity provider, typed as a list separated by
 * commas. «Bestätigen» left empty means: the groups that may change also
 * confirm (the default). The four-eyes principle is switched per bundle in
 * the same dialog (ADR 0019): who changed a section last may not confirm
 * it.
 */

interface RolesRow {
  path: string;
  bundle_id: string;
  readers: string[];
  readers_declared?: boolean;
  maintainers?: string[];
  confirmers?: string[];
  confirmers_declared?: boolean;
  four_eyes?: boolean;
  /** Where the bundle's rules hold (ADR 0036). */
  scope?: "local" | "shared";
  readable?: boolean;
}

interface Draft {
  readers: string;
  maintainers: string;
  confirmers: string;
  fourEyes: boolean;
  /** The rules hold only in this bundle (`scope: local`, ADR 0036). */
  local: boolean;
}

const list = (text: string): string[] =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

export function BundleRoles(props: {
  adapter: Adapter;
  onToast: (message: string, isError?: boolean) => void;
  onChanged: () => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const show = useAreaDisplay(props.adapter);
  const [rows, setRows] = useState<RolesRow[] | null>(null);
  const [admin, setAdmin] = useState(false);
  const [groups, setGroups] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({
    readers: "",
    maintainers: "",
    confirmers: "",
    fourEyes: false,
    local: false,
  });
  const [busy, setBusy] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `props.onToast` may be an inline function (the tests pass one); with it, `load` would change on every render and the effect below would read the list each time. `t` and `serverMessage` change only with the language.
  const load = useCallback(async (): Promise<void> => {
    try {
      const res = await props.adapter.callTool("list_bundles", {});
      if (res.isError) {
        props.onToast(serverMessage(res, t("roles.loadFailed")), true);
        return;
      }
      const sc = res.structuredContent ?? {};
      setRows(
        ((sc.bundles as RolesRow[] | undefined) ?? []).filter(
          (b) => b.readable !== false,
        ),
      );
      setAdmin(sc.admin === true);
      setGroups((sc.groups as string[] | undefined) ?? []);
    } catch (e) {
      props.onToast(errorText(e), true);
    }
  }, [props.adapter]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!rows) return <p className="hint">…</p>;

  function startEdit(row: RolesRow): void {
    setEditing(row.path);
    setDraft({
      readers: row.readers.join(", "),
      maintainers: (row.maintainers ?? []).join(", "),
      confirmers: row.confirmers_declared
        ? (row.confirmers ?? []).join(", ")
        : "",
      fourEyes: row.four_eyes === true,
      local: row.scope === "local",
    });
  }

  async function save(path: string): Promise<void> {
    setBusy(true);
    const before = rows?.find((r) => r.path === path);
    try {
      const res = await props.adapter.callTool("set_bundle_roles", {
        bundle: path,
        readers: list(draft.readers),
        maintainers: list(draft.maintainers),
        // Empty: the groups that may change also confirm.
        confirmers: list(draft.confirmers),
        four_eyes: draft.fourEyes,
        // Sent only when changed: a manifest without the key stays
        // without it (`shared` is its value then).
        ...(draft.local !== (before?.scope === "local")
          ? { scope: draft.local ? "local" : "shared" }
          : {}),
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("roles.saveFailed")), true);
        return;
      }
      props.onToast(t("roles.saved", { path: path || "/" }));
      setEditing(null);
      forgetBundleRights(props.adapter);
      await load();
      props.onChanged();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  const field = (
    key: "readers" | "maintainers" | "confirmers",
    label: string,
  ): JSX.Element => (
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

  return (
    <div className="bundle-roles">
      <p className="hint">
        {admin ? t("roles.adminHint") : t("roles.readOnly")}
      </p>
      <table>
        <thead>
          <tr>
            <th>{t("roles.th.bundle")}</th>
            <th>{t("roles.th.readers")}</th>
            <th>{t("roles.th.maintainers")}</th>
            <th>{t("roles.th.confirmers")}</th>
            <th>{t("roles.th.fourEyes")}</th>
            <th>{t("roles.th.scope")}</th>
            {admin && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.bundle_id} data-bundle={row.path}>
              <td>{show.place(row.path) || "/"}</td>
              <td>{show.readers(row.readers)}</td>
              <td>
                {(row.maintainers ?? []).length > 0
                  ? show.readers(row.maintainers ?? [])
                  : t("roles.nobody")}
              </td>
              <td>
                {row.confirmers_declared
                  ? show.readers(row.confirmers ?? [])
                  : t("roles.likeMaintainers")}
              </td>
              <td>
                {/* Shown here; switched in the dialog «Edit». */}
                <input
                  type="checkbox"
                  checked={row.four_eyes === true}
                  disabled
                  readOnly
                  title={t("roles.fourEyesHint")}
                  aria-label={t("roles.th.fourEyes")}
                />
              </td>
              <td>{row.scope === "local" ? t("roles.scopeLocal") : t("roles.scopeShared")}</td>
              {admin && (
                <td>
                  <button
                    type="button"
                    className="btn btn-tiny"
                    disabled={busy}
                    onClick={() => startEdit(row)}
                    aria-label={t("roles.editFor", { path: row.path || "/" })}
                  >
                    {t("roles.edit")}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {admin && editing !== null && (
        // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
        <div
          className="dialog roles-edit"
          role="group"
          aria-label={t("roles.editFor", { path: editing || "/" })}
        >
          <div className="dialog-title">
            {t("roles.editFor", { path: editing || "/" })}
          </div>
          {field("readers", t("roles.th.readers"))}
          {field("maintainers", t("roles.th.maintainers"))}
          {field("confirmers", t("roles.th.confirmers"))}
          <p className="meta">{t("roles.confirmersEmpty")}</p>
          <label className="roles-four-eyes">
            <input
              type="checkbox"
              checked={draft.fourEyes}
              onChange={(e) =>
                setDraft({ ...draft, fourEyes: e.target.checked })
              }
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
          <p className="meta">
            {t("roles.groups", { groups: groups.join(", ") || "—" })}
          </p>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || list(draft.maintainers).length === 0}
              onClick={() => void save(editing)}
            >
              {t("roles.save")}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => setEditing(null)}
            >
              {t("roles.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
