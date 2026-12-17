import { useMemo, useState, type JSX } from "react";
import { useI18n } from "../lib/i18n.js";

/**
 * Three-way merge of an agent's rewrite: original, proposal and result side by
 * side, so a person can take the good paragraphs from either side.
 *
 * Only the result is editable, so the inputs being compared cannot be lost.
 * The unit is the paragraph, because line diffs of prose produce fragments
 * nobody can judge.
 */

export interface MergeViewProps {
  /** What the agent replaced. Read-only. */
  previousBody: string;
  /** What the agent wrote. Read-only. */
  proposedBody: string;
  /** Called with the merged text when the human accepts it. */
  onResolve: (body: string) => void;
  onCancel: () => void;
  busy?: boolean;
}

type Side = "original" | "proposal";

interface Block {
  key: string;
  side: Side;
  index: number;
  text: string;
  /** The same paragraph appears on both sides. */
  unchanged: boolean;
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
}

export function buildBlocks(previous: string, proposed: string): Block[] {
  const before = paragraphs(previous);
  const after = paragraphs(proposed);
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  const originalBlocks = before.map((text, i): Block => ({
    key: `o${i}`,
    side: "original",
    index: i,
    text,
    unchanged: afterSet.has(text),
  }));
  const proposalBlocks = after.map((text, i): Block => ({
    key: `p${i}`,
    side: "proposal",
    index: i,
    text,
    unchanged: beforeSet.has(text),
  }));
  return [...originalBlocks, ...proposalBlocks];
}

export function MergeView(props: MergeViewProps): JSX.Element {
  const { t } = useI18n();
  const blocks = useMemo(
    () => buildBlocks(props.previousBody, props.proposedBody),
    [props.previousBody, props.proposedBody],
  );
  // Starts from the proposal, which is what the file currently holds.
  const [result, setResult] = useState(props.proposedBody.trim());

  const original = blocks.filter((b) => b.side === "original");
  const proposal = blocks.filter((b) => b.side === "proposal");

  const busy = props.busy ?? false;
  const append = (text: string): void =>
    setResult((r) => (r.trim() === "" ? text : `${r.trim()}\n\n${text}`));

  return (
    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
    <div className="merge-view" role="group" aria-label={t("mg.label")}>
      <div className="merge-hint">{t("mg.hint")}</div>

      <div className="merge-cols">
        <SourceColumn
          label={t("mg.original")}
          heading={t("mg.original")}
          emptyText={t("mg.wasEmpty")}
          blocks={original}
          busy={busy}
          onTake={append}
        />
        <SourceColumn
          label={t("mg.proposalLabel")}
          heading={t("mg.proposal")}
          emptyText={t("mg.empty")}
          blocks={proposal}
          busy={busy}
          onTake={append}
        />

        <section className="merge-col" aria-label={t("mg.result")}>
          <div className="eyebrow">{t("mg.result")}</div>
          <textarea
            className="merge-result"
            value={result}
            onChange={(e) => setResult(e.target.value)}
            aria-label={t("mg.resultLabel")}
            rows={16}
          />
          <div className="merge-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={busy || result.trim() === ""}
              onClick={() => props.onResolve(result.trim())}
            >
              {t("mg.save")}
            </button>
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={() => setResult("")}
            >
              {t("mg.clear")}
            </button>
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={props.onCancel}
            >
              {t("mg.close")}
            </button>
          </div>
          <div className="meta">{t("mg.foot")}</div>
        </section>
      </div>
    </div>
  );
}

/** A read-only column of paragraphs, each of which can be taken into the result. */
function SourceColumn(props: {
  label: string;
  heading: string;
  emptyText: string;
  blocks: Block[];
  busy: boolean;
  onTake: (text: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <section className="merge-col" aria-label={props.label}>
      <div className="eyebrow">{props.heading}</div>
      {props.blocks.length === 0 && (
        <div className="meta">{props.emptyText}</div>
      )}
      {props.blocks.map((b) => (
        <div key={b.key} className={`merge-block${b.unchanged ? " same" : ""}`}>
          <pre>{b.text}</pre>
          <button
            type="button"
            className="btn-tiny"
            onClick={() => props.onTake(b.text)}
            disabled={props.busy}
          >
            {t("mg.take")}
          </button>
        </div>
      ))}
    </section>
  );
}
