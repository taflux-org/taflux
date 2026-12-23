import type { JSX } from "react";
import { useI18n } from "../i18n.js";
import { Icon } from "../icons.js";

/**
 * The mark at the start of a folder row, the same at every place that
 * shows folders (docs/graveyard/entwurf/ordnerbaum.md#tfx-1e443ee): a package for a
 * bundle, a folder for a folder inside one, a dashed folder for a folder
 * outside every bundle. The icon is decorative; what it means is said in
 * words by the title, as with the marks before.
 */
export function FolderMark(props: { kind: "bundle" | "folder" | "container"; size?: number }): JSX.Element {
  const { t } = useI18n();
  const name = props.kind === "bundle" ? "bundle" : props.kind === "folder" ? "folder" : "folderNav";
  const what =
    props.kind === "bundle" ? t("bt.isBundle") : props.kind === "folder" ? t("bt.plainFolder") : t("bt.outerFolder");
  return (
    <span className={`fmark ${props.kind}`} title={what}>
      <Icon name={name} size={props.size ?? 14} />
    </span>
  );
}
