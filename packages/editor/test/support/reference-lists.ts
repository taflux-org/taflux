import type { Adapter, ToolResult } from "../../src/lib/adapter.js";
import {
  contradictedSectionIds,
  edgeBriefs,
  incomingMentions,
  loadCorpus,
  loadReviewQueue,
  precedenceBriefs,
  reviewRows,
  rowsOf,
  unaddressedNotes,
} from "../../src/lib/corpus.js";
import { applyQuery, type Context, type ParsedQuery } from "../../src/lib/query.js";
import { findTargets } from "../../src/lib/edges.js";

/**
 * `find_sections` for the editor's tests that talk to a fake adapter
 * (Teil C, Schritt 10, 2026-11-21).
 *
 * The editor now asks the server for its lists. The many tests that give
 * the app a small fake adapter (`list_notes`, `read_note`, …) would each
 * need a `find_sections` of their own. Instead this wraps such an adapter
 * and answers `find_sections` with the browser's old way: read every note
 * of the fake, then `rowsOf` / `reviewRows` and `applyQuery`, one page.
 *
 * `directory_overview` the same way (Stufe 3): the counts the editor made
 * over every note.
 *
 * That way is the reference the server is held to: test/find-sections.
 * integration.test.ts runs both on the demo and holds them equal. So a
 * test here sees what the real server would answer for the same notes.
 */
export function withFindSections(base: Adapter): Adapter {
  return {
    ...base,
    callTool: async (name, args) => {
      if (name === "find_sections") return referenceFind(base, args ?? {});
      if (name === "directory_overview") return referenceOverview(base, args ?? {});
      if (name === "note_context") return referenceNoteContext(base, args ?? {});
      return base.callTool(name, args);
    },
  };
}

export async function referenceFind(
  base: Adapter,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const view = (args["view"] as Context | undefined) ?? "all";
  const offset = (args["offset"] as number | undefined) ?? 0;
  const limit = (args["limit"] as number | undefined) ?? 100;
  const parsed: ParsedQuery = {
    terms: ((args["words"] as string[] | undefined) ?? []).map((w) => w.toLowerCase()),
    filters: (args["filters"] as ParsedQuery["filters"] | undefined) ?? {},
  };
  const corpus = await loadCorpus(base);
  const targetWords = args["target_words"] as string[] | undefined;
  if (targetWords) {
    // Choosing an edge's target (Stufe 4): `findTargets` over every
    // section, as NotePanel offered them from the notes loaded at start.
    const except = args["except"] as { file: string; section_id: string } | undefined;
    const candidates = rowsOf(corpus);
    const hits = findTargets(
      targetWords.join(" "),
      candidates.map((r) => ({ file: r.file, id: r.id, title: r.title, noteTitle: r.noteTitle, folder: r.folder })),
      { file: except?.file ?? "", id: except?.section_id ?? "" },
      Number.MAX_SAFE_INTEGER,
    );
    const keys = new Set(hits.map((h) => `${h.file}#${h.id}`));
    const all = candidates.filter((r) => keys.has(`${r.file}#${r.id}`));
    const rows = all.slice(offset, offset + limit);
    return {
      content: [{ type: "text", text: `${all.length} section(s)` }],
      structuredContent: { rows, total: all.length, offset, limit, precedence: {}, indexed_commit: "reference" },
    };
  }
  const since = args["since"] as string | undefined;
  const queue =
    view === "review"
      ? (await loadReviewQueue(base, (since ?? "").slice(0, 10))).items
      : [];
  const asked = args["sections"] as { file: string; section_id: string }[] | undefined;
  const askedKeys = asked ? new Set(asked.map((x) => `${x.file}#${x.section_id}`)) : undefined;
  const all = applyQuery(
    view === "review" ? reviewRows(queue, corpus) : rowsOf(corpus),
    parsed,
    view,
  ).filter((r) => !askedKeys || askedKeys.has(`${r.file}#${r.id}`));
  const rows = all.slice(offset, offset + limit);
  const briefs = precedenceBriefs(corpus);
  const precedence: Record<string, unknown> = {};
  for (const r of rows) {
    const b = briefs.get(r.id);
    if (b) precedence[r.id] = b;
  }
  return {
    content: [{ type: "text", text: `${all.length} section(s)` }],
    structuredContent: {
      rows,
      total: all.length,
      offset,
      limit,
      precedence,
      indexed_commit: "reference",
    },
  };
}

export async function referenceOverview(
  base: Adapter,
  args: Record<string, unknown> = {},
): Promise<ToolResult> {
  const corpus = await loadCorpus(base);
  // The review counts as the editor made them from the whole list
  // (Schritt 10): its items, its held-back imports, its inbox.
  const queue = await loadReviewQueue(base, ((args["since"] as string | undefined) ?? "").slice(0, 10));
  const perFolder = new Map<string, number>();
  for (const n of corpus.notes) perFolder.set(n.folder, (perFolder.get(n.folder) ?? 0) + 1);
  const kinds = new Set<string>();
  for (const n of corpus.notes) for (const x of n.sections) if (x.state.type) kinds.add(x.state.type);
  const recent = rowsOf(corpus)
    .filter((r) => r.derived.last_reviewed)
    .sort((a, b) => (b.derived.last_reviewed ?? "").localeCompare(a.derived.last_reviewed ?? ""))
    .slice(0, 3);
  return {
    content: [{ type: "text", text: `${corpus.notes.length} note(s)` }],
    structuredContent: {
      notes: corpus.notes.length,
      folders: [...perFolder].map(([folder, notes]) => ({ folder, notes })),
      kinds: [...kinds].sort(),
      unaddressed: unaddressedNotes(corpus).map((n) => ({
        file: n.file,
        title: n.title,
        count: n.unaddressed?.length ?? 0,
        ...(n.outsideBundles ? { outside_bundles: true } : {}),
      })),
      recent,
      review: {
        waiting: queue.items.length,
        withheld_imports: queue.withheld_imports,
        inbox: queue.inbox.length,
      },
      indexed_commit: "reference",
    },
  };
}

/**
 * `note_context` the browser's old way (Stufe 4): the note from `read_note`,
 * the edges and mentions over every note (`edgeBriefs`, `incomingMentions`,
 * `contradictedSectionIds`).
 */
export async function referenceNoteContext(
  base: Adapter,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const corpus = await loadCorpus(base);
  const id = args["section_id"] as string | undefined;
  const file =
    (args["file"] as string | undefined) ??
    corpus.notes.find((n) => n.sections.some((x) => x.id === id))?.file;
  const n = corpus.notes.find((x) => x.file === file);
  if (!file || !n) {
    return {
      isError: true,
      content: [{ type: "text", text: "not found" }],
      structuredContent: { error: { reason: "section_not_found" } },
    };
  }
  const read = await base.callTool("read_note", { file, precedence_hidden: true });
  if (read.isError) return read;
  const all = edgeBriefs(corpus);
  const inMentions = incomingMentions(corpus);
  const contra = contradictedSectionIds(corpus);
  const edges: Record<string, unknown> = {};
  const mentions: Record<string, unknown> = {};
  for (const x of n.sections) {
    const e = all.get(x.id);
    if (e) edges[x.id] = e;
    const m = inMentions.get(x.id);
    if (m) mentions[x.id] = m;
  }
  return {
    content: read.content,
    structuredContent: {
      ...read.structuredContent,
      title: n.title,
      ...(n.outsideBundles ? { outside_bundles: true } : {}),
      edges,
      mentions,
      contradicted: n.sections.filter((x) => contra.has(x.id)).map((x) => x.id),
      // This note's entries of the whole list, as the editor took them.
      review: (
        await loadReviewQueue(base, ((args["since"] as string | undefined) ?? "").slice(0, 10))
      ).items.filter((i) => i.file === file),
    },
  };
}
