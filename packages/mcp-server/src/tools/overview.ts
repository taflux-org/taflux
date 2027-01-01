import { type Classification, isFilteringSpace, parseTrustSpaces, TRUST_SPACES_PATH } from "@taflux/knowledge-store";
import { z } from "zod";
import { loadBundleMap } from "../bundle-registry.js";
import {
  type BundleCheckShown,
  listBundlesOp,
  listReviewQueueOp,
  listVocabularyOp,
  proposeVocabularyTermOp,
} from "../operations.js";
import { readerView } from "../reader-groups.js";
import { askerOf, type ToolContext } from "./context.js";
import { fail, ok, type RegisterTool } from "./result.js";

/** The highest level a filtering trust space admits; null without such a space. */
async function openCeiling(ctx: ToolContext): Promise<Classification | null> {
  const { spaces } = parseTrustSpaces(await ctx.fs.readFile(TRUST_SPACES_PATH));
  // Most closed first. A space that only writes today counts too: its
  // database may be switched on later, and the section is then in it.
  return spaces.find(isFilteringSpace)?.max_classification ?? null;
}

/**
 * Vocabulary proposals and the bundle, review queue and vocabulary overviews.
 */
export function registerOverviewTools(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "propose_vocabulary_term",
    {
      title: "Check a term against the curated vocabulary",
      description:
        "Assess a candidate type, tag or relation name BEFORE using it. Writes " +
        "nothing. Returns the term it already resolves to (directly or through a " +
        "synonym), or the curated terms that look closest — measured with the " +
        "embedder when one is reachable, and with a deterministic string metric " +
        "otherwise. Use this instead of inventing vocabulary: an agent may " +
        "propose a term, only a human may add one. A NEW relation needs " +
        "`reverse`: its name read from the target, so the edge reads the " +
        "right way round at both ends («ersetzt» / «abgelöst durch»); the " +
        "term itself when it reads the same both ways.",
      inputSchema: {
        kind: z.enum(["type", "tag", "relation"]),
        term: z.string(),
        description: z.string().optional(),
        reverse: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const proposal = await proposeVocabularyTermOp(ctx.fs, ctx.embedder, {
          kind: args.kind,
          term: args.term,
          ...(args.description ? { description: args.description } : {}),
          ...(args.reverse ? { reverse: args.reverse } : {}),
        });
        return ok(proposal.question, { ...proposal });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "list_bundles",
    {
      title: "List the bundlePaths of the bundle",
      description:
        "The bundle tree: every folder carrying a .taflux.yaml that the " +
        "asker may read (an admin: every bundle, but note counts only " +
        "where readable), with its stable bundle_id, its reader groups, " +
        "its inclusions and how many notes belong to it. Ordinary folders " +
        "are reported separately, none inside an unreadable bundle — a " +
        "folder with a manifest is a permission boundary and a bundle " +
        "candidate, a folder without one is navigation for people and nothing " +
        "more. `readable` says whether the signed-in person may read the " +
        "bundle; `may_change` and `may_confirm` whether she holds the roles " +
        "maintainer and confirmer there (ADR 0014). A new note " +
        "(create_section on a new file) must name a bundle with may_change " +
        "as target_bundle and then waits in its inbox. The bundle " +
        "marked `general_inbox` is not a target. Read-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const reader = await readerView(ctx.fs, askerOf(ctx));
        const result = await listBundlesOp(ctx.fs, reader.mayReadBundle, ctx.person);
        // The last check of each bundle (ADR 0064), for admins only: numbers
        // about the operation, not about content. Where the index service
        // cannot be asked (a filtering endpoint, or it is down), none.
        const checks = new Map<string, BundleCheckShown>();
        if (result.admin && ctx.indexer) {
          try {
            const got = (await ctx.indexer.bundleChecks()) as { checks?: (BundleCheckShown & { bundle_id: string })[] };
            for (const c of got.checks ?? []) {
              checks.set(c.bundle_id, {
                checked_at: c.checked_at,
                differing: c.differing,
                repaired: c.repaired,
                doubled: c.doubled,
              });
            }
          } catch {
            // Not checked is not «nothing found»: the field is left out.
          }
        }
        if (checks.size > 0) {
          for (const b of result.bundles) {
            const c = checks.get(b.bundle_id);
            if (c) b.check = c;
          }
          const outside = checks.get("");
          if (outside) result.outside_check = outside;
        }
        const text = result.bundles.length
          ? result.bundles
              .map(
                (b) =>
                  `- ${b.path || "(root)"} [${b.bundle_id}] ` +
                  `readers: ${b.readers.join(", ")}` +
                  (b.notes !== undefined ? ` · ${b.notes} note(s)` : "") +
                  (b.readable ? "" : " · not readable for you") +
                  (b.general_inbox ? " · general inbox" : "") +
                  (b.readable
                    ? ` · you may ${b.may_change ? "" : "not "}change, ` + `${b.may_confirm ? "" : "not "}confirm`
                    : "") +
                  (checks.get(b.bundle_id)
                    ? // biome-ignore lint/style/noNonNullAssertion: inside checks.get(b.bundle_id) being set.
                      ` · checked ${checks.get(b.bundle_id)!.checked_at.slice(0, 10)}: ` +
                      // biome-ignore lint/style/noNonNullAssertion: inside checks.get(b.bundle_id) being set.
                      `${checks.get(b.bundle_id)!.differing} note(s) differed`
                    : ""),
              )
              .join("\n")
          : "(no bundles yet — create_bundle makes a folder into one)";
        // For the editor alone, which warns before a confirmation: up to which
        // level a confirmed section can reach agents outside the most closed
        // trust space. Null: there is no other space.
        const open = ctx.actor === "human" ? { open_max_classification: await openCeiling(ctx) } : {};
        return ok(text, { ...result, ...open });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "list_review_queue",
    {
      title: "What a human is asked to look at",
      description:
        "Unconfirmed, current sections, ordered by risk: binding before " +
        "recommended, edge changes before none. Sections marked origin: " +
        "import are HELD BACK until retrieval actually surfaces one — pass " +
        "their ids in `surfaced` to bring them in. That rule is what keeps " +
        "the queue honest: an import of 5,000 sections would otherwise bury " +
        "ten hand-written ones, and a backlog nobody can face is a review " +
        "step in name only. Also returns what waits in the inbox. Read-only.",
      inputSchema: {
        surfaced: z.array(z.string()).optional().describe("Section ids retrieval has just returned."),
        limit: z.number().int().positive().max(200).optional(),
        since: z
          .string()
          .optional()
          .describe(
            "ISO date. Also list sections whose confirmation is older " +
              "than this, or missing. A confirmation attests to the " +
              "section as it was; without this the queue can only ask " +
              "whether one ever happened.",
          ),
      },
    },
    async (args) => {
      try {
        const reader = await readerView(ctx.fs, askerOf(ctx));
        const all = [...(await loadBundleMap(ctx.fs)).all().map((b) => b.bundle_id), ""];
        const queue = await listReviewQueueOp(
          ctx.fs,
          {
            ...(args.surfaced ? { surfaced: args.surfaced } : {}),
            ...(args.limit ? { limit: args.limit } : {}),
            ...(args.since ? { since: args.since } : {}),
            // From the directory when usable (Schritt 10). Every bundle,
            // as the file-based list read every file: the count of
            // held-back imports stays over all bundles, as before (a
            // number, no text).
            readable: all,
            // The items only from bundles the asker may read, before the
            // limit (Aufgabe C); '' (outside every bundle) is
            // readable, as `mayReadFile` says.
            readableItems: all.filter((id) => id === "" || reader.mayReadBundle(id)),
            agent: ctx.actor !== "human",
          },
          ctx.directory,
        );
        // Only what the asker may read (reader groups). The
        // items are filtered in the list already (above); this second
        // filter stays, so a later change there cannot show an item of an
        // unreadable bundle. The count of held-back imports stays as it
        // is: a number, no text.
        const result = {
          ...queue,
          items: queue.items.filter((i) => reader.mayReadFile(i.file)),
          inbox: queue.inbox.filter((i) => reader.mayReadFile(i.file)),
        };
        const text =
          `${result.items.length} section(s) waiting` +
          (result.withheld_imports
            ? `; ${result.withheld_imports} imported section(s) held back until retrieval surfaces them`
            : "") +
          (result.inbox.length ? `; ${result.inbox.length} note(s) in the inbox` : "") +
          ".";
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "list_vocabulary",
    {
      title: "The curated vocabulary with usage counts",
      description:
        "Every curated type, tag and relation with its description, its " +
        "synonyms, its per-type defaults (tier, review interval, curation " +
        "cap) and how many sections currently use it. The usage count is " +
        "what makes the management actions honest: a term is only removable " +
        "when nothing uses it, and a merge has to say how many notes it will " +
        "rewrite. Read-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await listVocabularyOp(ctx.fs, ctx.directory);
        const text = result.terms
          .map(
            (t) =>
              `- ${t.kind} ${t.term} (${t.usage} use(s))` +
              (t.synonyms.length ? ` · aka ${t.synonyms.join(", ")}` : ""),
          )
          .join("\n");
        return ok(text || "(empty vocabulary)", { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
