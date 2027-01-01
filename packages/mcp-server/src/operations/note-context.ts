import { createHash } from "node:crypto";

import {
  type FileSystemPort,
  type Person,
  type Principal,
  parseDocument,
  readableBundlesFor,
  refOfStored,
  TafluxError,
  type Vocabulary,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { roleTypes } from "./find-sections.js";
import { type NoteView, titleOf } from "./notes.js";

/**
 * `note_context` (Teil C, Schritt 10, Stufe 4): what the editor shows
 * around an open note that is stored in
 * OTHER notes. An edge is stored once, at the note it starts from, and a
 * link in a text only in that text; the directory names the edges and
 * mentions pointing INTO a note, so the editor need not go through every
 * note. A test in the editor holds both ways equal on the demo, note by
 * note.
 *
 * The note itself is read from the file, as `read_note` reads it (the file
 * is the truth, §8 Regel 4); the tool handler does that and passes it in.
 */

/** One curated edge at a section (editor corpus.ts, `EdgeBrief`). */
export interface EdgeBrief {
  dir: "out" | "in";
  type: string;
  /**
   * The edge's name read from this section (ADR 0044): the term at the
   * section holding it, the vocabulary's `reverse` at the target.
   */
  name: string;
  file: string;
  id: string;
  title: string;
  proposed: boolean;
  note?: string;
  role?: "contradiction" | "exception" | "supersedes";
}

/** A section whose text links to another one (`MentionBrief`). */
export interface MentionBrief {
  file: string;
  id: string;
  title: string;
}

export interface NoteContext {
  title: string;
  outside_bundles?: true;
  /** Per section id of this note. */
  edges: Record<string, EdgeBrief[]>;
  mentions: Record<string, MentionBrief[]>;
  /** Sections of this note touched by a live contradiction. */
  contradicted: string[];
  /**
   * Per superseded section of this note, the section that takes its place
   * (`superseded_by`), with its title. Absent for one whose successor the
   * asker may not read or that no longer exists: then only that it is
   * superseded is said, never by what.
   */
  successors?: Record<string, { file: string; id: string; title: string }>;
}

/**
 * Link targets in a text: `](…sec-xxxxxx)` in any address form. Copy of
 * `LINK_TARGET` (editor corpus.ts); a test holds both equal.
 */
const LINK_TARGET = /\]\(\s*[^)\s]*?(sec-[0-9a-f]{4,})\s*\)/g;

/** The section id a stored edge names (`sec-…` or `taflux://bnd_…/sec-…`). */
function targetId(to: string): string {
  return refOfStored(to, "")?.sectionId ?? to;
}

export interface NoteContextDeps {
  fs: FileSystemPort;
  directory?: Directory;
  who: Person | Principal;
  vocab?: Vocabulary;
}

export function directoryUnavailable(): TafluxError {
  return new TafluxError(
    "directory_unavailable",
    "The directory is not ready (no pass of the index service yet, or " +
      "its database is not reachable). Nothing was read; ask again later.",
    { reason: "directory_unavailable" },
  );
}

/**
 * The file a section id names, among the bundles the asker may read.
 * For an address or a link that carries only the id (`#/note/sec-…`,
 * `taflux://bnd_…/sec-…`): the route keeps file paths out of the browser history on
 * purpose, and OKF writes a link into another bundle without a file.
 */
export async function fileOfSection(deps: NoteContextDeps, sectionId: string): Promise<string | undefined> {
  const lists = await deps.directory?.lists?.();
  if (!lists) throw directoryUnavailable();
  const bundleMap = await loadBundleMap(deps.fs);
  const readable = [...readableBundlesFor(bundleMap, deps.who).ids, ""];
  const found = await lists.store.locate([sectionId], readable);
  return found[0]?.path;
}

/**
 * True when the directory proves that `md`, the file as read from disk, is
 * the committed one; undefined when it cannot tell (the caller then asks
 * git). Asking `git status` for the file on every opening would cost a git
 * process of 16–33 ms at 20 000 notes, growing with the repository.
 *
 * The proof: the directory has read the newest commit (marker = HEAD),
 * and git's checksum of these bytes ("blob <length>\0<bytes>", SHA-1)
 * equals the blob the directory holds for the path at that commit. Any
 * doubt is "cannot tell", never "uncommitted" and never "committed": a
 * different checksum (a real change, or git filters such as line-ending
 * conversion) and a missing row go to git. One case answers differently
 * from `git status`: a change staged with `git add` and then undone in
 * the file shows here as committed, since the file is the committed one.
 * The hint only; the guard on writing (fs-adapter.ts,
 * `guardUncommitted`) still asks git.
 */
export async function committedPerDirectory(
  deps: NoteContextDeps,
  file: string,
  md: string,
): Promise<true | undefined> {
  try {
    const lists = await deps.directory?.lists?.();
    if (!lists?.head || lists.marker !== lists.head) return undefined;
    const bundleMap = await loadBundleMap(deps.fs);
    const readable = [...readableBundlesFor(bundleMap, deps.who).ids, ""];
    const blob = await lists.store.blobOf(file, readable);
    if (!blob) return undefined;
    const bytes = Buffer.from(md, "utf8");
    const sha = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    return sha === blob ? true : undefined;
  } catch {
    return undefined;
  }
}

export async function noteContextOp(deps: NoteContextDeps, note: NoteView): Promise<NoteContext> {
  const lists = await deps.directory?.lists?.();
  if (!lists) throw directoryUnavailable();
  const bundleMap = await loadBundleMap(deps.fs);
  const readable = [...readableBundlesFor(bundleMap, deps.who).ids, ""];
  const roles = roleTypes(deps.vocab);
  const contra = new Set(roles.contradiction);
  const exception = new Set(roles.exception);
  const supersede = new Set(roles.supersedes);
  const roleOf = (type: string): { role?: "contradiction" | "exception" | "supersedes" } =>
    contra.has(type)
      ? { role: "contradiction" }
      : exception.has(type)
        ? { role: "exception" }
        : supersede.has(type)
          ? { role: "supersedes" }
          : {};
  // As the editor names it (`edgeName`, editor lib/edges.ts): «← term» only
  // when the vocabulary cannot be read.
  const nameOf = (type: string, incoming: boolean): string => {
    const name = type.replace(/_/g, " ");
    if (!incoming) return name;
    return deps.vocab?.relations.get(type)?.reverse ?? `← ${name}`;
  };
  const file = note.file;
  const ownIds = note.sections.map((s) => s.id);
  const own = new Set(ownIds);

  // Where each section an edge of this note points at lives (the editor's
  // `where`: the last readable note holding the id, in file order).
  const targets = new Set<string>();
  for (const s of note.sections) {
    for (const e of s.state.edges ?? []) {
      if (e.state !== "removed") targets.add(targetId(e.to));
    }
    if (s.state.superseded_by) targets.add(targetId(s.state.superseded_by));
  }
  const where = new Map<string, { file: string; title: string }>();
  const located = await lists.store.locate(
    [...targets].filter((id) => !own.has(id)),
    readable,
  );
  for (const l of [...located].sort((a, b) => a.path.localeCompare(b.path))) {
    where.set(l.section_id, { file: l.path, title: l.title });
  }
  for (const s of note.sections) where.set(s.id, { file, title: s.title });

  const successors: NonNullable<NoteContext["successors"]> = {};
  for (const s of note.sections) {
    if (s.state.validity !== "superseded" || !s.state.superseded_by) continue;
    const id = targetId(s.state.superseded_by);
    const at = where.get(id);
    if (at) successors[s.id] = { file: at.file, id, title: at.title };
  }

  const incoming = await lists.store.linksInto(ownIds, file, readable);

  // The editor went through every note in file order (`list_notes`:
  // `localeCompare`), so each list holds its entries in that order. The
  // other notes come ordered from the directory; this note is put in at
  // its place.
  const others = [...new Set(incoming.map((r) => r.src_path))];
  const order = [...others, file].sort((a, b) => a.localeCompare(b));

  const edges: Record<string, EdgeBrief[]> = {};
  const mentions: Record<string, MentionBrief[]> = {};
  const addEdge = (id: string, b: EdgeBrief): void => {
    if (!own.has(id)) return;
    let list = edges[id];
    if (!list) {
      list = [];
      edges[id] = list;
    }
    list.push(b);
  };
  const addMention = (to: string, b: MentionBrief): void => {
    if (!own.has(to)) return;
    let list = mentions[to];
    if (!list) {
      list = [];
      mentions[to] = list;
    }
    list.push(b);
  };
  const mentionsOf = (src: { file: string; id: string; title: string; body: string }): void => {
    const seen = new Set<string>();
    for (const m of src.body.matchAll(LINK_TARGET)) {
      // biome-ignore lint/style/noNonNullAssertion: group 1 of LINK_TARGET is not optional, so a match always has it.
      const to = m[1]!;
      if (to === src.id || seen.has(to)) continue;
      seen.add(to);
      addMention(to, { file: src.file, id: src.id, title: src.title });
    }
  };

  for (const path of order) {
    if (path === file) {
      for (const s of note.sections) {
        for (const e of s.state.edges ?? []) {
          if (e.state === "removed") continue;
          const to = targetId(e.to);
          const other = where.get(to);
          const proposed = e.state === "proposed";
          const extra = { ...(e.note ? { note: e.note } : {}), ...roleOf(e.type) };
          addEdge(s.id, {
            dir: "out",
            type: e.type,
            name: nameOf(e.type, false),
            file: other?.file ?? "",
            id: to,
            title: other?.title ?? "",
            proposed,
            ...extra,
          });
          if (other) {
            addEdge(to, {
              dir: "in",
              type: e.type,
              name: nameOf(e.type, true),
              file,
              id: s.id,
              title: s.title,
              proposed,
              ...extra,
            });
          }
        }
        mentionsOf({ file, id: s.id, title: s.title, body: s.body });
      }
      continue;
    }
    const rows = incoming.filter((r) => r.src_path === path);
    // By source section, in the order the directory gave them.
    const bySource = new Map<string, typeof rows>();
    for (const r of rows) {
      const list = bySource.get(r.src_id);
      if (list) list.push(r);
      else bySource.set(r.src_id, [r]);
    }
    for (const [srcId, list] of bySource) {
      for (const r of list) {
        if (r.kind !== "edge" || !r.rel) continue;
        addEdge(r.dst_id, {
          dir: "in",
          type: r.rel,
          name: nameOf(r.rel, true),
          file: path,
          id: srcId,
          title: r.src_title,
          proposed: r.state === "proposed",
          ...(r.note ? { note: r.note } : {}),
          ...roleOf(r.rel),
        });
      }
      if (list.some((r) => r.kind === "reference")) {
        // biome-ignore lint/style/noNonNullAssertion: list.some found an entry, so list is not empty.
        const r = list[0]!;
        mentionsOf({ file: path, id: srcId, title: r.src_title, body: r.src_body });
      }
    }
  }

  const flags = await lists.store.findSections({
    readable,
    only: ownIds.map((id) => ({ path: file, section_id: id })),
    roles,
  });
  const md = await deps.fs.readFile(file);
  const outside = bundleMap.size > 0 && bundleMap.bundleOf(file) === undefined;
  return {
    title: titleOf(file, md === null ? null : parseDocument(md)),
    ...(outside ? { outside_bundles: true as const } : {}),
    edges,
    mentions,
    contradicted: flags.rows.filter((r) => r.contradicted).map((r) => r.section_id),
    ...(Object.keys(successors).length > 0 ? { successors } : {}),
  };
}
