/**
 * The favourites of the explorer (ADR 0102): bundles, folders and notes one
 * comes back to. Kept in this browser, apart for every person who signs in
 * on it.
 *
 * What is kept is an id wherever there is one, never a title: `localStorage`
 * outlives the session, and a title can be confidential (ADR 0015). A bundle
 * is kept by its id, a note by the id of its first section, so both survive
 * a rename or a move. A folder has no id: it is kept by its path inside the
 * bundle, and drops out when it is renamed.
 *
 * Nothing here says a favourite may be read. The explorer shows only what
 * the server gives this person; one that is out of reach is not shown, and
 * comes back when the right does.
 */
export type Favourite =
  | { kind: "bundle"; bundle: string }
  | { kind: "folder"; bundle: string; path: string }
  | { kind: "note"; section: string };

/** More would be a second tree. */
export const MAX_FAVOURITES = 50;

const keyOf = (person: string | undefined): string => `taflux.favourites.${person ?? ""}`;
const text = (v: unknown): v is string => typeof v === "string" && v !== "";

/** Whatever does not look like a favourite is dropped: the store can be edited by hand. */
function asFavourite(v: unknown): Favourite | null {
  if (typeof v !== "object" || v === null) return null;
  const { kind, bundle, path, section } = v as Record<string, unknown>;
  if (kind === "bundle" && text(bundle)) return { kind, bundle };
  if (kind === "folder" && text(bundle) && text(path)) return { kind, bundle, path };
  if (kind === "note" && text(section)) return { kind, section };
  return null;
}

export const favouriteId = (f: Favourite): string =>
  f.kind === "note" ? `note:${f.section}` : f.kind === "bundle" ? `bundle:${f.bundle}` : `folder:${f.bundle}:${f.path}`;

export function loadFavourites(person: string | undefined): Favourite[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyOf(person)) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .map(asFavourite)
      .filter((f) => f !== null)
      .slice(0, MAX_FAVOURITES);
  } catch {
    return [];
  }
}

export function saveFavourites(person: string | undefined, list: readonly Favourite[]): void {
  try {
    window.localStorage.setItem(keyOf(person), JSON.stringify(list));
  } catch {
    // Disabled or full: the favourite lasts until the explorer closes.
  }
}

/** Added at the end, or taken out if it is there. */
export function toggled(list: readonly Favourite[], f: Favourite): Favourite[] {
  const id = favouriteId(f);
  return list.some((x) => favouriteId(x) === id) ? list.filter((x) => favouriteId(x) !== id) : [...list, f];
}
