import { useId, useRef, useState, type JSX } from "react";
import { errorReason, errorText, type Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * Title and level of a section heading, through `set_heading`.
 *
 * Two steps when the level changes, like merging vocabulary: «Show what
 * changes» asks the server for a preview (nothing is written), which lists
 * the headings that move, every section that gets a new parent, and whether
 * review is reopened. Only «Apply» writes, in one commit. Editing a field
 * after the preview voids it.
 *
 * Only the title changed: «Apply» right away. A new
 * title moves nothing, so the preview only repeated the change one had just
 * typed; what it added — that a confirmed section is reopened — stands
 * under the fields from the start instead (`confirmed`).
 *
 * The level moves the subsections along (the server does that); their own
 * parent stays, but later sections can be regrouped, which is exactly what
 * the preview is for.
 */

interface Ref {
  section_id: string;
  title: string;
}

interface Preview {
  title: { from: string; to: string } | null;
  levels: { section_id: string; title: string; from: number; to: number }[];
  parents: {
    section_id: string;
    title: string;
    from: Ref | null;
    to: Ref | null;
  }[];
  reopens: string[];
}

export interface HeadingEditorProps {
  adapter: Adapter;
  file: string;
  sectionId: string;
  title: string;
  level: number;
  /** Confirmed: any change reopens it for review; said before applying. */
  confirmed?: boolean;
  onChanged: (commit: string) => void;
  onError: (message: string) => void;
  /** The heading changed since the dialog opened (ADR 0019): reload. */
  onStale?: () => void;
}

const LEVELS = [1, 2, 3, 4, 5, 6] as const;

export function HeadingEditor(props: HeadingEditorProps): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(props.title);
  /** The heading as it was when the dialog opened: the base of the change. */
  const openedWith = useRef({ title: props.title, level: props.level });
  const [level, setLevel] = useState(props.level);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  const close = (): void => {
    setOpen(false);
    setPreview(null);
  };
  const panel = useInlinePanel({
    open,
    onClose: close,
    returnFocus: () => openButton.current,
  });

  const changed = title.trim() !== props.title || level !== props.level;
  /** Only a new level regroups sections; only then is a preview worth it. */
  const levelChanged = level !== props.level;
  const titleOk = title.trim() !== "" && !/[\r\n]/.test(title);

  async function call(confirm: boolean): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_heading", {
        file: props.file,
        section_id: props.sectionId,
        // What the person saw when opening (ADR 0019): if someone renamed
        // or moved the heading since, the server changes nothing.
        base_title: openedWith.current.title,
        base_level: openedWith.current.level,
        ...(title.trim() !== props.title ? { title: title.trim() } : {}),
        ...(level !== props.level ? { level } : {}),
        ...(confirm ? { confirm: true } : {}),
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("he.failed")));
        if (errorReason(res) === "section_changed") {
          // The heading changed since the dialog opened: close it and load
          // the note again, so reopening starts from the current heading.
          close();
          props.onStale?.();
        }
        return;
      }
      const s = (res.structuredContent ?? {}) as unknown as Preview & {
        commit?: string;
      };
      if (!confirm) {
        setPreview({
          title: s.title ?? null,
          levels: s.levels ?? [],
          parents: s.parents ?? [],
          reopens: s.reopens ?? [],
        });
        return;
      }
      close();
      props.onChanged(String(s.commit ?? ""));
    } catch (e) {
      props.onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  // Quotation marks differ per language, so they come from the texts.
  const where = (r: Ref | null): string =>
    r ? t("he.ref", { title: r.title }) : t("he.top");

  const opener = (
    <button
      ref={openButton}
      type="button"
      className="iconbtn heading-edit"
      aria-label={t("he.open")}
      title={t("he.open")}
      onClick={() => {
        openedWith.current = { title: props.title, level: props.level };
        setTitle(props.title);
        setLevel(props.level);
        setPreview(null);
        setOpen(true);
      }}
    >
      <Icon name="pen" size={15} />
    </button>
  );

  // A modal window (ActionModal.tsx).
  return (
    <>
      {opener}
      <ActionModal open={open} onClose={close} labelledBy={titleId}>
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
        <div
          className="dialog heading-editor"
          aria-labelledby={titleId}
          {...panel}
        >
          <div className="dialog-title" id={titleId}>
            {t("he.label")}
          </div>
          <div className="heading-editor-fields">
            <label className="he-field he-title">
              <span>{t("he.title")}</span>
              <input
                className="search-box"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setPreview(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && changed && titleOk && !busy) {
                    e.preventDefault();
                    void call(preview !== null || !levelChanged);
                  }
                }}
              />
            </label>
            <label className="he-field he-level">
              <span>{t("he.level")}</span>
              <select
                value={level}
                onChange={(e) => {
                  setLevel(Number(e.target.value));
                  setPreview(null);
                }}
              >
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    h{l}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {preview === null ? (
            levelChanged ? (
              <div className="meta">{t("he.foot")}</div>
            ) : (
              props.confirmed &&
              changed && <div className="axis-type-hint">{t("he.reopens")}</div>
            )
          ) : (
            <div className="heading-preview" role="status">
              {preview.title && (
                <div>
                  {t("he.titleChange", {
                    from: preview.title.from,
                    to: preview.title.to,
                  })}
                </div>
              )}
              {preview.levels.length > 0 && (
                <>
                  <div className="eyebrow">{t("he.levelsHead")}</div>
                  <ul>
                    {preview.levels.map((l) => (
                      <li key={l.section_id}>
                        {t("he.levelLine", {
                          title: l.title,
                          from: l.from,
                          to: l.to,
                        })}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {preview.parents.length > 0 && (
                <>
                  <div className="eyebrow">{t("he.parentsHead")}</div>
                  <ul>
                    {preview.parents.map((p) => (
                      <li key={p.section_id}>
                        {t("he.parentLine", {
                          title: p.title,
                          from: where(p.from),
                          to: where(p.to),
                        })}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {preview.levels.length > 0 && preview.parents.length === 0 && (
                <div className="meta">{t("he.noRegroup")}</div>
              )}
              {preview.reopens.length > 0 && (
                <div className="axis-type-hint">{t("he.reopens")}</div>
              )}
            </div>
          )}

          <div className="dialog-actions">
            {preview === null && levelChanged ? (
              <button
                type="button"
                className="btn-primary"
                disabled={busy || !titleOk}
                onClick={() => void call(false)}
              >
                {t("he.preview")}
              </button>
            ) : preview === null ? (
              <button
                type="button"
                className="btn-primary"
                disabled={busy || !changed || !titleOk}
                onClick={() => void call(true)}
              >
                {t("he.apply")}
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void call(true)}
              >
                {t("he.apply")}
              </button>
            )}
            <button
              type="button"
              className="btn-tiny"
              data-safe=""
              disabled={busy}
              onClick={close}
            >
              {t("he.cancel")}
            </button>
          </div>
        </div>
      </ActionModal>
    </>
  );
}
