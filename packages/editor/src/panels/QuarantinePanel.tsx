import { type JSX, useRef, useState } from "react";
import { type Adapter, errorReason, errorText, type QuarantineItem } from "../lib/adapter.js";
import { useBundleRights } from "../lib/bundle-rights.js";
import { useI18n } from "../lib/i18n.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { CloudNotice } from "./CloudNotice.js";
import { MoreMenu } from "./MoreMenu.js";

/**
 * Detail view of one blind-written section and the three ways out of
 * quarantine (E5-a §3.4).
 *
 * - The body is shown before any action; it is in no index, so this is the
 *   only place it can be read.
 * - **Three exits, three tools** («Befreien ≠ Bestätigen»; in the
 *   interface «Freigeben» / «Release»): `free_section` moves it into the
 *   normal review cycle, unconfirmed; `confirm_section`
 *   confirms the text and the level shown above the buttons;
 *   `delete_section` discards it (git history keeps it), after a second click.
 * - **Releasing is the primary action (E-UX3)**, not releasing and confirming:
 *   the text comes from an untrusted client, and the highlighted button is the
 *   one pressed without thinking.
 * - **The level is shown before confirming**, with a warning where the text can
 *   then reach agents with a cloud model (CloudNotice.tsx). Without the level
 *   the server would leave it unconfirmed, and the section would be back in the
 *   review list at once.
 * - **The body is plain text, never rendered** (editor-ux-konzept-18 §3.5),
 *   so the writer cannot plant a clickable link. A test enforces this.
 */
export interface QuarantineDetailProps {
  adapter: Adapter;
  item: QuarantineItem;
  onToast: (message: string, isError?: boolean) => void;
  /** After an exit succeeded: reload lists, clear the selection. */
  onDone: () => void | Promise<void>;
  /**
   * Inside a note's page, under the section's own heading: no title block,
   * and the same banner, body and exits.
   */
  compact?: boolean;
}

export function QuarantineDetail(props: QuarantineDetailProps): JSX.Element {
  const { item } = props;
  const { t, formatDate, serverMessage } = useI18n();
  const [busy, setBusy] = useState(false);
  // Confirming needs the role confirmer (ADR 0014); freeing and discarding
  // need the role maintainer, which the server checks.
  const rights = useBundleRights(props.adapter, item.file);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // The question replaces the «…» button; «No» brings focus back to it.
  const actBar = useRef<HTMLDivElement>(null);
  const discardPanel = useInlinePanel<HTMLSpanElement>({
    open: confirmingDiscard,
    onClose: () => setConfirmingDiscard(false),
    returnFocus: () => actBar.current?.querySelector<HTMLElement>(".more") ?? null,
  });

  /** Runs one of the exits. */
  async function act(
    tool: "free_section" | "confirm_section" | "delete_section" | "apply_proposal",
    done: string,
  ): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool(
        tool,
        tool === "apply_proposal"
          ? { file: item.file, target_file: proposalTarget }
          : {
              file: item.file,
              section_id: item.section_id,
              ...(tool === "confirm_section"
                ? {
                    seen_hash: item.seen_hash,
                    ...(item.classification ? { seen_classification: item.classification } : {}),
                  }
                : {}),
            },
      );
      if (res.isError) {
        props.onToast(serverMessage(res, t("quar.failed")), true);
        // Changed since: load it again, to be read first.
        if (errorReason(res) === "confirm_not_as_seen") await props.onDone();
        return;
      }
      props.onToast(done);
      await props.onDone();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  // Adopted text (`outside-write-path`) was written by hand or by a merge,
  // not by a client, so the banner describes it in words.
  const by =
    item.quarantined_by === "outside-write-path"
      ? t("quar.outsideBy")
      : (item.quarantined_by ?? t("quar.unknownSource"));

  // A proposal to an existing section (Schritt 9): side by side, and
  // «Übernehmen» instead of freeing or confirming.
  const proposalTarget = item.proposal_for?.split("#")[0] ?? "";
  const isProposal = item.proposal_for !== undefined;

  const folder = item.file.includes("/") ? item.file.slice(0, item.file.lastIndexOf("/")) : "";

  return (
    <div className={props.compact ? "detail compact" : "detail"}>
      {!props.compact && (
        <div className="dhead">
          <div>
            <h1>{isProposal ? t("quar.proposalHeading") : item.title}</h1>
            <div className="p">
              {t("quar.noFile")} · {item.file}
              {item.bundle ? ` · ${item.bundle}` : ""}
              {item.quarantined_at ? ` · ${t("quar.arrived")} ${formatDate(item.quarantined_at)}` : ""}
            </div>
          </div>
        </div>
      )}
      <div className="dwrap">
        <div className="banner q">{t("quar.banner", { by })}</div>

        {isProposal ? (
          <>
            <p className="meta">{t("quar.proposalFor", { target: item.proposal_for ?? "" })}</p>
            {item.proposal_reason && (
              <p className="meta">{t("quar.proposalReason", { reason: item.proposal_reason })}</p>
            )}
            {/* Both plain text, as every quarantined body. */}
            <div className="proposal-sides" data-testid="proposal-sides">
              <div>
                <div className="meta">{t("quar.proposalToday")}</div>
                <div className="quarantine-body">{item.target_body ?? t("quar.proposalHidden")}</div>
              </div>
              <div>
                <div className="meta">{t("quar.proposalNew")}</div>
                <div className="quarantine-body" data-testid="quarantine-body">
                  {item.body}
                </div>
              </div>
            </div>
            {item.target_changed && <p className="hint">{t("quar.proposalChanged")}</p>}
          </>
        ) : (
          /* One text node, no markup. */
          <div className="quarantine-body" data-testid="quarantine-body">
            {item.body}
          </div>
        )}
        <p className="hint">{t("quar.plain")}</p>
        {/* «Wohin?» — neither exit moves the note.
            Not for a proposal: it is taken over or discarded, never freed
            or filed. */}
        {!isProposal && <p className="hint">{t("quar.stays", { folder: folder || "/" })}</p>}

        {!isProposal && item.classification && <CloudNotice level={item.classification} rights={rights} />}

        {/* Freeing and discarding change the note: role maintainer (ADR
            0014). Without it nothing is offered, and the hint says who
            decides. */}
        {!rights.mayChange && (
          <p className="hint">
            {t("quar.othersDecide", {
              groups: rights.maintainers.join(", ") || "—",
            })}
          </p>
        )}
        {rights.mayChange && (
          <div className="act" ref={actBar}>
            {isProposal && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || item.target_changed === true}
                title={t("quar.proposalApplyTitle")}
                onClick={() => void act("apply_proposal", t("quar.proposalApplied"))}
              >
                {t("quar.proposalApply")}
              </button>
            )}
            {!isProposal && (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  title={t("quar.releaseTitle")}
                  onClick={() => void act("free_section", t("quar.released"))}
                >
                  {t("quar.release")}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || !rights.mayConfirm}
                  title={rights.mayConfirm ? t("quar.releaseConfirmTitle") : t("sec.mayNotConfirm")}
                  onClick={() => void act("confirm_section", t("quar.confirmed"))}
                >
                  {t("quar.releaseConfirm")}
                </button>
              </>
            )}
            {confirmingDiscard ? (
              // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
              <span className="inline-confirm" aria-label={t("quar.discardAsk")} {...discardPanel}>
                <span className="meta">{t("quar.discardAsk")}</span>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy}
                  onClick={() => void act("delete_section", t("quar.discarded"))}
                >
                  {t("quar.discardYes")}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-safe=""
                  disabled={busy}
                  onClick={() => setConfirmingDiscard(false)}
                >
                  {t("quar.discardNo")}
                </button>
              </span>
            ) : (
              <MoreMenu
                title={t("sec.more")}
                items={[
                  {
                    label: t("quar.discard"),
                    danger: true,
                    run: () => setConfirmingDiscard(true),
                  },
                ]}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
