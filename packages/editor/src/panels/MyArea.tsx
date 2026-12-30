import { type JSX, useEffect, useId, useState } from "react";

import { type Adapter, errorReason, errorText } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * Deletes the person's own area with its notes (ADR 0124). It says how many
 * go and sends that number along: if the area holds another number by now,
 * the server refuses, and the form asks again with the new one.
 */
export function DeleteMyAreaForm(props: {
  adapter: Adapter;
  notes: number;
  onDone: () => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [notes, setNotes] = useState(props.notes);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const remove = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await props.adapter.callTool("delete_my_area", { notes });
      if (res.isError) {
        setRefusal(serverMessage(res, t("area.deleteFailed")));
        const error = res.structuredContent?.error as { params?: { count?: unknown } } | undefined;
        const now = error?.params?.count;
        if (errorReason(res) === "area_changed" && typeof now === "number") setNotes(now);
        return;
      }
      await props.onDone();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {t("area.deleteAsk")}
      </div>
      <p>{notes === 0 ? t("area.deleteEmpty") : t("area.deleteNotes", { count: notes })}</p>
      {notes > 0 && <p className="meta">{t("area.deleteHistory")}</p>}
      {refusal && (
        <p className="meta warn" role="alert">
          {refusal}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void remove()}>
          {t("ft.delete")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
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
      {data && data.areas.length === 0 && <p className="if-empty">{t("area.unusedNone", { total: data.total })}</p>}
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
