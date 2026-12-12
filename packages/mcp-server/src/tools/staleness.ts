import { z } from "zod";

import { loadVocabulary } from "../operations/write-path.js";
import {
  listStalenessOp,
  setStalenessDaysOp,
  settleStalenessOp,
  type StalenessDeps,
} from "../operations/staleness.js";
import { askerOf, type ToolContext } from "./context.js";
import { ok, fail, type RegisterTool } from "./result.js";

/** «Recently created and maybe outdated» (ADR 0080): the editor's list. */
export function registerStalenessTools(reg: RegisterTool, ctx: ToolContext): void {
  const deps = async (): Promise<StalenessDeps> => {
    const vocab = await loadVocabulary(ctx.fs).catch(() => undefined);
    return {
      fs: ctx.fs,
      ...(ctx.directory ? { directory: ctx.directory } : {}),
      who: askerOf(ctx),
      ...(ctx.person ? { person: ctx.person } : {}),
      ...(vocab ? { vocab } : {}),
      ...(ctx.stalenessLog ? { log: ctx.stalenessLog } : {}),
    };
  };

  reg(
    "list_staleness_proposals",
    {
      title: "Recently created and maybe outdated",
      description:
        "For the editor only. Pairs of a section a person created and an " +
        "older section it may make outdated, found after the creation " +
        "(ADR 0079). Listed for whoever may confirm the older section and " +
        "for whoever created the new one, each only when she may read " +
        "both; until someone decides, for at most staleness_list_days " +
        "(schema/repo.md, default 30). Also returns that number and the " +
        "relation with the role supersedes. Read-only. Human-only.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await listStalenessOp(await deps());
        return ok(`${result.items.length} proposal(s), ${result.days} days.`, {
          ...result,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "settle_staleness_proposal",
    {
      title: "Decide on a proposal «maybe outdated»",
      description:
        "Takes a proposal off the list for everyone: «dismissed» (the " +
        "older section is not outdated) or «superseded» (after setting the " +
        "edge with set_relation, which checks the roles). Only for a " +
        "proposal in the asker's own list. Writes no knowledge. " +
        "Human-only.",
      inputSchema: {
        section_id: z.string().describe("The new section."),
        candidate_section_id: z.string().describe("The older section."),
        outcome: z.enum(["dismissed", "superseded"]),
      },
    },
    async (args) => {
      try {
        const result = await settleStalenessOp(await deps(), args);
        return ok("Taken off the list.", { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_staleness_list_days",
    {
      title: "How long a proposal «maybe outdated» stays listed",
      description:
        "Writes staleness_list_days (1–365) into schema/repo.md as a " +
        "commit. Admins only, human-only.",
      inputSchema: { days: z.number().int() },
    },
    async (args) => {
      try {
        const result = await setStalenessDaysOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          args.days,
        );
        return ok(`staleness_list_days: ${result.days}.`, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
