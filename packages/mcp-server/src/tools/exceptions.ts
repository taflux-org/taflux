import { z } from "zod";

import { attributionFor } from "../attribution.js";
import { readableBundlesFor } from "@taflux/knowledge-store";

import { loadBundleMap } from "../bundle-registry.js";
import {
  decideExceptionOp,
  LAPSED_EXCEPTIONS_MAX,
  listExceptionRequestsOp,
  listLapsedExceptionsOp,
  requestExceptionOp,
} from "../operations/exceptions.js";
import { askerOf, type ToolContext } from "./context.js";
import { fail, ok, safeIndex, WRITE_RULES_NOTE, type RegisterTool } from "./result.js";

/**
 * An exception across bundles with request and approval (ADR 0047,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-d3c7f81). Three tools,
 * people only. No input names an approval entry: the server writes those
 * itself, with the person of the call — signed in, or the single person
 * (ADR 0016) — (docs/arbeitsweise.md#tfx-4f13e81).
 */
export function registerExceptionTools(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "request_exception",
    {
      title: "Ask for an exception from a rule in another bundle",
      description:
        "Human only, with a person (signed in, or the single-person mode); " +
        "needs maintainer and confirmer in the bundle of " +
        "`file`. Section `section_id` of `file` is to hold instead of the rule " +
        "`target` (`bnd_…:sec-…`) in another bundle. `note` (one line, " +
        "required) says why; those who decide read it. Whoever may confirm in " +
        "the rule's bundle then sees the title, text and level of this one " +
        "section, the name of its bundle, who asked and why — not its path, " +
        "nothing else of this bundle. A secret section cannot be asked for. " +
        "Until someone approves, the rule holds; the request blocks nothing. " +
        "Withdraw it by removing the edge (delete_relation). " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        target: z.string(),
        note: z.string(),
      },
    },
    async (args) => {
      try {
        const result = await requestExceptionOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          args,
        );
        return ok(
          `${result.file}#${result.section_id} —${result.rel}→ ${result.target}: ` +
            `asked for in commit ${result.commit}; the rule holds until someone approves.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "list_exception_requests",
    {
      title: "Requests for an exception from rules you may confirm",
      description:
        "Human only. The requests for an exception from a rule in a bundle " +
        "where you may confirm: of each, the one section asking (title, " +
        "text, level), its bundle, who asked and why, the rule, the status " +
        "(requested, approved, lapsed — a text changed since the approval — " +
        "or rejected), the rule's title and text, and the two fingerprints to " +
        "pass to decide_exception. " +
        "This is text from a bundle you may not read, shown to you to decide; " +
        "each showing is recorded in the audit log. With `count_only` only " +
        "`waiting`, the number asked for or lapsed: no item, nothing shown, " +
        "nothing recorded. Read-only.",
      inputSchema: { count_only: z.boolean().optional() },
    },
    async (args) => {
      try {
        const shape = ctx.profile;
        const result = await listExceptionRequestsOp(ctx.fs, askerOf(ctx), {
          index: await safeIndex(ctx),
          directory: ctx.directory,
          ...(args.count_only === true ? { countOnly: true } : {}),
          onShown: async (shown) => {
            if (shown.length === 0) return;
            const at = new Date().toISOString();
            for (const s of shown) {
              await ctx.audit?.append({
                kind: "exception_shown",
                at,
                exception: s.exception,
                target: s.target,
                profile: shape?.mode ?? "read_write",
                space: ctx.trustSpace?.name ?? "",
              });
            }
            const person = ctx.person;
            if (!person) return;
            const attribution = await attributionFor(ctx.fs, person).catch(() => undefined);
            if (attribution?.auditPerson !== "changes") return;
            for (const s of shown) {
              await ctx.personAudit?.append(
                { kind: "exception_shown", at, person: person.id, ...s },
                attribution.auditRetentionMonths,
              );
            }
          },
        });
        return ok(
          `${result.items.length} request(s); ${result.waiting} wait for a decision.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "decide_exception",
    {
      title: "Approve or reject a request for an exception",
      description:
        "Human only, with a person (signed in, or the single-person mode); " +
        "needs confirmer in the bundle of `target`. " +
        "`exception` and `target` as list_exception_requests gives them; " +
        "`seen_s` and `seen_t` the fingerprints you saw (refused with " +
        "exception_request_changed if either text has changed since). " +
        "`approve`: the exception holds for exactly these two texts; it " +
        "lapses when either changes. `reject` needs `note`, the reason the " +
        "project reads; it also takes back an approval. In a bundle with " +
        "four eyes, whoever asked does not approve. Writes only this entry. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        exception: z.string(),
        target: z.string(),
        decision: z.enum(["approve", "reject"]),
        seen_s: z.string(),
        seen_t: z.string(),
        note: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await decideExceptionOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor,
          ctx.person,
          {
            exception: args.exception,
            target: args.target,
            decision: args.decision,
            seen_s: args.seen_s,
            seen_t: args.seen_t,
            ...(args.note !== undefined ? { note: args.note } : {}),
          },
        );
        return ok(
          `${result.exception} → ${result.target}: ${result.status} (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "list_lapsed_exceptions",
    {
      title: "Exceptions of your bundles that no longer hold",
      description:
        "For the editor only. The exceptions from rules in other bundles, " +
        "stored in files where you hold the role confirmer, that no longer " +
        "hold: lapsed (a text changed since the approval) or rejected (with " +
        "the reason given there, not who gave it). An open request is not " +
        "listed. The rule is named by its address, its title only if you may " +
        "read it. `total` counts all of them; `limit` " +
        `(at most ${LAPSED_EXCEPTIONS_MAX}) and \`offset\` give one page. ` +
        "Ask again with request_exception, or remove the edge. Read-only.",
      inputSchema: {
        limit: z.number().int().min(1).max(LAPSED_EXCEPTIONS_MAX).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async (args) => {
      try {
        const map = await loadBundleMap(ctx.fs);
        const readable = [...readableBundlesFor(map, askerOf(ctx)).ids, ""];
        const result = await listLapsedExceptionsOp(
          ctx.fs,
          ctx.actor,
          {
            readable,
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.offset !== undefined ? { offset: args.offset } : {}),
          },
          { index: await safeIndex(ctx), directory: ctx.directory },
        );
        return ok(`${result.total} exception(s) no longer hold.`, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
