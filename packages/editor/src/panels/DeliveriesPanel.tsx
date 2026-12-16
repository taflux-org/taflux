import { useCallback, useEffect, useState, type JSX } from "react";
import type { Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";

/**
 * The «Auslieferungen» view (§Punkt 8): which deliveries to a model may have
 * been incomplete.
 *
 * The model channel reports at level L0 by default, so an agent in the cloud
 * space only learns that a delivery happened; a count would be a probeable
 * oracle. A note in the agent's answer could be dropped by the model, so the
 * finding is shown to the human here instead («Als Text ist es eine Bitte, als
 * Panel eine Zusage»). The tool is `visibility: "app"` and never offered on a
 * model-facing endpoint.
 *
 * It reads the audit log, because the relevant deliveries were made by another
 * process (the cloud endpoint).
 */

export interface DeliverySummary {
  delivery_id: string;
  at: string;
  space: string;
  profile: string;
  query: string;
  mode: string;
  withheld: number;
  trust_withheld: number;
}

export interface DeliveriesPanelProps {
  adapter: Adapter;
  onToast: (message: string, isError?: boolean) => void;
  /** Days of log to read; the tool enforces the limit. */
  days?: number;
}

export function DeliveriesPanel(props: DeliveriesPanelProps): JSX.Element {
  const { adapter, onToast } = props;
  const { t, serverMessage } = useI18n();
  const [rows, setRows] = useState<DeliverySummary[]>([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(false);
  const [onlyOmissions, setOnlyOmissions] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adapter.callTool("list_deliveries", {
        days: props.days ?? 7,
      });
      if (res.isError) {
        onToast(serverMessage(res, t("del.failed")), true);
        return;
      }
      const result = res.structuredContent ?? {};
      setAvailable(result.available !== false);
      setRows((result.deliveries as DeliverySummary[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, [adapter, onToast, props.days, t, serverMessage]);

  useEffect(() => {
    void load();
  }, [load]);

  const flagged = rows.filter((r) => r.withheld > 0 || r.trust_withheld > 0);
  const shown = onlyOmissions ? flagged : rows;

  if (!available) {
    return (
      <section className="panel" aria-label={t("del.title")}>
        <h2>{t("del.title")}</h2>
        <p>{t("del.noLog")}</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-label={t("del.title")}>
      <header className="panel-head">
        <h2>{t("del.title")}</h2>
        <button
          type="button"
          className="btn-tiny"
          onClick={() => void load()}
          disabled={loading}
        >
          {loading ? t("del.loading") : t("del.refresh")}
        </button>
      </header>

      {/* The counts use the same two-arm cut as `classify`, so a section only
          one retrieval arm reaches is not counted: they are lower bounds. */}
      <p className="hint">{t("del.estimate")}</p>

      <label className="row">
        <input
          type="checkbox"
          checked={onlyOmissions}
          onChange={(e) => setOnlyOmissions(e.target.checked)}
        />
        {t("del.onlyOmissions", { n: flagged.length, total: rows.length })}
      </label>

      {shown.length === 0 ? (
        <p>{t("del.none")}</p>
      ) : (
        <table className="deliveries">
          <thead>
            <tr>
              <th scope="col">{t("del.when")}</th>
              <th scope="col">{t("del.space")}</th>
              <th scope="col">{t("del.query")}</th>
              {/* Never one total: subtracting the trust count (obtainable by
                  re-running in permissive mode) would reveal the
                  confidentiality count that L0 withholds. */}
              <th scope="col">{t("del.confidential")}</th>
              <th scope="col">{t("del.unconfirmed")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr
                key={r.delivery_id}
                className={r.withheld > 0 ? "flagged" : undefined}
              >
                <td title={r.at}>{r.at.slice(11, 16)}</td>
                <td>{r.space}</td>
                <td className="query">
                  {r.query || <em>{t("del.unknownQuery")}</em>}
                </td>
                <td>{r.withheld > 0 ? r.withheld : "—"}</td>
                <td>{r.trust_withheld > 0 ? r.trust_withheld : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
