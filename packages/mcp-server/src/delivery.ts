import { randomBytes } from "node:crypto";

import type { ModelDisclosure, WithheldCount } from "@taflux/knowledge-store";

/**
 * Delivery findings (§Der Auslieferungsbefund): every delivery gets an id and
 * possibly a finding about what was left out. The finding helps humans but can
 * leak information to models, and both read the same tool result.
 */

/** Why a section was left out. Mirrors `OmissionReason` in the registry. */
export type DeliveryReason = "confidentiality" | "contradiction";

/**
 * The id every delivery carries, including those that omitted nothing;
 * otherwise its presence alone would reveal an omission.
 */
export function newDeliveryId(): string {
  return `dlv-${randomBytes(6).toString("hex")}`;
}

/** What the server knows about one delivery; never sent out in full. */
export interface DeliveryRecord {
  delivery_id: string;
  /** The trust space the endpoint served. */
  space: string;
  /** `EndpointProfile.name`. */
  profile: string;
  reason: DeliveryReason;
  /** Confidentiality omissions, governed by the disclosure level. */
  count: WithheldCount;
  /**
   * Trust omissions: sections `mode: "strict"` dropped for lacking a human
   * confirmation. Always disclosed in full and never summed with `count`, as
   * the sum would reveal the confidentiality count. Absent in permissive mode.
   */
  trust?: WithheldCount;
  at: string;
}

/**
 * The model-visible part of a finding: `text` is appended to the text content,
 * `structured` merged into `structuredContent`. The same disclosure rules
 * apply to both.
 */
export interface ModelFinding {
  text: string;
  structured: Record<string, unknown>;
}

/** The sentence a model sees at L0, identical for every delivery. */
const CONSTANT_NOTE =
  "Delivery recorded. Ask a human-authenticated client for its status.";

/**
 * Added wherever a count is given. Counts come from a relevance estimate (the
 * same two-arm cut as `classify`) and can be too low.
 */
const VAGUENESS =
  "These figures are estimates from a relevance check, not a full count — " +
  "there may be further omissions it did not detect.";

/** The trust omission sentence, kept apart from the confidentiality one. */
function trustLine(count: WithheldCount | undefined): string {
  if (!count?.checked || count.withheld === 0) return "";
  const s = count.withheld === 1 ? "" : "s";
  return (
    ` Separately, ${count.withheld} potential omission${s} (trust): section${s} ` +
    `exist${count.withheld === 1 ? "s" : ""} that no human has confirmed, and ` +
    `strict mode excluded ${count.withheld === 1 ? "it" : "them"}. Re-run with ` +
    `mode "permissive" to include ${count.withheld === 1 ? "it" : "them"}.`
  );
}

/** The trust omission fields, kept apart from the confidentiality ones. */
function trustFields(
  count: WithheldCount | undefined,
): Record<string, unknown> {
  if (!count?.checked || count.withheld === 0) return {};
  return { trust_omissions: count.withheld, trust_omissions_liftable: true };
}

/**
 * Renders the model-visible finding at a disclosure level
 * (concept, «Die Offenlegungsmatrix»):
 *
 * - L0: the constant sentence and the id. Also what an endpoint gets when no
 *   filtering space is resolved (`resolveDisclosure`). Not the default of a
 *   filtering space: that is L2 (`modelDisclosureFor`, trust-spaces.ts).
 * - L1: additionally, that something may have been left out.
 * - L2: additionally, how many and why.
 *
 * The wording is hedged because counts are estimates.
 */
export function modelFinding(
  record: DeliveryRecord,
  disclosure: ModelDisclosure,
): ModelFinding {
  const base = { delivery_id: record.delivery_id };
  // The trust part does not depend on the level: the caller can reveal these
  // sections itself.
  const tLine = trustLine(record.trust);
  const tFields = trustFields(record.trust);
  const tail = tLine ? ` ${VAGUENESS}` : "";

  if (disclosure === "L0") {
    // Only the trust part varies, and it says nothing about the closed space.
    return {
      text: `${CONSTANT_NOTE}${tLine}${tail}`,
      structured: { ...base, ...tFields },
    };
  }

  // Above L0, a check that could not run is reported as such rather than as
  // "nothing omitted".
  if (!record.count.checked) {
    return {
      text:
        `${CONSTANT_NOTE} Whether anything relevant was left out could not be ` +
        `determined for this delivery — please treat the answer as possibly ` +
        `incomplete.${tLine}`,
      structured: { ...base, omissions_checked: false, ...tFields },
    };
  }

  if (record.count.withheld === 0) {
    return {
      text: `${CONSTANT_NOTE}${tLine}${tail}`,
      structured: { ...base, omissions_checked: true, ...tFields },
    };
  }

  const noun = record.reason === "contradiction" ? "contradiction" : "omission";
  const plural = record.count.withheld === 1 ? "" : "s";

  if (disclosure === "L1") {
    return {
      text:
        `${CONSTANT_NOTE} This answer may be incomplete: the knowledge base ` +
        `appears to hold material on this topic that this endpoint cannot ` +
        `reach. Please check, and consider asking again under the local ` +
        `profile for the full picture.${tLine} ${VAGUENESS}`,
      structured: {
        ...base,
        omissions_checked: true,
        possible_omissions: true,
        ...tFields,
      },
    };
  }

  return {
    text:
      `${CONSTANT_NOTE} ${record.count.withheld} potential ${noun}${plural} ` +
      `(${record.reason}). This answer may be incomplete — please check, and ` +
      `consider asking again under the local profile for the full picture.` +
      `${tLine} ${VAGUENESS}`,
    structured: {
      ...base,
      omissions_checked: true,
      possible_omissions: true,
      potential_omissions: record.count.withheld,
      omission_reason: record.reason,
      ...tFields,
    },
  };
}

/**
 * Bounded in-memory deliveries for `get_delivery_status`, newest last. Lost on
 * restart; older deliveries are looked up in the audit log.
 */
export class DeliveryLog {
  private readonly records: DeliveryRecord[] = [];

  constructor(private readonly limit = 200) {}

  record(entry: DeliveryRecord): void {
    this.records.push(entry);
    if (this.records.length > this.limit) this.records.shift();
  }

  get(id: string): DeliveryRecord | undefined {
    return this.records.find((r) => r.delivery_id === id);
  }

  /** Newest first. */
  recent(n = 20): DeliveryRecord[] {
    return this.records.slice(-n).reverse();
  }

  /**
   * How many deliveries in this session may have omitted something. For the
   * human channel only: it aggregates what L0 withholds from the model.
   */
  countWithOmissions(): number {
    return this.records.filter((r) => r.count.checked && r.count.withheld > 0)
      .length;
  }
}
