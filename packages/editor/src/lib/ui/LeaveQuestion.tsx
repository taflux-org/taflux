import { Dialog } from "@ark-ui/react/dialog";
import { Portal } from "@ark-ui/react/portal";
import { useId, useRef, type JSX } from "react";
import { useI18n } from "../i18n.js";
import type { LeaveGuard } from "../leave-guard.js";

/**
 * The leave question as a modal: «Unsaved changes in «X» — Save, Discard,
 * Keep editing».
 *
 * An alertdialog (Ark): focus is held inside and starts on «Keep editing»,
 * the safe choice; Escape and a click on the scrim mean the same. While a
 * save runs, nothing closes it.
 *
 * Focus is not handed back on close; the answer decides where it goes: the
 * section to go to, or, for «Keep editing» and a failed save, the text
 * (`DirtyWork.reveal`). Handing it back would focus the text of the section
 * being left wherever that stays on the page (adding a section after it),
 * and focusing scrolls. Measured: on the common ways out the left editor is
 * already gone, so this is a guard for the rarer case, not the cure for the
 * jump — the jump came from the inline box scrolling itself into view.
 *
 * Rendered in a portal, so no ancestor with a transform or an overflow can
 * pin the fixed scrim to a part of the page.
 */
export function LeaveQuestion(props: { guard: LeaveGuard }): JSX.Element {
  const { t } = useI18n();
  const { question, answer } = props.guard;
  const keepEditing = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const hintId = useId();
  const busy = question?.busy ?? false;

  return (
    <Dialog.Root
      open={question !== null}
      role="alertdialog"
      lazyMount
      unmountOnExit
      restoreFocus={false}
      initialFocusEl={() => keepEditing.current}
      closeOnEscape={!busy}
      closeOnInteractOutside={!busy}
      onOpenChange={(d) => {
        if (!d.open && !busy) answer("cancel");
      }}
    >
      <Portal>
        <Dialog.Positioner className="scrim">
          <Dialog.Content
            className="leave-modal"
            aria-labelledby={titleId}
            aria-describedby={hintId}
          >
            <Dialog.Title className="leave-modal-title" id={titleId}>
              {t("leave.ask", { title: question?.title ?? "" })}
            </Dialog.Title>
            <Dialog.Description className="rel-hint" id={hintId}>
              {t("leave.hint")}
            </Dialog.Description>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => answer("save")}
              >
                {busy ? t("md.saving") : t("leave.save")}
              </button>
              <button
                type="button"
                className="btn btn-secondary leave-discard"
                disabled={busy}
                onClick={() => answer("discard")}
              >
                {t("leave.discard")}
              </button>
              <button
                ref={keepEditing}
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => answer("cancel")}
              >
                {t("leave.cancel")}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
