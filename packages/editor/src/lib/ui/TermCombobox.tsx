import { Combobox, createListCollection } from "@ark-ui/react/combobox";
import { type JSX, type KeyboardEvent, type ReactNode, type Ref, useId, useMemo, useState } from "react";
import { Icon } from "../icons.js";

/**
 * A thin wrapper around Ark's combobox for picking a term from a list.
 *
 * Ark is headless: the markup carries `data-scope="combobox"` and
 * `data-part=…`/`data-state=…`, and `styles.css` stays the only styling source.
 *
 * The component never commits anything by itself. It reports what the person
 * did, and the caller decides:
 *
 * - picking an entry (click, or Enter on a highlighted entry) → `onSelect`
 * - Enter on typed text with no entry highlighted → `onEnter`
 * - picking the trailing hint entry → `onUnknown` (only when `unknownLabel`
 *   is given and the text matches no item, ignoring case)
 * - Escape while the list is closed → `onEscape` (the first Escape only closes
 *   the list; Ark handles that)
 *
 * Leaving the field does nothing: no commit, no revert. The draft stays in the
 * input, and it is the caller's job to show that it is unsaved.
 *
 * Filtering is done here, not by the browser, so it is the same everywhere: a
 * case-insensitive substring match, with prefix matches first so that a longer
 * term starting with the typed text stays visible next to the shorter one.
 */

export interface TermComboboxProps<T> {
  /** The id of the input, so an external `<label htmlFor>` can name it. */
  id?: string;
  /** The id of that external label; Ark points the listbox at it. */
  labelId?: string;
  /** Name of input and list when there is no visible label. */
  ariaLabel?: string;
  items: readonly T[];
  /** The term an item stands for. Defaults to `String(item)`. */
  itemToValue?: (item: T) => string;
  /** The text in the input, controlled by the caller. */
  value: string;
  onValueChange: (text: string) => void;
  onSelect: (item: T) => void;
  onEnter?: (text: string) => void;
  onEscape?: () => void;
  /** Label of the trailing hint entry for text that matches no item. */
  unknownLabel?: (term: string) => ReactNode;
  onUnknown?: (term: string) => void;
  /** Extra information per entry, e.g. where a folder lives. */
  renderItem?: (item: T) => ReactNode;
  /**
   * How an entry's value is shown (an icon, the typed words marked); the
   * value itself by default. Its text stays the value, for screen readers.
   */
  renderValue?: (item: T) => ReactNode;
  /**
   * Another rule for what the text finds, in its order, with how many were
   * left out (the folder search rule, docs/graveyard/entwurf/ordnerbaum.md#tfx-6c6ead7).
   * Pass a stable function: the list is built anew when it changes.
   */
  filter?: (items: readonly T[], text: string) => { items: T[]; more: number };
  /** The line under the list when `filter` left entries out. */
  moreText?: (count: number) => ReactNode;
  /** A key in the field, after Ark's own handling. */
  onInputKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  /**
   * Keeps the list closed, e.g. while a follow-up step below the field has
   * the person's attention; otherwise the open list would still catch Escape.
   */
  listHidden?: boolean;
  /** Shown when the list would be empty. */
  emptyText?: ReactNode;
  /**
   * Looks and opens like a drop-down (the type of a new
   * section): a chevron to open it, and while the text is one of the items,
   * the list shows all of them rather than only that one. Typing still
   * filters, and text that is no item can still be written.
   */
  dropdown?: boolean;
  /** Name of the chevron, for screen readers (with `dropdown`). */
  dropdownLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Extra attributes for the input (`data-*`, `aria-describedby`, …). */
  inputProps?: Record<string, string | undefined>;
}

/**
 * The value of the hint entry. It ends up in DOM ids, so it is plain ASCII;
 * a curated term spelled exactly like this is not a realistic concern.
 */
const UNKNOWN_VALUE = "__term-combobox-unknown__";

type Entry<T> = { kind: "item"; value: string; item: T } | { kind: "unknown"; value: string; term: string };

/** The item whose term equals `text`, ignoring case and surrounding space. */
export function findTerm<T>(
  items: readonly T[],
  text: string,
  itemToValue: (item: T) => string = String,
): T | undefined {
  const needle = text.trim().toLocaleLowerCase();
  if (needle === "") return undefined;
  return items.find((i) => itemToValue(i).toLocaleLowerCase() === needle);
}

/** Case-insensitive substring filter, prefix matches first, order kept otherwise. */
export function filterTerms<T>(items: readonly T[], text: string, itemToValue: (item: T) => string = String): T[] {
  const needle = text.trim().toLocaleLowerCase();
  if (needle === "") return [...items];
  const prefix: T[] = [];
  const inner: T[] = [];
  for (const item of items) {
    const hay = itemToValue(item).toLocaleLowerCase();
    if (hay.startsWith(needle)) prefix.push(item);
    else if (hay.includes(needle)) inner.push(item);
  }
  return [...prefix, ...inner];
}

export function TermCombobox<T>(props: TermComboboxProps<T>): JSX.Element {
  const toValue = props.itemToValue ?? String;
  const fallbackId = useId();
  const [wantsOpen, setOpen] = useState(false);
  const open = wantsOpen && !props.listHidden;
  const [highlighted, setHighlighted] = useState<string | null>(null);

  const term = props.value.trim();
  const showUnknown =
    props.unknownLabel !== undefined && term !== "" && findTerm(props.items, term, toValue) === undefined;

  const exact = findTerm(props.items, term, toValue) !== undefined;
  const filterText = props.dropdown && exact ? "" : props.value;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `toValue` is left out: callers pass inline functions, and the list would be rebuilt on every render.
  const { entries, more } = useMemo(() => {
    const found = props.filter
      ? props.filter(props.items, filterText)
      : { items: filterTerms(props.items, filterText, toValue), more: 0 };
    const list: Entry<T>[] = found.items.map((item) => ({
      kind: "item",
      value: toValue(item),
      item,
    }));
    if (showUnknown) list.push({ kind: "unknown", value: UNKNOWN_VALUE, term });
    return { entries: list, more: found.more };
    // `toValue` is left out on purpose: callers pass inline functions whose
    // meaning is stable but whose identity is not.
  }, [props.items, props.filter, filterText, showUnknown, term]);

  const collection = useMemo(
    () =>
      createListCollection<Entry<T>>({
        items: entries,
        itemToValue: (e) => e.value,
        itemToString: (e) => (e.kind === "item" ? e.value : e.term),
      }),
    [entries],
  );

  return (
    <Combobox.Root<Entry<T>>
      className="term-combobox"
      collection={collection}
      ids={{
        input: props.id ?? `term-${fallbackId}`,
        ...(props.labelId ? { label: props.labelId } : {}),
      }}
      // Controlled and always empty: a pick is reported, never kept here.
      value={[]}
      inputValue={props.value}
      open={open}
      allowCustomValue
      openOnClick
      selectionBehavior="preserve"
      disabled={props.disabled ?? false}
      positioning={{ placement: "bottom-start", gutter: 2 }}
      lazyMount
      unmountOnExit
      onOpenChange={(d) => setOpen(d.open)}
      onHighlightChange={(d) => setHighlighted(d.highlightedValue)}
      onInputValueChange={(d) => {
        // Only typing and clearing change the text. Ark also reports picks
        // and outside clicks, which must not touch the draft.
        if (d.reason === "input-change" || d.reason === "clear-trigger") {
          props.onValueChange(d.inputValue);
        }
      }}
      onValueChange={(d) => {
        const picked = d.items[0];
        if (!picked) return;
        if (picked.kind === "unknown") props.onUnknown?.(picked.term);
        else props.onSelect(picked.item);
      }}
    >
      <Combobox.Control className="term-combobox-control">
        <Combobox.Input
          ref={props.inputRef}
          className={props.className}
          placeholder={props.placeholder}
          aria-label={props.ariaLabel}
          {...props.inputProps}
          onKeyDown={(e) => {
            // Ark's own handler has already run (it is merged first). The
            // values below are from the render before this key, so they tell
            // whether Ark just picked an entry or just closed the list.
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && !(open && highlighted !== null)) {
              e.preventDefault();
              props.onEnter?.(props.value);
            }
            if (e.key === "Escape" && !open) props.onEscape?.();
            props.onInputKeyDown?.(e);
          }}
        />
        {props.dropdown && (
          <Combobox.Trigger className="term-combobox-trigger" aria-label={props.dropdownLabel}>
            <Icon name="chevDown" size={15} />
          </Combobox.Trigger>
        )}
      </Combobox.Control>
      <Combobox.Positioner
        // Only the hint «nothing matches» in it: a note, not a choice, so it
        // lets clicks through to what it lies over (styles.css); in the move
        // window it would cover «Move».
        className={entries.length === 0 ? "term-combobox-positioner only-hint" : "term-combobox-positioner"}
      >
        <Combobox.Content className="term-combobox-content" aria-label={props.ariaLabel}>
          {entries.length === 0 && props.emptyText !== undefined && (
            <div className="term-combobox-empty" data-part="empty">
              {props.emptyText}
            </div>
          )}
          {entries.map((entry) => (
            <Combobox.Item
              key={entry.value}
              item={entry}
              className={entry.kind === "unknown" ? "term-combobox-item term-combobox-unknown" : "term-combobox-item"}
              {...(entry.kind === "unknown" ? { "data-unknown": "" } : {})}
            >
              {entry.kind === "unknown" ? (
                <Combobox.ItemText>{props.unknownLabel?.(entry.term)}</Combobox.ItemText>
              ) : (
                <>
                  <Combobox.ItemText>
                    {props.renderValue ? props.renderValue(entry.item) : entry.value}
                  </Combobox.ItemText>
                  {props.renderItem?.(entry.item)}
                </>
              )}
            </Combobox.Item>
          ))}
          {more > 0 && props.moreText && (
            <div className="term-combobox-more" data-part="more">
              {props.moreText(more)}
            </div>
          )}
        </Combobox.Content>
      </Combobox.Positioner>
    </Combobox.Root>
  );
}
