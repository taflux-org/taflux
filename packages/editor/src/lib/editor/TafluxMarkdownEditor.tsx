import { defaultValueCtx, Editor, editorViewCtx, parserCtx, remarkStringifyOptionsCtx, rootCtx } from "@milkdown/core";
import { history } from "@milkdown/plugin-history";
import {
  commonmark,
  headingKeymap,
  remarkPreserveEmptyLinePlugin,
  wrapInHeadingInputRule,
} from "@milkdown/preset-commonmark";
import { gfm } from "@milkdown/preset-gfm";
import { closeHistory } from "@milkdown/prose/history";
import { Fragment, type Node as PmNode, Slice } from "@milkdown/prose/model";
import { NodeSelection, Plugin, TextSelection } from "@milkdown/prose/state";
import type { EditorView } from "@milkdown/prose/view";
import { nord } from "@milkdown/theme-nord";
import { $inputRule, $prose, getMarkdown } from "@milkdown/utils";
import { forwardRef, type JSX, type ReactNode, useEffect, useImperativeHandle, useRef, useState } from "react";
import { withPlaceholderDefinitions } from "../footnotes.js";
import { useI18n } from "../i18n.js";
import { type CaretAnchor, type CaretRequest, locateAnchor, scrollParent } from "./caretAnchor.js";
import {
  addColumnCommand,
  addRowCommand,
  alignColumnCommand,
  type Command,
  deleteColumnCommand,
  deleteRowCommand,
  deleteTableCommand,
  insertTableCommand,
  NO_TABLE,
  redoCommand,
  removeLinkCommand,
  setLinkHrefCommand,
  type ToolbarState,
  toggleListCommand,
  toggleMarkCommand,
  toggleQuoteCommand,
  toolbarState,
  undoCommand,
} from "./commands.js";
import { headingGuardRule } from "./headingGuard.js";
import { EDITOR_STRINGIFY_OPTIONS } from "./markdownStyle.js";
import { type SectionPlacement, Toolbar, type ToolbarAction } from "./Toolbar.js";
import { taskListPlugin } from "./taskList.js";

/**
 * The Markdown editor of taflux, encapsulated: Milkdown (commonmark + GFM +
 * history) with the toolbar, and nothing about sections, saving or review.
 * Those stay in the host (`MarkdownField`), which talks to this component
 * through a small handle. The engine behind it can change without touching
 * the host.
 *
 * «Dirty» means «differs from the saved text», compared as Markdown, not «a
 * key was pressed». The saved text is what the editor was created with, or
 * what the host last declared saved (`markSaved`).
 */

export interface TafluxEditorHandle {
  /** The current text as Markdown, or null before the editor is ready. */
  getMarkdown: () => string | null;
  /** Back to the saved text as one undoable step; false if nothing to do. */
  discard: () => boolean;
  /** Declares the current text (or `text`) the saved one. */
  markSaved: (text?: string) => void;
  focus: () => void;
  /**
   * Puts a footnote reference `[^label]` at the cursor (ADR 0100); taflux
   * writes its definition on save. False before the editor is ready.
   */
  insertFootnote: (label: string) => boolean;
}

export interface TafluxMarkdownEditorProps {
  initialValue: string;
  /** Recreates the editor when it changes (another section, new content). */
  resetKey: string;
  /** Heading level of the section; below an h6 there is no subsection. */
  level: number;
  toolbar?: boolean;
  disabled?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Opens the section dialog (toolbar menu and the typed-heading hint). A
   * draft that is not a section yet passes nothing: it has nothing to add to.
   */
  onAddSection?: (placement: SectionPlacement) => void;
  /**
   * Where the cursor goes once the editor is built, with focus. An anchor:
   * where the person clicked in the reading view, and the clicked line is
   * kept at the same height on screen, so nothing jumps. `"start"`: the
   * beginning of the text (taken by heading or pen). Null: no focus, as for
   * a section opened from the list or the search. Read once per build.
   */
  caret?: CaretRequest;
  /** Opens the choice of a source for a footnote at the cursor. */
  onCite?: () => void;
  /** Title and resource of a cited source, shown when pointing at its reference. */
  describeFootnote?: (label: string) => string | undefined;
  /** Shown while a footnote reference is selected (a click on it). */
  renderFootnote?: (label: string) => ReactNode;
}

/** Shortcuts of Milkdown's heading keymap that turn a block into a heading. */
const HEADING_SHORTCUTS = ["TurnIntoH1", "TurnIntoH2", "TurnIntoH3", "TurnIntoH4", "TurnIntoH5", "TurnIntoH6"] as const;

const TABLE_ACTIONS = new Set<ToolbarAction>([
  "tableInsert",
  "rowAbove",
  "rowBelow",
  "colLeft",
  "colRight",
  "alignLeft",
  "alignCenter",
  "alignRight",
  "rowDelete",
  "colDelete",
  "tableDelete",
]);

const EMPTY_STATE: ToolbarState = {
  strong: false,
  emphasis: false,
  strike: false,
  code: false,
  list: null,
  quote: false,
  canUndo: false,
  canRedo: false,
  table: NO_TABLE,
  link: null,
};

export const TafluxMarkdownEditor = forwardRef<TafluxEditorHandle, TafluxMarkdownEditorProps>(
  function TafluxMarkdownEditor(props, ref) {
    const { t } = useI18n();
    const hostRef = useRef<HTMLDivElement | null>(null);
    const editorRef = useRef<Editor | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const baseline = useRef<string | null>(null);
    const [dirty, setDirty] = useState(false);
    const [tb, setTb] = useState<ToolbarState>(EMPTY_STATE);
    // Read at use time, so a language switch applies without a rebuild.
    const labels = useRef({ task: "" });
    labels.current = { task: t("tb.taskDone") };
    /** Focus back into the text once the section menu has closed. */
    const refocus = useRef(false);
    const onDirtyChange = useRef(props.onDirtyChange);
    onDirtyChange.current = props.onDirtyChange;
    const caret = useRef(props.caret);
    caret.current = props.caret;
    /**
     * The request last carried out. A request is used once: the editor is
     * rebuilt after every save (the stored text changes), and carrying it out
     * again would put the cursor back at the old click and scroll there.
     */
    const caretDone = useRef<CaretRequest>(null);
    /** A heading was typed and refused; shown until dismissed or acted on. */
    const [headingHint, setHeadingHint] = useState(false);
    /** Read at use time, like `labels`. */
    const describe = useRef(props.describeFootnote);
    describe.current = props.describeFootnote;
    /** The label of the footnote reference a click selected, if any. */
    const [footnote, setFootnote] = useState<string | null>(null);

    useEffect(() => {
      onDirtyChange.current?.(dirty);
    }, [dirty]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: built once per content (`resetKey`); a rebuild for a new `initialValue` would throw away the cursor and the undo history.
    useEffect(() => {
      let disposed = false;
      // A hint about the previous content does not apply to new content.
      setHeadingHint(false);
      const host = hostRef.current;
      if (!host) return;

      // Reports every state change to React: toolbar state on each update,
      // dirty only when the document changed.
      const observer = $prose(
        () =>
          new Plugin({
            view: (view) => {
              viewRef.current = view;
              return {
                update: (v, prev) => {
                  setTb(toolbarState(v.state));
                  setFootnote(selectedFootnote(v.state.selection));
                  nameFootnotes(v.dom, describe.current);
                  if (!prev.doc.eq(v.state.doc)) {
                    const now = editorRef.current?.action(getMarkdown());
                    setDirty(now !== undefined && now !== baseline.current);
                  }
                },
              };
            },
          }),
      );

      const taskList = $prose(() => taskListPlugin(() => labels.current.task));
      // Typing while a footnote reference is selected (a click on it) would
      // replace it, and a slip of a key would delete a citation. The text
      // goes after it; Backspace and Delete still remove it (ADR 0100,
      // docs/graveyard/entwurf/fussnoten-je-abschnitt.md, section «Editor»).
      const footnoteGuard = $prose(
        () =>
          new Plugin({
            props: {
              handleTextInput: (view, _from, _to, text) => {
                const { selection } = view.state;
                if (!(selection instanceof NodeSelection) || selection.node.type.name !== "footnote_reference") {
                  return false;
                }
                const tr = view.state.tr.insertText(text, selection.to);
                tr.setSelection(TextSelection.create(tr.doc, selection.to + text.length));
                view.dispatch(tr.scrollIntoView());
                return true;
              },
            },
          }),
      );
      const headingGuard = $inputRule(() => headingGuardRule(() => setHeadingHint(true)));

      const made = Editor.make()
        .config((ctx) => {
          ctx.set(rootCtx, host);
          // With a placeholder definition for every reference, so a text
          // saved without definitions still reads its references as such;
          // all definitions leave the document right after (ADR 0100).
          ctx.set(defaultValueCtx, withPlaceholderDefinitions(props.initialValue));
          // Write Markdown the way the store does (keeps Milkdown's handlers).
          ctx.update(remarkStringifyOptionsCtx, (prev) => ({
            ...prev,
            ...EDITOR_STRINGIFY_OPTIONS,
          }));
          // ⌘⌥1…6 would make a heading as silently as `# ` did. The rest of
          // the keymap stays: Backspace at the start of a pasted heading still
          // turns it back into text.
          ctx.update(headingKeymap.key, (prev) => {
            const next = { ...prev };
            for (const name of HEADING_SHORTCUTS) {
              next[name] = { ...prev[name], shortcuts: [] };
            }
            return next;
          });
        })
        .config(nord)
        .use(commonmark)
        .use(gfm)
        .use(history)
        .use(taskList)
        .use(footnoteGuard)
        .use(headingGuard)
        .use(observer);
      // Milkdown writes every empty paragraph as a literal `<br />` (to keep
      // blank lines); the store would keep that as raw HTML, and an empty
      // table cell would read `<br />`. Without the plugin an empty paragraph
      // is just empty.
      // Milkdown's own `# ` rule goes too, or the guard would only add a hint
      // to a heading that is made anyway (see headingGuard.ts).
      void made
        .remove(remarkPreserveEmptyLinePlugin)
        .then((editor) => editor.remove(wrapInHeadingInputRule))
        .then((editor) => editor.create())
        .then((editor) => {
          if (disposed) {
            void editor.destroy();
            return;
          }
          editorRef.current = editor;
          // Before the baseline: otherwise every section with a footnote
          // would count as changed as soon as it opened.
          if (viewRef.current) {
            stripDefinitions(viewRef.current);
            nameFootnotes(viewRef.current.dom, describe.current);
          }
          baseline.current = editor.action(getMarkdown());
          setDirty(false);
          if (viewRef.current) setTb(toolbarState(viewRef.current.state));
          const anchor = caret.current;
          // After layout, so the toolbar above the text is already in place.
          if (anchor && anchor !== caretDone.current) {
            caretDone.current = anchor;
            requestAnimationFrame(() => {
              if (!disposed && viewRef.current) placeCaret(viewRef.current, anchor);
            });
          }
        })
        .catch(() => {
          // jsdom cannot run Milkdown; hosts there use their own test seam.
        });

      return () => {
        disposed = true;
        const editor = editorRef.current;
        if (editor) void editor.destroy();
        editorRef.current = null;
        viewRef.current = null;
      };
      // Rebuilt only when the host says the content is new (`resetKey`).
    }, [props.resetKey]);

    function run(command: Command): void {
      const view = viewRef.current;
      if (!view) return;
      command(view.state, view.dispatch);
      view.focus();
    }

    function onAction(action: ToolbarAction): void {
      const commands: Partial<Record<ToolbarAction, Command>> = {
        strong: toggleMarkCommand("strong"),
        emphasis: toggleMarkCommand("emphasis"),
        strike: toggleMarkCommand("strike_through"),
        code: toggleMarkCommand("inlineCode"),
        bullet: toggleListCommand("bullet"),
        ordered: toggleListCommand("ordered"),
        task: toggleListCommand("task"),
        quote: toggleQuoteCommand,
        undo: undoCommand,
        redo: redoCommand,
        tableInsert: insertTableCommand(3, 3),
        rowAbove: addRowCommand("above"),
        rowBelow: addRowCommand("below"),
        colLeft: addColumnCommand("left"),
        colRight: addColumnCommand("right"),
        alignLeft: alignColumnCommand("left"),
        alignCenter: alignColumnCommand("center"),
        alignRight: alignColumnCommand("right"),
        rowDelete: deleteRowCommand,
        colDelete: deleteColumnCommand,
        tableDelete: deleteTableCommand,
      };
      const command = commands[action];
      if (!command) return;
      run(command);
      // Table actions come from a menu, which takes focus back to its button
      // when it closes; return it to the text once the menu is gone.
      if (TABLE_ACTIONS.has(action)) refocus.current = true;
    }

    useImperativeHandle(ref, () => ({
      getMarkdown: () => editorRef.current?.action(getMarkdown()) ?? null,
      discard: () => {
        const editor = editorRef.current;
        if (!editor || baseline.current === null) return false;
        const saved = baseline.current;
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const parsed = ctx.get(parserCtx)(withPlaceholderDefinitions(saved));
          if (!parsed) return;
          const doc = withoutDefinitions(parsed);
          // Its own undo step: without closing the group, a discard right
          // after typing (within the history's 500 ms) merges with the
          // typing, and ⌘Z would take both back.
          const size = view.state.doc.content.size;
          view.dispatch(closeHistory(view.state.tr.replace(0, size, new Slice(doc.content, 0, 0))));
          // …and typing right after it starts a step of its own, too.
          view.dispatch(closeHistory(view.state.tr));
          view.focus();
        });
        setDirty(false);
        return true;
      },
      markSaved: (text) => {
        baseline.current = text ?? editorRef.current?.action(getMarkdown()) ?? baseline.current;
        setDirty(false);
      },
      focus: () => viewRef.current?.focus(),
      insertFootnote: (label) => {
        const view = viewRef.current;
        const type = view?.state.schema.nodes.footnote_reference;
        if (!view || !type) return false;
        const node = type.create({ label });
        const { selection } = view.state;
        // A selected node (a click on another reference, or the cursor
        // keys landing on one) stays: the new reference goes after it.
        const tr =
          selection instanceof NodeSelection
            ? view.state.tr.insert(selection.to, node)
            : view.state.tr.replaceSelectionWith(node, false);
        view.dispatch(tr.scrollIntoView());
        view.focus();
        return true;
      },
    }));

    return (
      <div className="md-editor">
        {props.toolbar !== false && (
          <Toolbar
            state={tb}
            level={props.level}
            disabled={props.disabled ?? false}
            onAction={onAction}
            {...(props.onAddSection ? { onAddSection: props.onAddSection } : {})}
            // The menu gives focus back to its button when it closes; once it
            // is gone, focus goes back into the text (table actions).
            onMenuClosed={() => {
              if (!refocus.current) return;
              refocus.current = false;
              viewRef.current?.focus();
            }}
            {...(props.onCite ? { onCite: props.onCite } : {})}
          />
        )}
        {footnote !== null && props.renderFootnote?.(footnote)}
        {headingHint && (
          <HeadingHint
            level={props.level}
            {...(props.onAddSection
              ? {
                  onAddSection: (p: SectionPlacement) => {
                    setHeadingHint(false);
                    props.onAddSection?.(p);
                  },
                }
              : {})}
            onClose={() => {
              setHeadingHint(false);
              viewRef.current?.focus();
            }}
          />
        )}
        {tb.link && props.disabled !== true && (
          <LinkBar
            href={tb.link.href}
            onChange={(href) => run(setLinkHrefCommand(href))}
            onRemove={() => run(removeLinkCommand)}
          />
        )}
        <div className="milkdown-host" ref={hostRef} />
      </div>
    );
  },
);

/**
 * Shown while the cursor is in a link: where it points, and the
 * two things one may want — another target, or no link (the text stays).
 * Milkdown shows a link as plain underlined text and offers neither. Taking
 * a link out also takes out the «mention» it makes, on save.
 */
function LinkBar(props: { href: string; onChange: (href: string) => void; onRemove: () => void }): JSX.Element {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(props.href);
  useEffect(() => {
    setEditing(false);
    setValue(props.href);
  }, [props.href]);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
    <div className="md-link" role="group" aria-label={t("md.link")}>
      <span className="md-link-label">{t("md.link")}</span>
      {editing ? (
        <form
          className="md-link-form"
          onSubmit={(e) => {
            e.preventDefault();
            props.onChange(value);
            setEditing(false);
          }}
        >
          <input
            aria-label={t("md.linkTarget")}
            value={value}
            // biome-ignore lint/a11y/noAutofocus: the field appears on the person's click on the link; the focus belongs in it.
            autoFocus
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setEditing(false);
                setValue(props.href);
              }
            }}
          />
          <button type="submit" className="btn btn-small">
            {t("md.linkApply")}
          </button>
        </form>
      ) : (
        <>
          <code className="md-link-href">{props.href}</code>
          <button
            type="button"
            className="btn btn-small"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setEditing(true)}
          >
            {t("md.linkChange")}
          </button>
          <button
            type="button"
            className="btn btn-small"
            onMouseDown={(e) => e.preventDefault()}
            onClick={props.onRemove}
          >
            {t("md.linkRemove")}
          </button>
        </>
      )}
    </div>
  );
}

/**
 * Said at the keystroke, not on save: a heading would start a new section,
 * and here are the two ways to add one. `role="status"` so a screen reader
 * hears it without the focus leaving the text.
 */
function HeadingHint(props: {
  level: number;
  onAddSection?: (placement: SectionPlacement) => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="md-hint" role="status">
      <span className="md-hint-text">{t("md.headingBlocked")}</span>
      {props.onAddSection && (
        <span className="md-hint-actions">
          <button type="button" className="btn btn-small" onClick={() => props.onAddSection?.("sibling")}>
            {t("tb.addSibling")}
          </button>
          {props.level < 6 && (
            <button type="button" className="btn btn-small" onClick={() => props.onAddSection?.("child")}>
              {t("tb.addChild")}
            </button>
          )}
        </span>
      )}
      <button
        type="button"
        className="md-hint-close"
        aria-label={t("md.headingBlockedClose")}
        title={t("md.headingBlockedClose")}
        onClick={props.onClose}
      >
        ×
      </button>
    </div>
  );
}

/**
 * Pointing at a reference names its source: the reference itself shows only
 * its label. The title goes on the element Milkdown drew, after each update.
 */
function nameFootnotes(dom: HTMLElement, describe: ((label: string) => string | undefined) | undefined): void {
  if (!describe) return;
  for (const sup of dom.querySelectorAll<HTMLElement>('sup[data-type="footnote_reference"]')) {
    const text = describe(sup.dataset.label ?? "");
    if (text && sup.title !== text) sup.title = text;
  }
}

/** The label of a selected footnote reference (a click on the atom), else null. */
function selectedFootnote(selection: unknown): string | null {
  if (!(selection instanceof NodeSelection)) return null;
  const node = selection.node;
  return node.type.name === "footnote_reference" ? String(node.attrs.label ?? "") : null;
}

/**
 * Takes every footnote definition out of the document, as a step the undo
 * history does not hold: a person never edits a definition, taflux writes
 * it from the source (ADR 0100). Without this, Milkdown would show it as a
 * block of text at the end.
 */
function stripDefinitions(view: EditorView): void {
  const ranges: [number, number][] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== "footnote_definition") return true;
    ranges.push([pos, pos + node.nodeSize]);
    return false;
  });
  if (ranges.length === 0) return;
  let tr = view.state.tr;
  for (const [from, to] of ranges.reverse()) tr = tr.delete(from, to);
  view.dispatch(tr.setMeta("addToHistory", false));
}

/** The parsed document without its footnote definitions (see `stripDefinitions`). */
function withoutDefinitions(doc: PmNode): PmNode {
  const kept: PmNode[] = [];
  doc.forEach((child) => {
    if (child.type.name !== "footnote_definition") kept.push(child);
  });
  return kept.length === doc.childCount ? doc : doc.copy(Fragment.fromArray(kept));
}

/**
 * Puts the cursor where the anchor points (or the nearest place that can be
 * found), focuses the text, and scrolls so that line sits where the click
 * was — the editor's toolbar and layout would otherwise push it down.
 */
function placeCaret(view: EditorView, request: CaretAnchor | "start"): void {
  if (request === "start") {
    // Focus without scrolling: the host already brought the section into
    // view when it was chosen.
    view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
    view.focus();
    return;
  }
  const anchor = request;
  const at = locateAnchor(view.dom, anchor);
  if (!at) return;
  let pos: number;
  try {
    pos = view.posAtDOM(at.node, at.offset);
  } catch {
    return;
  }
  const { doc } = view.state;
  const safe = Math.max(0, Math.min(pos, doc.content.size));
  view.dispatch(view.state.tr.setSelection(TextSelection.near(doc.resolve(safe))));
  view.focus();
  const scroller = scrollParent(view.dom);
  const top = view.coordsAtPos(view.state.selection.head).top;
  scroller.scrollTop += top - anchor.clientY;
}
