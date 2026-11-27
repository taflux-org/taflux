import { LeaveQuestion } from "./ui/LeaveQuestion.js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Unsaved text is never dropped by moving on.
 *
 * The section in work keeps its text in the editor; when it is unmounted, the
 * text is gone. That happened on every way out of the section: another
 * section's heading, the list, search, the review queue, switching views,
 * moving the note — and, most visibly, after «+ Section after», when the new
 * section was opened. Nothing asked.
 *
 * Now there is one guard, and every way out goes through it. The section in
 * work registers itself while it has unsaved changes; `guard(go)` runs `go`
 * at once when nothing is unsaved and otherwise asks first: Save, Discard or
 * Cancel. Save leaves only after the save succeeded — a refused save, or a
 * body that turns out to hold a heading, keeps the person with their text.
 *
 * A guard at each caller would miss the next caller; that is how the gap came
 * about in the first place. Closing the tab is covered by `beforeunload`.
 *
 * The question is a modal (`LeaveQuestion`), not a box beside the section.
 * It used to sit inline above the section's actions and scroll itself into
 * view — so a click on a section far below threw the page back up to the one
 * being left. A modal needs no scrolling: the page stays where the person
 * clicked. Scrolling back happens only where it is the point: «Keep editing»
 * and a save that did not go through both return to the text (`reveal`).
 */

/** The section in work while it has unsaved changes. */
export interface DirtyWork {
  sectionId: string;
  /** Named in the question: the section itself may be out of view. */
  title: string;
  /** Brings the section's text into view and puts the cursor there. */
  reveal: () => void;
  /** Saves the text; true only if it is stored. */
  save: () => Promise<boolean>;
  /** Drops the unsaved text. */
  discard: () => void;
}

export type LeaveAnswer = "save" | "discard" | "cancel";

export interface LeaveGuard {
  /** Registers (or, with null, clears) the section with unsaved text. */
  register: (work: DirtyWork | null) => void;
  /** Runs `go` now, or once the person has answered the question. */
  guard: (go: () => void) => void;
  /**
   * True while a section holds unsaved text. For the browser's Back button,
   * which cannot be stopped in advance: `popstate` arrives after the history
   * has moved, so the caller must know at once whether to put the address
   * back before asking (entwurf-seitenmodell.md §3.2). `guard` alone would
   * only tell it afterwards, by having run `go` or not.
   */
  hasUnsaved: () => boolean;
  /**
   * The section holding unsaved text, or null. For the table of contents,
   * which marks it (•) so one finds the way back to it (§4.5).
   */
  unsavedSectionId: () => string | null;
  /** The open question: which section it is about. */
  question: { sectionId: string; title: string; busy: boolean } | null;
  answer: (choice: LeaveAnswer) => void;
}

const LeaveGuardContext = createContext<LeaveGuard | null>(null);

/**
 * After the modal has closed: while it is open its focus trap holds focus
 * inside and would take back a focus set into the text at once.
 */
function revealAfterClose(work: DirtyWork): void {
  window.setTimeout(() => work.reveal(), 0);
}

/** The guard's state; the owner puts it into `LeaveGuardProvider`. */
export function useLeaveGuardState(): LeaveGuard {
  const work = useRef<DirtyWork | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const [question, setQuestion] = useState<LeaveGuard["question"]>(null);
  const [dirty, setDirty] = useState(false);

  const register = useCallback((next: DirtyWork | null) => {
    work.current = next;
    setDirty(next !== null);
    // The text was saved or discarded in the section itself: nothing left to
    // ask about, and nothing to do on its behalf.
    if (next === null) {
      pending.current = null;
      setQuestion(null);
    }
  }, []);

  const guard = useCallback((go: () => void) => {
    const current = work.current;
    if (!current) {
      go();
      return;
    }
    pending.current = go;
    setQuestion({
      sectionId: current.sectionId,
      title: current.title,
      busy: false,
    });
  }, []);

  const answer = useCallback((choice: LeaveAnswer) => {
    const current = work.current;
    const go = pending.current;
    if (choice === "cancel" || !current || !go) {
      pending.current = null;
      setQuestion(null);
      // «Keep editing»: back to the text, which is what was chosen.
      if (current) revealAfterClose(current);
      return;
    }
    if (choice === "discard") {
      current.discard();
      work.current = null;
      pending.current = null;
      setQuestion(null);
      setDirty(false);
      go();
      return;
    }
    setQuestion({
      sectionId: current.sectionId,
      title: current.title,
      busy: true,
    });
    void current.save().then((saved) => {
      pending.current = null;
      setQuestion(null);
      // Not saved: the reason is at the section (an error, or the heading
      // question), so that is where the person is taken, with their text.
      if (!saved) {
        revealAfterClose(current);
        return;
      }
      work.current = null;
      setDirty(false);
      go();
    });
  }, []);

  // Closing or reloading the tab: the browser's own question. It shows its
  // own wording; a custom text is ignored by current browsers.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const hasUnsaved = useCallback(() => work.current !== null, []);
  const unsavedSectionId = useCallback(
    () => work.current?.sectionId ?? null,
    [],
  );

  return useMemo(
    () => ({ register, guard, hasUnsaved, unsavedSectionId, question, answer }),
    [register, guard, hasUnsaved, unsavedSectionId, question, answer],
  );
}

/** Provides the guard and shows its question. */
export function LeaveGuardProvider(props: {
  value: LeaveGuard;
  children: ReactNode;
}): JSX.Element {
  return (
    <LeaveGuardContext.Provider value={props.value}>
      {props.children}
      <LeaveQuestion guard={props.value} />
    </LeaveGuardContext.Provider>
  );
}

/**
 * Makes sure a guard exists below this point. The app provides one; a panel
 * rendered on its own (tests, an MCP Apps host) gets its own, so its section
 * in work is protected on the ways out it has itself.
 */
export function EnsureLeaveGuard(props: { children: ReactNode }): JSX.Element {
  const outer = useContext(LeaveGuardContext);
  const own = useLeaveGuardState();
  if (outer) return <>{props.children}</>;
  return <LeaveGuardProvider value={own}>{props.children}</LeaveGuardProvider>;
}

export function useLeaveGuard(): LeaveGuard {
  const guard = useContext(LeaveGuardContext);
  if (!guard) {
    throw new Error("useLeaveGuard needs a LeaveGuardProvider above it");
  }
  return guard;
}
