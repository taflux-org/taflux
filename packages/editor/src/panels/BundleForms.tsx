import { type JSX, useEffect, useId, useState } from "react";
import { type Adapter, errorText } from "../lib/adapter.js";
import type { TreeNode } from "../lib/folder-tree.js";
import { type I18n, useI18n } from "../lib/i18n.js";
import { newFolderNameProblem } from "../lib/names.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * What an admin does to a bundle in «Settings → Bundles and roles»
 * (BundleTable.tsx): make, rename and delete one, and the result of the
 * check of the tree's shape. The roles have their form in BundleRoles.tsx.
 */

/** One structured tree-shape finding of `list_bundles` (`reasons.ts`). */
export interface TreeFinding {
  reason: string;
  params?: Record<string, string | number>;
  message: string;
}

/** A bundle, or a folder of bundles, gets a new path (admin); preview first. */
export function RenameBundleForm(props: {
  adapter: Adapter;
  node: TreeNode;
  onDone: () => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [to, setTo] = useState(props.node.path);
  const [preview, setPreview] = useState<{ bundles: { from: string; to: string }[]; inbox_notes: string[] } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const titleId = useId();
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const call = async (dryRun: boolean): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await props.adapter.callTool("rename_bundle_folder", {
        from: props.node.path,
        to: to.trim(),
        ...(dryRun ? { dry_run: true } : {}),
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ft.failed")));
        return;
      }
      if (dryRun) setPreview(res.structuredContent as never);
      else await props.onDone();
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
        {t("ft.renameBundleTitle", { folder: props.node.path })}
      </div>
      <input
        className="search-box"
        aria-label={t("ft.newPath")}
        value={to}
        onChange={(e) => {
          setTo(e.target.value);
          setPreview(null);
        }}
      />
      <div className="meta">{t("ft.renameBundleHint")}</div>
      {preview && (
        <ul className="ft-preview">
          {preview.bundles.map((b) => (
            <li key={b.from}>{t("ft.previewBundle", { from: b.from, to: b.to })}</li>
          ))}
          {preview.inbox_notes.length > 0 && <li>{t("ft.previewInbox", { count: preview.inbox_notes.length })}</li>}
        </ul>
      )}
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        {preview ? (
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void call(false)}>
            {t("ft.renameDo")}
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            disabled={busy || !to.trim() || to.trim() === props.node.path}
            onClick={() => void call(true)}
          >
            {t("ft.preview")}
          </button>
        )}
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/** Deleting an empty bundle (admin); the history stays in git. */
export function DeleteBundleForm(props: {
  adapter: Adapter;
  node: TreeNode;
  onDone: () => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const panel = useInlinePanel({ open: true, onClose: props.onClose });
  const remove = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      // biome-ignore lint/style/noNonNullAssertion: delete is offered for kind "bundle" only, and a bundle node always carries its bundle (folder-tree.ts).
      const res = await props.adapter.callTool("delete_bundle", { bundle_id: props.node.bundle!.bundle_id });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ft.failed")));
        return;
      }
      await props.onDone();
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-label={t("ft.deleteAsk", { folder: props.node.path })} {...panel}>
      <div className="dialog-title">{t("ft.deleteAsk", { folder: props.node.path })}</div>
      {refusal && (
        <div className="meta warn" role="alert">
          {refusal}
        </div>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void remove()}>
          {t("ft.delete")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}

/**
 * The result of the server's tree-shape check, shown even when clean so that
 * "no problems" is distinguishable from "not checked" (todo point 3). Problems
 * are refused on write; here they are only reported, so an older repository
 * can still be opened and fixed.
 */
export function TreeWarnings(props: {
  warnings: string[];
  /** Absent from servers older than this editor: then the English sentences. */
  findings: TreeFinding[] | null;
}): JSX.Element {
  const i18n = useI18n();
  const { t } = i18n;
  const warnings = props.findings ? props.findings.map((f) => treeFindingText(f, i18n)) : props.warnings;
  if (warnings.length === 0) {
    return (
      <div className="tree-warnings clean" role="status">
        <span className="tree-warnings-mark">✓</span> {t("bt.treeClean")}
      </div>
    );
  }
  return (
    <div className="tree-warnings" role="alert">
      <div className="tree-warnings-head">{t("bt.treeWarnings", { count: warnings.length })}</div>
      <ul>
        {warnings.map((w, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: shown only, never reordered under kept state; the rows hold no state, so the position is their identity.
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
  const path = (p: string | number | undefined): string => (p === "" ? t("srv.repoRoot") : String(p ?? ""));
  const p = f.params ?? {};
  switch (f.reason) {
    case "tree_nested":
      return t("srv.tree_nested", {
        path: path(p.path),
        outer: path(p.outer),
      });
    case "tree_no_bundle":
      return t("srv.tree_no_bundle", { file: String(p.file) });
    case "tree_several_bundles":
      return t("srv.tree_several_bundles", {
        file: String(p.file),
        count: p.count ?? "",
        owners: String(p.owners ?? "")
          .split("\n")
          .map(path)
          .join(", "),
      });
    case "tree_root_manifest":
      return t("srv.tree_root_manifest", {
        manifest: String(p.manifest),
        dir: String(p.dir),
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
        if (!cancelled && !res.isError) setExists(res.structuredContent?.configured === true);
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
 * Dialog for a new bundle (the admin's). It speaks of who reads and who
 * changes, which a curator can answer, never of a manifest. A folder inside
 * a bundle has its own way: by moving notes into it or with a first note
 * (docs/graveyard/entwurf/ordner-verwalten.md#tfx-276bf87).
 */
export function NewBundleDialog(props: {
  adapter: Adapter;
  parent: string;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [name, setName] = useState("");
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
    // names (ADR 0063).
    const problem = newFolderNameProblem(name.trim(), []);
    if (problem) {
      props.onToast(t("srv.folder_name_invalid", problem), true);
      return;
    }
    setBusy(true);
    try {
      const args: Record<string, unknown> = {
        path: fullPath,
        maintainers: list(maintainers),
      };
      const groups = list(readers);
      if (groups.length) args.readers = groups;
      if (withPolicy && !suggest) args.edge_suggestions = false;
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
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
    <div className="dialog" aria-labelledby={titleId} {...panel}>
      <div className="dialog-title" id={titleId}>
        {props.parent ? t("bt.newBundleIn", { parent: props.parent }) : t("bt.newBundle")}
      </div>
      {/* The names stay above the fields: a placeholder alone vanishes with the first letter. */}
      <label className="roles-field">
        <span className="eyebrow">{t("bt.folderNameLabel")}</span>
        <input className="search-box" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="roles-field">
        <span className="eyebrow">{t("bt.readersLabel")}</span>
        <input
          className="search-box"
          placeholder={t("bt.readersPh")}
          value={readers}
          onChange={(e) => setReaders(e.target.value)}
        />
      </label>
      <div className="meta">{t("bt.narrowsOnly")}</div>
      <label className="roles-field">
        <span className="eyebrow">{t("roles.th.maintainers")}</span>
        <input
          className="search-box"
          placeholder={t("bt.maintainersPh")}
          value={maintainers}
          onChange={(e) => setMaintainers(e.target.value)}
        />
      </label>
      {withPolicy && (
        <label className="policy-check">
          <input type="checkbox" checked={suggest} onChange={(e) => setSuggest(e.target.checked)} />
          {t("bt.edgeSuggestions")}
        </label>
      )}
      {withPolicy && !suggest && <div className="meta">{t("bt.edgeSuggestionsOff")}</div>}

      <div className="dialog-actions">
        <button
          type="button"
          className="btn-primary"
          onClick={() => void submit()}
          disabled={busy || !name.trim() || list(maintainers).length === 0}
        >
          {t("bt.create")}
        </button>
        <button type="button" className="btn-tiny" data-safe="" onClick={props.onClose} disabled={busy}>
          {t("bt.cancel")}
        </button>
      </div>
    </div>
  );
}
