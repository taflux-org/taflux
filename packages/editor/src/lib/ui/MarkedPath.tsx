import type { JSX } from "react";
import { matchFolderPath } from "../folder-tree.js";

/**
 * A folder's path with every typed word marked. With `quietParent` the way
 * to the folder is set back, so its own name is read first.
 */
export function MarkedPath(props: { path: string; typed: string; quietParent?: boolean }): JSX.Element {
  const { path } = props;
  const ranges = matchFolderPath(path, props.typed)?.ranges ?? [];
  const slice = (from: number, to: number): (JSX.Element | string)[] => {
    const parts: (JSX.Element | string)[] = [];
    let at = from;
    for (const [a, b] of ranges) {
      const start = Math.max(a, from);
      const end = Math.min(b, to);
      if (start >= end) continue;
      parts.push(path.slice(at, start), <mark key={start}>{path.slice(start, end)}</mark>);
      at = end;
    }
    parts.push(path.slice(at, to));
    return parts;
  };
  if (!props.quietParent) return <>{slice(0, path.length)}</>;
  const cut = path.lastIndexOf("/") + 1;
  return (
    <>
      {cut > 0 && <span className="mp-way">{slice(0, cut)}</span>}
      <span className="mp-name">{slice(cut, path.length)}</span>
    </>
  );
}
