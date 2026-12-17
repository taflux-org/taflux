import { useId, useRef, useState, type JSX } from "react";
import { errorReason, type Adapter, type NoteDefaults } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * The defaults of one file (`taflux.defaults`): owner, review interval and
 * the ceiling for machine care, for every section that has no value of its
 * own. Read order on the server: the section's own value, then this, then
 * the default of the section's type in the vocabulary.
 *
 * Kept small and next to «Move…»: it is set rarely, and a changed interval
 * changes when every section without its own comes up for review again.
 * Only changed fields are sent; an emptied field removes the default.
 *
 * The window («File…») also holds the
 * note's own title (`set_note_title`): the one place for what belongs to the
 * file rather than to a section. An emptied title removes it; a title equal
 * to the first heading is not stored, and the window says so.
 */

export interface FileDefaultsProps {
  adapter: Adapter;
  file: string;
  defaults?: NoteDefaults;
  /** The note's own title (frontmatter `title`); absent when it has none. */
  noteTitle?: string;
  onSaved: () => void;
  onToast: (message: string, isError?: boolean) => void;
  guard?: (go: () => void) => void;
}

const CAPS = ["human_only", "human_on_doubt", "ai_curated"] as const;

export function FileDefaults(props: FileDefaultsProps): JSX.Element {
  const { adapter, onToast } = props;
  const { t, serverMessage, valueLabel } = useI18n();
  const current = props.defaults ?? {};
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState(current.owner ?? "");
  const [interval, setInterval] = useState(current.review_interval ?? "");
  const [cap, setCap] = useState<string>(current.curation_cap ?? "");
  const [title, setTitle] = useState(props.noteTitle ?? "");
  /** The stored title when the box opened: the base of a change. */
  const openedTitle = useRef<string | null>(props.noteTitle ?? null);
  const [busy, setBusy] = useState(false);

  const openBox = (): void => {
    // Start from what is stored, not from an abandoned earlier edit.
    setOwner(current.owner ?? "");
    setInterval(current.review_interval ?? "");
    setCap(current.curation_cap ?? "");
    setTitle(props.noteTitle ?? "");
    openedTitle.current = props.noteTitle ?? null;
    setOpen(true);
  };

  /** Only what changed; an emptied field removes the default (null). */
  const patch = (): Record<string, string | null> => {
    const out: Record<string, string | null> = {};
    const diff = (key: keyof NoteDefaults, value: string): void => {
      const v = value.trim();
      if (v === (current[key] ?? "")) return;
      out[key] = v === "" ? null : v;
    };
    diff("owner", owner);
    diff("review_interval", interval);
    diff("curation_cap", cap);
    return out;
  };

  const save = async (): Promise<void> => {
    const defaults = patch();
    const titleChanged = title.trim() !== (props.noteTitle ?? "");
    if (Object.keys(defaults).length === 0 && !titleChanged) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      let dropped = false;
      if (titleChanged) {
        const res = await adapter.callTool("set_note_title", {
          file: props.file,
          title: title.trim(),
          // The title as it was when the box opened (ADR 0019).
          base_title: openedTitle.current,
        });
        if (res.isError) {
          onToast(serverMessage(res, t("fd.failed")), true);
          if (errorReason(res) === "note_title_changed") {
            // Start again from the current title.
            setOpen(false);
            props.onSaved();
          }
          return;
        }
        dropped = res.structuredContent?.dropped === "same_as_heading";
      }
      if (Object.keys(defaults).length > 0) {
        const res = await adapter.callTool("set_file_defaults", {
          file: props.file,
          defaults,
        });
        if (res.isError) {
          onToast(serverMessage(res, t("fd.failed")), true);
          if (titleChanged) props.onSaved();
          return;
        }
      }
      onToast(dropped ? t("fd.titleDropped") : t("fd.saved"), dropped);
      setOpen(false);
      props.onSaved();
    } finally {
      setBusy(false);
    }
  };

  const openButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const ids = {
    owner: useId(),
    interval: useId(),
    cap: useId(),
    title: useId(),
    titleHint: useId(),
  };
  const panel = useInlinePanel({
    open,
    onClose: () => setOpen(false),
    returnFocus: () => openButton.current,
  });

  const opener = (
    <>
      <button
        type="button"
        ref={openButton}
        className="btn-tiny"
        onClick={() => (props.guard ? props.guard(openBox) : openBox())}
      >
        {t("fd.open")}
      </button>
      {/* What is set is not shown beside the button («reisebuero · review
          every 6M»): unlabelled, in the head it would read as a stray word.
          It is in the window, with its label. */}
    </>
  );

  // A modal window (ActionModal.tsx).
  return (
    <>
      {opener}
      <ActionModal
        open={open}
        onClose={() => setOpen(false)}
        labelledBy={titleId}
      >
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
        <div className="dialog fd-form" aria-labelledby={titleId} {...panel}>
          <div className="dialog-title" id={titleId}>
            {t("fd.title")}
          </div>
          <label htmlFor={ids.title}>{t("fd.noteTitle")}</label>
          <input
            id={ids.title}
            className="search-box"
            value={title}
            placeholder={t("fd.noteTitlePh")}
            aria-describedby={ids.titleHint}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="meta" id={ids.titleHint}>
            {t("fd.noteTitleHint")}
          </div>
          <div className="fd-sub">{t("fd.defaultsHead")}</div>
          <div className="meta">{t("fd.intro")}</div>
          <label htmlFor={ids.owner}>{t("fd.owner")}</label>
          <input
            id={ids.owner}
            className="search-box"
            value={owner}
            placeholder={t("fd.ownerPh")}
            onChange={(e) => setOwner(e.target.value)}
          />
          <label htmlFor={ids.interval}>{t("fd.interval")}</label>
          <input
            id={ids.interval}
            className="search-box"
            value={interval}
            placeholder={t("fd.intervalPh")}
            onChange={(e) => setInterval(e.target.value)}
          />
          <label htmlFor={ids.cap}>{t("fd.cap")}</label>
          <select
            id={ids.cap}
            value={cap}
            onChange={(e) => setCap(e.target.value)}
          >
            <option value="">{t("fd.capNone")}</option>
            {CAPS.map((c) => (
              <option key={c} value={c}>
                {valueLabel("maintenance", c)}
              </option>
            ))}
          </select>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void save()}
            >
              {t("fd.save")}
            </button>
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t("fd.cancel")}
            </button>
          </div>
          <div className="meta">{t("fd.foot")}</div>
        </div>
      </ActionModal>
    </>
  );
}
