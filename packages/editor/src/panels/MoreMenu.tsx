import { Menu } from "@ark-ui/react/menu";
import type { JSX } from "react";
import { Icon } from "../lib/icons.js";

/**
 * The «…» menu for rare and destructive actions, so they do not sit next to
 * the frequent ones at the same size.
 *
 * Built on Ark's menu (headless): arrow keys, Home/End and typeahead move
 * through the entries, Escape and a click outside close it, and focus returns
 * to the «…» button. The look stays in styles.css (`.more`, `.moremenu`).
 */
export interface MoreItem {
  label: string;
  run: () => void;
  danger?: boolean;
  /**
   * Shown but not chosen, with the reason as its tooltip: an entry that only
   * does not apply right now (a bundle that still holds notes cannot be
   * deleted) stays where people look for it.
   */
  disabled?: string;
}

export function MoreMenu(props: {
  items: MoreItem[];
  title: string;
  /** Opens upwards (default), because the menu sits at the foot of a card. */
  up?: boolean;
  /**
   * Open from outside, such as by the context-menu key on a tree row
   * (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb); with `onOpenChange`.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Not reached by Tab: in a tree the arrow keys move between rows, and Tab
   * leaves the tree (Ark's tree view). The menu opens by click or by the
   * row's context-menu key then.
   */
  notTabbable?: boolean;
}): JSX.Element {
  const up = props.up !== false;
  const { onOpenChange } = props;
  return (
    <span className="more-wrap">
      <Menu.Root
        lazyMount
        unmountOnExit
        {...(props.open !== undefined ? { open: props.open } : {})}
        {...(onOpenChange ? { onOpenChange: (d: { open: boolean }) => onOpenChange(d.open) } : {})}
        positioning={{
          placement: up ? "top-start" : "bottom-start",
          gutter: 6,
        }}
      >
        <Menu.Trigger
          className="more"
          title={props.title}
          aria-label={props.title}
          {...(props.notTabbable ? { tabIndex: -1 } : {})}
        >
          <Icon name="dots" size={18} />
        </Menu.Trigger>
        <Menu.Positioner>
          <Menu.Content className={`moremenu${up ? "" : " down"}`}>
            {props.items.map((it) => (
              <Menu.Item
                key={it.label}
                value={it.label}
                asChild
                disabled={it.disabled !== undefined}
                {...(it.danger ? { "data-danger": "" } : {})}
              >
                <button
                  type="button"
                  className={it.danger ? "danger" : ""}
                  disabled={it.disabled !== undefined}
                  {...(it.disabled !== undefined ? { title: it.disabled } : {})}
                  // The action hangs on the element's own click, not on
                  // Ark's `onSelect`: Ark selects the *highlighted* entry,
                  // and a click that comes without pointer events (screen
                  // readers, scripts) would otherwise run nothing or the
                  // wrong entry. Enter on an entry is a real click too.
                  onClick={it.run}
                >
                  {it.label}
                </button>
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Menu.Root>
    </span>
  );
}
