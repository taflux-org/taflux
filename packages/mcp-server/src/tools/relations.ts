import { readableBundlesFor, TafluxError } from "@taflux/knowledge-store";
import { z } from "zod";
import { loadBundleMap } from "../bundle-registry.js";
import { operationalNoticesFor } from "../operational-notices.js";
import { type AgentRelation, agentRelationsOp } from "../operations/agent-notes.js";
import type { RelationView } from "../operations/relations.js";
import { loadVocabulary } from "../operations/write-path.js";
import {
  deleteRelationOp,
  listRelationsOp,
  resolveContradictionOp,
  setRelationNoteOp,
  setRelationOp,
  settleRelationOp,
} from "../operations.js";
import { readerView } from "../reader-groups.js";
import { askerOf, type ToolContext } from "./context.js";
import { fail, ok, type RegisterTool, safeIndex, WRITE_RULES_NOTE } from "./result.js";

/**
 * ADR 0086: an edge between two bundles with scope local was refused
 * because no term has the role `related`. The admins learn it from an
 * operational notice (ADR 0065); the person who clicked sees the refusal.
 * Never fatal: a notice that cannot be written is lost.
 */
export function noteRelatedMissing(ctx: Pick<ToolContext, "bundleRoot">, err: unknown): void {
  if (!ctx.bundleRoot) return;
  if (err instanceof TafluxError && err.detail?.reason === "relation_related_missing") {
    operationalNoticesFor(ctx.bundleRoot).note("ops_related_term_missing");
  }
}

/** Listing, setting and deleting relations between sections. */
export function registerRelationTools(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "list_relations",
    {
      title: "List the typed edges of a section",
      description:
        "Every edge of one section: structural (parent/child/prev/next/sibling, " +
        "computed from the heading levels), mentions (computed from links in the " +
        "text), the curated typed edges it owns, and — from the index — typed " +
        "edges other sections own that point here (`incoming`). A typed edge is " +
        "stored once, at its owner. `pending` lists the proposed/removed edges a " +
        "human must see before confirming the section. An exception from a " +
        "rule in another bundle carries `exception`: whether it holds now " +
        "(requested, approved, lapsed, rejected with the reason); at the rule, " +
        "it is listed only while it holds. Read-only.",
      inputSchema: { file: z.string(), section_id: z.string() },
    },
    async (args) => {
      try {
        const at = { file: args.file, section_id: args.section_id };
        // An agent: from its index alone (ADR 0133). A person: from the note,
        // with what only the note says (a lapsed confirmation, why an exception
        // was rejected, what resolving a contradiction could look like).
        const bundles = await loadBundleMap(ctx.fs);
        const all: { relations: (RelationView | AgentRelation)[]; pending: (RelationView | AgentRelation)[] } =
          ctx.actor === "human"
            ? await listRelationsOp(ctx.fs, at, { index: await safeIndex(ctx), human: true })
            : await agentRelationsOp(
                {
                  index: await ctx.getIndex(),
                  bundles,
                  readable: readableBundlesFor(bundles, askerOf(ctx)),
                  vocab: await loadVocabulary(ctx.fs),
                },
                at,
              );
        // The far end of an edge carries its title and, for an incoming
        // edge, the note its owner wrote: text of another bundle. An edge
        // whose far end lies in a bundle the asker may not read is left out
        // (reader groups); a dangling edge has no far end and
        // stays. An edge may point into any bundle (ADR 0017),
        // so such edges are common: the asker learns how many of
        // which type were left out (`not_readable`), never their far end,
        // title or note. Existence is not a leak in the threat model.
        const reader = await readerView(ctx.fs, askerOf(ctx));
        const visible = (r: { file: string }): boolean => r.file === "" || reader.mayReadFile(r.file);
        const left = new Map<string, number>();
        for (const r of all.relations) {
          if (!visible(r)) left.set(r.rel, (left.get(r.rel) ?? 0) + 1);
        }
        const notReadable = [...left].sort(([a], [b]) => a.localeCompare(b)).map(([rel, count]) => ({ rel, count }));
        const view = {
          ...at,
          relations: all.relations.filter(visible),
          pending: all.pending.filter(visible),
          ...(notReadable.length ? { not_readable: notReadable } : {}),
        };
        const text = view.relations.length
          ? view.relations
              .map(
                (r) =>
                  `- ${r.rel} → ${r.title ?? r.target}` +
                  (r.state && r.state !== "confirmed" ? ` [${r.state}]` : "") +
                  (r.incoming ? " (incoming)" : "") +
                  (r.dangling ? " (dangling)" : "") +
                  (r.note ? ` — ${r.note}` : ""),
              )
              .join("\n")
          : "(no relations)";
        const leftText = notReadable.length
          ? `\n(left out, the other side lies in a bundle you may not read: ${notReadable
              .map((n) => `${n.count} × ${n.rel}`)
              .join(", ")})`
          : "";
        return ok(text + leftText, { ...view });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_relation",
    {
      title: "Create a semantic edge between two sections",
      description:
        "Propose a curated relation (see the relation vocabulary) from one " +
        "section to another, in this or any other note. The edge is stored " +
        "once, at this section, always as a proposal (state: proposed); a " +
        "person who may confirm there decides it. No section is reopened. " +
        "Structural and mention relations are REFUSED here: they are computed " +
        "from the heading levels and the body text — change the text or " +
        "promote a heading instead. `note` (one line, at most 200 characters) " +
        "says why the two belong together; the person who decides reads it. " +
        "An agent MUST give it for a relation that says how two rules hold " +
        "together (contradiction, refinement, supersession: " +
        "relation_note_required). An agent's proposal is refused when 5 " +
        "proposals already wait at the section (relation_proposals_capped), " +
        "and when a person rejected the same edge for the same two texts " +
        "(relation_rejected). An existing edge is not set again (exists). To " +
        "change the note of an existing edge, use set_relation_note. " +
        "Between two sections in two different bundles that each hold only " +
        "for themselves (scope local), only the relation with the role " +
        "`related` is allowed (relation_between_local). " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        rel: z.string(),
        target: z.string(),
        // Stored with the edge since the edge note was added (before, the
        // parameter was dropped in silence and so removed).
        note: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await setRelationOp(ctx.fs, ctx.git, ctx.author, await safeIndex(ctx), ctx.actor, {
          file: args.file,
          section_id: args.section_id,
          rel: args.rel,
          target: args.target,
          ...(args.note !== undefined ? { note: args.note } : {}),
        });
        const text = result.exists
          ? `The edge ${result.rel} → ${result.target} exists already on ` +
            `${result.file}#${result.section_id}; nothing was written.`
          : `${result.file}#${result.section_id} —${result.rel}→ ${result.target} ` + `in commit ${result.commit}.`;
        return ok(text, { ...result });
      } catch (err) {
        noteRelatedMissing(ctx, err);
        return fail(err);
      }
    },
  );

  // C4 and C5 (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0): the
  // role is
  // `confirmer`, not `maintainer`, and only an open edge is decided.
  reg(
    "settle_relation",
    {
      title: "Decide a proposed edge or a wish to remove one",
      description:
        "Human only; needs the role confirmer in the bundle of `file`. An " +
        "open edge this section owns: a proposal (state: proposed), a wish " +
        "to remove a confirmed edge (state: removed), or a confirmation that " +
        "lapsed because one of the two texts changed. `decision: confirm` — " +
        "the edge becomes confirmed (with a role that binds it, for exactly " +
        "these two texts); a removal wish is turned down. `decision: reject` " +
        "— a proposal or a lapsed edge is dropped and the rejection kept, so " +
        "an agent does not propose it again for the same texts; a removal " +
        "wish is granted, the edge goes. A confirmed edge that holds is " +
        "refused (edge_not_open). Neither section is reopened, and only the " +
        "file of `file` is written. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        rel: z.string(),
        target: z.string(),
        decision: z.enum(["confirm", "reject"]),
      },
    },
    async (args) => {
      try {
        const result = await settleRelationOp(ctx.fs, ctx.git, ctx.author, await safeIndex(ctx), ctx.actor, {
          file: args.file,
          section_id: args.section_id,
          rel: args.rel,
          target: args.target,
          decision: args.decision,
        });
        return ok(
          `${result.file}#${result.section_id} —${result.rel}→ ${result.target}: ` +
            `${args.decision === "confirm" ? "confirmed" : "dropped"} in commit ${result.commit}.`,
          { ...result, decision: args.decision },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_relation_note",
    {
      title: "Set, change or remove the note of an edge",
      description:
        "The note of an edge this section owns: one line, at most 200 " +
        "characters, saying why the two sections belong together. `note: null` " +
        "or an empty string removes it. The edge's state stays as it is. The " +
        "note of a CONFIRMED edge is changed by a human only; an agent may " +
        "change the note of its own proposal. `reopen: true` sends both ends " +
        "back for review (default false: the note is not part of the reviewed " +
        "text, and whoever writes it has usually just read both sections). " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        rel: z.string(),
        target: z.string(),
        note: z.string().nullable(),
        reopen: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const result = await setRelationNoteOp(ctx.fs, ctx.git, ctx.author, await safeIndex(ctx), ctx.actor, {
          file: args.file,
          section_id: args.section_id,
          rel: args.rel,
          target: args.target,
          note: args.note,
          reopen: args.reopen ?? false,
        });
        const text = !result.commit
          ? `The note of ${result.rel} → ${result.target} is unchanged.`
          : `Note of ${result.rel} → ${result.target} on ` +
            `${result.file}#${result.section_id} saved (commit ${result.commit})` +
            (result.reopened ? "; both ends are back for review." : ".");
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "resolve_contradiction",
    {
      title: "Resolve a contradiction between two sections",
      description:
        "Human only. Replaces the contradiction edge between this section and " +
        "`other` (stored at either end) with its outcome, in one commit: " +
        "'exception' — the winner gets an exception edge to the loser and wins " +
        "where it applies (only from the specific to the general: the winner " +
        "must be allowed to point at the loser); 'supersede' — the loser becomes " +
        "superseded with the winner as successor; 'drop' — the edge was wrong; " +
        "'parallel' — both hold, each where it is meant to (two teams' own " +
        "rules), no precedence. " +
        "`winner` is 'this' or 'other' (not for drop or parallel). `note` (one line) says " +
        "what was decided. No section is reopened; the edge that records " +
        "the decision is bound to both texts and waits for a person again " +
        "when either changes. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        other: z.string(),
        outcome: z.enum(["exception", "supersede", "drop", "parallel"]),
        winner: z.enum(["this", "other"]).optional(),
        note: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await resolveContradictionOp(ctx.fs, ctx.git, ctx.author, await safeIndex(ctx), ctx.actor, {
          file: args.file,
          section_id: args.section_id,
          other: args.other,
          outcome: args.outcome,
          ...(args.winner ? { winner: args.winner } : {}),
          ...(args.note !== undefined ? { note: args.note } : {}),
        });
        return ok(
          `Contradiction resolved (${result.outcome}) in commit ${result.commit}; ` +
            `both sections are back for review.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "delete_relation",
    {
      title: "Remove a semantic edge",
      description:
        "Remove an edge this section owns. A mere proposal is dropped " +
        "outright. A confirmed edge becomes a removal wish (state: removed), " +
        "for every caller, until a person who may confirm settles it " +
        "(settle_relation), because a removed edge shrinks what autonomous " +
        "maintenance must look at. Derived edges (structural, mentions) " +
        "cannot be deleted this way. No section is reopened. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        rel: z.string(),
        target: z.string(),
      },
    },
    async (args) => {
      try {
        const result = await deleteRelationOp(ctx.fs, ctx.git, ctx.author, await safeIndex(ctx), ctx.actor, {
          file: args.file,
          section_id: args.section_id,
          rel: args.rel,
          target: args.target,
        });
        const still = result.edges.find((e) => e.type === result.rel && e.to === result.target);
        return ok(
          still
            ? `Marked ${result.rel} → ${result.target} removed on ` +
                `${result.file}#${result.section_id} (commit ${result.commit}). ` +
                `It disappears when a human confirms the section.`
            : `Removed ${result.rel} → ${result.target} from ` +
                `${result.file}#${result.section_id} (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );
}
