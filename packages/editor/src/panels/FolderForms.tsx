import { type JSX, useEffect, useId, useMemo, useState } from "react";
import { type Adapter, errorText, type ToolResult } from "../lib/adapter.js";
import { dirOf, type FolderRow, type Move, movesInto, type TreeNode } from "../lib/folder-tree.js";
import { type I18n, useI18n } from "../lib/i18n.js";
import { newFolderNameProblem } from "../lib/names.js";
import { FolderPicker } from "../lib/ui/FolderPicker.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { fileNameFor } from "./NewNote.js";

/**
 * The windows of the explorer for changing folders inside a bundle (ADR
 * 0088): a new subfolder, a new name, the target of a move, and the preview
 * before every move. Each only asks; the explorer keeps what is chosen.
 */

/** A note as these windows list it. */
export interface NoteEntry {
  file: string;
  title: string;
}

/** The server's refusal in the interface language. */
function refusalOf(
  i18n: I18n,
  p: { reason: string; params?: Record<string, string | number>; message: string },
): string {
  const res: ToolResult = {
    content: [],
    isError: true,
    structuredContent: { error: { reason: p.reason, params: p.params ?? {}, message: p.message } },
  };
  return i18n.serverMessage(res, p.message);
}

/**
 * A new subfolder: by moving notes of this folder into it, or with a first
 * note. «Create» stays greyed out until one of the two is chosen: a folder
 * without a file cannot exist in git
 * (docs/graveyard/entwurf/ordner-verwalten.md#tfx-d21e197).
 */
export function SubfolderForm(props: {
  adapter: Adapter;
  node: TreeNode;
  notesHere: NoteEntry[];
  loadNotesHere: () => void;
  onMove: (moves: Move[]) => void;
  onCreated: (file: string) => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const { t, serverMessage } = i18n;
  const [name, setName] = useState("");
  const [way, setWay] = useState<"move" | "note">("move");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  // Once, when the form opens: the notes this folder holds directly.
  const { loadNotesHere } = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the form opens: a new `loadNotesHere` from the host must not load the notes again.
  useEffect(() => {
    loadNotesHere();
  }, []);
  const problem = name.trim() ? newFolderNameProblem(name.trim(), []) : null;
  const target = props.node.path ? `${props.node.path}/${name.trim()}` : name.trim();
  const ready =
    name.trim() !== "" && !problem && (way === "move" ? chosen.size > 0 : title.trim() !== "" && body.trim() !== "");

  const createNote = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      // A new note waits in its bundle's inbox (ADR 0013); the same person
      // files it into the new folder at once, which brings the folder about.
      const made = await props.adapter.callTool("create_section", {
        file: fileNameFor(title.trim()),
        target_bundle: target,
        note_title: title.trim(),
        title: title.trim(),
        body: body.trim(),
        classification: "internal",
      });
      if (made.isError) {
        setRefusal(serverMessage(made, t("ft.failed")));
        return;
      }
      const file = String(made.structuredContent?.file);
      const filed = await props.adapter.callTool("file_note", { from: file, to: target });
      if (filed.isError) {
        setRefusal(serverMessage(filed, t("ft.failed")));
        return;
      }
      await props.onCreated(String(filed.structuredContent?.to ?? file));
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {t("ft.subfolderIn", { folder: props.node.name || props.node.path })}
      </div>
      <label className="roles-field">
        <span className="eyebrow">{t("bt.folderNameLabel")}</span>
        <input className="search-box" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {problem && <div className="meta warn">{t("srv.folder_name_invalid", problem)}</div>}
      <fieldset className="folder-kind">
        <legend>{t("ft.subfolderHow")}</legend>
        <label>
          <input type="radio" name={`${titleId}-way`} checked={way === "move"} onChange={() => setWay("move")} />
          <span>{t("ft.subfolderMove")}</span>
        </label>
        <label>
          <input type="radio" name={`${titleId}-way`} checked={way === "note"} onChange={() => setWay("note")} />
          <span>{t("ft.subfolderNote")}</span>
        </label>
      </fieldset>
      {way === "move" && (
        <div className="ft-choose">
          {props.notesHere.length === 0 && <div className="meta">{t("ft.noNotesHere")}</div>}
          {props.notesHere.map((x) => (
            <label key={x.file} className="ft-note">
              <input
                type="checkbox"
                checked={chosen.has(x.file)}
                onChange={() => {
                  const next = new Set(chosen);
                  if (next.has(x.file)) next.delete(x.file);
                  else next.add(x.file);
                  setChosen(next);
                }}
              />
              {x.title} <span className="meta">{x.file.split("/").pop()}</span>
            </label>
          ))}
        </div>
      )}
      {way === "note" && (
        <>
          <input
            className="search-box"
            aria-label={t("ft.noteTitle")}
            placeholder={t("ft.noteTitle")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            aria-label={t("ft.noteBody")}
            placeholder={t("ft.noteBody")}
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </>
      )}
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={!ready || busy}
          onClick={() => (way === "move" ? props.onMove(movesInto([...chosen], target)) : void createNote())}
        >
          {way === "move" ? t("ft.preview") : t("bt.create")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/** A folder inside a bundle gets a new name: its notes move, subfolders kept. */
export function RenameFolderForm(props: {
  node: TreeNode;
  onNext: (newPath: string) => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const [name, setName] = useState(props.node.name);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const problem = name.trim() ? newFolderNameProblem(name.trim(), []) : null;
  const parent = dirOf(props.node.path);
  const next = parent ? `${parent}/${name.trim()}` : name.trim();
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {t("ft.renameTitle", { folder: props.node.name })}
      </div>
      <input
        className="search-box"
        aria-label={t("ft.newName")}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {problem && <div className="meta warn">{t("srv.folder_name_invalid", problem)}</div>}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={!name.trim() || problem !== null || next === props.node.path}
          onClick={() => props.onNext(next)}
        >
          {t("ft.preview")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/**
 * The target of a move: a folder of the same bundle, with a filter, and a
 * new folder inside the chosen one. Only this bundle: moving into another
 * changes who may read a note, one note at a time («Move…» on the note).
 */
export function TargetForm(props: {
  title: string;
  folders: TreeNode[];
  onNext: (target: string) => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [fresh, setFresh] = useState("");
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  // The folders of this bundle as a tree, chosen with the common picker
  // (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988).
  const rows = useMemo(
    (): FolderRow[] =>
      [...props.folders]
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((n) => ({ path: n.path, depth: n.depth, count: n.count ?? 0, kind: n.kind })),
    [props.folders],
  );
  const problem = fresh.trim() ? newFolderNameProblem(fresh.trim(), []) : null;
  const target = chosen === null ? null : fresh.trim() ? (chosen ? `${chosen}/${fresh.trim()}` : fresh.trim()) : chosen;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {props.title}
      </div>
      <FolderPicker
        label={t("ft.target")}
        placeholder={t("ft.filter")}
        rows={rows}
        value={text}
        onValueChange={(v) => {
          setText(v);
          // Typing again: the folder chosen before is no longer the choice.
          setChosen(rows.some((r) => r.path === v.trim()) ? v.trim() : null);
        }}
        onPick={(path) => {
          setText(path);
          setChosen(path);
        }}
      />
      <input
        className="search-box"
        aria-label={t("ft.newFolderInChosen")}
        placeholder={t("ft.newFolderInChosen")}
        value={fresh}
        onChange={(e) => setFresh(e.target.value)}
      />
      {problem && <div className="meta warn">{t("srv.folder_name_invalid", problem)}</div>}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={target === null || problem !== null}
          onClick={() => target !== null && props.onNext(target)}
        >
          {t("ft.preview")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

export interface PreviewResult {
  moved: { from: string; to: string; fingerprint: string }[];
  rewritten: string[];
  reopened: string[];
  emptied: string[];
  problems: { from: string; to: string; reason: string; params?: Record<string, string | number>; message: string }[];
}

/**
 * Before every move, also of one note: what it would do, in sentences, from
 * the server's preview (`dry_run`). Only «Move» writes; with a problem it
 * stays greyed out (docs/graveyard/entwurf/ordner-verwalten.md#tfx-840cf4b).
 */
export function MovePreview(props: {
  adapter: Adapter;
  title: string;
  moves: Move[];
  /** For «undo»: the notes as they were left; a change since refuses. */
  fingerprints?: Record<string, string>;
  onDone: (moved: PreviewResult["moved"]) => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const { t, serverMessage } = i18n;
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const { adapter, moves, fingerprints } = props;
  const args = useMemo(
    () =>
      moves.map((m) => ({
        ...m,
        ...(fingerprints?.[m.from] ? { base_fingerprint: fingerprints[m.from] } : {}),
      })),
    [moves, fingerprints],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again only for other moves (`args`): a change of language must not repeat the dry run.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("move_notes", { moves: args, dry_run: true });
        if (cancelled) return;
        if (res.isError) setRefusal(serverMessage(res, t("ft.failed")));
        else setPreview(res.structuredContent as unknown as PreviewResult);
      } catch (e) {
        if (!cancelled) setRefusal(errorText(e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Asked again only for other notes; the texts follow the language.
  }, [adapter, args]);

  const move = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await adapter.callTool("move_notes", { moves: args });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ft.failed")));
        return;
      }
      await props.onDone((res.structuredContent as unknown as PreviewResult).moved);
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const targets = [...new Set(moves.map((m) => dirOf(m.to)))];
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel} data-testid="move-preview">
      <div className="dialog-title" id={titleId}>
        {props.title}
      </div>
      {!preview && !refusal && <div className="meta">…</div>}
      {preview && (
        <ul className="ft-preview">
          <li>
            {targets.length === 1
              ? // biome-ignore lint/style/noNonNullAssertion: inside `targets.length === 1`.
                t("ft.previewMoves", { count: moves.length, target: targets[0]! })
              : t("ft.previewMovesMany", { count: moves.length })}
          </li>
          {preview.rewritten.length > 0 && <li>{t("ft.previewRewritten", { count: preview.rewritten.length })}</li>}
          {preview.reopened.length > 0 && (
            <li>
              <details>
                <summary>{t("ft.previewReopened", { count: preview.reopened.length })}</summary>
                <ul>
                  {preview.reopened.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </details>
            </li>
          )}
          {preview.emptied.map((f) => (
            <li key={f}>{t("ft.previewEmptied", { folder: f })}</li>
          ))}
          {preview.problems.map((p) => (
            <li key={`${p.from}|${p.reason}`} className="warn">
              {refusalOf(i18n, p)}
            </li>
          ))}
        </ul>
      )}
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={busy || !preview || preview.problems.length > 0}
          onClick={() => void move()}
        >
          {t("ft.move")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}
