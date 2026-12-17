import { useCallback, useEffect, useId, useState, type JSX } from "react";

import { errorText, type Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { NoteInput } from "./EdgeForms.js";

/**
 * «Ausnahmen zu genehmigen» from the start page (ADR 0047; E3b,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheide 2,
 * 17 and 18).
 *
 * For whoever may confirm where a rule lives: the requests for an
 * exception from it, each with the one section asking (title, text,
 * level), its bundle, who asked and why, and the rule (title, text). This
 * is text from a bundle the person may not read: the server shows it to
 * decide, and records each showing in the audit log. The editor keeps
 * nothing of it once the window is closed.
 *
 * Buttons by state: asked for or lapsed, «Approve» and «Reject…»;
 * approved, «Reject…» (takes the approval back); rejected, «Approve
 * after all». A rejection needs its reason. The decision is for the texts
 * shown (`seen_s`, `seen_t`); if one changed meanwhile the server refuses
 * and the list is read again.
 */

export interface ExceptionRequest {
  exception: string;
  target: string;
  status: "requested" | "approved" | "lapsed" | "rejected";
  title: string;
  text: string;
  classification: string;
  bundle: string;
  requested_by: string;
  requested_at: string;
  note?: string;
  rejected?: { by: string; at: string; note: string };
  s_hash: string;
  t_hash: string;
  target_file: string;
  target_section_id: string;
  target_title: string;
  target_text?: string;
}

export function ExceptionRequests(props: {
  adapter: Adapter;
  open: boolean;
  onClose: () => void;
  /** After each decision: the start page counts again. */
  onDecided: () => void;
}): JSX.Element {
  const { adapter } = props;
  const { t, valueLabel, serverMessage } = useI18n();
  const [items, setItems] = useState<ExceptionRequest[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The request whose «Reject…» is open, and its reason. */
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const reasonId = useId();

  const load = useCallback(async () => {
    try {
      const res = await adapter.callTool("list_exception_requests", {});
      if (res.isError) {
        setRefusal(serverMessage(res, t("exr.loadFailed")));
        setItems([]);
        return;
      }
      setItems((res.structuredContent?.items as ExceptionRequest[] | undefined) ?? []);
    } catch (e) {
      setRefusal(errorText(e));
      setItems([]);
    }
  }, [adapter, serverMessage, t]);

  useEffect(() => {
    if (!props.open) {
      // Nothing of a bundle the person may not read stays in memory.
      setItems(null);
      return;
    }
    setRefusal(null);
    setRejecting(null);
    setReason("");
    void load();
  }, [props.open, load]);

  const keyOf = (i: ExceptionRequest): string => `${i.exception}|${i.target}`;

  const decide = async (i: ExceptionRequest, decision: "approve" | "reject"): Promise<void> => {
    if (decision === "reject" && reason.trim() === "") return;
    setBusy(keyOf(i));
    setRefusal(null);
    try {
      const res = await adapter.callTool("decide_exception", {
        exception: i.exception,
        target: i.target,
        decision,
        seen_s: i.s_hash,
        seen_t: i.t_hash,
        ...(decision === "reject" ? { note: reason.trim() } : {}),
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("exr.failed")));
        // A text changed meanwhile: show what is there now.
        await load();
        return;
      }
      setRejecting(null);
      setReason("");
      props.onDecided();
      await load();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: props.onClose });

  return (
    <ActionModal open={props.open} onClose={props.onClose} labelledBy={titleId} wide>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
      <div className="dialog exception-requests" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("exr.title")}
        </div>
        <p className="meta">{t("exr.lead")}</p>

        {items === null && <p className="meta">{t("exr.loading")}</p>}
        {items !== null && items.length === 0 && !refusal && (
          <p className="if-empty">{t("exr.empty")}</p>
        )}

        {items !== null && items.length > 0 && (
          <ul className="ep-list">
            {items.map((i) => {
              const key = keyOf(i);
              const waiting = i.status === "requested" || i.status === "lapsed";
              return (
                <li key={key} className="ep-item exr-item" data-testid="exception-request">
                  <div className="exr-status">
                    <b>{t(`exr.status.${i.status}` as "exr.status.requested")}</b>
                  </div>
                  <div className="exr-side">
                    <div className="eyebrow">
                      {t("exr.exception", { bundle: i.bundle })} ·{" "}
                      {valueLabel("classification", i.classification)}
                    </div>
                    <b>{i.title}</b>
                    <div className="exr-text">{i.text}</div>
                  </div>
                  <div className="exr-side">
                    <div className="eyebrow">{t("exr.rule")}</div>
                    <b>{i.target_title}</b>
                    {i.target_text !== undefined && <div className="exr-text">{i.target_text}</div>}
                  </div>
                  <div className="meta exr-why">
                    {t("exr.askedBy", { who: i.requested_by.replace(/^human:/, "") })}
                    {i.note && <> — {i.note}</>}
                  </div>
                  {i.status === "rejected" && i.rejected && (
                    <div className="meta exr-rejected">
                      {t("exr.rejectedBecause", { note: i.rejected.note })}
                    </div>
                  )}
                  {rejecting === key ? (
                    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
                    <div className="exr-reject" role="group">
                      <label htmlFor={reasonId}>{t("exr.reason")}</label>
                      <NoteInput
                        id={reasonId}
                        value={reason}
                        onChange={setReason}
                        placeholder={t("exr.reasonPh")}
                      />
                      <div className="ep-actions">
                        <button
                          type="button"
                          className="btn-primary btn-tiny"
                          disabled={busy !== null || reason.trim() === ""}
                          onClick={() => void decide(i, "reject")}
                        >
                          {t("exr.rejectSubmit")}
                        </button>
                        <button
                          type="button"
                          className="btn-tiny"
                          data-safe=""
                          onClick={() => {
                            setRejecting(null);
                            setReason("");
                          }}
                        >
                          {t("exr.cancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="ep-actions">
                      {(waiting || i.status === "rejected") && (
                        <button
                          type="button"
                          className="btn-primary btn-tiny"
                          disabled={busy !== null}
                          onClick={() => void decide(i, "approve")}
                        >
                          {i.status === "rejected" ? t("exr.approveAfterAll") : t("exr.approve")}
                        </button>
                      )}
                      {i.status !== "rejected" && (
                        <button
                          type="button"
                          className="btn-tiny"
                          disabled={busy !== null}
                          onClick={() => {
                            setRejecting(key);
                            setReason("");
                          }}
                        >
                          {t("exr.reject")}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {refusal && (
          <p className="meta warn" role="alert">
            {refusal}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn-primary" data-safe="" onClick={props.onClose}>
            {t("exr.close")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}
