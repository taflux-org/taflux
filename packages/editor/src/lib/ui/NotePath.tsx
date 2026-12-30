import type { JSX } from "react";
import type { TreeNode } from "../folder-tree.js";
import { useI18n } from "../i18n.js";
import { FolderMark } from "./FolderMark.js";

/** One part of a note's path: a bundle, a folder in it, or a folder above it. */
export interface PathPart {
  path: string;
  name: string;
  kind: TreeNode["kind"];
}

/**
 * The folders on the way to a file. `bundle` is the bundle it lies in
 * (`rightsOf`); while it is not known, every part counts as an ordinary
 * folder. The common folder `bundles/` is left out, as in every folder tree.
 * `place` names the own area as «My area», never by the id its folder
 * carries (ADR 0078).
 */
export function pathParts(file: string, bundle: string | undefined, place: (path: string) => string): PathPart[] {
  const dirs = file.split("/").slice(0, -1);
  const out: PathPart[] = [];
  for (const [i, dir] of dirs.entries()) {
    const path = dirs.slice(0, i + 1).join("/");
    if (i === 0 && path === "bundles") continue;
    const kind =
      bundle === undefined || bundle === ""
        ? "folder"
        : path === bundle
          ? "bundle"
          : bundle.startsWith(`${path}/`)
            ? "container"
            : "folder";
    const shown = place(path) === path ? dir : (place(path).split("/").pop() ?? dir);
    out.push({ path, name: shown, kind });
  }
  return out;
}

/**
 * Where a note lies, part by part (a breadcrumb). A click shows that bundle
 * or folder in the explorer; without `onShow` the parts are plain text.
 *
 * When it gets narrow, the parts in the middle give way first (styles.css,
 * `.npath`): the bundle says who may read, the last folder where to look.
 */
export function NotePath(props: {
  file: string;
  bundle?: string | undefined;
  place: (path: string) => string;
  onShow?: ((path: string) => void) | undefined;
  /** The file's name as the last part. */
  withFile?: boolean;
}): JSX.Element {
  const { t } = useI18n();
  const parts = pathParts(props.file, props.bundle, props.place);
  const last = parts.length - 1;
  const bundleAt = parts.findIndex((p) => p.kind === "bundle");
  return (
    <nav className="npath" aria-label={t("bc.label")}>
      <ol>
        {parts.map((p, i) => {
          const keeps = i === last || i === bundleAt;
          const inner = (
            <>
              <FolderMark kind={p.kind} size={12} />
              <span className="npath-name">{p.name}</span>
            </>
          );
          return (
            <li key={p.path} className={keeps ? "keeps" : undefined}>
              {props.onShow ? (
                <button
                  type="button"
                  aria-label={t("bc.show", { folder: p.name })}
                  onClick={() => props.onShow?.(p.path)}
                >
                  {inner}
                </button>
              ) : (
                <span className="npath-part">{inner}</span>
              )}
            </li>
          );
        })}
        {props.withFile && (
          <li className="keeps npath-file" aria-current="page" title={props.place(props.file)}>
            <span className="npath-name">{props.file.split("/").pop()}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}
