import { type JSX, useCallback, useEffect, useState } from "react";
import { type Adapter, errorText } from "../lib/adapter.js";
import { type Key, useI18n } from "../lib/i18n.js";
import { refreshOpenOperationalNotices } from "../lib/operational-notices.js";

/**
 * «Betriebsmeldungen» in the settings (ADR 0065), for admins: what the
 * server and the index service noticed, newest first within errors, hints
 * and errors in the knowledge base; «erledigt» per notice; and the report
 * for the developers, which the admin copies or downloads and passes on
 * himself (e-mail, phone): nothing is sent from here.
 */

interface Example {
  at: string;
  count: number;
  params: Record<string, string | number>;
  path?: string;
}

export interface OperationalNotice {
  reason: string;
  severity: "error" | "hint" | "knowledge";
  first_at: string;
  last_at: string;
  count: number;
  done_at?: string;
  open: boolean;
  examples: Example[];
}

export function OperationalNoticesPanel(props: {
  adapter: Adapter;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { adapter, onToast } = props;
  const { t, formatDate, serverMessage } = useI18n();
  const [notices, setNotices] = useState<OperationalNotice[] | null>(null);
  const [report, setReport] = useState("");
  const [withPaths, setWithPaths] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adapter.callTool("list_operational_notices", withPaths ? { with_paths: true } : {});
      if (res.isError) {
        onToast(serverMessage(res, t("ops.failed")), true);
        return;
      }
      setNotices((res.structuredContent?.notices as OperationalNotice[] | undefined) ?? []);
      setReport(String(res.structuredContent?.report ?? ""));
    } catch (e) {
      onToast(errorText(e), true);
    }
  }, [adapter, withPaths, onToast, serverMessage, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const done = async (reason: string): Promise<void> => {
    setBusy(true);
    try {
      const res = await adapter.callTool("mark_operational_notice_done", { reason });
      if (res.isError) {
        onToast(serverMessage(res, t("ops.failed")), true);
        return;
      }
      await load();
      await refreshOpenOperationalNotices(adapter);
    } catch (e) {
      onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(report);
      onToast(t("ops.copied"));
    } catch (e) {
      onToast(errorText(e), true);
    }
  };

  const download = (): void => {
    const url = URL.createObjectURL(new Blob([report], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `taflux-betriebsbericht-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * The text of a notice, `ops.<identifier>` with the values of its newest
   * example. The key is built at run time, so its values cannot be typed
   * per key; a test holds every text's placeholders equal to the values
   * the server sends (OPERATIONAL_NOTICES in reasons.ts).
   */
  const noticeText = (n: OperationalNotice): string =>
    (t as (key: Key, params?: Record<string, string | number>) => string)(
      `ops.${n.reason}` as Key,
      n.examples[0]?.params ?? {},
    );

  if (notices === null) return <p className="meta">{t("ops.loading")}</p>;

  return (
    <div className="opnotices">
      {notices.length === 0 && <p className="hint">{t("ops.none")}</p>}
      {notices.map((n) => (
        <div
          key={n.reason}
          className={`opnotice ${n.severity}${n.open ? "" : " done"}`}
          data-testid={`opnotice-${n.reason}`}
        >
          <div className="opnotice-head">
            <span className={`opnotice-sev ${n.severity}`}>{t(`ops.sev.${n.severity}` as Key)}</span>
            <strong>{noticeText(n)}</strong>
          </div>
          <p className="meta">
            {t("ops.seen", {
              count: n.count,
              first: formatDate(n.first_at),
              last: formatDate(n.last_at),
            })}
            {n.done_at ? ` · ${t("ops.doneAt", { date: formatDate(n.done_at) })}` : ""}
          </p>
          {n.examples.some((e) => e.path !== undefined) && (
            <ul className="opnotice-paths">
              {n.examples
                .filter((e) => e.path !== undefined)
                .map((e) => (
                  <li key={`${e.at}${e.path}`}>
                    <code>{e.path}</code>
                  </li>
                ))}
            </ul>
          )}
          {n.open && (
            <button type="button" className="btn-tiny" disabled={busy} onClick={() => void done(n.reason)}>
              {t("ops.markDone")}
            </button>
          )}
        </div>
      ))}

      <div className="eyebrow">{t("ops.report")}</div>
      <p className="hint">{t("ops.reportHint")}</p>
      <label className="axis">
        <input type="checkbox" checked={withPaths} onChange={(e) => setWithPaths(e.target.checked)} />
        <span>{t("ops.withPaths")}</span>
      </label>
      <textarea className="opnotice-report" readOnly value={report} aria-label={t("ops.report")} rows={10} />
      <div className="btn-row">
        <button type="button" className="btn" onClick={() => void copy()}>
          {t("ops.copy")}
        </button>
        <button type="button" className="btn" onClick={download}>
          {t("ops.download")}
        </button>
      </div>
    </div>
  );
}
