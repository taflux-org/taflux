import {
  type IndexPort,
  isFilteringSpace,
  type ModelDisclosure,
  modelDisclosureFor,
  type PrecedenceNotHere,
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

/**
 * At which hits, or sections read, this endpoint lacks an exception or a contradiction (ADR
 * 0114). The index service has written no more than the disclosure level
 * allows; the level is applied here again, so that a level just lowered
 * holds before the index service has read the commit. A list that cannot
 * be read (an index service of an older version) gives no hint, as before.
 */
export async function notHereAt(
  ctx: ToolContext,
  index: IndexPort,
  hits: readonly { file: string; section_id: string }[],
): Promise<Map<string, PrecedenceNotHere>> {
  const level = await resolveDisclosure(ctx);
  if (level === "L0" || !index.precedenceNotHere) return new Map();
  const found = await index.precedenceNotHere(hits).catch(() => new Map<string, PrecedenceNotHere>());
  return level === "L1" ? new Map([...found.keys()].map((key) => [key, {}])) : found;
}
