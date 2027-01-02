import {
  isPersonEntry,
  type PrecedenceNotHere,
  parseRepoConfig,
  REPO_CONFIG_PATH,
  readableBundlesFor,
  sectionChecksum,
  TafluxError,
  termForRole,
  type Validity,
} from "@taflux/knowledge-store";
import { z } from "zod";
import { agentLimits, SEARCH_HITS_MAX, SEARCH_STARTS, type SearchDetail } from "../agent-limits.js";
import { loadBundleMap } from "../bundle-registry.js";
import { agentNotesOp, noteOutlineOp, renderOutline } from "../operations/agent-notes.js";
import { contradictionKindReader, sectionsBlockedByHidden } from "../operations/contradictions.js";
import { committedPerDirectory, fileOfSection, noteContextOp } from "../operations/note-context.js";
import { hiddenFromDirectory, type PrecedenceHidden, precedenceFor } from "../operations/precedence.js";
import { type ReviewItem, reviewFactsOfFile, reviewItemOf } from "../operations/review-queue.js";
import { searchTextsOp } from "../operations/search-texts.js";
import { urlOf } from "../operations/section-link.js";
import { loadVocabulary } from "../operations/write-path.js";
import { listNotes, readNote, searchKnowledgeOp, withPreviousBodies, writeSection } from "../operations.js";
import { notReadableError, readerView } from "../reader-groups.js";
import { baseBodyInput, checksumInput } from "./as-read-input.js";
import { askerOf, type ToolContext } from "./context.js";
import { deliveryFinding, notHereAt } from "./delivery-finding.js";
import { registerReadSections } from "./read-sections.js";
import {
  checksumLine,
  fail,
  footnotesLine,
  ok,
  type RegisterTool,
  renderNote,
  renderSearch,
  rewrittenLinksLine,
  SOURCES_INPUT,
  safeIndex,
  WRITE_RULES_NOTE,
} from "./result.js";

/** `list_notes` and `read_note` for an agent: from the directory, never from a file. */
function registerNotesForAgents(reg: RegisterTool, ctx: ToolContext): void {
  const readable = async () => readableBundlesFor(await loadBundleMap(ctx.fs), askerOf(ctx));
  reg(
    "list_notes",
    {
      title: "List knowledge notes",
      description:
        "List the notes you may read, each with its path and title. Give a " +
        "folder as `prefix` to narrow the list. To find something, use " +
        "search_knowledge instead. Read-only.",
      inputSchema: { prefix: z.string().optional() },
    },
    async (args) => {
      try {
        const notes = await agentNotesOp(ctx.directory, await readable(), args.prefix);
        const text = notes.length
          ? notes.map((n) => `- ${n.file} — ${n.title}`).join("\n")
          : "(no knowledge notes found)";
        return ok(text, { notes });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "read_note",
    {
      title: "See how a note is built",
      description:
        "How one note is built: its sections in order with address, title, " +
        "level, state and length, its sources, and its fingerprint for " +
        "set_source. No texts: read those you need with one call of " +
        "read_sections. Read-only.",
      inputSchema: { file: z.string() },
    },
    async (args) => {
      try {
        const note = await noteOutlineOp(ctx.directory, await readable(), args.file);
        if (!note) return fail(new TafluxError("not_found", `note not found: ${args.file}`));
        return ok(renderOutline(note), { ...note });
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/** The same two for a person's editor: the whole note, as the file has it. */
function registerNotesForPeople(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "list_notes",
    {
      title: "List knowledge notes",
      description:
        "List knowledge files (Markdown notes) in the bundle, excluding reserved " +
        "paths (index.md, schema/**, _views/**). Optionally scope by directory " +
        "prefix. Returns { file, title } for each note. Read-only.",
      inputSchema: { prefix: z.string().optional() },
    },
    async (args) => {
      try {
        // A human gets every file, with what makes it unusable named;
        // an agent only what it may read (reading rule, listNotes).
        const listed = await listNotes(ctx.fs, args.prefix, {
          human: ctx.actor === "human",
        });
        // And only from bundles the asker may read (reader groups): the list
        // carries titles.
        const reader = await readerView(ctx.fs, askerOf(ctx));
        const notes = listed.filter((n) => reader.mayReadFile(n.file));
        const text = notes.length
          ? notes.map((n) => `- ${n.file} — ${n.title}`).join("\n")
          : "(no knowledge notes found)";
        return ok(text, { notes });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "read_note",
    {
      title: "Read a knowledge note",
      description:
        "Read a full knowledge note by bundle-relative path. Returns the echoed " +
        "frontmatter and an ordered list of sections, each with its stable id, " +
        "title, depth, body, its stored governance state and the derived values " +
        "(trust, OKF tier, last_reviewed, stale_after). Read-only, and it " +
        "never invents an id: a section without a stored id (text written outside " +
        "taflux) is not returned. With last_change: true also who last changed " +
        "the file and when, as git recorded it. With precedence_hidden: true " +
        "also, per section, the count of precedence edges whose other side " +
        "lies in a bundle you may not read (kind and count only).",
      inputSchema: {
        file: z.string(),
        precedence_hidden: z
          .boolean()
          .optional()
          .describe(
            "Also return precedence_hidden {section_id: [{kind, count}]}: per " +
              "current section, how many exceptions, contradictions and " +
              "refinements it has with a section in a bundle you may not " +
              "read. Kind and count only, never title or address. Costs two " +
              "index lookups per section; default false.",
          ),
        last_change: z
          .boolean()
          .optional()
          .describe(
            "Also return last_change {by, at, actor}: the last commit's author " +
              "(a name, pseudonym or role, as the setting git_author was then). " +
              "Costs one git call; default false.",
          ),
      },
    },
    async (args) => {
      try {
        const read = await readNote(ctx.fs, args.file, {
          human: ctx.actor === "human",
        });
        if (!read) {
          return fail(new TafluxError("not_found", `note not found: ${args.file}`));
        }
        // The replaced text comes out of git's history, so only a person gets
        // it (ADR 0110): an agent could otherwise read what was taken out of
        // the section. Fail closed: any other actor gets the current text.
        const note = ctx.actor === "human" ? await withPreviousBodies(read, ctx.git) : read;
        // «Zuletzt geändert von» from git, instead of a list of changes in
        // the file. Only on request: the editor reads
        // every note at start and asks for this only for the open one.
        const last = args.last_change ? await ctx.git.lastChange?.(note.file) : undefined;
        // The editor's result list says «… more in a bundle you may not
        // read» under a hit. The
        // editor knows the edges between notes it may read, not those that
        // come FROM a note it may not read; those only the index knows.
        // Same count as `precedence_hidden` in search_knowledge.
        const hidden = args.precedence_hidden ? await hiddenPrecedenceOf(ctx, note.file, note.sections) : undefined;
        return ok(renderNote(note.file, note.sections), {
          ...(last ? { last_change: last } : {}),
          ...(hidden === null ? { precedence_hidden_unchecked: true } : {}),
          ...(hidden ? { precedence_hidden: hidden } : {}),
          file: note.file,
          frontmatter: note.frontmatter,
          sections: note.sections,
          fingerprint: note.fingerprint,
          ...(note.defaults ? { defaults: note.defaults } : {}),
          ...(note.unaddressed ? { unaddressed: note.unaddressed } : {}),
        });
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/** Reading and writing notes and sections, and searching knowledge. */
/** What `search_knowledge` says of its texts (ADR 0131, ADR 0134). */
const SEARCH_BRINGS: Record<SearchDetail, string> = {
  excerpt:
    "Then read what fits with ONE call of read_sections; a hit shows only an excerpt, the first one sometimes " +
    "its whole text.",
  text:
    "The sections found first come with their whole text, the others with an excerpt: read more with ONE call of " +
    "read_sections only if something is missing.",
  edges:
    "The sections found first come with their whole text, and so does what is connected to them (exceptions, the " +
    "other sections of the note): usually you can answer at once. Read more with ONE call of read_sections only " +
    "if something is missing.",
};

export function registerNoteTools(reg: RegisterTool, ctx: ToolContext): void {
  // Two answers under one name: an agent gets an overview from the database
  // (ADR 0133), a person's editor the notes themselves, from the files.
  if (ctx.actor === "human") registerNotesForPeople(reg, ctx);
  else registerNotesForAgents(reg, ctx);

  reg(
    "note_context",
    {
      title: "Open a note in the editor",
      description:
        "For the editor only. A note as read_note gives it (with " +
        "precedence_hidden), named by its file or by one of its section " +
        "ids, together with what other notes store about it: the edges in " +
        "both directions, the sections whose text links here, and which " +
        "sections a live contradiction touches. Only from bundles you may " +
        "read. Read-only.",
      inputSchema: {
        file: z.string().optional(),
        section_id: z
          .string()
          .optional()
          .describe(
            "Instead of file: an id of one of the note's sections, for an " + "address or a link that carries no file.",
          ),
        since: z
          .string()
          .optional()
          .describe(
            "ISO date: `review` lists this note's sections waiting for " +
              "review as list_review_queue with this since lists them.",
          ),
      },
    },
    async (args) => {
      try {
        const vocab = await loadVocabulary(ctx.fs).catch(() => undefined);
        const deps = {
          fs: ctx.fs,
          ...(ctx.directory ? { directory: ctx.directory } : {}),
          who: askerOf(ctx),
          ...(vocab ? { vocab } : {}),
        };
        const file = args.file ?? (args.section_id ? await fileOfSection(deps, args.section_id) : undefined);
        if (!file) {
          return fail(
            new TafluxError("not_found", `no readable note holds ${args.section_id ?? "(nothing given)"}`, {
              reason: "section_not_found",
              params: { section: args.section_id ?? "", file: "" },
            }),
          );
        }
        // A file named by an id is not checked at the boundary (the table
        // checks the `file` input only): checked here, before anything is
        // read. Fail closed.
        const reader = await readerView(ctx.fs, askerOf(ctx));
        if (!reader.mayReadFile(file)) return fail(notReadableError(file));
        // Read once: the note and its review items come from the same text.
        const md = await ctx.fs.readFile(file);
        const read =
          md === null
            ? null
            : await readNote(
                {
                  readFile: async (p) => (p === file ? md : ctx.fs.readFile(p)),
                  writeFile: (p, c) => ctx.fs.writeFile(p, c),
                  listFiles: (g) => ctx.fs.listFiles(g),
                },
                file,
                { human: true },
              );
        if (!read || md === null) {
          return fail(new TafluxError("not_found", `note not found: ${file}`));
        }
        const note = await withPreviousBodies(read, ctx.git);
        const hidden = await hiddenPrecedenceOf(ctx, note.file, note.sections);
        const context = await noteContextOp(deps, note);
        // Sections a contradiction with an unreadable section keeps from
        // being confirmed (ADR 0037): the editor says so before «Confirm».
        // Only those the hidden counts name (all current ones when the
        // counts could not be had).
        const candidates = note.sections
          .filter((s) => s.state.validity === "current")
          .map((s) => s.id)
          .filter((id) => hidden === null || (hidden?.[id] ?? []).some((h) => h.kind === "contradicts"));
        const blockedHidden = await sectionsBlockedByHidden(
          ctx.fs,
          candidates.length ? await safeIndex(ctx) : undefined,
          note.file,
          candidates,
          (f) => reader.mayReadFile(f),
        );
        // Changed outside taflux and not committed: the
        // editor says so; every write to the file is refused until then
        // (fs-adapter.ts, `withWriteScope`). Unknown without the git check.
        // The directory first (no git process when it can
        // prove the file is the committed one), git otherwise.
        const uncommitted =
          (await committedPerDirectory(deps, file, md)) === true
            ? false
            : ctx.git.isCommitted
              ? !(await ctx.git.isCommitted(file))
              : false;
        // This note's entries of the review list (Schritt 10: the editor no
        // longer loads the whole list at start and after every save).
        const map = await loadBundleMap(ctx.fs);
        const ns = map.bundlePathOf(file);
        // Nothing in an area is put before anyone (ADR 0078, point 11).
        const holder = map.bundleOf(file);
        const inArea =
          holder !== undefined &&
          holder.readers.length === 1 &&
          // biome-ignore lint/style/noNonNullAssertion: the length is checked to be 1 just before.
          isPersonEntry(holder.readers[0]!);
        const review: ReviewItem[] = [];
        for (const [id, f] of inArea ? [] : reviewFactsOfFile(md)) {
          const item = reviewItemOf(file, id, f, ns, args.since, new Set());
          if (item && item !== "withheld") review.push(item);
        }
        return ok(renderNote(note.file, note.sections), {
          ...(hidden === null ? { precedence_hidden_unchecked: true } : {}),
          ...(hidden ? { precedence_hidden: hidden } : {}),
          file: note.file,
          frontmatter: note.frontmatter,
          sections: note.sections,
          fingerprint: note.fingerprint,
          ...(note.defaults ? { defaults: note.defaults } : {}),
          ...(note.unaddressed ? { unaddressed: note.unaddressed } : {}),
          ...context,
          ...(blockedHidden.length
            ? {
                contradicted_hidden: blockedHidden,
                // Whom to ask (ADR 0037): the admin groups. Not who may read
                // the other end: that would tell which groups hold the
                // bundle the asker may not read.
                admin_groups: await adminGroups(ctx),
              }
            : {}),
          review,
          ...(uncommitted ? { uncommitted: true } : {}),
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "write_section",
    {
      title: "Write a section body",
      description:
        "Replace the body of one section, addressed by (file, section_id), and " +
        "commit the change to Git as a single atomic commit. Body-only: this tool " +
        "never changes any governance axis (classification, validity, retention, " +
        "tier, curation). Read the section first: the call needs its checksum. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        body: z.string(),
        checksum: checksumInput(ctx),
        ...baseBodyInput(ctx),
        confirm: z
          .boolean()
          .optional()
          .describe(
            "Human path only: save and confirm in one act (the editor's " +
              '"Save + Mark reviewed"). An agent cannot confirm anything.',
          ),
        sources: SOURCES_INPUT,
      },
    },
    async (args) => {
      try {
        const result = await writeSection(
          ctx.fs,
          ctx.git,
          ctx.author,
          args.file,
          args.section_id,
          args.body,
          ctx.actor,
          args.confirm === true,
          { base_body: args.base_body, checksum: args.checksum },
          await safeIndex(ctx),
          args.sources,
        );
        const text =
          `Wrote ${result.file}#${result.section_id} in commit ${result.commit}.` +
          (result.assigned_ids.length ? ` Assigned ids: ${result.assigned_ids.join(", ")}.` : "") +
          rewrittenLinksLine(result.rewritten_links) +
          footnotesLine(result.footnotes, result.added_sources) +
          (ctx.actor !== "human"
            ? ` This is a PROPOSAL: no human has confirmed this text, so it ` +
              `counts as unconfirmed; the commit holding the replaced text is ` +
              `kept for the reviewer.`
            : "") +
          checksumLine(result.checksum) +
          `\n\nNew body:\n${result.body}`;
        return ok(text, {
          file: result.file,
          section_id: result.section_id,
          commit: result.commit,
          body: result.body,
          checksum: result.checksum,
          assigned_ids: result.assigned_ids,
          rewritten_links: result.rewritten_links,
          ...(result.footnotes ? { footnotes: result.footnotes } : {}),
          ...(result.added_sources ? { added_sources: result.added_sources } : {}),
          // Report the side effects: an agent's write records the commit of
          // the replaced text (`previous`); trust follows from the hash.
          ...(result.state ? { state: result.state } : {}),
          ...(result.derived ? { derived: result.derived } : {}),
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  const limits = agentLimits();
  reg(
    "search_knowledge",
    {
      title: "Search knowledge",
      description:
        "Search the knowledge base by words and by meaning. Usually ONE " +
        "search is enough: it covers both, so similar words find the same " +
        `sections again. ${SEARCH_BRINGS[limits.searchDetail]} If ` +
        "the answer says that words stand nowhere, or `weak_match`, and no " +
        "hit fits, say that there is nothing about it here. An exception applies " +
        "instead of the rule where it is meant to; of an open contradiction " +
        "name both sides and do not pick one. Name the sections you used as " +
        "your sources, with their link if they have one. " +
        "`folders` narrows the search to folders the person names. " +
        "mode 'strict' returns only sections a person confirmed in their " +
        "current text. Superseded and retired sections are never returned.",
      inputSchema: {
        query: z.string(),
        mode: z.enum(["permissive", "strict"]).optional(),
        limit: z
          .number()
          .int()
          .positive()
          .max(SEARCH_HITS_MAX)
          .optional()
          .describe(`How many hits; ${limits.searchHits} if not given.`),
        folders: z
          .array(z.string().trim().min(1))
          .min(1)
          .max(5)
          .optional()
          .describe(
            "Only sections in these folders (path from the repository root, " +
              "e.g. `brandschutz` or `projekte/alpha/statik`; list_bundles " +
              "gives them). Narrows the " +
              "bundles you may read; never widens them. A folder you may not " +
              "read finds nothing, like one that does not exist.",
          ),
        thorough: z
          .boolean()
          .optional()
          .describe(
            "With `folders`: compare the request with every section in them, " +
              "however many. Slower; for a second try when the answer says " +
              "that not every section was compared (`vector_incomplete`).",
          ),
      },
    },
    async (args) => {
      try {
        const index = await ctx.getIndex();
        // Resolved from the manifests on every call, never cached: changed
        // reader groups apply to the next search. The principal is the
        // server-set actor until people sign in (Meilenstein 5, Schritt 3);
        // it never comes from the tool arguments.
        const bundleMap = await loadBundleMap(ctx.fs);
        const readable = readableBundlesFor(bundleMap, askerOf(ctx));
        const readableIds = new Set(readable.ids);
        const mayRead = (file: string): boolean => readableIds.has(bundleMap.bundleOf(file)?.bundle_id ?? "");
        // The search reaches every readable bundle and nothing else
        // (ADR 0017), so there is no gap of that kind to name. Edges into
        // unreadable bundles are counted per hit instead
        // (`precedence_hidden`).
        const limit = args.limit ?? limits.searchHits;
        const strict = args.mode === "strict";
        const searched = await searchKnowledgeOp(
          index,
          args.query,
          args.mode ?? "permissive",
          limit,
          readable,
          {
            ...(args.folders ? { folders: args.folders } : {}),
            ...(args.thorough ? { thorough: true } : {}),
          },
          { excerpt: limits.searchExcerpt, whole: limits.searchWhole },
          limits.searchDetail === "excerpt" ? 0 : SEARCH_STARTS,
        );
        const vocab = await loadVocabulary(ctx.fs);
        const texts = await searchTextsOp(index, searched, {
          edges: limits.searchDetail === "edges",
          chars: limits.searchChars,
          strict,
          readable,
          vocab,
        });
        const found = { ...searched, hits: texts.hits };
        // What came along may have an exception of its own: treated like a hit.
        const all = [...texts.hits, ...texts.neighbours];
        // Precedence from the own index only: it names nothing this space
        // does not admit (docs/entwurf/vorrang.md#tfx-b0d34e4).
        const terms = {
          contradiction: termForRole(vocab, "contradiction"),
          exception: termForRole(vocab, "exception"),
          refinement: termForRole(vocab, "refinement"),
          parallel: termForRole(vocab, "parallel"),
        };
        const hiddenEdges = new Map<string, PrecedenceHidden[]>();
        const precedence = await precedenceFor(
          index,
          all,
          terms,
          mayRead,
          hiddenEdges,
          contradictionKindReader(bundleMap),
        );
        const notHere = await notHereAt(ctx, index, all);
        const decided = <T extends { file: string; section_id: string; title: string; body?: string }>(h: T) => {
          const key = `${h.file}#${h.section_id}`;
          const p = precedence.get(key);
          const hidden = hiddenEdges.get(key);
          return {
            ...h,
            ...urlOf(ctx.editorBaseUrl, h.section_id),
            // Only with the whole text, as in read_sections (ADR 0130).
            ...(h.body !== undefined ? { checksum: sectionChecksum(h.title, h.body) } : {}),
            ...(p ? { precedence: p } : {}),
            ...(hidden ? { precedence_hidden: hidden } : {}),
            ...(notHere.has(key) ? { precedence_not_here: notHere.get(key) as PrecedenceNotHere } : {}),
          };
        };
        const result = {
          ...found,
          // `summary` is the beginning again, which the excerpt already shows.
          hits: found.hits.map(({ summary: _summary, start: _start, ...h }) => decided(h)),
          neighbours: texts.neighbours.map(decided),
          left_out: texts.left_out,
        };
        // Counted for every search, not only when it would be shown, so
        // timing reveals nothing.
        const finding = await deliveryFinding(ctx, args.query, limit, args.mode ?? "permissive", readable);
        return ok(`${renderSearch(result, limits.searchDetail)}\n\n${finding.text}`, {
          hits: result.hits,
          ...(result.neighbours.length ? { neighbours: result.neighbours } : {}),
          ...(result.left_out.length ? { left_out: result.left_out } : {}),
          ...(result.words_nowhere ? { words_nowhere: result.words_nowhere } : {}),
          ...(result.trust_signal ? { trust_signal: result.trust_signal } : {}),
          ...(result.vector_incomplete ? { vector_incomplete: true } : {}),
          ...finding.structured,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  registerReadSections(reg, ctx);
  registerSimilarSections(reg, ctx);
}

/**
 * `similar_sections` (ADR 0075): what the editor's panel «Zusammenhang»
 * lists under «Ähnlich». The hybrid search over the readable bundles,
 * without reranker, the section itself left out. No finding about left-out
 * sections and no precedence: a person reads the hits, and opens them to see more.
 */
function registerSimilarSections(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "similar_sections",
    {
      title: "Sections similar to a text",
      description:
        "For people in the editor: the sections most similar to `query` " +
        "(usually the title and text of the section being read), from the " +
        "bundles the person may read, best first. `except` leaves that " +
        "section itself out. Without reranker: nothing goes to a model.",
      inputSchema: {
        query: z.string().trim().min(1).max(2000),
        except: z.object({ file: z.string(), section_id: z.string() }).optional(),
        limit: z.number().int().positive().max(10).optional(),
      },
    },
    async (args) => {
      try {
        const index = await ctx.getIndex();
        // Resolved from the manifests on every call, as in search_knowledge.
        const readable = readableBundlesFor(await loadBundleMap(ctx.fs), askerOf(ctx));
        const limit = args.limit ?? 6;
        // One more, so leaving the section itself out still gives `limit`.
        const found = await index.query(args.query, {
          bundles: readable,
          mode: "permissive",
          limit: limit + 1,
          rerank: false,
        });
        const hits = found.hits
          .filter((h) => !args.except || h.file !== args.except.file || h.section_id !== args.except.section_id)
          .slice(0, limit);
        const text = hits.length
          ? hits.map((h) => `- ${h.file}#${h.section_id} — ${h.title}`).join("\n")
          : "No similar section.";
        return ok(text, { hits });
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/**
 * Per section of one note: the precedence edges whose other side lies in a
 * bundle the asker may not read, as kind and count (ADR 0017). `null` when
 * the index cannot be reached: the caller then says it could not check,
 * rather than nothing — "none" and "not looked" must not read alike.
 */
async function hiddenPrecedenceOf(
  ctx: ToolContext,
  file: string,
  sections: readonly { id: string; state: { validity: Validity } }[],
): Promise<Record<string, PrecedenceHidden[]> | null> {
  // Resolved on every call, never cached, as in search_knowledge.
  const bundleMap = await loadBundleMap(ctx.fs);
  const readableIds = readableBundlesFor(bundleMap, askerOf(ctx)).ids;
  const vocab = await loadVocabulary(ctx.fs);
  const terms = {
    contradiction: termForRole(vocab, "contradiction"),
    exception: termForRole(vocab, "exception"),
    refinement: termForRole(vocab, "refinement"),
    parallel: termForRole(vocab, "parallel"),
  };
  const subjects = sections.map((s) => ({
    file,
    section_id: s.id,
    state: { validity: s.state.validity },
  }));
  const toRecord = (hidden: Map<string, PrecedenceHidden[]>) => {
    const out: Record<string, PrecedenceHidden[]> = {};
    for (const [key, list] of hidden) out[key.slice(key.lastIndexOf("#") + 1)] = list;
    return out;
  };
  // From the directory when it is usable (Schritt 10): one
  // query for the note. Otherwise from the search index as before.
  const lists = await ctx.directory?.lists?.();
  if (lists) {
    try {
      return toRecord(await hiddenFromDirectory(lists.store, subjects, terms, readableIds));
    } catch {
      // Falls through to the index.
    }
  }
  let index: Awaited<ReturnType<typeof ctx.getIndex>>;
  try {
    index = await ctx.getIndex();
  } catch {
    return null;
  }
  const readable = new Set(readableIds);
  const mayRead = (f: string): boolean => readable.has(bundleMap.bundleOf(f)?.bundle_id ?? "");
  const hidden = new Map<string, PrecedenceHidden[]>();
  await precedenceFor(
    index,
    sections.map((s) => ({
      file,
      section_id: s.id,
      state: { validity: s.state.validity },
    })),
    {
      contradiction: termForRole(vocab, "contradiction"),
      exception: termForRole(vocab, "exception"),
      refinement: termForRole(vocab, "refinement"),
      parallel: termForRole(vocab, "parallel"),
    },
    mayRead,
    hidden,
    contradictionKindReader(bundleMap),
  );
  const out: Record<string, PrecedenceHidden[]> = {};
  for (const [key, list] of hidden) {
    out[key.slice(key.lastIndexOf("#") + 1)] = list;
  }
  return out;
}

/** The admin groups of the repository (`admins` in schema/repo.md). */
async function adminGroups(ctx: ToolContext): Promise<string[]> {
  try {
    return [...(parseRepoConfig(await ctx.fs.readFile(REPO_CONFIG_PATH)).admins ?? [])];
  } catch {
    return [];
  }
}
