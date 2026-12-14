import { useCallback, useEffect, useId, useState } from "react";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { errorText, type Adapter } from "../lib/adapter.js";
import { useI18n, type I18n } from "../lib/i18n.js";
import { newFolderNameProblem } from "../lib/names.js";
import { BundleMaintenance, type BundleCheckShown } from "./BundleMaintenance.js";
import { useIsAdmin } from "../lib/bundle-rights.js";
import { useAreaDisplay } from "../lib/area-display.js";

/**
 * The bundle tree and the inbox.
 *
 * **Bundles and ordinary folders look different.** A folder with
 * `.taflux.yaml` is a bundle and a permission boundary; a folder without one
 * is navigation only. Blurring them would invite a bundle per folder, and
 * every bundle is a repository candidate.
 *
 * **The inbox count is always shown**, also at 0, so a growing inbox does not
 * go unnoticed. Notes carry their destination from creation, so filing them is
 * one click.
 */

export interface BundleNode {
  path: string;
  bundle_id: string;
  readers: string[];
  readers_declared: boolean;
  /** Absent for a bundle the person may not read (an admin sees it). */
  notes?: number;
  notes_in_subtree?: number;
  depth: number;
  /** The signed-in person may read it (from the server). */
  readable?: boolean;
  /** The general inbox: no target for a new note, no filing destination. */
  general_inbox?: boolean;
  /** The last check of the bundle (ADR 0064); admins only, absent if never. */
  check?: BundleCheckShown;
}

export interface InboxEntry {
  file: string;
  title: string;
  proposed_location?: string;
}

/** One structured tree-shape finding of `list_bundles` (`reasons.ts`). */
export interface TreeFinding {
  reason: string;
  params?: Record<string, string | number>;
  message: string;
}

export interface BundleTreeProps {
  adapter: Adapter;
  activeFile: string | null;
  onOpen: (file: string) => void;
  /** «File»: opens the filing window (InboxFiling.tsx), closing the settings. */
  onFileInbox: () => void;
  onMutated: () => void;
  onToast: (message: string, isError?: boolean) => void;
  reloadKey: number;
}

/** The bundle a path lies in: the longest bundle path that contains it. */
export function bundleOf(
  path: string,
  bundles: readonly BundleNode[],
): BundleNode | undefined {
  let best: BundleNode | undefined;
  for (const b of bundles) {
    const inside =
      b.path === "" || path === b.path || path.startsWith(`${b.path}/`);
    if (inside && (!best || b.path.length > best.path.length)) best = b;
  }
  return best;
}

/** A row of the tree: a bundle, or a plain folder under its bundle. */
type TreeRow =
  | { kind: "bundle"; path: string; indent: number; bundle: BundleNode }
  | { kind: "folder"; path: string; indent: number };

/**
 * Bundles and the plain folders inside them as one list, folders indented
 * under their bundle (the same shape as the folder tree in the search
 * panel), so one hierarchy does not read as two unrelated lists. Folders outside every bundle
 * (the `bundles/` container itself, `inbox`) are returned separately: they
 * have no bundle to stand under.
 */
export function bundleTreeRows(
  bundles: readonly BundleNode[],
  plainFolders: readonly string[],
): { rows: TreeRow[]; homeless: string[] } {
  const rows: TreeRow[] = bundles.map((b) => ({
    kind: "bundle",
    path: b.path,
    indent: b.depth,
    bundle: b,
  }));
  const homeless: string[] = [];
  for (const f of plainFolders) {
    const owner = bundleOf(f, bundles);
    if (!owner) {
      homeless.push(f);
      continue;
    }
    const ownerParts = owner.path === "" ? 0 : owner.path.split("/").length;
    rows.push({
      kind: "folder",
      path: f,
      indent: owner.depth + (f.split("/").length - ownerParts),
    });
  }
  // One ordering for both kinds, so a folder stands under its bundle and
  // before any sibling bundle that sorts after it.
  rows.sort((a, b) => a.path.localeCompare(b.path));
  return { rows, homeless };
}

export function BundleTree(props: BundleTreeProps): JSX.Element {
  const { adapter, onToast } = props;
  const { t, tx } = useI18n();
  const show = useAreaDisplay(adapter);
  const [bundles, setBundles] = useState<BundleNode[]>([]);
  const [plainFolders, setPlainFolders] = useState<string[]>([]);
  const [treeWarnings, setTreeWarnings] = useState<string[]>([]);
  const [treeFindings, setTreeFindings] = useState<TreeFinding[] | null>(null);
  const [treeChecked, setTreeChecked] = useState(false);
  const [inbox, setInbox] = useState<InboxEntry[]>([]);
  const [creatingUnder, setCreatingUnder] = useState<string | null>(null);
  // A new bundle is the admin's (ADR 0014): greyed out for everyone else.
  const isAdmin = useIsAdmin(adapter);
  const admin = isAdmin !== false;
  // «Prüfen…» per bundle (ADR 0064): shown to admins only, not greyed out
  // for others: the numbers are about the operation.
  const [maintaining, setMaintaining] = useState<string | null>(null);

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
        setBundles((listed["bundles"] as BundleNode[] | undefined) ?? []);
        setPlainFolders(
          (listed["plain_folders"] as string[] | undefined) ?? [],
        );
        setTreeWarnings((listed["warnings"] as string[] | undefined) ?? []);
        setTreeFindings(
          (listed["findings"] as TreeFinding[] | undefined) ?? null,
        );
        setTreeChecked(true);
      }
      if (!queue.isError) {
        const inboxEntries = queue.structuredContent?.["inbox"] as
          InboxEntry[] | undefined;
        setInbox(inboxEntries ?? []);
      }
    } catch (e) {
      onToast(errorText(e), true);
    }
  }, [adapter, onToast]);

  useEffect(() => {
    void load();
  }, [load, props.reloadKey]);

  const { rows, homeless } = bundleTreeRows(bundles, plainFolders);

  return (
    <div className="bundle-tree">
      <div className="eyebrow">{t("bt.bundles")}</div>
      {treeChecked && (
        <TreeWarnings warnings={treeWarnings} findings={treeFindings} />
      )}
      {/* "+ folder" only appears beside an existing bundle, so an empty tree
          needs its own way in. The repository root is a container and never
          becomes a bundle itself. */}
      {bundles.length === 0 && (
        <div className="rel-item meta">
          <p>{t("bt.noBundles")}</p>
          <p>{tx("bt.noBundlesWhere", { path: { code: "bundles/" } })}</p>
          <button
            className="btn-primary"
            disabled={!admin}
            {...(admin ? {} : { title: t("set.adminOnly") })}
            onClick={() => setCreatingUnder("")}
          >
            {t("bt.firstBundle")}
          </button>
        </div>
      )}
      {/* A new bundle beside the others: «+ folder» beside a bundle makes a
          folder INSIDE it, and a bundle there is refused (bundles do not
          nest), so without this there would be no way to add a second
          bundle. */}
      {bundles.length > 0 && (
        <div className="btn-row">
          <button
            className="btn-tiny"
            disabled={!admin}
            {...(admin ? {} : { title: t("set.adminOnly") })}
            onClick={() => setCreatingUnder("")}
          >
            {t("bt.newTopLevel")}
          </button>
        </div>
      )}
      {rows.map((row) =>
        row.kind === "bundle" ? (
          <div
            key={row.bundle.bundle_id}
            className="ns-row"
            style={{ paddingLeft: `${8 + row.indent * 14}px` }}
          >
            <span className="ns-mark" title={t("bt.isBundle")}>
              ◆
            </span>
            <span className="ns-path">{show.place(row.path) || t("bt.root")}</span>
            {/* No count where the person may not read: an admin sees the
                bundle, not what is in it. */}
            {row.bundle.notes !== undefined ? (
              <span className="ns-count">{row.bundle.notes}</span>
            ) : (
              <span className="ns-count none" title={t("bt.notReadable")}>
                —
              </span>
            )}
            <span
              className="ns-readers"
              title={
                row.bundle.readers_declared
                  ? t("bt.declaredHere")
                  : t("bt.inherited")
              }
            >
              {show.readers(row.bundle.readers)}
              {row.bundle.readers_declared ? "" : t("bt.inheritedMark")}
            </span>
            <button
              className="btn-tiny"
              disabled={!admin}
              {...(admin ? {} : { title: t("set.adminOnly") })}
              onClick={() => setCreatingUnder(row.path)}
            >
              {t("bt.addFolder")}
            </button>
            {isAdmin === true && (
              <button
                className="btn-tiny"
                title={t("bm.openTitle")}
                onClick={() => setMaintaining(row.path)}
              >
                {t("bm.open")}
              </button>
            )}
          </div>
        ) : (
          <div
            key={row.path}
            className="ns-row plain"
            style={{ paddingLeft: `${8 + row.indent * 14}px` }}
          >
            <span className="ns-mark plain" title={t("bt.plainFolder")}>
              ▫
            </span>
            <span className="ns-path">{row.path}</span>
          </div>
        ),
      )}
      {rows.some((r) => r.kind === "folder") && (
        <div className="rel-item meta folder-note">{t("bt.foldersNote")}</div>
      )}

      {homeless.length > 0 && (
        <>
          <div className="eyebrow">{t("bt.folders")}</div>
          {homeless.map((f) => (
            <div key={f} className="ns-row plain">
              <span className="ns-mark plain" title={t("bt.plainFolder")}>
                ▫
              </span>
              <span className="ns-path">{f}</span>
            </div>
          ))}
        </>
      )}

      {maintaining !== null && (
        <BundleMaintenance
          adapter={adapter}
          path={maintaining}
          check={bundles.find((b) => b.path === maintaining)?.check}
          onClose={() => setMaintaining(null)}
          onDone={load}
          onToast={onToast}
        />
      )}

      {creatingUnder !== null && (
        <NewFolderDialog
          adapter={adapter}
          parent={creatingUnder}
          onClose={() => setCreatingUnder(null)}
          onDone={async (message) => {
            onToast(message);
            setCreatingUnder(null);
            props.onMutated();
            await load();
          }}
          onToast={onToast}
        />
      )}

      {/* Filing happens in the filing window (InboxFiling.tsx), the same
          way as from the start page; no second, barer way to do the same
          act. Here the waiting notes are
          listed to be seen and opened; the one button leads to the window. */}
      <div className="eyebrow inbox-head">
        {t("bt.inbox")} <span className="inbox-count">{inbox.length}</span>
      </div>
      {inbox.length === 0 && (
        <div className="rel-item meta">{t("bt.nothingWaiting")}</div>
      )}
      {inbox.map((entry) => (
        <div key={entry.file} className="inbox-item">
          <button
            className="note-item"
            aria-current={props.activeFile === entry.file}
            onClick={() => props.onOpen(entry.file)}
          >
            {entry.title}
            <span className="file"> {entry.file}</span>
            {entry.proposed_location && (
              <span className="meta"> → {entry.proposed_location}</span>
            )}
          </button>
        </div>
      ))}
      {inbox.length > 0 && (
        <div className="inbox-actions">
          <button
            className="btn-primary btn-tiny"
            onClick={props.onFileInbox}
          >
            {t("home.inboxOpen")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The result of the server's tree-shape check, shown even when clean so that
 * "no problems" is distinguishable from "not checked" (todo point 3). Problems
 * are refused on write; here they are only reported, so an older repository
 * can still be opened and fixed.
 */
function TreeWarnings(props: {
  warnings: string[];
  /** Absent from servers older than this editor: then the English sentences. */
  findings: TreeFinding[] | null;
}): JSX.Element {
  const i18n = useI18n();
  const { t } = i18n;
  const warnings = props.findings
    ? props.findings.map((f) => treeFindingText(f, i18n))
    : props.warnings;
  if (warnings.length === 0) {
    return (
      <div className="tree-warnings clean" role="status">
        <span className="tree-warnings-mark">✓</span> {t("bt.treeClean")}
      </div>
    );
  }
  return (
    <div className="tree-warnings" role="alert">
      <div className="tree-warnings-head">
        {t("bt.treeWarnings", { count: warnings.length })}
      </div>
      <ul>
        {warnings.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A tree-shape finding in the interface language. Paths arrive raw, where ""
 * is the repository root; the root is named here, in the reader's language.
 */
function treeFindingText(f: TreeFinding, i18n: I18n): string {
  const { t } = i18n;
  const path = (p: string | number | undefined): string =>
    p === "" ? t("srv.repoRoot") : String(p ?? "");
  const p = f.params ?? {};
  switch (f.reason) {
    case "tree_nested":
      return t("srv.tree_nested", {
        path: path(p["path"]),
        outer: path(p["outer"]),
      });
    case "tree_no_bundle":
      return t("srv.tree_no_bundle", { file: String(p["file"]) });
    case "tree_several_bundles":
      return t("srv.tree_several_bundles", {
        file: String(p["file"]),
        count: p["count"] ?? "",
        owners: String(p["owners"] ?? "")
          .split("\n")
          .map(path)
          .join(", "),
      });
    case "tree_root_manifest":
      return t("srv.tree_root_manifest", {
        manifest: String(p["manifest"]),
        dir: String(p["dir"]),
      });
    default:
      return f.message;
  }
}

/**
 * Whether a policy of edge suggestions exists (ADR 0087): asked once when
 * the form opens. False while asking and when the server refuses: then the
 * switch is not shown, and the bundle takes part as without it.
 */
function useSuggestionPolicyExists(adapter: Adapter): boolean {
  const [exists, setExists] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await adapter.callTool("get_edge_suggestion_policy", {});
        if (!cancelled && !res.isError) setExists(res.structuredContent?.["configured"] === true);
      } catch {
        // No switch.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter]);
  return exists;
}

/**
 * Dialog for a new folder. It asks whether the reader circle changes, which a
 * curator can answer, instead of whether a manifest is needed.
 */
function NewFolderDialog(props: {
  adapter: Adapter;
  parent: string;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"plain" | "bundle">("plain");
  const [readers, setReaders] = useState("");
  // Required since ADR 0014: without a group that may change it, the new
  // bundle would be locked from the start, and the server refuses it
  // (without the field «Create» always fails).
  const [maintainers, setMaintainers] = useState("");
  const [busy, setBusy] = useState(false);
  // ADR 0087: whether the new bundle takes part in edge suggestions by a
  // language model. Shown only when a policy exists (`withPolicy`): without
  // one nothing is suggested anyway. Off puts the bundle into «excluded»
  // in the same commit as the bundle.
  const [suggest, setSuggest] = useState(true);
  const withPolicy = useSuggestionPolicyExists(props.adapter);
  const list = (text: string): string[] =>
    text
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean);

  const fullPath = props.parent ? `${props.parent}/${name}` : name;

  const submit = async (): Promise<void> => {
    if (!name.trim()) return;
    // The name typed here is a new folder: it follows the rule for new
    // names (ADR 0063), also for a plain folder, which a later note would
    // otherwise be refused into.
    const problem = newFolderNameProblem(name.trim(), []);
    if (problem) {
      props.onToast(t("srv.folder_name_invalid", problem), true);
      return;
    }
    if (kind === "plain") {
      // A plain folder comes into existence with its first note.
      props.onToast(t("bt.plainCreated", { path: fullPath }));
      props.onClose();
      return;
    }
    setBusy(true);
    try {
      const args: Record<string, unknown> = {
        path: fullPath,
        maintainers: list(maintainers),
      };
      const groups = list(readers);
      if (groups.length) args["readers"] = groups;
      if (withPolicy && !suggest) args["edge_suggestions"] = false;
      const res = await props.adapter.callTool("create_bundle", args);
      if (res.isError) {
        props.onToast(serverMessage(res, t("bt.bundleFailed")), true);
        return;
      }
      await props.onDone(t("bt.bundleCreated", { path: fullPath }));
    } finally {
      setBusy(false);
    }
  };

  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });

  return (
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {props.parent
          ? t("bt.newFolderIn", { parent: props.parent })
          : t("bt.newFolder")}
      </div>
      <input
        className="search-box"
        placeholder={t("bt.folderNamePh")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={t("bt.folderNameLabel")}
      />

      <fieldset className="folder-kind">
        <legend>{t("bt.circleQuestion")}</legend>
        <label>
          <input
            type="radio"
            name="folder-kind"
            checked={kind === "plain"}
            onChange={() => setKind("plain")}
          />
          <span>
            <strong>{t("bt.plainYes")}</strong> {t("bt.plainRest")}
          </span>
        </label>
        <label>
          <input
            type="radio"
            name="folder-kind"
            checked={kind === "bundle"}
            onChange={() => setKind("bundle")}
            aria-label={t("bt.bundleLabel")}
          />
          <span>
            <strong>{t("bt.bundleYes")}</strong> {t("bt.bundleRest")}
          </span>
        </label>
      </fieldset>

      {kind === "bundle" && (
        <>
          <input
            className="search-box"
            placeholder={t("bt.readersPh")}
            value={readers}
            onChange={(e) => setReaders(e.target.value)}
            aria-label={t("bt.readersLabel")}
          />
          <div className="meta">{t("bt.narrowsOnly")}</div>
          <input
            className="search-box"
            placeholder={t("bt.maintainersPh")}
            value={maintainers}
            onChange={(e) => setMaintainers(e.target.value)}
            aria-label={t("roles.th.maintainers")}
          />
          {withPolicy && (
            <label className="policy-check">
              <input
                type="checkbox"
                checked={suggest}
                onChange={(e) => setSuggest(e.target.checked)}
              />
              {t("bt.edgeSuggestions")}
            </label>
          )}
          {withPolicy && !suggest && <div className="meta">{t("bt.edgeSuggestionsOff")}</div>}
        </>
      )}

      <div className="dialog-actions">
        <button
          className="btn-primary"
          onClick={() => void submit()}
          disabled={
            busy ||
            !name.trim() ||
            (kind === "bundle" && list(maintainers).length === 0)
          }
        >
          {t("bt.create")}
        </button>
        <button
          className="btn-tiny"
          data-safe=""
          onClick={props.onClose}
          disabled={busy}
        >
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}
