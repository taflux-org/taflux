import { z } from "zod";
import {
  RESET_CONFIRMATION,
  WriteRuleError,
  isFilteringSpace,
  normalizeBundlePath,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import {
  importNoteOp,
  createBundleOp,
  createMyAreaOp,
  listUnusedAreasOp,
  rebuildDerivedOp,
  fileNoteOp,
  supersedeNoteOp,
  setBundleRolesOp,
  getAccountabilityOp,
  setAccountabilityOp,
  resolveReferrersOp,
  resetKnowledgeOp,
} from "../operations.js";
import { askerOf, type ToolContext } from "./context.js";
import { listOpenContradictionsOp } from "../operations/open-contradictions.js";
import { ok, fail, safeIndex, type RegisterTool } from "./result.js";
import { NullAuditLog } from "../audit.js";
import { auditPolicyLists } from "./edge-suggestions.js";
import { reviewCycleSettings, runReviewCycle } from "../review-cycle.js";
import { setReviewIntervalsOp } from "../operations/review-intervals.js";

/**
 * Human-only administration: import, index rebuilds, reset, operator, bundles,
 * filing and referrers. The registry hides these from agents entirely, so an
 * agent does not waste attempts on tools it would be refused anyway.
 */
export function registerAdministrationTools(
  reg: RegisterTool,
  ctx: ToolContext,
): void {
  /** A bundle by its path at the working tree, or refused (ADR 0064). */
  const bundleAt = async (path: string): Promise<{ bundle_id: string; path: string }> => {
    const ns = normalizeBundlePath(path);
    const found = (await loadBundleMap(ctx.fs)).byPath(ns);
    if (!found) {
      throw new WriteRuleError(`"${ns}" is not a bundle; list_bundles names them`, {
        reason: "bundle_unknown",
        params: { path: ns },
      });
    }
    return { bundle_id: found.bundle_id, path: found.path };
  };

  reg(
    "import_note",
    {
      title: "Import a markdown file as taflux notes",
      description:
        "Split an incoming markdown file along its headings into notes, mint an " +
        "id for each, mirror the heading levels and derive the structural edges. " +
        "Every note is seeded unconfirmed and curation: human_only — an " +
        "import is text arriving, not text anyone here has read. An uncurated " +
        "type falls back to the placeholder at the lowest tier, and uncurated " +
        "tags are dropped and reported rather than smuggled past the commit " +
        "gate. Refuses to overwrite an existing note. Human-only.",
      inputSchema: {
        file: z
          .string()
          .describe(
            "Destination path inside the bundle, ending in .md. Its name " +
              "uses only a-z, 0-9, - and _, starts and ends with a letter " +
              "or digit, at most 60 characters (ADR 0063).",
          ),
        markdown: z.string().describe("The full text of the incoming file"),
        classification: z.enum([
          "public",
          "internal",
          "confidential",
          "secret",
        ]),
        type: z
          .string()
          .optional()
          .describe("Overrides the source's frontmatter type"),
        title: z
          .string()
          .optional()
          .describe("Used only when the source has no title and no heading"),
        document_id: z
          .string()
          .optional()
          .describe(
            "A stable id for the SOURCE DOCUMENT — a DMS id, a ticket " +
              "number, an export batch id. NEVER a file path: path names in " +
              "project archives routinely carry personal names, and an import " +
              "writes into a history that is never rewritten. Derived from the " +
              "content hash when omitted.",
          ),
        revision: z
          .string()
          .optional()
          .describe("The source's own version or revision label."),
        target_bundle: z
          .string()
          .optional()
          .describe(
            "The bundle this note is meant for: the import waits in that " +
              "bundle's inbox (<bundle>/inbox/) carrying it as " +
              "proposed_location; a human files it. Without it, the import " +
              "waits in the general inbox, which has a narrow reader circle.",
          ),
      },
    },
    async (args) => {
      try {
        const result = await importNoteOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          {
            file: args.file,
            markdown: args.markdown,
            classification: args.classification,
            ...(args.type ? { type: args.type } : {}),
            ...(args.title ? { title: args.title } : {}),
            ...(args.document_id ? { document_id: args.document_id } : {}),
            ...(args.revision ? { revision: args.revision } : {}),
            ...(args.target_bundle
              ? { target_bundle: args.target_bundle }
              : {}),
          },
        );
        const text =
          `Imported ${result.sections.length} note(s) into ${result.file} ` +
          `as type "${result.type}" in commit ${result.commit}.` +
          (result.dropped_tags
            ? ` Uncurated tags were not written: ${result.dropped_tags.join(", ")}.`
            : "") +
          (result.renamed_from
            ? ` ("${result.renamed_from}" was taken.)`
            : "") +
          (result.review_flag ? ` ${result.review_flag.action}` : "");
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "check_consistency",
    {
      title: "Check every bundle against git, starting now",
      description:
        "Starts a round of the rolling check over every bundle now and " +
        "answers at once (ADR 0064): each bundle's search index rows, its " +
        "edges and its directory entries are compared with what the " +
        "committed notes give, one bundle after another. Results appear per " +
        "bundle in list_bundles (`check`, admins only). The directory's " +
        "differing notes are read again; the search index is not repaired " +
        "(rebuild_index with `bundle`). The notes concerned are named in " +
        "the index service's log. Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        if (!ctx.indexer) {
          throw new Error("no index service configured for this endpoint");
        }
        const r = (await ctx.indexer.check()) as { started: boolean; bundles: number };
        return ok(
          r.started
            ? `Started the check of every bundle (${r.bundles}, one after another). ` +
                "list_bundles shows each bundle's result once it is checked."
            : "The rolling check is switched off in the index service; nothing started.",
          { ...r },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "check_bundle",
    {
      title: "Check one bundle against git",
      description:
        "The check of one bundle now (ADR 0064): its rows in every trust " +
        "space's search index, the edges that start in it and its directory " +
        "entries, compared with what the committed notes give; section ids " +
        "that appear twice in a note are counted. Numbers only. Differing " +
        "directory entries are read again; the search index is not " +
        "repaired (rebuild_index with `bundle`). Human-only.",
      inputSchema: {
        bundle: z.string().describe("Path of the bundle, as list_bundles names it"),
      },
    },
    async (args) => {
      try {
        if (!ctx.indexer) {
          throw new Error("no index service configured for this endpoint");
        }
        const b = await bundleAt(args.bundle);
        const r = (await ctx.indexer.checkBundle(b.bundle_id)) as {
          spaces: { space: string; rows: number; differing_notes: number }[];
          directory: { notes: number; differing_notes: number; repaired: number } | null;
          doubled_ids: number;
        };
        const differs =
          r.spaces.reduce((n, x) => n + x.differing_notes, 0) + (r.directory?.differing_notes ?? 0);
        const consistent = differs === 0 && r.doubled_ids === 0;
        return ok(
          (consistent
            ? `${b.path}: search index and directory match git.`
            : `${b.path}: ${differs} note(s) differ from git; ${r.doubled_ids} section id(s) appear twice.` +
              (r.directory?.repaired ? ` ${r.directory.repaired} directory note(s) were read again.` : "") +
              " rebuild_index with this bundle repairs the search index; a doubled id is fixed in the note.") +
            "\n" +
            r.spaces.map((x) => `- ${x.space}: ${x.differing_notes} of the notes of ${x.rows} row(s) differ`).join("\n") +
            (r.directory ? `\n- directory: ${r.directory.differing_notes} of ${r.directory.notes} note(s) differed` : ""),
          { ...r, path: b.path, consistent },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "recompute_vectors",
    {
      title: "Compute one bundle's vectors anew",
      description:
        "«Vektoren neu berechnen» for one bundle (ADR 0064): forgets the " +
        "cached vectors of its sections and reads its notes again, so the " +
        "model is asked for each of them once more; no other bundle is " +
        "touched. For a model whose output changed under the same name. " +
        "Changes no note and makes no commit. Human-only.",
      inputSchema: {
        bundle: z.string().describe("Path of the bundle, as list_bundles names it"),
      },
    },
    async (args) => {
      try {
        if (!ctx.indexer) {
          throw new Error("no index service configured for this endpoint");
        }
        const b = await bundleAt(args.bundle);
        const r = (await ctx.indexer.reembed(b.bundle_id)) as {
          forgotten: number;
          report: { vectors: { asked: number; computed: number } };
        };
        return ok(
          `${b.path}: ${r.forgotten} cached vector(s) forgotten; ` +
            `${r.report.vectors.computed} computed anew.`,
          { path: b.path, forgotten: r.forgotten, computed: r.report.vectors.computed },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "list_open_contradictions",
    {
      title: "Open contradictions per pair of bundles",
      description:
        "For the admin (ADR 0037): the open contradictions of the whole " +
        "repository, counted per pair of bundles, with the groups that may " +
        "resolve them (read both bundles, maintainer and confirmer in " +
        "both). Where no group alone may: which group lacks which role " +
        "where, and whether setting both bundles to «holds only here» " +
        "would make them none. Of each end only what you may read. From " +
        "the directory (directory_unavailable before its first pass). " +
        "Read-only. Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await listOpenContradictionsOp({
          fs: ctx.fs,
          ...(ctx.directory ? { directory: ctx.directory } : {}),
          who: askerOf(ctx),
        });
        const text =
          result.total === 0
            ? "No open contradictions."
            : `${result.total} open contradiction(s):\n` +
              result.pairs
                .map(
                  (p) =>
                    `- ${p.bundles.join(" ↔ ")}: ${p.count}; ` +
                    (p.resolvers.length
                      ? `resolvable by ${p.resolvers.join(", ")}`
                      : "no group alone may resolve them"),
                )
                .join("\n");
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "rebuild_index",
    {
      title: "Rebuild the search index from the Git tree",
      description:
        "Throw the derived index away and rebuild it from the committed notes " +
        "and meta files: vectors, keyword index, the edge table and the " +
        "directory the editor's lists come from. Needed when " +
        "the tree moved underneath the running server — a `git revert` or a " +
        "checkout while debugging — because an index describing the old tree " +
        "answers confidently about text that is no longer there. Embeddings are " +
        "deterministic, so a rebuild reproduces them exactly. Changes no note " +
        "and makes no commit. With `bundle`, only that bundle's notes are " +
        "read again (ADR 0064). Human-only.",
      inputSchema: {
        bundle: z
          .string()
          .optional()
          .describe("Path of one bundle, as list_bundles names it; omitted: everything"),
      },
    },
    async (args) => {
      try {
        // The endpoint writes no index (none does): «neu einlesen» asks the
        // index service, which reads everything again (vectors only where
        // the model input changed).
        if (!ctx.indexer) {
          throw new Error("no index service configured for this endpoint");
        }
        const one = args.bundle === undefined ? undefined : await bundleAt(args.bundle);
        const report = (await ctx.indexer.reindex(one?.bundle_id)) as {
          commit: string;
          spaces: { space: string; notes: number; sections: number }[];
          vectors: { asked: number; computed: number };
        };
        // A filtering endpoint is told about its own space only. The service
        // reads every space; the number of sections in a more closed one is
        // itself something the filtering space must not learn (how much
        // secret material there is).
        const mine = ctx.spaces ? await ctx.spaces.space() : undefined;
        const filtering = mine !== undefined && isFilteringSpace(mine);
        if (filtering) {
          report.spaces = report.spaces.filter((r) => r.space === mine.name);
        }
        // `files` and `sections` from the first space
        // listed (the most closed one this endpoint may see): callers that
        // read the old result keep their meaning — notes read, sections
        // indexed.
        const first = report.spaces[0];
        const shown = report.spaces
          .map((r) => `- ${r.space}: ${r.sections} section(s)`)
          .join("\n");
        // The vector numbers are summed over every space: shown only where
        // every space may be seen.
        const vectors = filtering
          ? ""
          : `; vectors computed ${report.vectors.computed} of ${report.vectors.asked}`;
        const { vectors: _all, ...rest } = report;
        return ok(
          `The index service read commit ${report.commit.slice(0, 12)} ` +
            `again${vectors}:\n${shown}`,
          {
            ...rest,
            ...(filtering ? {} : { vectors: report.vectors }),
            files: first?.notes ?? 0,
            sections: first?.sections ?? 0,
          },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "reset_knowledge",
    {
      title: "Delete the entire knowledge base",
      description:
        "Deletes every note and meta file and clears the derived index. For " +
        `testing. Requires confirm: "${RESET_CONFIRMATION}" exactly — nothing ` +
        "else unlocks it. Keeps schema/** (the curated vocabulary is slow human " +
        'work and is not knowledge) unless scope is "everything". The deletion ' +
        "is COMMITTED rather than erased: git stays the audit trail. Human-only.",
      inputSchema: {
        confirm: z.string().describe(`Must be exactly "${RESET_CONFIRMATION}"`),
        scope: z
          .enum(["knowledge", "everything"])
          .optional()
          .describe('"knowledge" (default) keeps schema/**'),
      },
    },
    async (args) => {
      try {
        const result = await resetKnowledgeOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          {
            confirm: args.confirm,
            ...(args.scope ? { scope: args.scope } : {}),
          },
        );
        return ok(
          `Deleted ${result.deleted.length} file(s)` +
            (result.commit ? ` in commit ${result.commit}` : "") +
            `; kept ${result.kept.length}. Index cleared: ${result.index_cleared}.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_bundle_roles",
    {
      title: "Set who may read, change and confirm in a bundle",
      description:
        "Admins only (ADR 0014). Sets the roles in a bundle's manifest: " +
        "`readers` (may read), `maintainers` (may write, change, delete, " +
        "restructure, file), `confirmers` (may confirm; without a list the " +
        "maintainers confirm) and `four_eyes` (who changed a section last may " +
        "not confirm it; saving and confirming in one step is refused) and " +
        "`scope` ('local': the bundle's rules hold only here, so a " +
        "contradiction with another bundle's local rule is none; 'shared', " +
        "the default: they hold beyond it). An " +
        "input left out keeps its value; `confirmers: []` removes the list. " +
        "Refused when no maintainer would remain, when a group is not " +
        "declared in schema/roles.md, or when a maintainer or confirmer " +
        "group may not read the bundle. Reads no knowledge.",
      inputSchema: {
        bundle: z.string().describe("Bundle path, e.g. projekte/alpha"),
        readers: z.array(z.string()).optional(),
        maintainers: z.array(z.string()).optional(),
        confirmers: z.array(z.string()).optional(),
        four_eyes: z.boolean().optional(),
        scope: z.enum(["local", "shared"]).optional(),
      },
    },
    async (args) => {
      try {
        const result = await setBundleRolesOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          {
            bundle: args.bundle,
            ...(args.readers ? { readers: args.readers } : {}),
            ...(args.maintainers ? { maintainers: args.maintainers } : {}),
            ...(args.confirmers ? { confirmers: args.confirmers } : {}),
            ...(args.four_eyes !== undefined
              ? { four_eyes: args.four_eyes }
              : {}),
            ...(args.scope !== undefined ? { scope: args.scope } : {}),
          },
        );
        return ok(
          result.commit
            ? `Roles of "${result.path}" set (commit ${result.commit}).`
            : `Roles of "${result.path}" unchanged.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "get_accountability",
    {
      title: "Read what is recorded about persons",
      description:
        "The accountability settings of this repository (schema/repo.md), " +
        "defaults filled in: who stands as author in git (`git_author`: " +
        "name, pseudonym, role), whether the person log records changes " +
        "(`audit_person`: never, changes) and for how many months " +
        "(`audit_person_retention_months`). Every person may read them.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await getAccountabilityOp(ctx.fs);
        return ok(JSON.stringify(result), { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_accountability",
    {
      title: "Change what is recorded about persons",
      description:
        "Writes the accountability settings into schema/repo.md as a " +
        "commit. Applies to what is written from now on; old commits keep " +
        "what they say. Human-only.",
      inputSchema: {
        git_author: z.enum(["name", "pseudonym", "role"]).optional(),
        audit_person: z.enum(["never", "changes"]).optional(),
        audit_person_retention_months: z.number().int().optional(),
      },
    },
    async (args) => {
      try {
        const result = await setAccountabilityOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          {
            ...(args.git_author ? { git_author: args.git_author } : {}),
            ...(args.audit_person ? { audit_person: args.audit_person } : {}),
            ...(args.audit_person_retention_months !== undefined
              ? {
                  audit_person_retention_months:
                    args.audit_person_retention_months,
                }
              : {}),
          },
        );
        return ok(JSON.stringify(result), { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // The description must not say `readers` could only narrow the
  // parent's and that readers of a bundle also read its ancestors, and that
  // omitted readers meant the parent's: bundles do not nest
  // (`tree_nested`), folder paths carry no permission, and omitted readers
  // are `everyone` (createBundleOp). An agent reading such a text could
  // reason about permissions that do not exist.
  reg(
    "create_bundle",
    {
      title: "Make a folder into a bundle",
      description:
        "Creates .taflux.yaml with a fresh, opaque bundle_id and the " +
        "generated index.md that declares okf_version — which is what makes " +
        "the bundle a bundle in its own right and therefore cuttable out " +
        "of the tree later. Open a bundle where the READER CIRCLE " +
        "changes, not at every folder: a bundle per folder is needless " +
        "fragmentation, and every bundle is a repo candidate. Bundles do " +
        "not nest: a folder inside a bundle, or one that holds a bundle, " +
        "cannot become one. The folder path has no effect on who may read: " +
        "`readers` alone decides, and nothing is inherited from folders " +
        "above. Bundles stand side by side; notes may point into any " +
        "other bundle. Human-only.",
      inputSchema: {
        path: z
          .string()
          .describe(
            "Folder path, e.g. projekte/alpha. A folder that does not " +
              "exist yet uses only a-z, 0-9, - and _ in its name, starting " +
              "and ending with a letter or digit, at most 60 characters " +
              "(ADR 0063).",
          ),
        readers: z
          .array(z.string())
          .optional()
          .describe(
            "Reader groups. Omitted means `everyone`. Decides alone who " +
              "may read this bundle; nothing comes from parent folders.",
          ),
        maintainers: z
          .array(z.string())
          .describe(
            "Groups that may change knowledge here (ADR 0014). Required: " +
              "without one nobody could change the bundle.",
          ),
        confirmers: z
          .array(z.string())
          .optional()
          .describe("Groups that may confirm here; omitted: the maintainers."),
        // ADR 0087, point 9: only the safe direction, it can exclude, never
        // take back in.
        edge_suggestions: z
          .boolean()
          .optional()
          .describe(
            "false: the new bundle takes no part in edge suggestions by a " +
              "language model (its texts never go to the model); written into " +
              "schema/edge-suggestions.md in the same commit. Omitted or " +
              "true: it takes part. Without a policy file nothing changes.",
          ),
      },
    },
    async (args) => {
      try {
        const result = await createBundleOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          {
            path: args.path,
            ...(args.readers ? { readers: args.readers } : {}),
            maintainers: args.maintainers,
            ...(args.confirmers ? { confirmers: args.confirmers } : {}),
            ...(args.edge_suggestions !== undefined
              ? { edge_suggestions: args.edge_suggestions }
              : {}),
          },
        );
        if (result.edge_suggestions_excluded) {
          await auditPolicyLists(
            ctx,
            [
              {
                list: "excluded_bundles",
                bundle_id: result.bundle_id,
                bundle: result.path,
                change: "added",
              },
            ],
            result.commit,
          );
        }
        return ok(
          `"${result.path}" is now a bundle (${result.bundle_id}), read by ` +
            `${result.readers.join(", ")}. Commit ${result.commit}.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "create_my_area",
    {
      title: "Make my own area",
      description:
        "Makes the asker's personal area (ADR 0078): a bundle under " +
        "bereiche/ whose only reader, maintainer and confirmer is the " +
        "asker. Only she sees it in taflux, but it is NOT protected: " +
        "whoever may clone the zone's repository can read it. Sharing a " +
        "note means moving it into a bundle with a larger reader circle. " +
        "Refused when she already has one. Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await createMyAreaOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          ctx.person,
        );
        return ok(
          `Your area is "${result.path}" (${result.bundle_id}). ` +
            `Commit ${result.commit}.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "list_unused_areas",
    {
      title: "Areas without a sign-in",
      description:
        "Lists the personal areas (ADR 0078) whose only reader has not " +
        "signed in for area_unused_days (schema/repo.md, default 365). " +
        "Path, the person's id at the IdP and the last sign-in, never " +
        "what is inside. Only shown: the operator decides. Without an " +
        "identity provider sign-ins are not known and every area is " +
        "listed. Admins only, human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const lastSignIns = ctx.signInActivity
          // biome-ignore lint/style/noNonNullAssertion: inside ctx.signInActivity; the callback only reads it again.
          ? () => ctx.signInActivity!.lastSignIns()
          : undefined;
        const result = await listUnusedAreasOp(ctx.fs, lastSignIns);
        return ok(
          `${result.areas.length} of ${result.total} area(s) without a ` +
            `sign-in for ${result.threshold_days} days` +
            (result.known ? "." : " (sign-ins not known here)."),
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "rebuild_derived",
    {
      title: "Rebuild bundles' committed index.md and referrer registers",
      description:
        "Regenerate every bundle's DERIVED, committed files — the index.md " +
        "OKF entry point and the referrer registers — from the working tree, " +
        "and commit only what differs. Needed after a hand `git mv` relocates " +
        "a note: since migrate_bundle was removed that is the supported way to " +
        "fix a mis-filed note, and it leaves the moved-from and moved-to " +
        "bundles with a stale index.md until someone happens to write through " +
        "the server. Distinct from rebuild_index, which rebuilds the runtime " +
        "search index and commits nothing. A clean tree makes no commit. " +
        "Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await rebuildDerivedOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
        );
        if (result.commit === null) {
          return ok(
            `Derived files already match the tree across ` +
              `${result.bundlePaths} bundle(s): nothing to rebuild.`,
            { ...result },
          );
        }
        return ok(
          `Rebuilt ${result.rewritten.length} derived file(s) across ` +
            `${result.bundlePaths} bundle(s). Commit ${result.commit}.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "file_note",
    {
      title: "File a note out of the inbox into its bundle",
      description:
        "Moves the note and its meta file in ONE commit. A real move, and " +
        "only where a real move is safe: with no incoming references there " +
        "is nothing that can break, so supersession would be pure ceremony " +
        "— a tombstone in the inbox carrying the content in the very " +
        "bundle it was meant to leave. The moment anything points at the " +
        "note, this refuses and points at supersede_note instead (a copy " +
        "in the target, this one retired: with a successor pointer, without " +
        "one, or — if the move NARROWS the reader circle — as a placeholder " +
        "without content, because a pointer or text left behind would keep " +
        "showing the content in the wider bundle). Human-only.",
      inputSchema: {
        from: z
          .string()
          .describe("Current path, usually in an inbox (<bundle>/inbox/)"),
        to: z
          .string()
          .describe(
            "Destination NAMESPACE, e.g. internal/guidelines. A folder " +
              "that does not exist yet is created; its name uses only " +
              "a-z, 0-9, - and _, starts and ends with a letter or digit, " +
              "at most 60 characters (ADR 0063).",
          ),
        base_fingerprint: z
          .string()
          .optional()
          .describe(
            "The `fingerprint` read_note returned when you read the note. " +
              "If the note changed since, nothing moves; error note_changed.",
          ),
      },
    },
    async (args) => {
      try {
        const result = await fileNoteOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          {
            from: args.from,
            to: args.to,
            ...(args.base_fingerprint !== undefined
              ? { base_fingerprint: args.base_fingerprint }
              : {}),
          },
        );
        return ok(
          `Filed ${result.from} → ${result.to} (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "supersede_note",
    {
      title: "Supersede a note by a copy in another bundle",
      description:
        "Where file_note is refused because notes pointing here may not " +
        "point into the destination: creates the note anew in `to` (text, " +
        "titles and each section's metadata, new section ids, no " +
        "confirmation copied), copies outgoing edges the destination may " +
        "hold, rewrites references that may point there, and retires the " +
        "old note in the same commit. `mode` says how: `superseded` (the old " +
        "sections point at their successors), `retired` (the old bundle may " +
        "not point there: no pointer), `placeholder` (the destination has a " +
        "narrower reader circle: the old note keeps its section ids but " +
        "loses title, text and edges, so nothing of it stays readable in the " +
        "wider bundle; git history still holds the old text). `confirm` " +
        "then confirms each new section through confirm_section, with the " +
        "level seen per old section id in `seen`. `dry_run` only reports. " +
        "Human-only.",
      inputSchema: {
        from: z.string().describe("Path of the note to supersede"),
        to: z
          .string()
          .describe(
            "Destination NAMESPACE, e.g. bundles/internal. A new folder's " +
              "name uses only a-z, 0-9, - and _, starts and ends with a " +
              "letter or digit, at most 60 characters (ADR 0063).",
          ),
        dry_run: z
          .boolean()
          .optional()
          .describe("Report what would happen; write nothing"),
        confirm: z
          .boolean()
          .optional()
          .describe(
            "Then confirm each new section, as the person who saw its text",
          ),
        seen: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            "The classification the person saw, per OLD section id; " +
              "stamped as with confirm_section's seen_classification",
          ),
        placeholder: z
          .object({ title: z.string(), text: z.string() })
          .optional()
          .describe(
            "Title and text the old note shows in placeholder mode " +
              "(one plain line each), in the reader's language",
          ),
        base_fingerprint: z
          .string()
          .optional()
          .describe(
            "The `fingerprint` read_note returned when you read the note. " +
              "If the note changed since, nothing moves; error note_changed.",
          ),
      },
    },
    async (args) => {
      try {
        const result = await supersedeNoteOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          {
            from: args.from,
            to: args.to,
            ...(args.dry_run !== undefined ? { dry_run: args.dry_run } : {}),
            ...(args.confirm !== undefined ? { confirm: args.confirm } : {}),
            ...(args.seen ? { seen: args.seen } : {}),
            ...(args.placeholder ? { placeholder: args.placeholder } : {}),
            ...(args.base_fingerprint !== undefined
              ? { base_fingerprint: args.base_fingerprint }
              : {}),
          },
        );
        return ok(
          result.dry_run
            ? `Would supersede ${result.from} by ${result.to} (${result.mode}); ` +
                `${result.retargeted} reference(s) would move, ` +
                `${result.kept.length} would stay.`
            : `Superseded ${result.from} by ${result.to} (${result.mode}, ` +
                `commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "run_review_cycle",
    {
      title: "Run the rolling review cycle now",
      description:
        "Reopens overdue confirmed sections (stale_after in the past), " +
        "oldest first, so that each bundle holds at most `cap` sections the " +
        "cycle reopened and nobody has confirmed since. A reopened section " +
        "is unconfirmed until a person confirms it again, and leaves every " +
        "filtering space until then. The server runs the same cycle once a " +
        "day when TAFLUX_REVIEW_CYCLE=on. With dry_run nothing is written: " +
        "the answer says what a run would reopen now, per bundle. Admin, " +
        "human-only.",
      inputSchema: {
        dry_run: z
          .boolean()
          .optional()
          .describe("Only say what would be reopened; write nothing."),
        cap: z
          .number()
          .int()
          .positive()
          .max(1000)
          .optional()
          .describe(
            "Upper bound of the open cycle backlog per bundle; default " +
              "TAFLUX_REVIEW_CYCLE_CAP or 10.",
          ),
      },
    },
    async (args) => {
      try {
        const cap = args.cap ?? reviewCycleSettings().cap;
        const result = await runReviewCycle(
          {
            fs: ctx.fs,
            git: ctx.git,
            author: ctx.author,
            index: await safeIndex(ctx),
            audit: ctx.audit ?? new NullAuditLog(),
          },
          {
            cap,
            ...(args.dry_run ? { dryRun: true } : {}),
            trigger: "tool",
          },
        );
        const verb = args.dry_run ? "Would reopen" : "Reopened";
        return ok(
          `${verb} ${result.reopened.length} of ${result.due.length} ` +
            `overdue section(s), at most ${cap} open per bundle.`,
          { ...result, cap, dry_run: Boolean(args.dry_run) },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_review_intervals",
    {
      title: "Change the review interval of types",
      description:
        "Sets default_review_interval of curated types in the vocabulary " +
        "(ADR 0081): a number and D, W, M or Y (9M, 6W, 60D, 1Y), empty " +
        "for none. With dry_run nothing is written; both say how many " +
        "sections become overdue at once. One commit for all changes. " +
        "Admins only, human-only.",
      inputSchema: {
        changes: z
          .array(z.object({ type: z.string(), interval: z.string() }))
          .min(1),
        dry_run: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const result = await setReviewIntervalsOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          { changes: args.changes, ...(args.dry_run ? { dry_run: true } : {}) },
        );
        return ok(
          `${result.overdue_now} section(s) become overdue at once` +
            (result.commit ? `; commit ${result.commit}.` : "."),
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "resolve_referrers",
    {
      title: "Resolve the published outgoing references",
      description:
        "Walks every bundle's referrer register and resolves the " +
        "references that LEAVE it. An edge is stored once, at its owner, and " +
        "names `bnd_…:sec-…`, never a path; inside a repository the index " +
        "answers who points where. Across bundles that may live elsewhere " +
        "the outgoing half is published and this run checks it: what cannot " +
        "be found is reported as a review event. Same mechanism as the " +
        'source watcher: a dead reference is a "the source has changed" ' +
        "event. Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await resolveReferrersOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
        );
        return ok(
          `Checked ${result.checked} published reference(s): ` +
            `${result.resolved} resolved, ${result.repaired.length} repaired, ` +
            `${result.broken.length} broken.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );
}
