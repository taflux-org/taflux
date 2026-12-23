import { Popover } from "@ark-ui/react/popover";
import { type JSX, useState } from "react";
import { createPortal } from "react-dom";
import type { FolderRow } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { MY_AREA } from "../lib/query.js";
import { FolderMark } from "../lib/ui/FolderMark.js";
import { FolderPicker } from "../lib/ui/FolderPicker.js";

/**
 * «Search in»: the bundle or folder a search is limited to, at the start of
 * the search field (ADR 0102). It is the filter `folder:` and nothing else:
 * the button shows what stands in the field, and choosing writes it there.
 * So there is one truth, and whoever types the filter sees it here too.
 *
 * «My area» is not offered: it has a view of its own (ADR 0078).
 */
export function SearchScope(props: {
  folders: readonly FolderRow[];
  /** The folder in the search text, "" for none. */
  folder: string;
  /** How the folder is named. */
  label: (path: string) => string;
  onChange: (path: string) => void;
  /** Opened: the search panel below the field gives way. */
  onOpen: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { folder } = props;
  const rows = props.folders.filter((f) => f.path !== MY_AREA);
  const name = folder ? props.label(folder) : t("scope.all");
  const kind = props.folders.find((f) => f.path === folder)?.kind ?? "folder";
  const choose = (path: string): void => {
    setOpen(false);
    props.onChange(path);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(d) => {
        setOpen(d.open);
        if (!d.open) return;
        setText("");
        props.onOpen();
      }}
      lazyMount
      unmountOnExit
      positioning={{ placement: "bottom-start", gutter: 8 }}
    >
      <Popover.Trigger
        className={`scopebtn${folder ? " on" : ""}`}
        aria-label={t("scope.label", { folder: name })}
        title={t("scope.label", { folder: name })}
      >
        {folder ? <FolderMark kind={kind} size={14} /> : <Icon name="folders" size={14} />}
        <span>{folder ? name.slice(name.lastIndexOf("/") + 1) : name}</span>
        <Icon name="chevDown" size={11} />
      </Popover.Trigger>
      {/* Outside the search field, whose own input has no frame. */}
      {createPortal(
        <Popover.Positioner className="scopepos">
          <Popover.Content className="scopepop" aria-label={t("scope.title")}>
            <div className="psec">{t("scope.title")}</div>
            <FolderPicker
              label={t("scope.pick")}
              placeholder={t("scope.pick")}
              rows={rows}
              value={text}
              onValueChange={setText}
              onPick={choose}
            />
            {folder && (
              <button type="button" className="linkish" onClick={() => choose("")}>
                {t("scope.everywhere")}
              </button>
            )}
          </Popover.Content>
        </Popover.Positioner>,
        document.body,
      )}
    </Popover.Root>
  );
}
