import { useEffect, useId, useRef, useState, type ReactNode, type JSX } from "react";
import {
  TafluxMarkdownEditor,
  type TafluxEditorHandle,
} from "../lib/editor/TafluxMarkdownEditor.js";

import { errorReason, errorText, type Adapter } from "../lib/adapter.js";
import { findHeadings, demoteHeadings, placementOf } from "../lib/headings.js";
import { useI18n } from "../lib/i18n.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import type { SectionPlacement } from "../lib/editor/Toolbar.js";
import { useHeldResetKey } from "../lib/editor/heldResetKey.js";
import type { CaretRequest } from "../lib/editor/caretAnchor.js";

/**
 * One section body in work: the editor (`TafluxMarkdownEditor`) plus saving
 * via `write_section`, the heading check and promote. It never touches a
 * governance axis.
 *
 * Typing a heading is refused at the keystroke (`headingGuard.ts`); a new
 * section comes from the section dialog (`onAddSection`). A heading that
 * still arrives — pasted Markdown — is intercepted before saving (the server
 * would reject it): the user can promote it to a new section (one commit that
 * truncates this body and creates the section), demote it to bold text, or
 * keep editing.
 *
 * Saving and confirming are separate actions: having written a text is not
 * the same as vouching for it, and a confirming save would also confirm edge
 * changes nobody looked at.
 *
 * Undo/redo (⌘Z / ⇧⌘Z, Ctrl+Z / Ctrl+Y) come from Milkdown's history plugin.
 * «Discard» puts the saved text back as one more step in that history, so it
 * needs no confirmation: ⌘Z right after it brings the changes back.
 *
 * «Dirty» means the text differs from the saved one, compared as Markdown,
 * not «a key was pressed»: moving the cursor is no change, and undoing back
 * to the saved text clears it again.
 *
 * Every save sends the stored text this editing started from (`base_body`,
 * ADR 0019). If someone else saved the section in between, the server
 * writes nothing (`section_changed`) and this field shows both versions:
 * the person keeps theirs (saving it replaces the other, now knowingly),
 * takes the stored one, or edits on (see `heldResetKey.ts`, «The price,
 * named»).
 */

/** Actions and state exposed to a host-rendered action bar. */
export interface MarkdownActions {
  dirty: boolean;
  busy: boolean;
  /**
   * Saves; resolves to true only if the text is stored. False when the
   * server refused, or when the body holds a heading and the question about
   * it is now open — either way the person is still with their text.
   */
  save: () => Promise<boolean>;
  saveAndConfirm: () => Promise<boolean>;
  /**
   * Back to the saved text; undoable with ⌘Z while the editor stays. `quiet`
   * skips `onDiscarded` — when leaving, the editor goes away, and «⌘Z brings
   * it back» would be a false promise.
   */
  discard: (opts?: { quiet?: boolean }) => void;
}

export interface MarkdownFieldProps {
  adapter: Adapter;
  file: string;
  sectionId: string;
  initialBody: string;
  /** The heading level of this section, used to preview child vs sibling. */
  level: number;
  /** Whether the section is currently human-confirmed. */
  confirmed: boolean;
  onSaved: (commit: string) => void;
  onError: (message: string) => void;
  /** Test seam: Milkdown needs DOM range support that jsdom lacks. */
  readBody?: () => string;
  /** Renders the action buttons in the host; without it the field renders its own. */
  renderActions?: (a: MarkdownActions) => ReactNode;
  /** Lets a host hold back confirming while there are unsaved changes. */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Asks the host to load the note again: called when a save was refused
   * because someone else changed the section, so `initialBody` brings their
   * text for the comparison.
   */
  onStale?: () => void;
  /** Called after a discard, e.g. to say that ⌘Z brings the text back. */
  onDiscarded?: () => void;
  /** Opens the section dialog after or below this section. */
  onAddSection?: (placement: SectionPlacement) => void;
  /** Where the cursor goes once the editor is built (see caretAnchor.ts). */
  caret?: CaretRequest;
}

export function MarkdownField(props: MarkdownFieldProps): JSX.Element {
  const { t, serverMessage } = useI18n();
  const editor = useRef<TafluxEditorHandle>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  /** A body held back because it contains a heading. */
  const [pending, setPending] = useState<string | null>(null);
  /** A save refused because someone else changed the section meanwhile. */
  const [changed, setChanged] = useState<{
    mine: string;
    confirm: boolean;
  } | null>(null);
  /**
   * The stored text this editing builds on, sent as `base_body`. Not simply
   * `initialBody`: that prop follows the store also while the editor holds
   * unsaved text (see the hook below), and after a save it lags until the
   * host has reloaded.
   *  - It follows `initialBody` only while there are no unsaved changes,
   *    i.e. exactly when the editor itself is rebuilt from it.
   *  - A successful save sets it to the text the server wrote, and marks
   *    the `initialBody` of that moment as already superseded, so the lagging
   *    prop does not pull it back (that would report the person's own save
   *    as someone else's change on the next save).
   */
  const base = useRef(props.initialBody);
  const adopted = useRef(props.initialBody);
  // Not rebuilt from the stored text while there are unsaved changes: a
  // write elsewhere in the file can change the stored body (see the hook).
  const resetKey = useHeldResetKey(
    `${props.file}#${props.sectionId}`,
    props.initialBody,
    dirty,
  );
  const onDirtyChange = props.onDirtyChange;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (dirty || props.initialBody === adopted.current) return;
    base.current = props.initialBody;
    adopted.current = props.initialBody;
  }, [dirty, props.initialBody]);
  // Another section: its own start, never the last one's.
  const identity = `${props.file}#${props.sectionId}`;
  const lastIdentity = useRef(identity);
  if (lastIdentity.current !== identity) {
    lastIdentity.current = identity;
    base.current = props.initialBody;
    adopted.current = props.initialBody;
  }

  function currentBody(): string | null {
    if (props.readBody) return props.readBody();
    return editor.current?.getMarkdown() ?? null;
  }

  /** Puts the saved text back as one undoable step and keeps the cursor there. */
  function discard(opts?: { quiet?: boolean }): void {
    if (!editor.current?.discard()) return;
    setPending(null);
    setChanged(null);
    if (!opts?.quiet) props.onDiscarded?.();
  }

  /** Saves, unless the body contains a heading; then asks first. */
  function attemptSave(confirm = false): Promise<boolean> {
    const body = currentBody();
    if (body === null) return Promise.resolve(false);
    if (findHeadings(body).length > 0) {
      setPending(body);
      return Promise.resolve(false);
    }
    return commit(body, confirm);
  }

  async function promote(): Promise<void> {
    const body = pending;
    if (body === null) return;
    setBusy(true);
    try {
      const res = await props.adapter.callTool("promote_heading", {
        file: props.file,
        section_id: props.sectionId,
        body,
        base_body: base.current,
      });
      if (res.isError && errorReason(res) === "section_changed") {
        // As for a plain save: nothing was written, show both versions.
        setPending(null);
        setChanged({ mine: body, confirm: false });
        props.onStale?.();
        return;
      }
      if (res.isError) {
        props.onError(serverMessage(res, t("md.promoteFailed")));
        return;
      }
      setPending(null);
      editor.current?.markSaved();
      props.onSaved(String(res.structuredContent?.commit ?? ""));
    } catch (e) {
      props.onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function commit(body: string, confirm = false): Promise<boolean> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("write_section", {
        file: props.file,
        section_id: props.sectionId,
        body,
        base_body: base.current,
        ...(confirm ? { confirm: true } : {}),
      });
      if (res.isError) {
        if (errorReason(res) === "section_changed") {
          // Nothing was written. Fetch the other text and show both.
          setPending(null);
          setChanged({ mine: body, confirm });
          props.onStale?.();
          return false;
        }
        props.onError(serverMessage(res, t("md.saveFailed")));
        return false;
      }
      const written = res.structuredContent?.body;
      base.current = typeof written === "string" ? written : body;
      adopted.current = props.initialBody;
      editor.current?.markSaved(currentBody() ?? body);
      setPending(null);
      setChanged(null);
      props.onSaved(String(res.structuredContent?.commit ?? ""));
      return true;
    } catch (e) {
      props.onError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const pendingHeadings = pending ? findHeadings(pending) : [];
  // Nothing is saved yet: focus starts on «Cancel and edit», Escape does the
  // same, and afterwards focus is back in the text, ready to edit.
  const headingTitleId = useId();
  const changedTitleId = useId();
  const headingPanel = useInlinePanel({
    open: pending !== null,
    onClose: () => setPending(null),
    returnFocus: () =>
      hostRef.current?.querySelector<HTMLElement>(".ProseMirror") ?? null,
  });
  // With a test-supplied body there is no editor to report changes.
  const canSave = dirty || Boolean(props.readBody);
  let saveLabel = t("md.saved");
  if (busy) saveLabel = t("md.saving");
  else if (canSave) saveLabel = t("md.save");

  /**
   * Escape leaves the text: the focus goes from the editor to the field
   * around it. Inside the text the browser's own keys are the editor's (⌘[ or
   * Alt+← move the cursor), so without a way out Back was not reachable from
   * the keyboard. The text stays as it is, unsaved included — leaving the
   * page still asks (leave guard).
   *
   * Caught before the editor (capture phase): prosemirror-view marks Enter
   * and Escape as handled on every keydown (`captureKeyDown`, «Enter, Esc»
   * → preventDefault; checked in 1.42.2), so a handler after it only ever
   * saw a handled key. Escape does nothing else in the text. Only a key whose
   * target is the text itself: the toolbar's menus keep their own Escape.
   */
  const leaveText = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== "Escape") return;
    const target = e.target as Element | null;
    if (!target?.closest?.(".ProseMirror")) return;
    e.preventDefault();
    e.stopPropagation();
    hostRef.current?.focus();
  };

  return (
    <div>
      <div
        ref={hostRef}
        className="md-host"
        tabIndex={-1}
        onKeyDownCapture={leaveText}
      >
        <TafluxMarkdownEditor
          ref={editor}
          initialValue={props.initialBody}
          resetKey={resetKey}
          level={props.level}
          disabled={busy}
          onDirtyChange={setDirty}
          {...(props.onAddSection ? { onAddSection: props.onAddSection } : {})}
          caret={props.caret ?? null}
        />
      </div>
      {props.renderActions ? (
        props.renderActions({
          dirty: canSave,
          busy,
          save: () => attemptSave(),
          saveAndConfirm: () => attemptSave(true),
          discard,
        })
      ) : (
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canSave || busy}
            onClick={() => void attemptSave()}
          >
            {saveLabel}
          </button>
          {!props.confirmed && (
            <button
              type="button"
              className="btn"
              disabled={!canSave || busy}
              title={t("md.saveConfirmTitle")}
              onClick={() => void attemptSave(true)}
            >
              {t("md.saveConfirm")}
            </button>
          )}
          {dirty && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              title={t("md.discardTitle", { undo: undoKey() })}
              onClick={() => discard()}
            >
              {t("md.discard")}
            </button>
          )}
        </div>
      )}

      {changed !== null && (
        <div
          className="heading-dialog"
          role="alert"
          aria-labelledby={changedTitleId}
        >
          <div className="eyebrow" id={changedTitleId}>
            {t("md.changedTitle")}
          </div>
          <p className="rel-hint">{t("md.changedLead")}</p>
          <div className="changed-compare">
            <div>
              <div className="meta">{t("md.changedStored")}</div>
              <pre data-testid="changed-stored">{props.initialBody}</pre>
            </div>
            <div>
              <div className="meta">{t("md.changedMine")}</div>
              <pre data-testid="changed-mine">{changed.mine}</pre>
            </div>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              // Knowingly over the other text: the base is now what the
              // person has just been shown. If it changed yet again, the
              // server refuses once more, and the panel shows the newer one.
              onClick={() => {
                // From now on the base is the text just shown. Through
                // attemptSave, so a heading in my text still gets its
                // question and goes to promote_heading with this base.
                base.current = props.initialBody;
                adopted.current = props.initialBody;
                const again = changed;
                setChanged(null);
                void attemptSave(again.confirm);
              }}
            >
              {t("md.changedKeepMine")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              // Back to the saved text; with nothing unsaved the editor is
              // rebuilt from the stored one, and ⌘Z still brings mine back.
              onClick={() => discard({ quiet: true })}
            >
              {t("md.changedTakeStored")}
            </button>
            <button
              type="button"
              className="btn"
              data-safe=""
              disabled={busy}
              onClick={() => setChanged(null)}
            >
              {t("md.changedEdit")}
            </button>
          </div>
        </div>
      )}

      {pending !== null && (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
        <div
          className="heading-dialog"
          aria-labelledby={headingTitleId}
          {...headingPanel}
        >
          <div className="eyebrow" id={headingTitleId}>
            {t("md.headingTitle")}
          </div>
          <p className="rel-hint">{t("md.headingLead")}</p>
          <ul className="heading-list">
            {pendingHeadings.map((h) => (
              <li key={h.line}>
                <strong>{h.title}</strong>
                <span className="meta">
                  {" "}
                  {placementOf(h.level, props.level) === "child"
                    ? t("md.placementChild", { level: h.level })
                    : t("md.placementSibling", { level: h.level })}
                </span>
              </li>
            ))}
          </ul>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void promote()}
            >
              {t("md.promote")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void commit(demoteHeadings(pending))}
            >
              {t("md.demote")}
            </button>
            <button
              type="button"
              className="btn"
              data-safe=""
              disabled={busy}
              onClick={() => setPending(null)}
            >
              {t("md.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** How undo is spelled on this machine, for hints. */
export function undoKey(): string {
  const mac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  return mac ? "⌘Z" : "Ctrl+Z";
}
