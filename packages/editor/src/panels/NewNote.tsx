import { useCallback, useId, useState, type JSX } from "react";
import { errorReason, errorText, type Adapter } from "../lib/adapter.js";
import { suggestFileName } from "../lib/names.js";
import { useI18n } from "../lib/i18n.js";
import { CLASSIFICATION_ORDER } from "../lib/classification.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { BundlePicker, type BundleOption } from "./BundlePicker.js";

/**
 * «Neue Notiz» (ADR 0013).
 *
 * This window asks first for the bundle the
 * note is for — always; there is no «decide later» — then for its title and
 * its first section. The note waits in that bundle's inbox, read by that
 * bundle's readers, until someone files it («Einordnen»).
 *
 * The type is not asked here: the note starts with the placeholder type,
 * flagged for review, and gets its type on the note page like any section.
 * Asking for it here would bring the vocabulary protocol (a type nobody
 * curated yet) into a window meant to be quick.
 */

export interface NewNoteProps {
  adapter: Adapter;
  open: boolean;
  onClose: () => void;
  /** After the write: the page reloads and opens the note. */
  onCreated: (file: string, sectionId: string) => void;
  onToast: (message: string, isError?: boolean) => void;
}

/**
 * A file name from the note's title (or heading); the server adds the
 * folder. Follows the rule for new names (ADR 0063, lib/names.ts).
 */
export function fileNameFor(text: string): string {
  return suggestFileName(text);
}

export function NewNote(props: NewNoteProps): JSX.Element {
  const { adapter, onToast } = props;
  const { t, valueLabel, serverMessage } = useI18n();
  const [target, setTarget] = useState("");
  const [offered, setOffered] = useState<BundleOption[] | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const [classification, setClassification] = useState("internal");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const reset = (): void => {
    setTarget("");
    setNoteTitle("");
    setHeading("");
    setBody("");
    setClassification("internal");
    setRefusal(null);
  };
  const close = (): void => {
    reset();
    props.onClose();
  };
  const onLoaded = useCallback((list: BundleOption[]) => setOffered(list), []);

  const missing = !target
    ? t("nn.needTarget")
    : !heading.trim()
      ? t("nn.needHeading")
      : !body.trim()
        ? t("nn.needBody")
        : null;

  const create = async (): Promise<void> => {
    if (missing) {
      setRefusal(missing);
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      const write = (file: string) =>
        adapter.callTool("create_section", {
          file,
          target_bundle: target,
          // "" is the decision «no title of its own» (create_section).
          note_title: noteTitle.trim(),
          title: heading.trim(),
          body: body.trim(),
          classification,
        });
      let res = await write(fileNameFor(noteTitle.trim() || heading.trim()));
      // The name is taken in the bundle's inbox (ADR 0063): this window
      // asks for no file name, so it takes the free one the server names,
      // once.
      if (res.isError && errorReason(res) === "inbox_name_taken") {
        const error = res.structuredContent?.error as
          | { params?: { suggestion?: unknown } }
          | undefined;
        const suggestion = error?.params?.suggestion;
        if (typeof suggestion === "string" && suggestion !== "") {
          res = await write(suggestion);
        }
      }
      if (res.isError) {
        setRefusal(serverMessage(res, t("nn.failed")));
        return;
      }
      const out = res.structuredContent ?? {};
      const file = String(out.file);
      onToast(
        offered?.find((b) => b.path === target)?.my_area
          ? t("nn.createdArea")
          : t("nn.created", { file }),
      );
      reset();
      props.onCreated(file, String(out.section_id));
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: close });

  return (
    <ActionModal open={props.open} onClose={close} labelledBy={titleId} wide>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
      <div className="dialog new-note" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("nn.title")}
        </div>
        <BundlePicker
          adapter={adapter}
          value={target}
          onChange={setTarget}
          onLoaded={onLoaded}
          offerMyArea
        />
        {offered !== null && offered.length === 0 && (
          <p className="meta warn">{t("nn.noBundles")}</p>
        )}
        <label className="axis">
          <span>{t("nn.noteTitle")}</span>
          <input
            className="search-box"
            placeholder={t("nn.noteTitlePh")}
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
          />
        </label>
        <label className="axis">
          <span>{t("nn.heading")}</span>
          <input
            className="search-box"
            value={heading}
            onChange={(e) => setHeading(e.target.value)}
          />
        </label>
        <label className="axis">
          <span>{t("nn.body")}</span>
          <textarea
            className="search-box"
            rows={8}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <label className="axis">
          <span>{t("ba.classification")}</span>
          <select
            value={classification}
            aria-label={t("ba.classification")}
            onChange={(e) => setClassification(e.target.value)}
          >
            {CLASSIFICATION_ORDER.map((v) => (
              <option key={v} value={v}>
                {valueLabel("classification", v)}
              </option>
            ))}
          </select>
        </label>
        <p className="rel-hint">
          {offered?.find((b) => b.path === target)?.my_area ? t("nn.hintArea") : t("nn.hint")}
        </p>
        {refusal && (
          <p className="meta warn" role="alert">
            {refusal}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={() => void create()}
          >
            {busy ? t("nn.creating") : t("nn.create")}
          </button>
          <button
            type="button"
            className="btn-tiny"
            data-safe=""
            disabled={busy}
            onClick={close}
          >
            {t("ba.cancel")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}
