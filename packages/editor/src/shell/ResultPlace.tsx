import type { JSX } from "react";
import type { FolderRow } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { MY_AREA } from "../lib/query.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import type { PathPart } from "../lib/ui/NotePath.js";

/**
 * The parts of a folder's path, each a folder one can search in. The common
 * folder `bundles/` is left out, as in every folder tree. `place` names the
 * own area as «My area», never by the id its folder carries (ADR 0078).
 */
export function folderParts(
  folder: string,
  folders: readonly FolderRow[],
  place: (path: string) => string,
  myArea: string,
): PathPart[] {
  if (folder === MY_AREA) return [{ path: folder, name: myArea, kind: "folder" }];
  const dirs = folder.split("/");
  const out: PathPart[] = [];
  for (const [i, dir] of dirs.entries()) {
    const path = dirs.slice(0, i + 1).join("/");
    if (i === 0 && path === "bundles" && dirs.length > 1) continue;
    const name = place(path) === path ? dir : (place(path).split("/").pop() ?? dir);
    out.push({ path, name, kind: folders.find((f) => f.path === path)?.kind ?? "folder" });
  }
  return out;
}

/**
 * Where the list below was searched (ADR 0103): «17 matches in akquise». It
 * answers the text sent, as the list does, while the field may already hold
 * other text. A part of the path searches there at once; × searches
 * everywhere, as removing the filter did.
 */
export function ResultPlace(props: {
  /** Absent where the list counts in its own headings (the mixed list). */
  count: number | undefined;
  /** The folder searched, "" for everywhere, undefined where no place is said. */
  folder: string | undefined;
  folders: readonly FolderRow[];
  place: (path: string) => string;
  /** Search in this folder, "" for everywhere. */
  onFolder: (path: string) => void;
  /** Opens the search panel at its folder tree. */
  onChoose: () => void;
}): JSX.Element | null {
  const { t } = useI18n();
  const { count, folder } = props;
  if (count === undefined && folder === undefined) return null;
  const parts = folder ? folderParts(folder, props.folders, props.place, t("ctx.mine")) : [];
  return (
    <div className="rplace">
      {count !== undefined && (
        <p className="rcount" aria-live="polite">
          {t("list.count", { count })}
        </p>
      )}
      {folder === "" && (
        <button type="button" className="rplace-part" title={t("scope.pick")} onClick={props.onChoose}>
          <Icon name="folders" size={13} />
          {t("scope.all")}
        </button>
      )}
      {parts.length > 0 && (
        <>
          <span>{t(count === undefined ? "scope.title" : "place.in")}</span>
          <nav className="rplace-path" aria-label={t("scope.title")}>
            <ol>
              {parts.map((p, i) => {
                const inner = (
                  <>
                    <FolderMark kind={p.kind} size={13} />
                    {p.name}
                  </>
                );
                return (
                  <li key={p.path}>
                    {i === parts.length - 1 ? (
                      <span className="rplace-part here" aria-current="location">
                        {inner}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="rplace-part"
                        title={t("scope.label", { folder: props.place(p.path) })}
                        onClick={() => props.onFolder(p.path)}
                      >
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
          <button
            type="button"
            className="iconbtn"
            aria-label={t("scope.everywhere")}
            title={t("scope.everywhere")}
            onClick={() => props.onFolder("")}
          >
            <Icon name="x" size={12} />
          </button>
        </>
      )}
    </div>
  );
}
