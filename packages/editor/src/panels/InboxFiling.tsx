import { type JSX, useCallback, useEffect, useId, useLayoutEffect, useMemo, useState } from "react";
import { type Adapter, errorText } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { buildTree, type FolderRow, ownerOf, visibleRows } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { newFolderNameProblem } from "../lib/names.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { FolderPicker } from "../lib/ui/FolderPicker.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import type { BundleNode, InboxEntry } from "./BundleTable.js";

/**
 * «Einordnen» from the start page: the inbox, one note at a time, in a
 * window.
 *
 * Filing chooses who reads a note, so every destination here says its reader circle, and says it when
 * that circle is not the inbox's. The note itself is shown — title, path,
 * the start of its text — with «View» for the whole of it.
 *
 * The proposed destination is preselected; one click files the note. Then the next one comes up, until the inbox is empty. «Skip»
 * leaves a note waiting. A folder that does not exist yet can be typed: it
 * comes into being with the note (as in «Move…»).
 */

export interface InboxPreview {
  /** The note's own title; null: it has none («untitled»). */
  title?: string | null;
  /** First section: its heading and the start of its text. */
  heading?: string;
  text?: string;
}

interface Destination {
  path: string;
  kind: "bundle" | "folder";
  readers: string[];
}

export interface InboxFilingProps {
  adapter: Adapter;
  open: boolean;
  onClose: () => void;
  /**
   * After each filing: the page reloads what it shows. `filed` says which
   * note went where, so a page that shows that note can follow it.
   */
  onFiled: (filed?: { from: string; to: string }) => void;
  /**
   * The note to show first («File…» in a note that waits in an
   * inbox). Absent, or not in the inbox: the first one, as before.
   */
  startAt?: string;
  /** «View»: the window closes and the note opens. */
  onOpenNote: (file: string) => void;
  onToast: (message: string, isError?: boolean) => void;
  /** The start of a waiting note's text, where the page has it. */
  /**
   * The note's beginning, asked when it is shown. From the server
   * (Schritt 10, Stufe 4).
   */
  previewOf?: (file: string) => Promise<InboxPreview | undefined>;
}

const OTHER = "\u0000other";

const sameReaders = (a: string[], b: string[]): boolean =>
  a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

export function InboxFiling(props: InboxFilingProps): JSX.Element {
  const { adapter, onToast, startAt } = props;
  const { t, serverMessage } = useI18n();
  const show = useAreaDisplay(adapter);
  const [entries, setEntries] = useState<InboxEntry[] | null>(null);
  const [bundles, setBundles] = useState<BundleNode[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const [choice, setChoice] = useState<string>("");
  /** The text in the picker's field (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988). */
  const [text, setText] = useState("");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [tree, queue] = await Promise.all([
        adapter.callTool("list_bundles", {}),
        // Only the inbox (list_inbox), not list_review_queue, which works out
        // the whole review list for it (1.1–1.3 s at 20 000 notes).
        adapter.callTool("list_inbox", {}),
      ]);
      if (!tree.isError) {
        const listed = tree.structuredContent ?? {};
        setBundles((listed.bundles as BundleNode[] | undefined) ?? []);
        setFolders((listed.plain_folders as string[] | undefined) ?? []);
      }
      const list = queue.isError ? [] : ((queue.structuredContent?.inbox as InboxEntry[] | undefined) ?? []);
      setEntries(list);
      setAt(
        Math.max(
          0,
          list.findIndex((e) => e.file === startAt),
        ),
      );
    } catch (e) {
      onToast(errorText(e), true);
      setEntries([]);
    }
  }, [adapter, onToast, startAt]);

  useEffect(() => {
    if (!props.open) return;
    setEntries(null);
    setAt(0);
    void load();
  }, [props.open, load]);

  const entry = entries && entries.length > 0 ? entries[at % entries.length] : undefined;
  const home = entry ? ownerOf(entry.file, bundles) : undefined;

  // Every place the note may go, with who reads it there: bundles and the
  // plain folders in them, that the person may read. A note waits in its own
  // bundle's inbox (ADR 0013), so that bundle is
  // the usual destination. Left out: the general inbox and
  // every inbox folder.
  const destinations = useMemo((): Destination[] => {
    if (!entry) return [];
    const away = (path: string): boolean => {
      const b = ownerOf(path, bundles);
      if (!b || b.general_inbox || b.readable === false) return false;
      const rel = b.path === "" ? path : path.slice(b.path.length + 1);
      return rel !== "inbox" && !rel.startsWith("inbox/");
    };
    const list: Destination[] = [
      ...bundles
        .filter((b) => away(b.path))
        .map((b) => ({
          path: b.path,
          kind: "bundle" as const,
          readers: b.readers,
        })),
      ...folders
        // Only folders inside a bundle: outside one nothing may be written
        // (the `bundles/` container itself, `schema/`).
        .filter((f) => ownerOf(f, bundles) !== undefined && away(f))
        .map((f) => ({
          path: f,
          kind: "folder" as const,
          readers: ownerOf(f, bundles)?.readers ?? [],
        })),
    ];
    return list.sort((a, b) => a.path.localeCompare(b.path));
  }, [entry, bundles, folders]);

  // The destinations as a tree for the common picker; the folders above
  // them stand there only to hold them and are no destination.
  const destOf = useMemo(() => new Map(destinations.map((d) => [d.path, d])), [destinations]);
  const rootLabel = t("bt.root");
  const rows = useMemo((): FolderRow[] => {
    const nodes = buildTree(
      destinations.filter((d) => d.kind === "bundle").map((d) => ({ path: d.path })),
      destinations.filter((d) => d.kind === "folder").map((d) => d.path),
    );
    return visibleRows(nodes, { open: new Set(nodes.keys()), filter: "", showEmpty: true }).map((n) => ({
      path: n.path,
      depth: n.depth,
      count: 0,
      kind: n.kind,
      label: n.path === "" ? rootLabel : (show.place(n.path).split("/").pop() ?? n.name),
    }));
  }, [destinations, show, rootLabel]);
  const pickable = useCallback((row: FolderRow) => destOf.has(row.path), [destOf]);

  // A new note: its proposal preselected, or nothing.
  //
  // A layout effect, not `useEffect`: the choice must be set in the same
  // step in which the note appears. With `useEffect` it would be set one step
  // later, after the browser has already shown the note with nothing
  // selected — hardly visible, but the test that checks the preselection
  // catches that moment now and then under load (3 of 40 runs).
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when another note comes up: a reload of the lists must not undo the person's choice.
  useLayoutEffect(() => {
    setRefusal(null);
    setOther("");
    const proposed = entry?.proposed_location;
    const preselected = proposed && destinations.some((d) => d.path === proposed) ? proposed : "";
    setChoice(preselected);
    setText(preselected);
    // Only when another note comes up, not when the lists reload.
  }, [entry?.file]);

  const target = choice === OTHER ? other.trim().replace(/^\/+|\/+$/g, "") : choice;

  const file = async (): Promise<void> => {
    if (!entry || !target) return;
    // A typed folder that does not exist yet follows the rule for new
    // names (ADR 0063); said here, before anything is sent.
    const problem = newFolderNameProblem(target, [...bundles.map((b) => b.path), ...folders]);
    if (problem) {
      setRefusal(t("srv.folder_name_invalid", problem));
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      const res = await adapter.callTool("file_note", {
        from: entry.file,
        to: target,
      });
      if (res.isError) {
        // Said in the window, where the decision is taken: the refusal
        // names the way out (superseding, «Move…» on the note).
        setRefusal(serverMessage(res, t("bt.fileFailed")));
        return;
      }
      onToast(t("bt.filedInto", { where: target }));
      const to = res.structuredContent?.to;
      props.onFiled(typeof to === "string" ? { from: entry.file, to } : undefined);
      const rest = (entries ?? []).filter((e) => e.file !== entry.file);
      // The last one filed: the toast has said where, nothing is left to
      // decide here.
      if (rest.length === 0) {
        props.onClose();
        return;
      }
      setEntries(rest);
      setAt((i) => i % rest.length);
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: props.onClose });
  const [preview, setPreview] = useState<InboxPreview | undefined>(undefined);
  const previewFile = entry?.file;
  const previewOf = props.previewOf;
  useEffect(() => {
    setPreview(undefined);
    if (!previewFile || !previewOf) return;
    let cancelled = false;
    void previewOf(previewFile).then((p) => {
      if (!cancelled) setPreview(p);
    });
    return () => {
      cancelled = true;
    };
  }, [previewFile, previewOf]);
  const count = entries?.length ?? 0;

  return (
    <ActionModal open={props.open} onClose={props.onClose} labelledBy={titleId} wide>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
      <div className="dialog inbox-filing" aria-labelledby={titleId} {...panel}>
        <div className="if-head">
          <div className="dialog-title" id={titleId}>
            {t("if.title")}
          </div>
          {count > 1 && <span className="if-pos meta">{t("if.position", { at: (at % count) + 1, count })}</span>}
        </div>

        {entries === null && <p className="meta">{t("if.loading")}</p>}

        {entries !== null && !entry && (
          <>
            <p className="if-empty">{t("if.empty")}</p>
            <div className="dialog-actions">
              <button type="button" className="btn-primary" data-safe="" onClick={props.onClose}>
                {t("if.close")}
              </button>
            </div>
          </>
        )}

        {entry && (
          <>
            <div className="if-note">
              <div className="if-note-title">
                {preview?.title === null || !(preview?.title ?? entry.title) ? (
                  <i className="untitled">{t("note.untitled")}</i>
                ) : (
                  (preview?.title ?? entry.title)
                )}
              </div>
              <div className="if-note-path meta">
                <code>{show.place(entry.file)}</code>
                {home && (
                  <>
                    {" · "}
                    {t("if.readersNow", { readers: show.readers(home.readers) })}
                  </>
                )}
                {" · "}
                <button type="button" className="linkish" onClick={() => props.onOpenNote(entry.file)}>
                  {t("if.view")}
                </button>
              </div>
              {preview?.text && (
                <p className="if-note-text">
                  {preview.heading && <b>{preview.heading} </b>}
                  {preview.text}
                </p>
              )}
            </div>

            <fieldset className="if-where">
              <legend>{t("if.where")}</legend>
              <p className="meta if-why">{t("if.why")}</p>
              {destinations.length === 0 && <p className="meta">{t("if.noBundles")}</p>}
              {destinations.length > 0 && (
                <FolderPicker
                  label={t("if.where")}
                  rows={rows}
                  pickable={pickable}
                  value={text}
                  onValueChange={(v) => {
                    setText(v);
                    // Typing again: chosen is what the text names exactly, or nothing yet.
                    setChoice(destOf.has(v.trim()) ? v.trim() : "");
                  }}
                  onPick={(path) => {
                    setText(path);
                    setChoice(path);
                  }}
                  // Each place with who reads it there, and whether that is
                  // another circle than in the inbox (ADR 0013).
                  meta={(row) => {
                    const d = destOf.get(row.path);
                    if (!d) return null;
                    const wider = home && !sameReaders(d.readers, home.readers);
                    return (
                      <>
                        {d.path === entry.proposed_location && <span className="if-proposed">{t("if.proposed")}</span>}
                        <span className="if-readers">
                          {t("if.readers", {
                            readers: show.readers(d.readers) || "?",
                          })}
                          {wider && <span className="if-changes"> · {t("if.otherCircle")}</span>}
                        </span>
                      </>
                    );
                  }}
                />
              )}
              <label className={`if-other${choice === OTHER ? " on" : ""}`}>
                <span className="if-opt-path">{t("if.other")}</span>
                <input
                  className="search-box if-other-field"
                  aria-label={t("if.otherLabel")}
                  placeholder={t("if.otherPh")}
                  value={other}
                  onFocus={() => setChoice(OTHER)}
                  onChange={(e) => {
                    setOther(e.target.value);
                    setChoice(OTHER);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && target) void file();
                  }}
                />
              </label>
            </fieldset>

            {refusal && (
              <p className="meta warn" role="alert">
                {refusal}
              </p>
            )}

            <div className="dialog-actions">
              <button type="button" className="btn-primary" disabled={busy || !target} onClick={() => void file()}>
                {target ? t("bt.fileInto", { where: show.place(target) }) : t("if.chooseFirst")}
              </button>
              {count > 1 && (
                <button
                  type="button"
                  className="btn-tiny"
                  disabled={busy}
                  onClick={() => setAt((i) => (i + 1) % count)}
                >
                  {t("if.skip")}
                </button>
              )}
              <button type="button" className="btn-tiny if-close" data-safe="" disabled={busy} onClick={props.onClose}>
                {t("if.close")}
              </button>
            </div>
            <p className="meta if-foot">{t("if.foot")}</p>
          </>
        )}
      </div>
    </ActionModal>
  );
}
