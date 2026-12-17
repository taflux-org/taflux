import { useEffect, useState, type JSX } from "react";

import { errorText, type Adapter } from "../lib/adapter.js";
import { forgetBundleRights } from "../lib/bundle-rights.js";
import { useI18n } from "../lib/i18n.js";

/**
 * «My area» (ADR 0078): made once, on request, from the window «New note»
 * beside the choice of bundle — where one wants to write something only for
 * oneself. Before the click it says what the area is and what it is not:
 * only the person sees it in taflux, but it is not protected — whoever may
 * clone the repository reads it. Sharing is moving a note into another
 * bundle. Inline, not a window of its own: «New note» is one already.
 */
export function MyAreaCreate(props: {
  adapter: Adapter;
  onCancel: () => void;
  /** Made: the area's path; the list of bundles is read anew. */
  onCreated: (path: string) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const create = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await props.adapter.callTool("create_my_area", {});
      if (res.isError) {
        setRefusal(serverMessage(res, t("area.failed")));
        return;
      }
      const path = res.structuredContent?.path;
      forgetBundleRights(props.adapter);
      if (typeof path === "string") props.onCreated(path);
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
    <div className="my-area-create" role="group" aria-label={t("area.title")}>
      <b>{t("area.title")}</b>
      <p>{t("area.lead")}</p>
      <p className="meta warn">{t("area.notProtected")}</p>
      <p className="meta">{t("area.share")}</p>
      {refusal && (
        <p className="meta warn" role="alert">
          {refusal}
        </p>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary btn-tiny"
          disabled={busy}
          onClick={() => void create()}
        >
          {t("area.create")}
        </button>
        <button type="button" className="btn-tiny" onClick={props.onCancel}>
          {t("area.cancel")}
        </button>
      </div>
    </div>
  );
}

interface UnusedArea {
  path: string;
  person_id: string;
  last_sign_in: string | null;
  days: number | null;
}

/**
 * For admins (ADR 0078): the areas whose only reader has not signed in for
 * `area_unused_days`. Only shown — what happens with them, the operator
 * decides; nothing here deletes or moves. The person is named by her id at
 * the identity provider, as the area does: who it is, the IdP says.
 */
export function UnusedAreas(props: { adapter: Adapter }): JSX.Element {
  const { t, serverMessage, formatDate } = useI18n();
  const [data, setData] = useState<{
    threshold: number;
    known: boolean;
    total: number;
    areas: UnusedArea[];
  } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await props.adapter.callTool("list_unused_areas", {});
        if (cancelled) return;
        if (res.isError) {
          setRefusal(serverMessage(res, t("area.unusedFailed")));
          return;
        }
        const c = res.structuredContent ?? {};
        setData({
          threshold: (c.threshold_days as number | undefined) ?? 365,
          known: c.known === true,
          total: (c.total as number | undefined) ?? 0,
          areas: (c.areas as UnusedArea[] | undefined) ?? [],
        });
      } catch (e) {
        if (!cancelled) setRefusal(errorText(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter, serverMessage, t]);

  return (
    <section className="unused-areas" data-testid="unused-areas">
      <h3>{t("area.unusedTitle", { days: data?.threshold ?? 365 })}</h3>
      <p className="hint">{t("area.unusedLead")}</p>
      {refusal && (
        <p className="meta warn" role="alert">
          {refusal}
        </p>
      )}
      {data && !data.known && <p className="hint">{t("area.unusedUnknown")}</p>}
      {data && data.areas.length === 0 && (
        <p className="if-empty">{t("area.unusedNone", { total: data.total })}</p>
      )}
      {data && data.areas.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>{t("area.th.path")}</th>
              <th>{t("area.th.person")}</th>
              <th>{t("area.th.last")}</th>
            </tr>
          </thead>
          <tbody>
            {data.areas.map((a) => (
              <tr key={a.path}>
                <td>{a.path}</td>
                <td>{a.person_id}</td>
                <td>
                  {a.last_sign_in
                    ? t("area.lastSeen", {
                        date: formatDate(a.last_sign_in),
                        days: a.days ?? 0,
                      })
                    : t("area.never")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
