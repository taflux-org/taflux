import { z } from "zod";

import {
  getPolicyOp,
  listSuggestionsOp,
  setPolicyOp,
  settleSuggestionOp,
  type SuggestionDeps,
} from "../operations/edge-suggestions.js";
import { loadVocabulary } from "../operations/write-path.js";
import { askerOf, type ToolContext } from "./context.js";
import { ok, fail, type RegisterTool } from "./result.js";

/** Edge suggestions by a language model (ADR 0085): the editor's tools. */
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
        "settle_relation, which check the roles) or «reject» (the same " +
        "pair and type is not suggested again until one of the two texts " +
        "changes). Only for a suggestion in the asker's own list. Writes no " +
        "knowledge. Human-only.",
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
    "get_edge_suggestion_policy",
    {
      title: "The policy of edge suggestions",
      description:
        "schema/edge-suggestions.md as the settings show it: whether it " +
        "exists, its limits and task, what cannot be read in it, and which " +
        "relation types and bundles can be chosen. Read-only. Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await getPolicyOp(ctx.fs, await loadVocabulary(ctx.fs));
        return ok(result.configured ? "Policy set." : "No policy: nothing is suggested.", {
          ...result,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  const bundleRule = z.object({
    path: z.string(),
    enabled: z.boolean().optional(),
    relations: z.array(z.string()).optional(),
  });
  reg(
    "set_edge_suggestion_policy",
    {
      title: "Change the policy of edge suggestions",
      description:
        "Writes schema/edge-suggestions.md as a commit (ADR 0085): the limits " +
        "the suggestion process and the list enforce, and the task for the " +
        "model. Refused as a whole if a value is out of range. Admins only, " +
        "human-only.",
      inputSchema: {
        list_days: z.number().int(),
        quiet_minutes: z.number().int(),
        candidates: z.number().int(),
        across_bundles: z.boolean(),
        max_per_run_per_bundle: z.number().int(),
        max_open_per_section: z.number().int(),
        visible_to_groups: z.array(z.string()),
        relations: z.array(z.string()),
        bundles: z.array(bundleRule),
        instructions: z.string(),
      },
    },
    async (args) => {
      try {
        const result = await setPolicyOp(ctx.fs, ctx.git, ctx.author, ctx.actor, {
          ...args,
          bundles: args.bundles.map((b) => ({
            path: b.path,
            ...(b.enabled !== undefined ? { enabled: b.enabled } : {}),
            ...(b.relations !== undefined ? { relations: b.relations } : {}),
          })),
        });
        return ok(result.commit ? `Policy saved, commit ${result.commit}.` : "Nothing changed.", {
          ...result,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
