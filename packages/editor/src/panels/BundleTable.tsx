import { Fragment, type JSX, useCallback, useEffect, useMemo, useState } from "react";
import { type Adapter, errorText } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { forgetBundleRights } from "../lib/bundle-rights.js";
import { folderOf } from "../lib/corpus.js";
import { buildTree, matchFolderPath, type TreeNode, visibleRows, wordRanges } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import { DeleteBundleForm, NewBundleDialog, RenameBundleForm, type TreeFinding, TreeWarnings } from "./BundleForms.js";
import { type BundleCheckShown, BundleMaintenance, checkLine } from "./BundleMaintenance.js";
import { BundleRolesForm } from "./BundleRoles.js";
import { type MoreItem, MoreMenu } from "./MoreMenu.js";
import { DeleteMyAreaForm } from "./MyArea.js";

/**
 * «Settings → Bundles and roles» (ADR 0102): one row per bundle with who may
 * read, change and confirm there, how many notes it holds and, for an admin,
 * when it was last checked and the menu to change it. Every person sees the
 * bundles they may read; only an admin (ADR 0014) changes one, and sees also
 * those they may not read, to manage them (ADR 0088). The own area is the
 * exception: the person it belongs to deletes it here (ADR 0124).
 *
 * No tree: bundles never lie in one another, and folders and notes are the
 * explorer's (ADR 0101). The folders above the bundles are rows only for an
 * admin, who renames them and makes a bundle in them.
 *
 * What a menu opens stands right below its row, so one sees what it is about.
 */

export interface BundleNode {
  path: string;
  bundle_id: string;
  readers: string[];
  readers_declared: boolean;
  /** Groups that may change notes, and confirm them (ADR 0014). */
  maintainers?: string[];
  confirmers?: string[];
  /** Absent or false: whoever may change also confirms. */
  confirmers_declared?: boolean;
  /** Who changed a section last may not confirm it (ADR 0019). */
  four_eyes?: boolean;
  /** Where the bundle's rules hold (ADR 0036). */
  scope?: "local" | "shared";
  /** The asker's own area (ADR 0078). */
  my_area?: boolean;
  /** Absent for a bundle the person may not read (an admin sees it). */
  notes?: number;
  notes_in_subtree?: number;
  depth: number;
  /** The signed-in person may read it (from the server). */
  readable?: boolean;
  /** The person may change notes here (maintainer, ADR 0014). */
  may_change?: boolean;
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

/** What stands open below a row, or above the table for a new bundle. One at a time. */
type Panel =
  | { kind: "newBundle"; at: string | null; parent: string }
  | { kind: "roles" | "rename" | "delete" | "maintain"; at: string };

interface Listed {
  bundles: BundleNode[];
  plain: string[];
  groups: string[];
  admin: boolean;
  warnings: string[];
  findings: TreeFinding[] | null;
}

export function BundleTable(props: {
  adapter: Adapter;
  onMutated: () => void;
  onToast: (message: string, isError?: boolean) => void;
  reloadKey: number;
}): JSX.Element {
  const { adapter } = props;
  const { t, tx, formatDate, serverMessage } = useI18n();
  const show = useAreaDisplay(adapter);
  const [listed, setListed] = useState<Listed | null>(null);
  /**
   * Readable notes per folder from `directory_overview`, as the explorer
   * counts them. Null until read, or when the directory is not ready: then
   * no row shows a count.
   */
  const [overview, setOverview] = useState<{ folder: string; notes: number }[] | null>(null);
  const [filter, setFilter] = useState("");
  const [showEmpty, setShowEmpty] = useState(true);
  const [panel, setPanel] = useState<Panel | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `props.onToast` may be an inline function (the tests pass one); with it, `load` would change on every render and the effect below would read the list each time. `t` and `serverMessage` change only with the language.
  const load = useCallback(async (): Promise<void> => {
    try {
      const res = await adapter.callTool("list_bundles", {});
      if (res.isError) return props.onToast(serverMessage(res, t("roles.loadFailed")), true);
      const sc = res.structuredContent ?? {};
      setListed({
        bundles: (sc.bundles as BundleNode[] | undefined) ?? [],
        plain: (sc.plain_folders as string[] | undefined) ?? [],
        groups: (sc.groups as string[] | undefined) ?? [],
        admin: sc.admin === true,
        warnings: (sc.warnings as string[] | undefined) ?? [],
        findings: (sc.findings as TreeFinding[] | undefined) ?? null,
      });
    } catch (e) {
      props.onToast(errorText(e), true);
    }
  }, [adapter]);

  /** The counts; after the person's own write it waits for that commit (`fresh`). */
  const loadCounts = useCallback(
    async (fresh: boolean) => {
      try {
        const res = await adapter.callTool("directory_overview", fresh ? { fresh: true } : {});
        const folders = res.isError ? undefined : res.structuredContent?.folders;
        setOverview(Array.isArray(folders) ? (folders as { folder: string; notes: number }[]) : null);
      } catch {
        // Without the directory the table still works, without counts.
        setOverview(null);
      }
    },
    [adapter],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `props.reloadKey` is the trigger: the host changes it to have the list read again.
  useEffect(() => {
    void load();
    void loadCounts(false);
  }, [load, loadCounts, props.reloadKey]);

  const nodes = useMemo(() => {
    const { bundles, plain } = listed ?? { bundles: [], plain: [] };
    // The directory names folders as the search does (`folderOf`: without
    // a leading `bundles/`); the tree by their paths.
    const counts = new Map<string, number>();
    if (overview) {
      const byFolder = new Map([...buildTree(bundles, plain).keys()].map((p) => [folderOf(`${p}/x.md`), p]));
      for (const f of overview) {
        const path = byFolder.get(f.folder);
        if (path !== undefined && path !== "") counts.set(path, (counts.get(path) ?? 0) + f.notes);
      }
    }
    return buildTree(bundles, plain, overview ? counts : undefined);
  }, [listed, overview]);

  if (!listed) return <p className="hint">…</p>;
  const { admin, bundles } = listed;
  const q = filter.trim();
  const pathOf = (n: TreeNode): string => (n.path === "" ? t("bt.root") : show.place(n.path));
  const all = visibleRows(nodes, { open: new Set(nodes.keys()), filter: "", showEmpty });
  const hits = all.filter((n) => n.kind === "bundle" && (q === "" || matchFolderPath(pathOf(n), q)));
  const rows = all.filter(
    (n) =>
      hits.includes(n) ||
      // A folder of bundles with none shown below it stands for nothing here,
      // unless it holds none at all: then its row is the way to a first one.
      (admin && n.kind === "container" && (q === "" || hits.some((h) => h.path.startsWith(`${n.path}/`)))),
  );
  const withMenu = admin || bundles.some((b) => b.my_area);
  const columns = (admin ? 6 : 5) + (withMenu ? 1 : 0);

  /**
   * After a write: the table and the counts read again. Closes only what
   * stands open at `at`, the row the write came from: while it ran, the
   * person may have opened another row's form, and would lose what they typed.
   */
  const refresh = async (at: string | null): Promise<void> => {
    setPanel((now) => (now?.at === at ? null : now));
    forgetBundleRights(adapter);
    props.onMutated();
    await load();
    void loadCounts(true);
  };

  const menuFor = (n: TreeNode): MoreItem[] => {
    const open = (kind: "roles" | "rename" | "delete" | "maintain") => () => setPanel({ kind, at: n.path });
    if (n.kind === "container") {
      return [
        {
          label: t("ft.newBundleHere"),
          run: () => setPanel({ kind: "newBundle", at: n.path, parent: n.path }),
        },
        { label: t("ft.rename"), run: open("rename") },
      ];
    }
    const bundle = n.bundle as BundleNode;
    const holds = bundle.notes_in_subtree;
    const remove = { label: t("ft.delete"), danger: true, run: open("delete") };
    if (!admin) return bundle.my_area ? [remove] : [];
    return [
      // A bundle the admin may not read shows its roles, without a way to
      // change them here.
      ...(bundle.readable !== false ? [{ label: t("ft.roles"), run: open("roles") }] : []),
      // The place of the own area is set by taflux (ADR 0088, point 6).
      ...(n.path !== "" && !bundle.general_inbox && !bundle.my_area
        ? [{ label: t("ft.rename"), run: open("rename") }]
        : []),
      { label: t("bm.open"), run: open("maintain") },
      {
        ...remove,
        ...(holds !== undefined && holds > 0 && !bundle.my_area ? { disabled: t("ft.deleteNotEmpty") } : {}),
        ...(bundle.general_inbox ? { disabled: t("ft.deleteInbox") } : {}),
      },
    ];
  };

  /** The path with every word of the filter marked. */
  const marked = (text: string): (JSX.Element | string)[] => {
    const parts: (JSX.Element | string)[] = [];
    let at = 0;
    for (const [from, to] of wordRanges(text, q)) {
      parts.push(text.slice(at, from), <mark key={from}>{text.slice(from, to)}</mark>);
      at = to;
    }
    parts.push(text.slice(at));
    return parts;
  };
  const roles = (list: readonly string[] | undefined): string =>
    list && list.length > 0 ? show.groups(list) : t("roles.nobody");

  const close = (): void => setPanel(null);
  const opened = (n: TreeNode | null): JSX.Element | null => {
    if (!panel || panel.at !== (n?.path ?? null)) return null;
    const done = (): Promise<void> => refresh(panel.at);
    if (panel.kind === "newBundle") {
      return (
        <NewBundleDialog
          adapter={adapter}
          parent={panel.parent}
          onClose={close}
          onDone={async (message) => {
            props.onToast(message);
            await done();
          }}
          onToast={props.onToast}
        />
      );
    }
    if (!n) return null;
    if (panel.kind === "rename") {
      return <RenameBundleForm key={n.path} adapter={adapter} node={n} onDone={done} onClose={close} />;
    }
    const bundle = n.bundle as BundleNode | undefined;
    if (!bundle) return null;
    if (panel.kind === "delete" && bundle.my_area) {
      return (
        <DeleteMyAreaForm
          key={n.path}
          adapter={adapter}
          notes={bundle.notes_in_subtree ?? 0}
          onDone={done}
          onClose={close}
        />
      );
    }
    if (panel.kind === "delete") {
      return <DeleteBundleForm key={n.path} adapter={adapter} node={n} onDone={done} onClose={close} />;
    }
    if (panel.kind === "maintain") {
      return (
        <BundleMaintenance
          adapter={adapter}
          path={n.path}
          check={bundle.check}
          onClose={close}
          onDone={load}
          onToast={props.onToast}
        />
      );
    }
    return (
      <BundleRolesForm
        key={n.path}
        adapter={adapter}
        bundle={bundle}
        groups={listed.groups}
        onDone={done}
        onClose={close}
        onToast={props.onToast}
      />
    );
  };

  const menu = (n: TreeNode): JSX.Element => (
    <td className="bt-menu">
      <MoreMenu items={menuFor(n)} title={t("ft.menu", { folder: pathOf(n) })} up={false} />
    </td>
  );
  const row = (n: TreeNode): JSX.Element => {
    if (n.kind === "container") {
      return (
        <tr className="bt-outer">
          <th scope="rowgroup" colSpan={columns - 1}>
            <FolderMark kind="container" size={13} /> {marked(pathOf(n))}
          </th>
          {menu(n)}
        </tr>
      );
    }
    const b = n.bundle as BundleNode;
    const readable = b.readable !== false;
    return (
      <tr data-bundle={n.path}>
        <th scope="row">
          <FolderMark kind="bundle" size={13} /> {marked(pathOf(n))}
          {b.scope === "local" && (
            <span className="meta" title={t("roles.scopeHint")}>
              {t("roles.scopeLocal")}
            </span>
          )}
        </th>
        <td>
          {show.groups(b.readers)}
          {b.readers_declared ? "" : t("bt.inheritedMark")}
        </td>
        <td>{roles(b.maintainers)}</td>
        <td>
          {b.confirmers_declared === false ? t("roles.likeMaintainers") : roles(b.confirmers)}
          {b.four_eyes && (
            <span className="meta" title={t("roles.fourEyesHint")}>
              {t("roles.th.fourEyes")}
            </span>
          )}
        </td>
        <td className="bt-count">
          {readable ? overview && (n.count ?? 0) : <span title={t("bt.notReadable")}>—</span>}
        </td>
        {admin && (
          <td title={checkLine(b.check, t, formatDate)}>
            {b.check ? formatDate(b.check.checked_at) : t("bt.neverChecked")}
            {b.check && b.check.differing > 0 && (
              <span className="meta warn">{t("bm.differ", { count: b.check.differing })}</span>
            )}
          </td>
        )}
        {withMenu && (admin || b.my_area ? menu(n) : <td />)}
      </tr>
    );
  };

  return (
    <div className="bundle-table">
      <TreeWarnings warnings={listed.warnings} findings={listed.findings} />
      <p className="hint">{admin ? t("roles.adminHint") : t("roles.readOnly")}</p>
      {/* An empty table needs its own way in. The repository root is a
          container and never becomes a bundle itself. */}
      {bundles.length === 0 ? (
        <div className="rel-item meta">
          <p>{t("bt.noBundles")}</p>
          <p>{tx("bt.noBundlesWhere", { path: { code: "bundles/" } })}</p>
          <button
            type="button"
            className="btn-primary"
            disabled={!admin}
            {...(admin ? {} : { title: t("set.adminOnly") })}
            onClick={() => setPanel({ kind: "newBundle", at: null, parent: "" })}
          >
            {t("bt.firstBundle")}
          </button>
        </div>
      ) : (
        <div className="ft-bar">
          <input
            className="search-box"
            type="search"
            placeholder={t("bt.filter")}
            aria-label={t("bt.filter")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <label className="policy-check">
            <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
            {t("ft.showEmpty")}
          </label>
          <button
            type="button"
            className="btn-tiny"
            disabled={!admin}
            {...(admin ? {} : { title: t("set.adminOnly") })}
            onClick={() => setPanel({ kind: "newBundle", at: null, parent: "" })}
          >
            {t("ft.newBundle")}
          </button>
        </div>
      )}
      {opened(null)}
      {bundles.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">{t("roles.th.bundle")}</th>
              <th scope="col">{t("roles.th.readers")}</th>
              <th scope="col">{t("roles.th.maintainers")}</th>
              <th scope="col">{t("roles.th.confirmers")}</th>
              <th scope="col">{t("ex.notes")}</th>
              {admin && <th scope="col">{t("bt.checked")}</th>}
              {withMenu && <td />}
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => {
              const form = opened(n);
              return (
                <Fragment key={n.path}>
                  {row(n)}
                  {form && (
                    <tr className="bt-form">
                      <td colSpan={columns}>{form}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
      {bundles.length > 0 && hits.length === 0 && <p className="hintline">{t("bt.noHit", { query: q })}</p>}
    </div>
  );
}
