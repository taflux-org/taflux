import { z } from "zod";
import {
  addVocabularyTermOp,
  mergeVocabularyTermsOp,
  renameVocabularyTermOp,
  describeVocabularyTermOp,
  removeVocabularyTermOp,
} from "../operations.js";
import type { ToolContext } from "./context.js";
import { ok, fail, safeIndex, type RegisterTool } from "./result.js";

/**
 * Human-only vocabulary curation: merge, rename, describe, remove and add
 * terms.
 */
export function registerVocabularyTools(
  reg: RegisterTool,
  ctx: ToolContext,
): void {
  reg(
    "merge_vocabulary_terms",
    {
      title: "Make one term a synonym of another and rewrite every use",
      description:
        '"x is a synonym of y from now on": registers the synonym and ' +
        "rewrites every note that used x. Runs as a PREVIEW unless confirm " +
        "is true, and the preview is not politeness — a merge that silently " +
        "rewrote forty notes would be the most destructive button in the " +
        "editor. A relation term with a role (contradiction, exception, " +
        "related, …) cannot be `from`: the role would be lost " +
        "(vocab_role_protected_merge, ADR 0086); it may be `into`. Human-only.",
      inputSchema: {
        kind: z.enum(["type", "tag", "relation"]),
        from: z.string().describe("The term that becomes a synonym"),
        into: z.string().describe("The curated term it folds into"),
        confirm: z
          .boolean()
          .optional()
          .describe("false/omitted returns the sites; true performs the merge"),
      },
    },
    async (args) => {
      try {
        const result = await mergeVocabularyTermsOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          {
            kind: args.kind,
            from: args.from,
            into: args.into,
            ...(args.confirm !== undefined ? { confirm: args.confirm } : {}),
          },
        );
        return ok(
          result.preview
            ? `Would rewrite ${result.sites.length} site(s) and file ` +
                `"${result.from}" under "${result.into}".`
            : `Merged "${result.from}" into "${result.into}" across ` +
                `${result.sites.length} site(s) (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "rename_vocabulary_term",
    {
      title: "Rename a curated term and rewrite every use",
      description:
        "For a term that is simply spelled wrong. Distinct from a merge on " +
        "purpose: a merge folds two ideas into one and KEEPS the old " +
        "spelling as a synonym, because references to it must go on " +
        "resolving; a rename says the old spelling was a mistake, and " +
        "leaving it as a synonym would enshrine that mistake in the " +
        "vocabulary forever. Runs as a preview unless confirm is true. " +
        "A relation term keeps its role under the new name (ADR 0086). " +
        "Human-only.",
      inputSchema: {
        kind: z.enum(["type", "tag", "relation"]),
        from: z.string(),
        to: z.string(),
        confirm: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const result = await renameVocabularyTermOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          {
            kind: args.kind,
            from: args.from,
            to: args.to,
            ...(args.confirm !== undefined ? { confirm: args.confirm } : {}),
          },
        );
        return ok(
          result.preview
            ? `Would rename "${result.from}" to "${result.to}" across ` +
                `${result.sites.length} site(s).`
            : `Renamed "${result.from}" to "${result.to}" (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "describe_vocabulary_term",
    {
      title: "Set or correct a term's one-line meaning",
      description:
        "The description is what makes a vocabulary usable by somebody who " +
        "did not invent it. It could previously only be given at creation, " +
        "and a definition nobody can improve later is one that stays wrong. " +
        "An empty description removes it. Human-only.",
      inputSchema: {
        kind: z.enum(["type", "tag", "relation"]),
        term: z.string(),
        description: z.string(),
      },
    },
    async (args) => {
      try {
        const result = await describeVocabularyTermOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          {
            kind: args.kind,
            term: args.term,
            description: args.description,
          },
        );
        return ok(
          `Described ${result.kind} "${result.term}" (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "remove_vocabulary_term",
    {
      title: "Remove an unused term from the vocabulary",
      description:
        "Removes a curated term only when nothing uses it; otherwise it " +
        "reports the sites and removes nothing. Removing a term still in use " +
        "would make every note carrying it fail the commit gate on its next " +
        "save — a trap, not a cleanup. A relation term with a role is never " +
        "removed, used or not (vocab_role_protected, ADR 0086). Human-only.",
      inputSchema: {
        kind: z.enum(["type", "tag", "relation"]),
        term: z.string(),
      },
    },
    async (args) => {
      try {
        const result = await removeVocabularyTermOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          { kind: args.kind, term: args.term },
          ctx.directory,
        );
        return ok(
          result.sites
            ? `"${result.term}" is still used at ${result.sites.length} ` +
                `site(s); nothing was removed.`
            : `Removed ${result.kind} "${result.term}" (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "add_vocabulary_term",
    {
      title: "Add a term or synonym to the curated vocabulary",
      description:
        "Add a new primary term, or register a term as a SYNONYM of an existing " +
        "one (`synonym_of`). Synonyms are aliases: a write that uses one is stored " +
        "under the primary term, so the bundle never accumulates two spellings of " +
        "one idea. Human-only — an agent proposes with propose_vocabulary_term and " +
        "presents the result. A new relation needs `reverse`: its name read " +
        "from the target («ersetzt» / «abgelöst durch»), the term itself when " +
        "it reads the same both ways (ADR 0044).",
      inputSchema: {
        kind: z.enum(["type", "tag", "relation"]),
        term: z.string(),
        synonym_of: z.string().optional(),
        description: z.string().optional(),
        default_tier: z
          .enum(["binding", "recommended", "informational"])
          .optional(),
        default_review_interval: z.string().optional(),
        curation_cap: z
          .enum(["human_only", "human_on_doubt", "ai_curated"])
          .optional(),
        reverse: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await addVocabularyTermOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          ctx.actor,
          {
            kind: args.kind,
            term: args.term,
            ...(args.synonym_of ? { synonym_of: args.synonym_of } : {}),
            ...(args.description ? { description: args.description } : {}),
            ...(args.default_tier ? { default_tier: args.default_tier } : {}),
            ...(args.default_review_interval
              ? { default_review_interval: args.default_review_interval }
              : {}),
            ...(args.curation_cap ? { curation_cap: args.curation_cap } : {}),
            ...(args.reverse ? { reverse: args.reverse } : {}),
          },
        );
        const text = result.synonym_of
          ? `"${result.term}" is now a synonym of "${result.synonym_of}" (commit ${result.commit}).`
          : `Added ${result.kind} "${result.term}" (commit ${result.commit}).`;
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
