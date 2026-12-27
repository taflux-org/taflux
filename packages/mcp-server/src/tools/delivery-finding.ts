import {
  isFilteringSpace,
  type ModelDisclosure,
  modelDisclosureFor,
  type ReadableBundles,
} from "@taflux/knowledge-store";
import { type DeliveryRecord, type ModelFinding, modelFinding } from "../delivery.js";
import type { ToolContext } from "./context.js";

/**
 * Counts what this space withheld from one search and renders the
 * model-visible part at the resolved disclosure level. Nothing about the
 * search is recorded (ADR 0112).
 */
export async function deliveryFinding(
  ctx: ToolContext,
  query: string,
  limit: number | undefined,
  mode: "permissive" | "strict",
  /** What the asking person may read: the counts say nothing about the rest. */
  readable: ReadableBundles,
): Promise<ModelFinding> {
  const record: DeliveryRecord = {
    count: ctx.spaces ? await ctx.spaces.withheldFor(query, limit, readable) : { withheld: 0, checked: false },
    // Only in strict mode. Permissive drops nothing but `blocked`, which is
    // invisible in every mode and therefore never reported.
    ...(mode === "strict" && ctx.spaces ? { trust: await ctx.spaces.trustWithheldFor(query, limit, readable) } : {}),
  };
  return modelFinding(record, await resolveDisclosure(ctx));
}

/**
 * The model-visible disclosure level, taken from the space's policy
 * (concept, «Die Offenlegungsmatrix»). Falls back to L0 without a resolved
 * space.
 */
export async function resolveDisclosure(ctx: ToolContext): Promise<ModelDisclosure> {
  const space = ctx.trustSpace;
  if (!space) return "L0";
  // An unfiltered space never runs the checker. `modelDisclosureFor` would
  // answer L1 here, which combined with the unchecked count would report
  // "could not be determined" on every local delivery.
  if (!isFilteringSpace(space)) return "L0";
  return modelDisclosureFor(space);
}
