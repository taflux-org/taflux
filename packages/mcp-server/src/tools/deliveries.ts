import { z } from "zod";
import { readDeliveries } from "../audit.js";
import type { ToolContext } from "./context.js";
import { ok, type RegisterTool } from "./result.js";

/** The deliveries view: what a delivery may have left out. */
export function registerDeliveryTools(
  reg: RegisterTool,
  ctx: ToolContext,
): void {
  // The deliveries view (§Punkt 8), without which a human could hardly reach an
  // L0 finding.
  //
  // It reads the audit log rather than process memory, because the interesting
  // deliveries come from the cloud endpoint, a different process writing to the
  // same log.
  reg(
    "list_deliveries",
    {
      title: "Deliveries",
      description:
        "Recent deliveries and what they may have left out, newest first. " +
        "Counts and reasons only, never the omitted content. It holds the " +
        "search queries of every person, so with sign-in only an admin " +
        "may read it (ADR 0014). Human-authenticated clients only.",
      inputSchema: {
        limit: z.number().int().min(1).max(200).optional(),
        days: z.number().int().min(1).max(90).optional(),
      },
    },
    async (args) => {
      if (!ctx.bundleRoot) {
        return ok("No audit log is configured for this endpoint.", {
          deliveries: [],
          available: false,
        });
      }
      const rows = await readDeliveries(
        ctx.bundleRoot,
        args.limit ?? 50,
        args.days ?? 7,
      );
      const flagged = rows.filter(
        (r) => r.withheld > 0 || r.trust_withheld > 0,
      );
      return ok(
        rows.length === 0
          ? "No deliveries recorded in this window."
          : `${rows.length} deliveries, ${flagged.length} with potential omissions. ` +
              `Figures are estimates from a relevance check — there may be more.`,
        {
          deliveries: rows,
          available: true,
          with_omissions: flagged.length,
        },
      );
    },
  );

  // App-only: it reports at L2 what the model channel may only learn at L0, so
  // it is not registered on model endpoints at all.
  reg(
    "get_delivery_status",
    {
      title: "Delivery status",
      description:
        "Look up what a delivery left out, by its delivery_id. Returns the " +
        "count and reason of potential omissions, never the omitted content. " +
        "Human-authenticated clients only.",
      inputSchema: { delivery_id: z.string().min(1) },
    },
    async (args) => {
      const record = ctx.deliveries?.get(args.delivery_id);
      if (!record && ctx.bundleRoot) {
        // Falls back to the log so deliveries from before a restart remain
        // available.
        const rows = await readDeliveries(ctx.bundleRoot, 200, 30);
        const found = rows.find((r) => r.delivery_id === args.delivery_id);
        if (found) {
          return ok(
            `Delivery ${found.delivery_id} — space "${found.space}", ` +
              `profile "${found.profile}": ${found.withheld} potential ` +
              `omission(s) (confidentiality)` +
              (found.trust_withheld
                ? `, ${found.trust_withheld} (trust)`
                : "") +
              `. Estimates from a relevance check — there may be more.`,
            {
              delivery_id: found.delivery_id,
              known: true,
              source: "audit_log",
              space: found.space,
              profile: found.profile,
              checked: true,
              withheld: found.withheld,
              trust_withheld: found.trust_withheld,
              reason: "confidentiality",
            },
          );
        }
      }
      if (!record) {
        // An unknown id most often means a restart, so it must not be reported
        // as "nothing was omitted".
        return ok(
          `Delivery ${args.delivery_id} is not in this server's memory. ` +
            `It may predate a restart; the durable record is the audit log.`,
          { delivery_id: args.delivery_id, known: false },
        );
      }
      // Counted later (Entscheid 24, 2026-11-20): a filtering endpoint waits
      // at most 2 s for the index service's count; when it came later, it
      // is in the endpoint's own database now. Taken over into the record.
      if (!record.count.checked && ctx.indexer?.answered) {
        const later = await ctx.indexer.answered(
          record.delivery_id,
          "confidentiality",
        );
        if (later?.checked) record.count = later;
      }
      const withheld = record.count.checked
        ? `${record.count.withheld} potential omission(s) (${record.reason})`
        : "could not be determined";
      return ok(
        `Delivery ${record.delivery_id} — space "${record.space}", ` +
          `profile "${record.profile}": ${withheld}.`,
        {
          delivery_id: record.delivery_id,
          known: true,
          space: record.space,
          profile: record.profile,
          checked: record.count.checked,
          ...(record.count.checked
            ? { withheld: record.count.withheld, reason: record.reason }
            : {}),
          session_deliveries_with_omissions:
            ctx.deliveries?.countWithOmissions() ?? 0,
        },
      );
    },
  );
}
