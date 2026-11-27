import {
  type ModelDisclosure,
  isFilteringSpace,
  modelDisclosureFor,
} from "@taflux/knowledge-store";
import { PROFILES } from "../tool-registry.js";
import {
  modelFinding,
  newDeliveryId,
  type DeliveryRecord,
  type ModelFinding,
} from "../delivery.js";
import type { ToolContext } from "./context.js";

/**
 * Mints a delivery, counts what this space withheld and records it in full,
 * then renders the model-visible part at the resolved disclosure level. The
 * log and the human channel therefore always hold the complete finding,
 * whatever the model was told.
 */
export async function deliveryFinding(
  ctx: ToolContext,
  query: string,
  limit: number | undefined,
  mode: "permissive" | "strict",
): Promise<ModelFinding> {
  const deliveryId = newDeliveryId();
  // Logged first so a crash during the check cannot leave omission lines
  // without their delivery.
  await ctx.audit?.append({
    kind: "delivery",
    delivery_id: deliveryId,
    at: new Date().toISOString(),
    profile: ctx.profile?.name ?? PROFILES.read_write.name,
    space: ctx.trustSpace?.name ?? "(unresolved)",
    query,
    mode,
  });
  const record: DeliveryRecord = {
    delivery_id: deliveryId,
    space: ctx.trustSpace?.name ?? "(unresolved)",
    profile: ctx.profile?.name ?? PROFILES.read_write.name,
    reason: "confidentiality",
    count: ctx.spaces
      ? await ctx.spaces.withheldFor(query, limit, deliveryId)
      : { withheld: 0, checked: false },
    // Only in strict mode. Permissive drops nothing but `blocked`, which is
    // invisible in every mode and therefore never reported.
    ...(mode === "strict" && ctx.spaces
      ? { trust: await ctx.spaces.trustWithheldFor(query, limit, deliveryId) }
      : {}),
    at: new Date().toISOString(),
  };
  ctx.deliveries?.record(record);
  return modelFinding(record, await resolveDisclosure(ctx));
}

/**
 * The model-visible disclosure level, taken from the space's policy
 * (concept, «Die Offenlegungsmatrix»). Falls back to L0 without a resolved
 * space.
 */
async function resolveDisclosure(ctx: ToolContext): Promise<ModelDisclosure> {
  const space = ctx.trustSpace;
  if (!space) return "L0";
  // An unfiltered space never runs the checker. `modelDisclosureFor` would
  // answer L1 here, which combined with the unchecked count would report
  // "could not be determined" on every local delivery.
  if (!isFilteringSpace(space)) return "L0";
  return modelDisclosureFor(space);
}
