import { personEntry, readableBundlesFor } from "@taflux/knowledge-store";
import { z } from "zod";
import { loadBundleMap } from "../bundle-registry.js";
import { BROWSE_PAGE_SIZE, browseNotesOp } from "../operations/browse-notes.js";
import { EDGE_PROPOSALS_MAX, listEdgeProposalsOp } from "../operations/edge-proposals.js";
import { FIND_PAGE_SIZE, findSectionsOp, overviewOp } from "../operations/find-sections.js";
import { listInboxOp } from "../operations/review-queue.js";
import { editorSearchRerank, meaningLayout } from "../operations/search-index.js";
import { loadVocabulary } from "../operations/write-path.js";
import { askerOf, type ToolContext } from "./context.js";
import { fail, ok, type RegisterTool, safeIndex } from "./result.js";

const values = z.array(z.string()).optional();

/** The editor's lists from the directory (Schritt 10). */
export function registerListTools(reg: RegisterTool, ctx: ToolContext): void {
  // Read once, at start: an unknown value stops the server, rather than
  // every search by meaning failing later.
  const rerankInEditor = editorSearchRerank();
  // Read at start, like the reranker switch: a bad value stops the server.
  const layout = meaningLayout();
  registerOverviewListTool(reg, ctx);
  registerBrowseTool(reg, ctx);
  registerInboxTool(reg, ctx);
  registerEdgeProposalsTool(reg, ctx);
  reg(
    "find_sections",
    {
      title: "The editor's lists, one page at a time",
      description:
        "For the editor only. The sections of the bundles you may read " +
        "that match the words (each a part of title, text or id, case " +
        "ignored) and every filter, in one of the editor's views, " +
        `${FIND_PAGE_SIZE} rows per page, with the total. Read from the ` +
        "directory, never by reading every file; before the index service " +
        "has read the knowledge base the call is refused " +
        "(directory_unavailable). With `commit` (one of your own writes) it " +
        "waits up to five seconds for the directory to read it; `behind` " +
        "says the list may lack the newest changes. Read-only.",
      inputSchema: {
        words: z.array(z.string()).optional(),
        target_words: z
          .array(z.string())
          .optional()
          .describe(
            "For choosing an edge's target: each word a part of the " +
              "section's title, its note's title, its folder or its id (not " +
              "the text).",
          ),
        except: z
          .object({ file: z.string(), section_id: z.string() })
          .optional()
          .describe("Leave this section out (the edge's own end)."),
        filters: z
          .object({
            kind: values,
            classification: values,
            validity: values,
            bindingness: values,
            maintenance: values,
            reviewed: values,
            folder: values,
            reason: values,
            confirmed: values,
            arrived: values,
          })
          .optional(),
        view: z.enum(["all", "current", "review", "quarantine"]).optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().positive().max(FIND_PAGE_SIZE).optional(),
        since: z.string().optional(),
        commit: z.string().optional(),
        fresh: z
          .boolean()
          .optional()
          .describe(
            "Right after your own write: wait (up to five seconds) for the " + "newest commit, which holds it.",
          ),
        locale: z.string().optional(),
        ranking: z
          .enum(["meaning"])
          .optional()
          .describe(
            "With words, in the views all and current: rank by meaning " +
              "(full text, vectors, the reranker where the space allows it), " +
              "the literal hits after them; one page. Every filter applies " +
              "before ranking. Says ranked_by_meaning, or meaning_unavailable " +
              "when it fell back to the literal list.",
          ),
        thorough: z
          .boolean()
          .optional()
          .describe(
            "With ranking by meaning and filters: compare the request with " +
              "every section the filters let through, however many. Ask for " +
              "it after an answer that said meaning_incomplete (the editor's " +
              "button «Gründlicher suchen»). Changes no permission: the " +
              "bundles you may read stay the limit.",
          ),
        mine: z
          .boolean()
          .optional()
          .describe(
            "In the review view: only the sections you can settle, by " +
              "confirming (not your own text under the four-eyes principle) " +
              "or by answering an agent's proposal where you may change. " +
              "`others` counts the rest you may read. Widens nothing: only " +
              "bundles you may read are looked at.",
          ),
        sections: z
          .array(z.object({ file: z.string(), section_id: z.string() }))
          .max(FIND_PAGE_SIZE)
          .optional()
          .describe(
            "Only these sections, for the review view: which entries of a " +
              "review run still wait, without the whole list.",
          ),
      },
    },
    async (args) => {
      try {
        const vocab = await loadVocabulary(ctx.fs).catch(() => undefined);
        const result = await findSectionsOp(
          {
            fs: ctx.fs,
            ...(ctx.directory ? { directory: ctx.directory } : {}),
            who: askerOf(ctx),
            ...(vocab ? { vocab } : {}),
            // The search by meaning of this endpoint's own space, for the
            // editor's search field (entwurf suche-nach-bedeutung-im-editor).
            // The mixed list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4)
            // when the editor's search runs without reranker, the default
            // (ADR 0045); with TAFLUX_EDITOR_SEARCH_RERANK=on the ranked list
            // with the reranker below, as before.
            ...(rerankInEditor
              ? {}
              : {
                  meaningLayout: layout,
                  meaningArms: async (
                    words: string,
                    o: {
                      anyValidity: boolean;
                      strict: boolean;
                      only?: readonly { file: string; section_id: string }[];
                      thorough?: boolean;
                    },
                  ) => {
                    const index = await ctx.getIndex();
                    if (!index.meaningArms) throw new Error("index without meaningArms");
                    const bundles = readableBundlesFor(await loadBundleMap(ctx.fs), askerOf(ctx));
                    return index.meaningArms(words, {
                      bundles,
                      strict: o.strict,
                      anyValidity: o.anyValidity,
                      ...(o.only ? { only: o.only } : {}),
                      ...(o.thorough ? { thorough: true } : {}),
                    });
                  },
                }),
            meaning: async (words, o) => {
              const index = await ctx.getIndex();
              const bundles = readableBundlesFor(await loadBundleMap(ctx.fs), askerOf(ctx));
              const res = await index.query(words, {
                bundles,
                mode: o.strict ? "strict" : "permissive",
                limit: o.limit,
                anyValidity: o.anyValidity,
                ...(o.only ? { only: o.only } : {}),
                ...(o.thorough ? { thorough: true } : {}),
                // TAFLUX_EDITOR_SEARCH_RERANK=off: the fused order (ADR 0041).
                ...(rerankInEditor ? {} : { rerank: false }),
              });
              if (res.vector_incomplete) o.onIncomplete?.();
              return res.hits.map((h) => ({ file: h.file, section_id: h.section_id }));
            },
          },
          {
            ...(args.words ? { words: args.words } : {}),
            ...(args.target_words ? { targetWords: args.target_words } : {}),
            ...(args.except ? { except: args.except } : {}),
            ...(args.filters ? { filters: await withOwnArea(ctx, stripUndefined(args.filters)) } : {}),
            ...(args.view ? { view: args.view } : {}),
            ...(args.offset !== undefined ? { offset: args.offset } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.since ? { since: args.since } : {}),
            ...(args.commit ? { commit: args.commit } : {}),
            ...(args.fresh ? { fresh: true } : {}),
            ...(args.locale ? { locale: args.locale } : {}),
            ...(args.sections ? { sections: args.sections } : {}),
            ...(args.ranking ? { ranking: args.ranking } : {}),
            ...(args.thorough ? { thorough: true } : {}),
            ...(args.mine ? { mine: true } : {}),
          },
        );
        const text =
          `${result.total} section(s); rows ${result.offset + 1}–` +
          `${result.offset + result.rows.length}` +
          (result.behind ? " (directory not yet up to date)" : "") +
          "\n" +
          result.rows.map((r) => `- ${r.file}#${r.id} — ${r.title}`).join("\n");
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/**
 * The folder value that names the asker's own area (ADR 0078). Its folder
 * carries the identity provider's id, which the editor never shows; the
 * editor writes `@mine` and this resolves it. A real folder name starts
 * with a letter or digit (ADR 0063), so `@mine` never names one. Without
 * an area, or for an agent without a person, it stays `@mine` and finds
 * nothing.
 */
export const MY_AREA = "@mine";

async function withOwnArea<T extends { folder?: string[] }>(ctx: ToolContext, filters: T): Promise<T> {
  if (!filters.folder?.includes(MY_AREA) || !ctx.person) return filters;
  const entry = personEntry(ctx.person);
  const area = (await loadBundleMap(ctx.fs)).all().find((b) => b.readers.length === 1 && b.readers[0] === entry);
  if (!area) return filters;
  return {
    ...filters,
    folder: filters.folder.map((f) => (f === MY_AREA ? area.path : f)),
  };
}

/** The explorer's notes: directly in a folder, or by name. */
export function registerBrowseTool(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "browse_notes",
    {
      title: "Notes in a folder, or by name",
      description:
        "For the editor only. The notes of the bundles you may read, one " +
        `page of ${BROWSE_PAGE_SIZE} at most: either those directly in \`folder\`, with how ` +
        "many notes and sections lie in it and below, or those whose path " +
        "or title holds every one of `words` (umlauts and accents aside). " +
        "Give exactly one of the two. Notes, not sections, and no text. " +
        "Read from the directory; refused (directory_unavailable) before the " +
        "index service has read the knowledge base. Read-only.",
      inputSchema: {
        folder: z.string().optional().describe("A folder as directory_overview names it; `@mine` for your own area."),
        words: z.array(z.string()).max(20).optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().positive().max(BROWSE_PAGE_SIZE).optional(),
        fresh: z
          .boolean()
          .optional()
          .describe("Right after your own write: wait (up to five seconds) for the newest commit, which holds it."),
      },
    },
    async (args) => {
      try {
        const folder =
          args.folder === undefined ? undefined : (await withOwnArea(ctx, { folder: [args.folder] })).folder[0];
        const result = await browseNotesOp(
          { fs: ctx.fs, ...(ctx.directory ? { directory: ctx.directory } : {}), who: askerOf(ctx) },
          {
            ...(folder !== undefined ? { folder } : {}),
            ...(args.words ? { words: args.words } : {}),
            ...(args.offset !== undefined ? { offset: args.offset } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.fresh ? { fresh: true } : {}),
          },
        );
        return ok(
          `${result.total} note(s)${result.behind ? " (directory not yet up to date)" : ""}\n` +
            result.notes.map((n) => `- ${n.file} — ${n.title}`).join("\n"),
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/** The counts and short lists of the start page and the search field. */
export function registerOverviewListTool(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "directory_overview",
    {
      title: "Counts for the editor's start page",
      description:
        "For the editor only. Over the bundles you may read: the number of " +
        "notes, notes per folder, the sections' own types, the notes with " +
        "text written outside taflux, the three sections confirmed last, and " +
        "how many sections wait for review by you (`waiting`) and by others " +
        "(`others`), how many imports are held back and how many " +
        "notes lie in an inbox. " +
        "Read from the directory; refused (directory_unavailable) before the " +
        "index service has read the knowledge base. Read-only.",
      inputSchema: {
        fresh: z
          .boolean()
          .optional()
          .describe(
            "Right after your own write: wait (up to five seconds) for the " + "newest commit, which holds it.",
          ),
        since: z.string().optional().describe("ISO date: the review counts as list_review_queue with this since."),
      },
    },
    async (args) => {
      try {
        const vocab = await loadVocabulary(ctx.fs).catch(() => undefined);
        const result = await overviewOp(
          {
            fs: ctx.fs,
            ...(ctx.directory ? { directory: ctx.directory } : {}),
            who: askerOf(ctx),
            ...(vocab ? { vocab } : {}),
          },
          {
            ...(args.fresh ? { fresh: true } : {}),
            ...(args.since ? { since: args.since } : {}),
          },
        );
        return ok(
          `${result.notes} note(s) in ${result.folders.length} folder(s)` +
            `; ${result.review.waiting} section(s) waiting for review` +
            (result.behind ? " (directory not yet up to date)" : ""),
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/**
 * The notes in an inbox: for the editor's bundle tree and the window
 * «Einordnen». People only, like the
 * other lists of the editor: agents keep learning of the inbox through
 * `list_review_queue`, unchanged.
 */
export function registerInboxTool(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "list_inbox",
    {
      title: "The notes waiting in an inbox",
      description:
        "For the editor only. The notes in the general inbox and in each " +
        "bundle's own, in the bundles you may read: file, title and the " +
        "place the writer proposed. The same entries as `inbox` of " +
        "list_review_queue, without working out the review list. Read-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const map = await loadBundleMap(ctx.fs);
        const readable = [...readableBundlesFor(map, askerOf(ctx)).ids, ""];
        const inbox = await listInboxOp(ctx.fs, readable, ctx.directory);
        return ok(`${inbox.length} note(s) in the inbox.`, { inbox });
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/**
 * The open edges the asker may decide (C5,
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0): for the
 * editor's line «Kanten zu bestätigen» and its window. People only,
 * like the editor's other lists: an agent cannot decide an edge.
 */
export function registerEdgeProposalsTool(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "list_edge_proposals",
    {
      title: "The proposed edges you may decide",
      description:
        "For the editor only. The open edges (proposals of a relation with a " +
        "role, wishes to remove a confirmed edge, and confirmations that " +
        "lapsed because a text changed: state lapsed) stored in files where you hold the role " +
        "confirmer, whose far end you may read: both sections with title, " +
        "the relation and the note. `total` counts all of them; `limit` " +
        `(at most ${EDGE_PROPOSALS_MAX}) and \`offset\` give one page. ` +
        "Decide one with settle_relation. Read-only.",
      inputSchema: {
        limit: z.number().int().min(1).max(EDGE_PROPOSALS_MAX).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async (args) => {
      try {
        const map = await loadBundleMap(ctx.fs);
        const readable = [...readableBundlesFor(map, askerOf(ctx)).ids, ""];
        const result = await listEdgeProposalsOp(
          ctx.fs,
          ctx.actor,
          {
            readable,
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.offset !== undefined ? { offset: args.offset } : {}),
          },
          { index: await safeIndex(ctx), directory: ctx.directory },
        );
        return ok(`${result.total} edge(s) wait for your decision.`, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}

function stripUndefined<T extends Record<string, unknown>>(
  o: T,
): {
  [K in keyof T]: Exclude<T[K], undefined>;
} {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}
