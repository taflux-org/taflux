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
 * other text. A part of the path shows that folder in the explorer; × takes
 * the last part away and searches one folder further up (ADR 0107).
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
  /** Show this folder in the explorer. */
  onShow: (path: string) => void;
  /** Opens the search panel at its folder tree. */
  onChoose: () => void;
}): JSX.Element | null {
  const { t } = useI18n();
  const { count, folder } = props;
  if (count === undefined && folder === undefined) return null;
  const parts = folder ? folderParts(folder, props.folders, props.place, t("ctx.mine")) : [];
  const last = parts.at(-1);
  const above = parts.at(-2);
  const up = last && above ? t("place.up", { name: last.name, parent: above.name }) : t("scope.everywhere");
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
              {parts.map((p) => (
                <li key={p.path}>
                  <button
                    type="button"
                    className={`rplace-part${p === last ? " here" : ""}`}
                    title={t("bc.show", { folder: p.name })}
                    {...(p === last ? { "aria-current": "location" as const } : {})}
                    onClick={() => props.onShow(p.path)}
                  >
                    <FolderMark kind={p.kind} size={13} />
                    {p.name}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <button
            type="button"
            className="iconbtn"
            aria-label={up}
            title={up}
            onClick={() => props.onFolder(above?.path ?? "")}
          >
            <Icon name="x" size={12} />
          </button>
        </>
      )}
    </div>
  );
}
