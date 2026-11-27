import { Dialog } from "@ark-ui/react/dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A box of the note page shown as a modal window (decided 2026-11-13):
 * editing a heading, adding, changing or resolving an edge, a new section,
 * moving a file, its defaults.
 *
 * Until then these boxes opened in the flow below their button
 * (`useInlinePanel`), deliberately without an overlay so the page stayed
 * usable. That did not hold on a long note: the box pushed the text down,
 * opened far from where one looked, and the page under it changed while one
 * typed. A modal stands in one place, over the page, and is plainly a step
 * of its own. The price — the note is not readable beside it — is paid back
 * where it matters by saying in the window what it is about (the section,
 * where a new one lands).
 *
 * The box inside keeps its own behaviour (`useInlinePanel`: first field
 * focused, Escape = its Cancel, focus back to the trigger); this adds the
 * scrim, the focus trap and the portal. A click on the scrim does not close
 * it: a half-typed form would be lost by a stray click. Escape does, as the
 * box's Cancel.
 *
 * Rendered in a portal, so no ancestor with a transform or an overflow can
 * pin the fixed scrim to a part of the page — «Move…» and «Defaults…» sit in
 * the note's sticky group, which is shifted by a transform. React's own
 * portal, not Ark's: Ark mounts its portal one effect later, so the window
 * would not be there yet right after the click that opens it.
 */
export function ActionModal(props: {
  open: boolean;
  /** What closing without an answer means: the box's Cancel. */
  onClose: () => void;
  /** The box's title element, which names the window. */
  labelledBy?: string;
  /** Plain name, when the box has no title element of its own. */
  label?: string;
  /** Wider window, for boxes with lists (edges, moving) or a text editor. */
  wide?: boolean;
  /**
   * Whether Escape closes the window. Off where the box holds written text
   * that Escape would throw away unasked (a new section's text): there the
   * box's own buttons decide, as before in the flow.
   */
  closeOnEscape?: boolean;
  children: ReactNode;
}): JSX.Element {
  const content = useRef<HTMLDivElement>(null);
  /**
   * Opened while the leave question is still up (its «Save» or «Discard»
   * leads straight here: «+ Section after», «Move…» with unsaved text), the
   * window waits until the question is gone. Ark stacks a window opened over
   * another as its child and closes it with its parent — the window shut
   * again at once (found 2026-11-13).
   */
  const questionUp =
    props.open &&
    typeof document !== "undefined" &&
    document.querySelector('[role="alertdialog"]') !== null;
  const [, retry] = useState(0);
  useEffect(() => {
    if (!questionUp) return;
    const timer = window.setTimeout(() => retry((n) => n + 1), 20);
    return () => window.clearTimeout(timer);
  });
  return (
    <Dialog.Root
      open={props.open && !questionUp}
      lazyMount
      unmountOnExit
      closeOnInteractOutside={false}
      // Neither a press nor the focus elsewhere closes it.
      onInteractOutside={(e) => e.preventDefault()}
      onFocusOutside={(e) => e.preventDefault()}
      onOpenChange={(d) => {
        if (!d.open) props.onClose();
      }}
      closeOnEscape={props.closeOnEscape ?? true}
      // The first field, as the box itself would (useInlinePanel): Ark's
      // default is the first tabbable element, often a button before it.
      initialFocusEl={() =>
        content.current?.querySelector<HTMLElement>(
          "input:not([type=hidden]):not(:disabled), textarea:not(:disabled), select:not(:disabled), [contenteditable='true']",
        ) ??
        content.current?.querySelector<HTMLElement>(
          "[data-safe]:not(:disabled)",
        ) ??
        null
      }
    >
      {createPortal(
        <Dialog.Positioner className="scrim action-scrim">
          <Dialog.Content
            ref={content}
            className={props.wide ? "action-modal wide" : "action-modal"}
            {...(props.labelledBy
              ? { "aria-labelledby": props.labelledBy }
              : {})}
            {...(props.label ? { "aria-label": props.label } : {})}
          >
            {props.children}
          </Dialog.Content>
        </Dialog.Positioner>,
        document.body,
      )}
    </Dialog.Root>
  );
}
