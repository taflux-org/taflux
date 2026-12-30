import {
  isFilteringSpace,
  type ModelDisclosure,
  modelDisclosureFor,
  type ReadableBundles,
} from "@taflux/knowledge-store";
import { type DeliveryRecord, type ModelFinding, modelFinding } from "../delivery.js";
import { loadTrustSpaces } from "../operations/search-index.js";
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
 * (concept, «Die Offenlegungsmatrix»). Read anew for every answer, so that a
 * level just lowered also holds in a running session, and from `ctx.fs`: the
 * endpoint without the folder of the knowledge base knows its trust space at
 * the start by name only (`inboxEndpointSpace`), and its level is in
 * `meta_files` of its database.
 *
 * Fail-closed: without a resolved space, without a policy that names it, and
 * when the policy cannot be read, the level is L0.
 */
export async function resolveDisclosure(ctx: ToolContext): Promise<ModelDisclosure> {
  const endpoint = ctx.trustSpace;
  // An unfiltered space never runs the checker. `modelDisclosureFor` would
  // answer L1 here, which combined with the unchecked count would report
  // "could not be determined" on every local delivery.
  if (!endpoint || !isFilteringSpace(endpoint)) return "L0";
  try {
    const policy = await loadTrustSpaces(ctx.fs);
    const space = policy.spaces.find((s) => s.name === endpoint.name);
    return space && isFilteringSpace(space) ? modelDisclosureFor(space) : "L0";
  } catch {
    return "L0";
  }
}
