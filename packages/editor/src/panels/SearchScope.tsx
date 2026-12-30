import type { JSX } from "react";
import type { FolderRow } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";

/**
 * Where the search looks, as a symbol at the start of the search field
 * (ADR 0103). It names no folder: the name stands in the text right beside
 * it, and a second one took the room a long path needs. Its width never
 * changes, so the text does not move while one types.
 *
 * A click opens the search panel at its folder tree.
 */
export function SearchScope(props: {
  folders: readonly FolderRow[];
  /** The folders in the search text; more than one apply together. */
  chosen: readonly string[];
  /** How a folder is named. */
  label: (path: string) => string;
  /** The panel shows the tree. */
  expanded: boolean;
  onOpen: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const { chosen, folders } = props;
  const kinds = chosen.map((path) => folders.find((f) => f.path === path)?.kind);
  // Text like `ordner:schu` is still being typed. It says so instead of
  // passing for a folder. It does not say that there is none: an inbox is in
  // no tree (ADR 0093), and the search does find its notes.
  const unknown = kinds.some((k) => k === undefined);
  const names = chosen.map(props.label).join(", ");
  const text =
    chosen.length === 0
      ? t("scope.label", { folder: t("scope.all") })
      : t(unknown ? "scope.unlisted" : "scope.label", { folder: names });
  const icon =
    chosen.length === 0
      ? "folders"
      : unknown
        ? "folderPart"
        : chosen.length > 1
          ? "folders"
          : kinds[0] === "bundle"
            ? "bundle"
            : kinds[0] === "container"
              ? "folderNav"
              : "folder";
  return (
    <button
      type="button"
      className={`scopebtn${chosen.length > 0 && !unknown ? " on" : ""}`}
      aria-label={text}
      title={text}
      aria-expanded={props.expanded}
      data-scope-icon={icon}
      onClick={props.onOpen}
    >
      <Icon name={icon} size={16} />
      <Icon name="chevDown" size={10} />
    </button>
  );
}
