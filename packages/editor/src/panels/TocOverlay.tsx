import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type JSX,
} from "react";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * The table of contents of a note page (entwurf-seitenmodell.md §4.5).
 *
 * A button, placed by the host in the sticky note header, opens a box below it.
 * Not modal: the
 * focus goes in, Escape or a click beside it closes it, the page stays
 * usable. It lists every heading of the note, indented by level — right
 * here, because it always shows the whole note, so the indent never claims a
 * parent that is not shown. Marked: the section in work, unsaved text (•),
 * an open review, a hit. A click scrolls there and closes the box; it does
 * not take the section into work (that stays with the pen, the heading or
 * «Edit»). The box knows no router (§6): the host decides what a pick does.
 */
export interface TocSection {
  id: string;
  title: string;
  depth: number;
}

export interface TocOverlayProps {
  sections: TocSection[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (sectionId: string) => void;
  /** The section in work. */
  activeId: string | null;
  /** The section holding unsaved text. */
  unsavedId: string | null;
  /** Sections waiting for review. */
  reviewIds: ReadonlySet<string>;
  /**
   * Sections in an open contradiction: the red «!» in a triangle stands in
   * the clock's place. Such a section waits too, but
   * waiting for a review is not what it needs first.
   */
  contraIds?: ReadonlySet<string>;
  /** The hits of the search this note was opened from. */
  hitIds: ReadonlySet<string>;
}

export function TocOverlay(props: TocOverlayProps): JSX.Element {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  const close = (): void => props.onOpenChange(false);
  // After a pick the page moves to the section. A focus set after that move
  // pulls the page back: the button sits in the sticky header inside the
  // scrolling area, and focusing scrolls that area (with
  // the focus after the move the section ends out of view). So the focus goes
  // to the button first, then the page moves; the panel hook then finds the
  // focus placed and leaves it. `preventScroll` only as a safeguard. Escape
  // leaves the page where it was: the focus returns to its origin as usual.
  const panel = useInlinePanel<HTMLDivElement>({
    open: props.open,
    onClose: close,
    // Into the list at the section in work, else at the top.
    initialFocus: (): HTMLElement | null => {
      const box = document.getElementById("toc-panel");
      return (
        box?.querySelector<HTMLElement>('[aria-current="true"]') ??
        box?.querySelector<HTMLElement>("button.tocrow") ??
        null
      );
    },
  });

  // A click beside the box closes it (§4.5). The button is not «beside»: it
  // toggles by itself.
  useEffect(() => {
    if (!props.open) return;
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Node;
      if (panel.ref.current?.contains(target)) return;
      if (button.current?.contains(target)) return;
      props.onOpenChange(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [props.open, props.onOpenChange, panel.ref]);

  // ↑ / ↓ move through the list, as in any list of choices.
  const onListKey = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [
      ...(panel.ref.current?.querySelectorAll<HTMLElement>("button.tocrow") ??
        []),
    ];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = rows[at + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <>
      <button
        type="button"
        ref={button}
        className="tocbtn"
        aria-expanded={props.open}
        aria-controls="toc-panel"
        aria-keyshortcuts="Alt+I"
        title={`${t("toc.button")} (${altKey()}I)`}
        onClick={() => props.onOpenChange(!props.open)}
      >
        <Icon name="listBullet" size={15} />
        <span className="tb-label">{t("toc.button")}</span>
      </button>
      {props.open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
        <div
          {...panel}
          style={placeBelow(button.current)}
          className="toc"
          aria-label={t("toc.title")}
          id="toc-panel"
          onKeyDown={(e) => {
            panel.onKeyDown(e);
            onListKey(e);
          }}
        >
          <div className="psec">{t("toc.title")}</div>
          <TocList
            {...props}
            onPick={(id) => {
              button.current?.focus({ preventScroll: true });
              props.onPick(id);
              close();
            }}
          />
        </div>
      )}
    </>
  );
}

/**
 * Where the box opens: below the button, held in the window. The button sits
 * beside the path and scrolls away with the note; opened by Alt+I further
 * down, a box placed in the page would pull the note back to the top when
 * the focus goes in. So the box is fixed to the window,
 * below the button or, if that is out of view, just below the note's line
 * that stays.
 */
function placeBelow(button: HTMLElement | null): CSSProperties | undefined {
  if (!button || typeof window === "undefined") return undefined;
  const at = button.getBoundingClientRect();
  if (at.width === 0 && at.height === 0) return undefined; // not laid out
  const line = document.querySelector(".notebar")?.getBoundingClientRect();
  const top = Math.max(at.bottom + 6, (line?.bottom ?? 0) + 6);
  const width = Math.min(360, window.innerWidth - 44);
  const left = Math.max(16, Math.min(at.left, window.innerWidth - width - 16));
  return { position: "fixed", top, left, right: "auto" };
}

function altKey(): string {
  const mac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  return mac ? "⌥" : "Alt+";
}

/**
 * The headings of the note, indented by level, with what is going on at
 * each. Shared by the box behind the button and the side column on wide
 * screens.
 */
export function TocList(
  props: Pick<
    TocOverlayProps,
    "sections" | "activeId" | "unsavedId" | "reviewIds" | "hitIds" | "contraIds"
  > & { onPick: (sectionId: string) => void },
): JSX.Element {
  const { t } = useI18n();
  const contra = (id: string): boolean => props.contraIds?.has(id) ?? false;
  const anyContra = props.sections.some((s) => contra(s.id));
  const anyWaiting = props.sections.some(
    (s) => props.reviewIds.has(s.id) && !contra(s.id),
  );
  const anyReview = anyWaiting || anyContra;
  const anyHit = props.sections.some((s) => props.hitIds.has(s.id));
  return (
    <>
      <ul>
        {props.sections.map((s) => {
          const active = s.id === props.activeId;
          const isContra = contra(s.id);
          const review = props.reviewIds.has(s.id) && !isContra;
          const hit = props.hitIds.has(s.id);
          return (
            <li key={s.id}>
              <button
                type="button"
                className={`tocrow${active ? " on" : ""}`}
                style={{ paddingLeft: `${8 + (s.depth - 1) * 14}px` }}
                aria-current={active ? "true" : undefined}
                onClick={() => props.onPick(s.id)}
              >
                <span className="t">{s.title}</span>
                {s.id === props.unsavedId && (
                  <span className="dot" data-tip={t("toc.unsaved")}>
                    •<span className="sr-only">{t("toc.unsaved")}</span>
                  </span>
                )}
                {active && <span className="sr-only">{t("toc.inWork")}</span>}
                {/* Fixed slots on the right, so the marks of all rows line
                  up (words of different length, one row with two, would
                  look torn apart). The words are in the legend
                  below and in the tooltip. */}
                <span className="marks">
                  {anyReview && (
                    <span
                      className={`mark warn${isContra ? " contra" : ""}`}
                      {...(isContra
                        ? { "data-tip": t("toc.contraLong") }
                        : review
                          ? { "data-tip": t("toc.reviewLong") }
                          : {})}
                    >
                      {isContra ? (
                        <>
                          <Icon name="warn" size={14} />
                          <span className="sr-only">{t("rb.contra")}</span>
                        </>
                      ) : (
                        review && (
                          <>
                            <Icon name="clock" size={14} />
                            <span className="sr-only">{t("toc.review")}</span>
                          </>
                        )
                      )}
                    </span>
                  )}
                  {anyHit && (
                    <span
                      className="mark"
                      {...(hit ? { "data-tip": t("toc.hitLong") } : {})}
                    >
                      {hit && (
                        <>
                          <Icon name="search" size={14} />
                          <span className="sr-only">{t("toc.hit")}</span>
                        </>
                      )}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {(anyReview || anyHit) && (
        <div className="toc-legend" aria-hidden="true">
          {anyWaiting && (
            <span className="warn">
              <Icon name="clock" size={13} /> {t("toc.reviewLong")}
            </span>
          )}
          {anyContra && (
            <span className="warn contra">
              <Icon name="warn" size={13} /> {t("toc.contraLong")}
            </span>
          )}
          {anyHit && (
            <span>
              <Icon name="search" size={13} /> {t("toc.hitLong")}
            </span>
          )}
        </div>
      )}
    </>
  );
}

/**
 * The outline as a column beside the note, on screens wide enough for it.
 * Always there, so one sees while scrolling where one
 * is; below that width the button beside the path opens the same list.
 */
export function TocSide(
  props: Pick<
    TocOverlayProps,
    | "sections"
    | "activeId"
    | "unsavedId"
    | "reviewIds"
    | "hitIds"
    | "onPick"
    | "contraIds"
  >,
): JSX.Element {
  const { t } = useI18n();
  return (
    <nav className="toc-side" aria-label={t("toc.title")}>
      <div className="psec">{t("toc.title")}</div>
      <TocList {...props} />
    </nav>
  );
}
