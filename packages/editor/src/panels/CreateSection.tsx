import { useEffect, useId, useRef, useState, type JSX } from "react";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { TermCombobox } from "../lib/ui/TermCombobox.js";
import { errorText, type Adapter, type TermProposal } from "../lib/adapter.js";
import { findHeadings } from "../lib/headings.js";
import { useI18n } from "../lib/i18n.js";
import {
  TafluxMarkdownEditor,
  type TafluxEditorHandle,
} from "../lib/editor/TafluxMarkdownEditor.js";
import type { SectionPlacement } from "../lib/editor/Toolbar.js";

/**
 * Adds a section to an existing note, in two steps: a short form (title, type,
 * where it goes), then the text in the same Markdown editor as every other
 * section. Nothing is written until «Save section»: `create_section` refuses
 * an empty body on purpose, and a placeholder text in Git would be a section
 * nobody wrote.
 *
 * What changed, and why:
 * - The form had a plain textarea for the text. The text now comes in the
 *   real editor, after the form, so a section is written the same way
 *   whether it is new or not.
 * - It offered «Meant for» (a target bundle). `create_section` ignores that
 *   for a note that already exists, which is always the case here, so the
 *   choice was not real and is gone. New notes are made elsewhere.
 * - It sent `classification: "internal"` without showing it. The new section
 *   now inherits the anchor's effective level and says so, as
 *   `promote_heading` does: a subsection of something confidential should not
 *   fall to internal unseen. Without an anchor (an empty note) it stays
 *   internal, as before.
 * - The level is not chosen here. The form says `sibling` or `child`, and the
 *   server derives the level from the anchor; the line under the fields only
 *   previews it.
 *
 * An uncurated type follows the vocabulary protocol: the attempt writes
 * nothing and returns similar curated terms, and the person's answer is sent
 * with the second attempt as `type_decision`.
 */

/** The section the new one is placed relative to. */
export interface SectionAnchor {
  id: string;
  title: string;
  depth: number;
  /** Effective values of the anchor, inherited by the new section. */
  type?: string;
  classification?: string;
}

/** The placeholder type of the store; a new section does not inherit it. */
const PLACEHOLDER_TYPE = "unknown_type";

/** The level the server will derive; shown, never sent. */
export function previewLevel(
  anchor: SectionAnchor | undefined,
  placement: SectionPlacement,
): number {
  if (!anchor) return 2;
  return placement === "child" ? anchor.depth + 1 : anchor.depth;
}

/**
 * The anchor's level, inherited. An anchor without any classification is read
 * by the server as `secret` (fail-closed), so that is what the new section
 * gets too — never a lower level than the store already assumes.
 */
export function inheritedClassification(
  anchor: SectionAnchor | undefined,
): string {
  if (!anchor) return "internal";
  return anchor.classification ?? "secret";
}

export function CreateSection(props: {
  adapter: Adapter;
  file: string;
  /** Without an anchor the note is empty; the section is appended. */
  anchor?: SectionAnchor;
  placement: SectionPlacement;
  onClose: () => void;
  /** After a successful create, with the new id (the host opens it). */
  onCreated: (sectionId: string) => void;
  onToast: (message: string, isError?: boolean) => void;
  /** Test seam: Milkdown needs DOM range support that jsdom lacks. */
  readBody?: () => string;
}): JSX.Element {
  const { t, serverMessage, valueLabel } = useI18n();
  const { anchor, placement } = props;
  const anchorType = anchor?.type;
  const [step, setStep] = useState<"form" | "text">("form");
  const [title, setTitle] = useState("");
  const [type, setType] = useState(
    anchorType && anchorType !== PLACEHOLDER_TYPE ? anchorType : "guideline",
  );
  const [knownTypes, setKnownTypes] = useState<string[]>([]);
  /** Known types and their synonyms, lower case; null until loaded. */
  const [acceptedTypes, setAcceptedTypes] = useState<Set<string> | null>(null);
  /** «Continue to text» met a type that is not in the vocabulary. */
  const [typeUnknown, setTypeUnknown] = useState(false);
  const typeInput = useRef<HTMLInputElement>(null);
  /** The vocabulary question raised by the last attempt. */
  const [proposal, setProposal] = useState<TermProposal | null>(null);
  /** A problem with the text that keeps it from being saved. */
  const [textProblem, setTextProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editor = useRef<TafluxEditorHandle>(null);
  const titleId = useId();
  const typeId = useId();
  const typeLabelId = useId();
  const headId = useId();

  const level = previewLevel(anchor, placement);
  const classification = inheritedClassification(anchor);

  // Suggestions for the type. Failures are ignored: the field still accepts
  // free text, and the server decides whether a type is curated.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await props.adapter.callTool("list_vocabulary", {});
        if (res.isError || cancelled) return;
        const terms =
          (res.structuredContent?.terms as
            | { kind: string; term: string; synonyms?: string[] }[]
            | undefined) ?? [];
        const types = terms.filter((x) => x.kind === "type");
        setKnownTypes(types.map((x) => x.term));
        // An empty vocabulary checks nothing: every type would be «unknown».
        if (types.length === 0) return;
        setAcceptedTypes(
          new Set(
            types
              .flatMap((x) => [x.term, ...(x.synonyms ?? [])])
              .map((x) => x.toLocaleLowerCase()),
          ),
        );
      } catch {
        // Suggestions are optional.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter]);

  // The form: Escape is Cancel, focus starts in the title. The text step has
  // no Escape: it would throw away what was written.
  const formPanel = useInlinePanel({
    open: step === "form",
    onClose: props.onClose,
  });

  // Into the text once the editor exists (Milkdown builds asynchronously).
  useEffect(() => {
    if (step !== "text") return;
    const timer = setTimeout(() => editor.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [step]);

  /**
   * A type the vocabulary does not know is caught here, before the text,
   * not only at «Create section» after the text was written. Here the type
   * can still be changed; «Continue anyway» keeps it, and the question
   * comes at the end. Without the vocabulary (it did not load, or
   * holds no type), nothing is caught: the server still decides.
   */
  function toText(anyway = false): void {
    if (!title.trim()) {
      props.onToast(t("new.needTitle"), true);
      return;
    }
    if (
      !anyway &&
      acceptedTypes !== null &&
      !acceptedTypes.has(type.trim().toLocaleLowerCase())
    ) {
      setTypeUnknown(true);
      return;
    }
    setTypeUnknown(false);
    setStep("text");
  }

  function currentBody(): string | null {
    if (props.readBody) return props.readBody();
    return editor.current?.getMarkdown() ?? null;
  }

  async function save(decision?: Record<string, unknown>): Promise<void> {
    const body = currentBody();
    if (body === null) return;
    if (!body.trim()) {
      setTextProblem(t("new.needBody"));
      return;
    }
    // A pasted heading would be refused by the server as a heading in a body.
    // Say what to do instead of showing that refusal.
    if (findHeadings(body).length > 0) {
      setTextProblem(t("new.headingInDraft"));
      return;
    }
    setTextProblem(null);
    setBusy(true);
    try {
      const res = await props.adapter.callTool("create_section", {
        file: props.file,
        title: title.trim(),
        body,
        type,
        classification,
        ...(anchor ? { after_section_id: anchor.id, placement } : {}),
        ...(decision ? { type_decision: decision } : {}),
      });
      if (res.isError) {
        const vocabularyProposal = res.structuredContent?.vocabulary_proposal as TermProposal | undefined;
        if (vocabularyProposal) {
          setProposal(vocabularyProposal);
          return;
        }
        props.onToast(serverMessage(res, t("new.failed")), true);
        return;
      }
      const id = String(res.structuredContent?.section_id ?? "");
      props.onToast(t("new.created", { id }));
      setProposal(null);
      props.onCreated(id);
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  const where = anchor
    ? placement === "child"
      ? t("new.whereChild", { title: anchor.title, level })
      : t("new.whereSibling", { title: anchor.title, level })
    : t("new.whereEnd", { level });
  const inherits = anchor
    ? t("new.inherits", {
        classification: valueLabel("classification", classification),
        title: anchor.title,
      })
    : t("new.defaultLevel", {
        classification: valueLabel("classification", classification),
      });

  if (step === "form") {
    return (
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
      <div className="create-section" aria-labelledby={headId} {...formPanel}>
        <div className="eyebrow cs-head" id={headId}>
          {placement === "child" && anchor ? t("new.headChild") : t("new.head")}
        </div>
        <div className="cs-fields">
          <label className="cs-field" htmlFor={titleId}>
            <span className="cs-label">{t("new.titleLabel")}</span>
            <input
              id={titleId}
              className="search-box"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  toText();
                }
              }}
            />
          </label>
          <div className="cs-field">
            <label className="cs-label" id={typeLabelId} htmlFor={typeId}>
              {t("new.typeLabel")}
            </label>
            <TermCombobox
              id={typeId}
              labelId={typeLabelId}
              className="search-box"
              items={knownTypes}
              value={type}
              dropdown
              dropdownLabel={t("new.typeShow")}
              inputRef={typeInput}
              onValueChange={(text) => {
                setType(text);
                setProposal(null);
                setTypeUnknown(false);
              }}
              onSelect={(term) => {
                setType(term);
                setTypeUnknown(false);
              }}
            />
          </div>
        </div>
        {typeUnknown && (
          <div className="cs-type-unknown" role="alert">
            <p>{t("new.typeUnknown", { type: type.trim() })}</p>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-secondary"
                data-safe=""
                onClick={() => {
                  setTypeUnknown(false);
                  typeInput.current?.focus();
                  typeInput.current?.select();
                }}
              >
                {t("new.typeChange")}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => toText(true)}
              >
                {t("new.typeAnyway")}
              </button>
            </div>
          </div>
        )}
        <p className="cs-where">{where}</p>
        <p className="rel-hint">{inherits}</p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => toText()}>
            {t("new.next")}
          </button>
          <button type="button" className="btn btn-secondary" onClick={props.onClose}>
            {t("new.cancel")}
          </button>
        </div>
      </div>
    );
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
    <div className="create-section cs-draft" role="group" aria-labelledby={headId}>
      <div className="eyebrow cs-head" id={headId}>
        {t("new.draftHead")}
      </div>
      <div className="cs-draft-title">
        <strong>{title.trim()}</strong>
        <span className="meta">
          {" "}
          · {type} · h{level}
        </span>
        <button
          type="button"
          className="linkish cs-edit"
          disabled={busy}
          onClick={() => {
            setProposal(null);
            setStep("form");
          }}
        >
          {t("new.edit")}
        </button>
      </div>
      <p className="rel-hint">
        {where} · {inherits}
      </p>
      <TafluxMarkdownEditor
        ref={editor}
        initialValue=""
        resetKey={`new:${props.file}:${anchor?.id ?? ""}:${placement}`}
        level={level}
        disabled={busy}
      />
      {textProblem && (
        <p className="cs-problem" role="alert">
          {textProblem}
        </p>
      )}
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? t("md.saving") : t("new.create")}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={props.onClose}
        >
          {t("new.discard")}
        </button>
      </div>

      {proposal && (
        <VocabularyDialog
          proposal={proposal}
          busy={busy}
          onUseExisting={(term) => {
            setType(term);
            void save({ kind: "use_existing", term });
          }}
          onSynonym={(term) => void save({ kind: "synonym_of", term })}
          onCreateNew={() => void save({ kind: "create_new" })}
          onCancel={() => setProposal(null)}
        />
      )}
    </div>
  );
}

/**
 * Asks before a term enters the curated vocabulary, so one idea does not end
 * up under two words: use a similar term, file it as a synonym, or add it.
 */
function VocabularyDialog(props: {
  proposal: TermProposal;
  busy: boolean;
  onUseExisting: (term: string) => void;
  onSynonym: (term: string) => void;
  onCreateNew: () => void;
  onCancel: () => void;
}): JSX.Element {
  const { proposal } = props;
  const { t } = useI18n();
  const titleId = useId();
  // A decision about vocabulary: focus starts on Cancel, the safe choice.
  const panel = useInlinePanel({ open: true, onClose: props.onCancel });
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="vocab-dialog" aria-labelledby={titleId} {...panel}>
      <div className="eyebrow" id={titleId}>
        {t("voc.notIn", { term: proposal.written })}
      </div>
      {proposal.near_misses.length > 0 ? (
        <>
          <p className="rel-hint">
            {t("voc.close", { kind: proposal.kind, term: proposal.written })}
          </p>
          {proposal.near_misses.map((n) => (
            <div key={n.term} className="rel-row">
              <span className="rel-item">
                <span className="rel-name">{n.term}</span>
                <span className="meta">
                  {" "}
                  {(n.score * 100).toFixed(0)}% · {n.method}
                  {n.description ? ` · ${n.description}` : ""}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-small"
                disabled={props.busy}
                onClick={() => props.onUseExisting(n.term)}
              >
                {t("voc.use")}
              </button>
              <button
                type="button"
                className="btn btn-small"
                disabled={props.busy}
                onClick={() => props.onSynonym(n.term)}
              >
                {t("voc.synonym")}
              </button>
            </div>
          ))}
        </>
      ) : (
        <p className="rel-hint">{t("voc.nothingClose")}</p>
      )}
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={props.busy}
          onClick={props.onCreateNew}
        >
          {t("voc.addNew", { term: proposal.written, kind: proposal.kind })}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          data-safe=""
          disabled={props.busy}
          onClick={props.onCancel}
        >
          {t("new.cancel")}
        </button>
      </div>
    </div>
  );
}
