import { useEffect, useRef, useState } from "react";

import { type Adapter, errorReason, type NoteView, type ReviewItem } from "./adapter.js";
import type { EdgeBrief, MentionBrief } from "./corpus.js";

/**
 * The open note and what other notes store about it, from the server
 * (Teil C, Schritt 10, Stufe 4): `note_context`.
 *
 * Until Stufe 4 the editor took the open note from the notes it had loaded
 * at start, and found the edges and links pointing INTO it by going through
 * all of them (`edgeBriefs`, `incomingMentions`, `contradictedSectionIds`):
 * an edge is stored only at the note it starts from. Now one call per
 * note opened brings the note (read from its file, as `read_note`) with
 * those; a test holds them equal to the old way on the demo.
 *
 * A note named only by a section id (the address `#/note/sec-…` after a
 * reload, a link into another bundle `taflux://bnd_…/sec-…`) is asked for by that
 * id; the server finds the file. The address carries no file on purpose
 * (route.ts: paths stay out of the browser history).
 */

/** The section named in `superseded_by`. */
export interface Successor {
  file: string;
  id: string;
  title: string;
}

export interface OpenNote {
  file: string;
  note: NoteView & { title: string };
  edges: Map<string, EdgeBrief[]>;
  mentions: Map<string, MentionBrief[]>;
  contradicted: Set<string>;
  /** What takes the place of a superseded section, where it may be read. */
  successors: Map<string, Successor>;
  outsideBundles: boolean;
  /**
   * This note's entries of the review list, with the cut-off asked for
   * (Schritt 10: before, the editor had the whole list from the start).
   */
  review: ReviewItem[];
  /** The file differs from the last commit (changed outside taflux). */
  uncommitted: boolean;
}

export type OpenNoteState =
  | { status: "idle" }
  | { status: "loading"; previous: OpenNote | null }
  | { status: "ok"; open: OpenNote }
  | { status: "missing" }
  /** The server cannot say yet (`directory_unavailable`); asked again shortly. */
  | { status: "unavailable" };

/** How long to wait before asking again, as for the lists (use-found-rows.ts). */
const RETRY_MS = 5000;

interface Context {
  file: string;
  title: string;
  outside_bundles?: true;
  edges: Record<string, EdgeBrief[]>;
  mentions: Record<string, MentionBrief[]>;
  contradicted: string[];
  successors?: Record<string, Successor>;
  review?: ReviewItem[];
  uncommitted?: true;
}

function toOpen(sc: NoteView & Context): OpenNote {
  return {
    file: sc.file,
    note: {
      file: sc.file,
      frontmatter: sc.frontmatter,
      sections: sc.sections,
      title: sc.title,
      ...(sc.unaddressed ? { unaddressed: sc.unaddressed } : {}),
      ...(sc.defaults ? { defaults: sc.defaults } : {}),
      ...(sc.precedence_hidden ? { precedence_hidden: sc.precedence_hidden } : {}),
      ...(sc.contradicted_hidden?.length
        ? {
            contradicted_hidden: sc.contradicted_hidden,
            admin_groups: sc.admin_groups ?? [],
          }
        : {}),
    } as NoteView & { title: string },
    edges: new Map(Object.entries(sc.edges ?? {})),
    mentions: new Map(Object.entries(sc.mentions ?? {})),
    contradicted: new Set(sc.contradicted ?? []),
    successors: new Map(Object.entries(sc.successors ?? {})),
    outsideBundles: sc.outside_bundles === true,
    review: sc.review ?? [],
    uncommitted: sc.uncommitted === true,
  };
}

/**
 * Asks for a note by file or by section id; null when there is none.
 * "unavailable" is not «there is none»: saying so would tell a person that
 * her note is gone while only the database does not answer (ADR 0129).
 */
export async function askNote(
  adapter: Adapter,
  want: { file: string } | { section_id: string },
  /** The review cut-off for `review` (ISO); without it, none. */
  since?: string,
): Promise<OpenNote | null | "unavailable"> {
  try {
    const res = await adapter.callTool("note_context", since ? { ...want, since } : want);
    if (res.isError && errorReason(res) === "directory_unavailable") return "unavailable";
    if (res.isError || !res.structuredContent) return null;
    return toOpen(res.structuredContent as unknown as NoteView & Context);
  } catch {
    return null;
  }
}

/** As `askNote`, for whoever needs the note or nothing. */
export async function fetchNote(
  adapter: Adapter,
  want: { file: string } | { section_id: string },
): Promise<OpenNote | null> {
  const got = await askNote(adapter, want);
  return got === "unavailable" ? null : got;
}

export function useOpenNote(
  adapter: Adapter,
  sel: { file: string; id: string } | null,
  /** Changes after every write and reload: ask again. */
  reload: number,
  /** The review cut-off (ISO), for the note's waiting sections. */
  since: string,
): OpenNoteState {
  const [state, setState] = useState<OpenNoteState>({ status: "idle" });
  const last = useRef<{ open: OpenNote; reload: number; since: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const file = sel?.file ?? "";
  const id = sel?.id ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `retry` is the trigger after an unavailable directory.
  useEffect(() => {
    if (!file && !id) {
      setState({ status: "idle" });
      return;
    }
    const have = last.current;
    // The note in hand still answers: same file, or (no file given) it
    // holds the section; and nothing changed since.
    if (
      have &&
      have.reload === reload &&
      have.since === since &&
      (file ? have.open.file === file : have.open.note.sections.some((x) => x.id === id))
    ) {
      setState({ status: "ok", open: have.open });
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    // Asking again after «unavailable» leaves the message where it is.
    setState((s) => (s.status === "unavailable" ? s : { status: "loading", previous: have?.open ?? null }));
    void (async () => {
      // By file when known; if the file is gone (moved, deleted), by the
      // section id, as the editor looked the id up before.
      let open = file ? await askNote(adapter, { file }, since) : null;
      if (!open && id) open = await askNote(adapter, { section_id: id }, since);
      if (cancelled) return;
      if (open === "unavailable") {
        setState({ status: "unavailable" });
        timer = window.setTimeout(() => setRetry((n) => n + 1), RETRY_MS);
        return;
      }
      if (!open) {
        setState({ status: "missing" });
        return;
      }
      last.current = { open, reload, since };
      setState({ status: "ok", open });
    })();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [adapter, file, id, reload, since, retry]);
  return state;
}
