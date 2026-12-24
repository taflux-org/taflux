import type { JSX, ReactNode } from "react";

/** Line icons from «Konzept 18». Decorative: every use has a text label or a title. */
const PATHS: Record<string, ReactNode> = {
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M4.5 12c0-.6.1-1.1.2-1.6L3.1 9.2l1.8-3.1 1.9.7c.7-.6 1.6-1.1 2.5-1.4l.3-2h3.6l.3 2c.9.3 1.8.8 2.5 1.4l1.9-.7 1.8 3.1-1.6 1.2c.1.5.2 1 .2 1.6s-.1 1.1-.2 1.6l1.6 1.2-1.8 3.1-1.9-.7c-.7.6-1.6 1.1-2.5 1.4l-.3 2H9.6l-.3-2a7.6 7.6 0 0 1-2.5-1.4l-1.9.7-1.8-3.1 1.6-1.2c-.1-.5-.2-1-.2-1.6z" />
    </>
  ),
  // ---- folder tree (docs/graveyard/entwurf/ordnerbaum.md#tfx-1e443ee) ----
  // A folder inside a bundle.
  folder: <path d="M3 7h6l2 2h10v10H3z" />,
  // A bundle: a package, so it does not read as one more folder; a bundle
  // is the boundary of a reader circle, a folder is navigation only.
  bundle: (
    <>
      <path d="M12 3.5 19.5 7.5v9L12 20.5 4.5 16.5v-9z" />
      <path d="M4.5 7.5 12 11.5l7.5-4M12 11.5v9M8.2 5.5l7.5 4" />
    </>
  ),
  // A folder whose name is still being typed.
  folderPart: (
    <>
      <path d="M3 7h6l2 2h10v10H3z" />
      <path d="M8 14h.01M12 14h.01M16 14h.01" strokeWidth={2.4} />
    </>
  ),
  // A folder outside every bundle: dashed, it holds bundles but no reader circle of its own.
  folderNav: <path d="M3 7h6l2 2h10v10H3z" strokeDasharray="2.2 2.4" />,
  // A note goes into another folder.
  folderMove: (
    <>
      <path d="M3 11V7h6l2 2h10v10H3v-3" />
      <path d="M3 13.5h9M9.5 11l2.5 2.5L9.5 16" />
    </>
  ),
  // A note as a leaf of the tree.
  note: (
    <>
      <path d="M6 3.5h8l4 4v13H6z" />
      <path d="M14 3.5v4h4M9 12h6M9 15.5h6" />
    </>
  ),
  // «All folders».
  folders: (
    <>
      <path d="M3 9.5h5l2 2h8v8H3z" />
      <path d="M6 9.5V6.5h5l2 2h8v8h-3" />
    </>
  ),
  // A favourite.
  heart: (
    <path d="M12 19.5S4 14.8 4 9.3A4.3 4.3 0 0 1 8.3 5c1.6 0 3 .9 3.7 2.2C12.7 5.9 14.1 5 15.7 5A4.3 4.3 0 0 1 20 9.3c0 5.5-8 10.2-8 10.2z" />
  ),
  // The explorer stands beside the list.
  pin: <path d="M9 4h6M10 4v5.5L7 13v1.5h10V13l-3-3.5V4M12 14.5V20" />,
  // The explorer's two views.
  tree: <path d="M5 4v14h5M5 9h5M13 9h6M13 18h6M8 4h8" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  chev: <path d="M9 6l6 6-6 6" />,
  chevDown: <path d="M6 9l6 6 6-6" />,
  chevUp: <path d="M6 15l6-6 6 6" />,
  chevLeft: <path d="M15 6l-6 6 6 6" />,
  chevRight: <path d="M9 6l6 6-6 6" />,
  warn: (
    <>
      <path d="M12 4.5 2.8 20h18.4z" />
      <path d="M12 10v4.5" />
      <path d="M12 17.4h.01" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6L6 18" />,
  sliders: (
    <>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.6a2.5 2.5 0 1 1 3 2.4v1.2" />
      <path d="M12 17h.01" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  // A clock: something waits (for review).
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  pen: (
    <>
      <path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z" />
      <path d="M15 6l3 3" />
    </>
  ),
  // Filled, so three dots read as «more» and not as three small rings.
  dots: (
    <g fill="currentColor" stroke="none">
      <circle cx="5.5" cy="12" r="2.2" />
      <circle cx="12" cy="12" r="2.2" />
      <circle cx="18.5" cy="12" r="2.2" />
    </g>
  ),
  // ---- editor toolbar ----
  bold: <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />,
  italic: <path d="M10 5h8M6 19h8M14 5l-4 14" />,
  strike: (
    <path d="M5 12h14M16 7.6C15.4 6 13.8 5 11.8 5 9.4 5 8 6.3 8 7.9c0 1 .5 1.8 1.6 2.4M8.4 16c.6 1.8 2.2 3 4.4 3 2.4 0 4.2-1.3 4.2-3.1 0-.5-.1-.9-.3-1.3" />
  ),
  code: <path d="M9 7.5 4.5 12 9 16.5M15 7.5l4.5 4.5-4.5 4.5" />,
  listBullet: (
    <>
      <path d="M9.5 7h10.5M9.5 12h10.5M9.5 17h10.5" />
      <g fill="currentColor" stroke="none">
        <circle cx="5" cy="7" r="1.3" />
        <circle cx="5" cy="12" r="1.3" />
        <circle cx="5" cy="17" r="1.3" />
      </g>
    </>
  ),
  listOrdered: (
    <path d="M10 7h10M10 12h10M10 17h10M4.2 5.3 5.3 4.8v4.2M4.2 9h2.2M4.2 12.3a1.1 1.1 0 1 1 2 .6L4.2 15h2.2M4.2 17h2.1l-1.1 1.3a1.1 1.1 0 1 1-1 1.5" />
  ),
  listTask: <path d="M3.5 4.5h5v5h-5zM3.5 16.2l1.8 1.8L8.8 14.5M11.5 7h9M11.5 16.5h9" />,
  quote: <path d="M5 5v14M9 8h11M9 12h11M9 16h7" />,
  undo: <path d="M9 13.5 4.5 9 9 4.5M4.5 9H14a5.5 5.5 0 0 1 0 11h-3" />,
  redo: <path d="M15 13.5 19.5 9 15 4.5M19.5 9H10a5.5 5.5 0 0 0 0 11h3" />,
  section: <path d="M4 6h16M4 11h9M4 16h9M17.5 13v8M13.5 17h8" />,
  table: <path d="M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14" />,
  // A raised mark after a line of text: a footnote citing a source.
  cite: <path d="M3 15h11M3 19h8M17 4v7M17 4h3.5" />,
  person: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c1.2-3.6 4-5.2 7-5.2s5.8 1.6 7 5.2" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

export function Icon(props: { name: IconName; size?: number }): JSX.Element {
  const size = props.size ?? 16;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[props.name]}
    </svg>
  );
}
