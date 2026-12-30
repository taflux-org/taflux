import type { ModelDisclosure, WithheldCount } from "@taflux/knowledge-store";

/**
 * Delivery findings (§Der Auslieferungsbefund): the answer to a search says
 * what may have been left out. The finding helps humans but can leak
 * information to models, and both read the same tool result. It is part of
 * the answer only and is recorded nowhere (ADR 0112).
 */

/** What the server counted for one search; never sent out in full. */
export interface DeliveryRecord {
  /**
   * What the space does not admit: too confidential, or only not confirmed
   * by a person yet (`unconfirmed`). Both governed by the disclosure level:
   * the second number, too, is about sections this endpoint does not hold.
   */
  count: WithheldCount;
  /**
   * Trust omissions, in the endpoint's own index: sections
   * `mode: "strict"` dropped for lacking a human
   * confirmation. Always disclosed in full and never summed with `count`, as
   * the sum would reveal the confidentiality count. Absent in permissive mode.
   */
  trust?: WithheldCount;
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
const CONSTANT_NOTE = "Searched in what this endpoint may read.";

/**
 * Added wherever a count is given. Counts come from a relevance estimate (the
 * same two-arm cut as `classify`) and can be too low.
 */
const VAGUENESS =
  "These figures are estimates from a relevance check, not a full count — " +
  "there may be further omissions it did not detect.";

/**
 * What was left out and why (L2), one sentence per reason. The reason tells
 * the person what to do: ask under the local profile, or have the section
 * confirmed.
 */
function reasonLines(confidential: number, unconfirmed: number): string {
  const lines: string[] = [];
  if (confidential > 0)
    lines.push(`${confidential} potential omission${confidential === 1 ? "" : "s"} (confidentiality).`);
  if (unconfirmed > 0) {
    const one = unconfirmed === 1;
    lines.push(
      `${unconfirmed} potential omission${one ? "" : "s"} (not confirmed): ` +
        `${one ? "this section is" : "these sections are"} not too confidential for this endpoint, but no ` +
        `person has confirmed ${one ? "it" : "them"} yet. Someone who may confirm there can do so in the editor.`,
    );
  }
  return lines.join(" ");
}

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
function trustFields(count: WithheldCount | undefined): Record<string, unknown> {
  if (!count?.checked || count.withheld === 0) return {};
  return { trust_omissions: count.withheld, trust_omissions_liftable: true };
}

/**
 * Renders the model-visible finding at a disclosure level
 * (concept, «Die Offenlegungsmatrix»):
 *
 * - L0: the constant sentence. Also what an endpoint gets when no
 *   filtering space is resolved (`resolveDisclosure`). Not the default of a
 *   filtering space: that is L2 (`modelDisclosureFor`, trust-spaces.ts).
 * - L1: additionally, that something may have been left out.
 * - L2: additionally, how many and why.
 *
 * The wording is hedged because counts are estimates.
 */
export function modelFinding(record: DeliveryRecord, disclosure: ModelDisclosure): ModelFinding {
  // The trust part does not depend on the level: the caller can reveal these
  // sections itself.
  const tLine = trustLine(record.trust);
  const tFields = trustFields(record.trust);
  const tail = tLine ? ` ${VAGUENESS}` : "";

  if (disclosure === "L0") {
    // Only the trust part varies, and it says nothing about the closed space.
    return {
      text: `${CONSTANT_NOTE}${tLine}${tail}`,
      structured: { ...tFields },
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
      structured: { omissions_checked: false, ...tFields },
    };
  }

  if (record.count.withheld === 0) {
    return {
      text: `${CONSTANT_NOTE}${tLine}${tail}`,
      structured: { omissions_checked: true, ...tFields },
    };
  }

  if (disclosure === "L1") {
    return {
      text:
        `${CONSTANT_NOTE} This answer may be incomplete: the knowledge base ` +
        `appears to hold material on this topic that this endpoint cannot ` +
        `reach. Please check, and consider asking again under the local ` +
        `profile for the full picture.${tLine} ${VAGUENESS}`,
      structured: {
        omissions_checked: true,
        possible_omissions: true,
        ...tFields,
      },
    };
  }

  const unconfirmed = record.count.unconfirmed ?? 0;
  const confidential = record.count.withheld - unconfirmed;
  return {
    text:
      `${CONSTANT_NOTE} ${reasonLines(confidential, unconfirmed)} ` +
      `This answer may be incomplete — please check, and ` +
      `consider asking again under the local profile for the full picture.` +
      `${tLine} ${VAGUENESS}`,
    structured: {
      omissions_checked: true,
      possible_omissions: true,
      ...(confidential > 0 ? { potential_omissions: confidential, omission_reason: "confidentiality" } : {}),
      ...(unconfirmed > 0 ? { unconfirmed_omissions: unconfirmed } : {}),
      ...tFields,
    },
  };
}
