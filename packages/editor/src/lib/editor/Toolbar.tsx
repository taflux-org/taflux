import { Menu } from "@ark-ui/react/menu";
import { type JSX, type KeyboardEvent, type ReactNode, useRef } from "react";
import { useI18n } from "../i18n.js";
import { Icon, type IconName } from "../icons.js";
import type { ListKind, ToolbarState } from "./commands.js";

/**
 * The formatting toolbar above the section text.
 *
 * One tab stop (roving tabindex): Tab reaches the toolbar, the arrow keys,
 * Home and End move within it, Tab again goes on to the text. Buttons do not
 * take focus away from the text on a mouse press, so the selection they act
 * on stays where it was. Toggle buttons report their state with
 * `aria-pressed`; the label carries the keyboard shortcut where one exists.
 *
 * There are no heading buttons: a heading is a section boundary in taflux,
 * not formatting. The «Section» menu opens the section dialog instead
 * (`CreateSection`) — for a section after this one or a subsection of it.
 * Inserting a heading at the cursor and leaving the rest to a question on
 * save would be two dialogs for one wish.
 */

/** Where a new section goes relative to the one in work. */
export type SectionPlacement = "sibling" | "child";

export type ToolbarAction =
  "strong" | "emphasis" | "strike" | "code" | "bullet" | "ordered" | "task" | "quote" | "undo" | "redo" | TableAction;

/** Table operations; they live in the table menu. */
export type TableAction =
  | "tableInsert"
  | "rowAbove"
  | "rowBelow"
  | "colLeft"
  | "colRight"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "rowDelete"
  | "colDelete"
  | "tableDelete";

export interface ToolbarProps {
  state: ToolbarState;
  /** Heading level of this section; below an h6 there is no subsection. */
  level: number;
  disabled?: boolean;
  onAction: (action: ToolbarAction) => void;
  /** Opens the section dialog. Without it the «Section» menu is not shown. */
  onAddSection?: (placement: SectionPlacement) => void;
  /** The section menu has closed and is gone; focus may move now. */
  onMenuClosed?: () => void;
  /**
   * Opens the choice of a source for a footnote at the cursor (ADR 0100).
   * Without it the «Source» button is not shown.
   */
  onCite?: () => void;
}

const mod =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl+";

export function Toolbar(props: ToolbarProps): JSX.Element {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  const s = props.state;

  const listPressed = (kind: ListKind): boolean => s.list === kind;

  const button = (
    action: ToolbarAction,
    icon: IconName,
    label: string,
    opts: { pressed?: boolean; shortcut?: string; enabled?: boolean } = {},
  ): ReactNode => (
    <button
      type="button"
      className="tb-btn"
      data-action={action}
      aria-label={label}
      title={opts.shortcut ? `${label} (${opts.shortcut})` : label}
      aria-pressed={opts.pressed}
      // Roving tabindex: the first button is the toolbar's one tab stop.
      tabIndex={action === "strong" ? 0 : -1}
      disabled={props.disabled || opts.enabled === false}
      // Keep focus and selection in the text.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => props.onAction(action)}
    >
      <Icon name={icon} size={17} />
    </button>
  );

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const items = Array.from(bar.current?.querySelectorAll<HTMLElement>(".tb-btn:not(:disabled)") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (items.length === 0) return;
    e.preventDefault();
    let next = at;
    if (e.key === "ArrowRight") next = (at + 1) % items.length;
    if (e.key === "ArrowLeft") next = (at - 1 + items.length) % items.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = items.length - 1;
    items.forEach((el, i) => {
      el.tabIndex = i === next ? 0 : -1;
    });
    // biome-ignore lint/style/noNonNullAssertion: next is kept within 0 and items.length - 1 above.
    items[next]!.focus();
  }

  /**
   * One menu for tables: outside a table it offers to insert one; inside it
   * lists the row, column and alignment operations. Entries GFM does not
   * allow (a row above the header, deleting the header or the only column)
   * are shown but disabled, so the menu does not change shape.
   */
  function tableMenu(): ReactNode {
    const tbl = s.table;
    const item = (
      action: TableAction,
      label: string,
      opts: { disabled?: boolean; danger?: boolean } = {},
    ): ReactNode => (
      <Menu.Item value={action} asChild disabled={opts.disabled ?? false}>
        <button
          type="button"
          className={opts.danger ? "danger" : ""}
          disabled={opts.disabled}
          onClick={() => props.onAction(action)}
        >
          {label}
        </button>
      </Menu.Item>
    );
    return (
      <Menu.Root
        lazyMount
        unmountOnExit
        positioning={{ placement: "bottom-start", gutter: 4 }}
        onExitComplete={() => props.onMenuClosed?.()}
      >
        <Menu.Trigger
          className="tb-btn"
          data-action="table"
          aria-label={t("tb.table")}
          title={t("tb.table")}
          aria-pressed={tbl.inTable}
          disabled={props.disabled}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
        >
          <Icon name="table" size={17} />
        </Menu.Trigger>
        <Menu.Positioner>
          <Menu.Content className="moremenu down tb-menu">
            {!tbl.inTable ? (
              item("tableInsert", t("tb.tableInsert"))
            ) : (
              <>
                {item("rowAbove", t("tb.rowAbove"), { disabled: tbl.inHeader })}
                {item("rowBelow", t("tb.rowBelow"))}
                {item("colLeft", t("tb.colLeft"))}
                {item("colRight", t("tb.colRight"))}
                <Menu.Separator className="tb-sep" />
                <Menu.RadioItemGroup value={tbl.align ?? ""}>
                  {(
                    [
                      ["alignLeft", "left", t("tb.alignLeft")],
                      ["alignCenter", "center", t("tb.alignCenter")],
                      ["alignRight", "right", t("tb.alignRight")],
                    ] as const
                  ).map(([action, value, label]) => (
                    <Menu.RadioItem key={value} value={value} asChild>
                      <button type="button" onClick={() => props.onAction(action)}>
                        {label}
                      </button>
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioItemGroup>
                <Menu.Separator className="tb-sep" />
                {item("rowDelete", t("tb.rowDelete"), {
                  disabled: tbl.inHeader,
                  danger: true,
                })}
                {item("colDelete", t("tb.colDelete"), {
                  disabled: tbl.columns <= 1,
                  danger: true,
                })}
                {item("tableDelete", t("tb.tableDelete"), { danger: true })}
              </>
            )}
          </Menu.Content>
        </Menu.Positioner>
      </Menu.Root>
    );
  }

  return (
    <div
      ref={bar}
      className="md-toolbar"
      role="toolbar"
      aria-label={t("tb.label")}
      onKeyDown={onKeyDown}
      // Whatever button gets focus becomes the tab stop.
      onFocus={(e) => {
        const items = bar.current?.querySelectorAll<HTMLElement>(".tb-btn");
        if (!items) return;
        const current = e.target as HTMLElement;
        items.forEach((el) => {
          el.tabIndex = el === current ? 0 : -1;
        });
      }}
    >
      <span className="tb-group">
        {button("strong", "bold", t("tb.bold"), {
          pressed: s.strong,
          shortcut: `${mod}B`,
        })}
        {button("emphasis", "italic", t("tb.italic"), {
          pressed: s.emphasis,
          shortcut: `${mod}I`,
        })}
        {button("strike", "strike", t("tb.strike"), { pressed: s.strike })}
        {button("code", "code", t("tb.code"), {
          pressed: s.code,
          shortcut: `${mod}E`,
        })}
      </span>
      <span className="tb-group">
        {button("bullet", "listBullet", t("tb.bullet"), {
          pressed: listPressed("bullet"),
        })}
        {button("ordered", "listOrdered", t("tb.ordered"), {
          pressed: listPressed("ordered"),
        })}
        {button("task", "listTask", t("tb.task"), {
          pressed: listPressed("task"),
        })}
        {button("quote", "quote", t("tb.quote"), { pressed: s.quote })}
      </span>
      <span className="tb-group">
        {tableMenu()}
        {props.onCite && (
          <button
            type="button"
            className="tb-btn"
            data-action="cite"
            aria-label={t("tb.cite")}
            title={t("tb.cite")}
            tabIndex={-1}
            disabled={props.disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => props.onCite?.()}
          >
            <Icon name="cite" size={17} />
          </button>
        )}
      </span>
      <span className="tb-group">
        {button("undo", "undo", t("tb.undo"), {
          shortcut: `${mod}Z`,
          enabled: s.canUndo,
        })}
        {button("redo", "redo", t("tb.redo"), {
          shortcut: mod === "⌘" ? "⇧⌘Z" : "Ctrl+Y",
          enabled: s.canRedo,
        })}
      </span>
      {props.onAddSection && (
        <span className="tb-group tb-end">
          <Menu.Root
            lazyMount
            unmountOnExit
            positioning={{ placement: "bottom-end", gutter: 4 }}
            onExitComplete={() => props.onMenuClosed?.()}
          >
            <Menu.Trigger
              className="tb-btn tb-section"
              aria-label={t("tb.section")}
              title={t("tb.section")}
              disabled={props.disabled}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
            >
              <Icon name="section" size={17} />
              <span className="tb-text">{t("tb.sectionShort")}</span>
            </Menu.Trigger>
            <Menu.Positioner>
              <Menu.Content className="moremenu down">
                <Menu.Item value="sibling" asChild>
                  <button type="button" onClick={() => props.onAddSection?.("sibling")}>
                    {t("tb.addSibling")}
                  </button>
                </Menu.Item>
                {props.level < 6 && (
                  <Menu.Item value="child" asChild>
                    <button type="button" onClick={() => props.onAddSection?.("child")}>
                      {t("tb.addChild")}
                    </button>
                  </Menu.Item>
                )}
              </Menu.Content>
            </Menu.Positioner>
          </Menu.Root>
        </span>
      )}
    </div>
  );
}
