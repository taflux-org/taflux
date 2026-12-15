import { z } from "zod";

import {
  acceptSuggestionsOp,
  getPolicyOp,
  listSuggestionsOp,
  setPolicyOp,
  settleSuggestionOp,
  type PolicyListChange,
  type SuggestionDeps,
} from "../operations/edge-suggestions.js";
import { AcceptRefused } from "../operations/relations.js";
import { askerOf, type ToolContext } from "./context.js";
import { noteRelatedMissing } from "./relations.js";
import { ok, fail, safeIndex, type RegisterTool } from "./result.js";

/**
 * One audit line per bundle added to or removed from a list of the
 * policy (ADR 0087), after the commit. Never fatal, like the log itself.
 */
export async function auditPolicyLists(
  ctx: Pick<ToolContext, "audit">,
  changes: readonly PolicyListChange[],
  commit: string,
): Promise<void> {
  const at = new Date().toISOString();
  for (const c of changes) {
    await ctx.audit?.append({ kind: "suggestion_policy_list", at, ...c, commit });
  }
}

/** Edge suggestions by a language model (ADR 0085, ADR 0087): the editor's tools. */
export function registerEdgeSuggestionTools(reg: RegisterTool, ctx: ToolContext): void {
  const deps = (): SuggestionDeps => ({
    fs: ctx.fs,
    ...(ctx.directory ? { directory: ctx.directory } : {}),
    who: askerOf(ctx),
    ...(ctx.person ? { person: ctx.person } : {}),
    ...(ctx.suggestionLog ? { log: ctx.suggestionLog } : {}),
  });

  reg(
    "list_edge_suggestions",
    {
      title: "Edges a language model suggests",
      description:
        "For the editor only. Edges the suggestion process proposed after a " +
        "section's text changed (ADR 0085): the section that would own the " +
        "edge, the other section, the type and the reason. Listed for whoever " +
        "may confirm at the owning section and may read both, and — if the " +
        "policy names groups — belongs to one of them; until someone decides, " +
        "for at most list_days of schema/edge-suggestions.md. Also returns, per " +
        "type, how many were accepted and rejected in that period. Read-only. " +
        "Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await listSuggestionsOp(deps());
        return ok(`${result.items.length} suggestion(s), ${result.days} days.`, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "settle_edge_suggestion",
    {
      title: "Accept or reject an edge suggestion",
      description:
        "Takes a suggestion off the list for everyone: «accept» (after " +
        "setting the edge with set_relation and confirming it with " +
        "settle_relation, or resolving the contradiction, which check the " +
        "roles) or «reject» (the same pair and type is not suggested again " +
        "until one of the two texts changes). Only for a suggestion in the " +
        "asker's own list; one taken back for a better one is refused with " +
        "suggestion_withdrawn. Writes no knowledge. Human-only.",
      inputSchema: {
        from_section_id: z.string().describe("The section that would own the edge."),
        to_section_id: z.string(),
        rel: z.string(),
        // A decision, like settle_relation's; the log entry it leads to
        // («accepted», «rejected») is written by the server alone.
        decision: z.enum(["accept", "reject"]),
      },
    },
    async (args) => {
      try {
        const result = await settleSuggestionOp(deps(), {
          from_section_id: args.from_section_id,
          to_section_id: args.to_section_id,
          rel: args.rel,
          outcome: args.decision === "accept" ? "accepted" : "rejected",
        });
        return ok("Taken off the list.", { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "accept_edge_suggestions",
    {
      title: "Accept several edge suggestions at once",
      description:
        "For the editor only (ADR 0087). Sets and confirms the edges of " +
        "several suggestions in the asker's own list in ONE commit, then " +
        "takes them off the list. Only types without a role or with the role " +
        "related (suggestion_accept_role); each edge passes the checks of " +
        "set_relation. All or nothing: if one edge would fail, none is " +
        "written, and `failed` names each one with its reason " +
        "(suggestion_accept_failed). Who accepts and when is set by the " +
        "server. Human-only.",
      inputSchema: {
        suggestions: z
          .array(
            z.object({
              from_section_id: z.string().describe("The section that would own the edge."),
              to_section_id: z.string(),
              rel: z.string(),
            }),
          )
          .min(1)
          .max(200),
      },
    },
    async (args) => {
      try {
        const result = await acceptSuggestionsOp(
          {
            ...deps(),
            git: ctx.git,
            author: ctx.author,
            index: await safeIndex(ctx),
            actor: ctx.actor,
          },
          args.suggestions,
        );
        return ok(
          result.commit
            ? `${result.accepted} suggestion(s) accepted, commit ${result.commit}.`
            : `${result.accepted} suggestion(s) taken off the list; the edges were confirmed already.`,
          { ...result },
        );
      } catch (err) {
        noteRelatedMissing(ctx, err);
        const r = fail(err);
        if (err instanceof AcceptRefused) {
          r.structuredContent.failed = err.failed.map((f) => ({
            // biome-ignore lint/style/noNonNullAssertion: f.index is the position of the failed suggestion in args.suggestions.
            ...args.suggestions[f.index]!,
            reason: f.reason,
            ...(f.params ? { params: f.params } : {}),
            message: f.message,
          }));
        }
        return r;
      }
    },
  );

  reg(
    "get_edge_suggestion_policy",
    {
      title: "The policy of edge suggestions",
      description:
        "schema/edge-suggestions.md as the settings show it: whether it " +
        "exists, its limits, lists and task, what cannot be read in it, and " +
        "which bundles can be put into a list (no personal areas). " +
        "Read-only. Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await getPolicyOp(ctx.fs);
        return ok(result.configured ? "Policy set." : "No policy: nothing is suggested.", {
          ...result,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  const bundleRef = z.object({
    bundle_id: z.string(),
    path: z.string().optional(),
  });
  reg(
    "set_edge_suggestion_policy",
    {
      title: "Change the policy of edge suggestions",
      description:
        "Writes schema/edge-suggestions.md as a commit (ADR 0085, ADR 0087): " +
        "the limits the suggestion process and the list enforce, the bundles " +
        "that take no part (excluded_bundles) or only within themselves " +
        "(within_bundle_only), by bundle id, whether the personal areas take " +
        "part (my_areas), and the task for the model. Refused as a whole if a " +
        "value is out of range or a bundle unknown. Each bundle added to or " +
        "removed from a list is written to the audit log. Admins only, " +
        "human-only.",
      inputSchema: {
        list_days: z.number().int(),
        quiet_minutes: z.number().int(),
        candidates: z.number().int(),
        across_bundles: z.boolean(),
        max_per_run_per_bundle: z.number().int(),
        max_open_per_section: z.number().int(),
        visible_to_groups: z.array(z.string()),
        my_areas: z.boolean(),
        excluded_bundles: z.array(bundleRef),
        within_bundle_only: z.array(bundleRef),
        instructions: z.string(),
      },
    },
    async (args) => {
      try {
        const ref = (b: { bundle_id: string; path?: string | undefined }) => ({
          bundle_id: b.bundle_id,
          ...(b.path ? { path: b.path } : {}),
        });
        const result = await setPolicyOp(ctx.fs, ctx.git, ctx.author, ctx.actor, {
          ...args,
          excluded_bundles: args.excluded_bundles.map(ref),
          within_bundle_only: args.within_bundle_only.map(ref),
        });
        if (result.commit) await auditPolicyLists(ctx, result.changes, result.commit);
        return ok(result.commit ? `Policy saved, commit ${result.commit}.` : "Nothing changed.", {
          commit: result.commit,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
