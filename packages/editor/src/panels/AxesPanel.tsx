import { type JSX, useEffect, useRef, useState } from "react";
import { type Adapter, errorReason, errorText, type SectionDerived, type SectionState } from "../lib/adapter.js";
import { CLASSIFICATION_ORDER } from "../lib/classification.js";
import type { TargetSearch } from "../lib/edges.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { CurateTermConfirm } from "../lib/ui/CurateTermConfirm.js";
import { findTerm, TermCombobox } from "../lib/ui/TermCombobox.js";
import { SupersedeForm } from "./SupersedeForm.js";

/**
 * The governance axes of a section as form controls, instead of raw YAML.
 *
 * Every change goes through `set_section_state` with `actor: "human"` (set
 * server-side), so a person may do what the agent path cannot, such as
 * lowering the classification.
 *
 * Type: sections created without one carry the placeholder `unknown_type`,
 * which must be correctable here. Unlike the other axes, type is free text
 * because the curated list can grow, so it commits only explicitly: picking a
 * curated entry, Enter, or Set. Leaving the field does nothing; the draft stays
 * and is marked unsaved, because every write is a commit and a blur is often
 * accidental. Curated terms match regardless of case and are written in their
 * curated spelling, so "Guideline" does not become a near-duplicate.
 *
 * An uncurated type is never taken over directly. Enter, Set or the hint entry
 * only open a separate confirmation (`CurateTermConfirm`), because on a fresh
 * bundle the vocabulary is empty and there would otherwise be no way forward,
 * and because a typo should not silently become vocabulary.
 *
 * Trust is shown, not set: it is derived from the confirmations and the text
 * (entwurf §3.2). Confirming happens in the note card, which shows the
 * pending edge changes before confirming them. Reopening by hand is gone with
 * the stored field: `reopened` is written by internal runs only (§4).
 */

const VALIDITIES = ["current", "superseded", "retired"] as const;
const TIERS = ["binding", "recommended", "informational"] as const;
const CURATIONS = ["human_only", "human_on_doubt", "ai_curated"] as const;

export interface AxesPanelProps {
  adapter: Adapter;
  file: string;
  state: SectionState;
  /** Trust and the last confirmation, as the server derived them. */
  derived: Pick<SectionDerived, "trust" | "last_reviewed">;
  /** This section's title, named where its successor is asked for. */
  title?: string;
  /** The current sections of the note, offered as successors. */
  siblingIds: { id: string; title: string }[];
  /** Finds a successor in other notes. */
  searchTargets?: TargetSearch;
  /** Curated types, so the fallback can be corrected without leaving the note. */
  knownTypes?: string[];
  onChanged: (next: SectionState) => void;
  onError: (message: string) => void;
  /** Someone changed an axis since it was shown (ADR 0019): reload. */
  onStale?: () => void;
  /** A plain notice, e.g. that an unsaved draft was discarded. */
  onNotice?: (message: string) => void;
}

export function AxesPanel(props: AxesPanelProps): JSX.Element {
  const { adapter, file, state } = props;
  const knownTypes = props.knownTypes ?? [];
  const { t, valueLabel, axisLabel, formatDate, serverMessage } = useI18n();
  const [busy, setBusy] = useState(false);
  const [superseding, setSuperseding] = useState(false);
  /** Written, but not told yet: the edge of the same click still follows. */
  const supersededAs = useRef<SectionState | null>(null);
  const [draftType, setDraftType] = useState(state.type ?? "");
  const [unknownType, setUnknownType] = useState<string | null>(null);
  const typeInput = useRef<HTMLInputElement>(null);

  // Follow the stored value after a write or when another section is shown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `state.id` is the trigger: another section shows its stored value, even when its type is the same.
  useEffect(() => {
    setDraftType(state.type ?? "");
    setUnknownType(null);
  }, [state.id, state.type]);

  const draft = draftType.trim();
  const dirtyType = draft !== "" && draft !== (state.type ?? "");
  const curated = findTerm(knownTypes, draft);
  const uncurated = dirtyType && curated === undefined;

  // An unsaved draft is dropped when the section goes out of work (another
  // section or note is opened). Say so, so nothing is lost silently. A draft
  // just written is not unsaved, even before the new state arrives.
  const written = useRef<string | null>(null);
  const unsaved = useRef<() => boolean>(() => false);
  unsaved.current = () => dirtyType && draft !== written.current;
  const notice = useRef<(() => void) | null>(null);
  notice.current = () => props.onNotice?.(t("ax.draftDiscarded", { axis: axisLabel("kind") }));
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the section: the cleanup tells about a discarded draft when another section is shown; the refs hold the latest draft and wording.
  useEffect(() => {
    // Keyed on the section only; the refs carry the latest draft and wording.
    return () => {
      if (unsaved.current()) notice.current?.();
    };
  }, [state.id]);

  /** Enter or Set: a curated term is written, anything else asks first. */
  async function commitType(): Promise<void> {
    if (!dirtyType) return;
    if (curated === undefined) {
      setUnknownType(draft);
      return;
    }
    if (curated === state.type) {
      // Only the case differed: nothing to write, show the curated spelling.
      setDraftType(curated);
      return;
    }
    await writeType(curated);
  }

  async function writeType(term: string): Promise<void> {
    setDraftType(term);
    const ok = await patch({ type: term });
    if (ok) written.current = term;
  }

  /** Curates the term first, because the write path only accepts curated types. */
  async function curateAndApply(term: string): Promise<void> {
    setBusy(true);
    try {
      const res = await adapter.callTool("add_vocabulary_term", {
        kind: "type",
        term,
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("ax.termFailed")));
        return;
      }
      setUnknownType(null);
    } finally {
      setBusy(false);
    }
    await writeType(term);
  }

  async function patch(p: Partial<SectionState>): Promise<boolean> {
    const next = await write(p);
    if (next) props.onChanged(next);
    return next !== null;
  }

  /** The new state, or null when it was refused; the caller tells the parent. */
  async function write(p: Partial<SectionState>): Promise<SectionState | null> {
    setBusy(true);
    try {
      // What the person saw for each key she changes (ADR 0019): if one
      // of them changed since, the server writes nothing.
      const seen = state as unknown as Record<string, unknown>;
      const base: Record<string, string | null> = {};
      for (const key of Object.keys(p)) {
        const v = seen[key];
        base[key] = typeof v === "string" ? v : null;
      }
      const res = await adapter.callTool("set_section_state", {
        file,
        section_id: state.id,
        patch: p,
        base,
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("ax.changeFailed")));
        if (errorReason(res) === "section_changed") props.onStale?.();
        return null;
      }
      return (res.structuredContent?.state as SectionState | undefined) ?? { ...state, ...p };
    } catch (e) {
      props.onError(errorText(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  /** «Superseded» writes nothing yet: which section applies now is asked first. */
  async function changeValidity(validity: SectionState["validity"]): Promise<void> {
    if (validity === "superseded") {
      setSuperseding(true);
      return;
    }
    await patch({ validity });
  }

  return (
    <div className="axes" aria-busy={busy}>
      <div className="axis axis-type">
        <label id={`type-label-${state.id}`} htmlFor={`type-${state.id}`}>
          {axisLabel("kind")}
        </label>
        <span className="axis-type-row">
          <TermCombobox
            id={`type-${state.id}`}
            labelId={`type-label-${state.id}`}
            className="axis-type-input"
            inputRef={typeInput}
            items={knownTypes}
            value={draftType}
            disabled={busy}
            placeholder={t("ax.kindPh")}
            emptyText={t("ax.noMatch")}
            listHidden={unknownType !== null}
            inputProps={{
              "data-dirty": dirtyType ? "" : undefined,
              "aria-describedby": uncurated ? `type-hint-${state.id}` : undefined,
            }}
            onValueChange={(text) => {
              setDraftType(text);
              // A changed draft is a new question; the old one is void.
              setUnknownType(null);
            }}
            onSelect={(term) => {
              if (term === state.type) setDraftType(term);
              else void writeType(term);
            }}
            onEnter={() => void commitType()}
            onEscape={() => {
              setDraftType(state.type ?? "");
              setUnknownType(null);
            }}
            unknownLabel={(term) => t("ax.curateHint", { term })}
            onUnknown={(term) => setUnknownType(term)}
          />
          {dirtyType && (
            <button type="button" className="btn-tiny axis-type-set" disabled={busy} onClick={() => void commitType()}>
              {t("ax.set")}
            </button>
          )}
        </span>
        {uncurated && !unknownType && (
          <span className="axis-type-hint" id={`type-hint-${state.id}`}>
            {t("ax.notCurated")}
          </span>
        )}
        {unknownType && (
          <CurateTermConfirm
            term={unknownType}
            noneCurated={knownTypes.length === 0}
            busy={busy}
            returnFocus={typeInput}
            onCurate={() => void curateAndApply(unknownType)}
            onCancel={() => setUnknownType(null)}
          />
        )}
      </div>

      <div className="axis axis-classification">
        <label htmlFor={`class-${state.id}`} title={t("cl.what")}>
          {axisLabel("classification")}
        </label>
        <select
          id={`class-${state.id}`}
          // A value is missing only in a file written by hand; shown as the
          // server applies it (`axisValue`, query.ts).
          value={state.classification ?? "secret"}
          disabled={busy}
          onChange={(e) =>
            void patch({
              classification: e.target.value as SectionState["classification"],
            })
          }
        >
          {CLASSIFICATION_ORDER.map((c) => (
            <option key={c} value={c}>
              {valueLabel("classification", c)}
            </option>
          ))}
        </select>
      </div>

      <div className="axis axis-status">
        <label htmlFor={`status-${state.id}`}>{axisLabel("validity")}</label>
        <select
          id={`status-${state.id}`}
          value={state.validity}
          disabled={busy}
          onChange={(e) => void changeValidity(e.target.value as SectionState["validity"])}
        >
          {VALIDITIES.map((s) => (
            <option key={s} value={s}>
              {valueLabel("validity", s)}
            </option>
          ))}
        </select>
        {superseding && (
          <ActionModal open onClose={() => setSuperseding(false)} label={t("sup.title")} wide>
            <SupersedeForm
              adapter={adapter}
              file={file}
              sectionId={state.id}
              sectionTitle={props.title ?? state.id}
              siblings={props.siblingIds.filter((s) => s.id !== state.id)}
              {...(props.searchTargets ? { targets: props.searchTargets } : {})}
              onSupersede={async (p) => {
                supersededAs.current = await write(p);
                return supersededAs.current !== null;
              }}
              onDone={() => {
                setSuperseding(false);
                // Only now: the parent reads the note again, with the edge.
                if (supersededAs.current) props.onChanged(supersededAs.current);
              }}
              onCancel={() => setSuperseding(false)}
              onError={props.onError}
              {...(props.onNotice ? { onNotice: props.onNotice } : {})}
            />
          </ActionModal>
        )}
      </div>

      <div className="axis axis-tier">
        <label htmlFor={`tier-${state.id}`}>{axisLabel("bindingness")}</label>
        <select
          id={`tier-${state.id}`}
          value={state.tier ?? "informational"}
          disabled={busy}
          onChange={(e) => void patch({ tier: e.target.value as SectionState["tier"] })}
        >
          {TIERS.map((v) => (
            <option key={v} value={v}>
              {valueLabel("bindingness", v)}
            </option>
          ))}
        </select>
      </div>

      <div className="axis axis-curation">
        <label htmlFor={`cure-${state.id}`}>{axisLabel("maintenance")}</label>
        <select
          id={`cure-${state.id}`}
          value={state.curation}
          disabled={busy}
          onChange={(e) => void patch({ curation: e.target.value as SectionState["curation"] })}
        >
          {CURATIONS.map((c) => (
            <option key={c} value={c}>
              {valueLabel("maintenance", c)}
            </option>
          ))}
        </select>
      </div>

      {/* No choice «Holds»: where a rule holds is set at its bundle only
          (ADR 0049, point 2; BundleRoles.tsx). */}

      <div className="axis axis-trust">
        <span className="axis-label">{axisLabel("reviewed")}</span>
        <span className={`trust-chip trust-${props.derived.trust}`}>{valueLabel("reviewed", props.derived.trust)}</span>
      </div>

      <div className="axis axis-last">
        <span className="axis-label">{axisLabel("lastReviewed")}</span>
        <span className="trust-chip">{formatDate(props.derived.last_reviewed)}</span>
      </div>
    </div>
  );
}
