import { CLASSIFICATION_ORDER, classificationRank, isClassification, TOP_CLASSIFICATION } from "./classification.js";
import { parseDocument } from "./markdown.js";
import type { Classification, SectionState } from "./types.js";

/**
 * Trust spaces (§Vertraulichkeits-Routing). A trust space is an index plus the
 * endpoints that use it, and it reaches only its own index.
 *
 *  - `classification` is an ordered scale on the knowledge: how much protection
 *    a section needs, not who may process it.
 *  - The mapping level → space → provider is a small customer policy. Changing
 *    a provider rebuilds one index and touches no section (hence no
 *    per-section provider allow-lists).
 *
 * Protection works by absence: a filtering space's index does not contain the
 * protected sections, so no number of retrieval calls can find them.
 */

/**
 * How much a space discloses about confidentiality omissions in the
 * model-visible channel: L0 nothing, L1 existence, L2 existence with reason.
 *
 * L2 is allowed on purpose (docs/technical/glossary/disclosure-level.md): requests that touch a
 * protected section without sharing a word with it end up in the open space,
 * and without a hint the user acts on an answer that looks complete. A small,
 * probeable count is the accepted price. L3 (ids) is not representable here.
 */
export type ModelDisclosure = "L0" | "L1" | "L2";

/**
 * Parses a disclosure value; `undefined` if unreadable. The caller maps an
 * unreadable value to L0, so a typo never makes an endpoint more talkative.
 */
export function parseDisclosure(value: unknown): ModelDisclosure | undefined {
  if (value === "L0" || value === "L1" || value === "L2") return value;
  return undefined;
}

export interface TrustSpace {
  /** Stable identifier used by TAFLUX_TRUST_SPACE and the index filename. */
  name: string;
  /** The highest classification this space's index admits. */
  max_classification: Classification;
  /** One line for humans; never load-bearing. */
  description?: string;
  /**
   * Model-visible disclosure for confidentiality omissions; see
   * `modelDisclosureFor` for the default. Ignored by unfiltered spaces.
   */
  disclosure?: ModelDisclosure;
  /**
   * Where this space's search may send candidate texts for re-ordering.
   * Absent means `local`. See
   * `spaceAllowsExternalReranker`.
   */
  reranker?: RerankerConsent;
  /**
   * Where the texts for the edge suggestions may go. Absent means `local`.
   * Counts only in a space that does not filter; see `spaceAllowsExternalLlm`.
   */
  llm?: LlmConsent;
  /**
   * Where the embedding model may stand. Absent means `local`. Counts only in
   * a space that does not filter; see `spaceAllowsExternalEmbedder`.
   */
  embedder?: EmbedderConsent;
  /**
   * What the endpoint of a filtering space may do (Entscheid 13, Schritt 11):
   * `write_only` (absent or unreadable) — it only writes into
   * its inbox repository and has no database; `read_write` — it also reads
   * its database of admitted sections. See `cloudAccessOf`.
   */
  cloud_access?: CloudAccess;
}

export type CloudAccess = "write_only" | "read_write";

/**
 * A space's cloud access; `write_only` unless it says `read_write` exactly.
 * A typo never opens the database to the cloud.
 */
export function cloudAccessOf(space: TrustSpace | undefined): CloudAccess {
  return space?.cloud_access === "read_write" ? "read_write" : "write_only";
}

/** Whether a space lets its search texts leave the machine for reranking. */
export type RerankerConsent = "local" | "external";

/**
 * Parses a reranker consent; `undefined` if unreadable. The caller maps an
 * unreadable value to `local`, so a typo never sends texts outside — the
 * same separation of "key missing" from "key unreadable" as for
 * `disclosure`, and in the same direction: towards the closed side.
 */
export function parseRerankerConsent(value: unknown): RerankerConsent | undefined {
  if (value === "local" || value === "external") return value;
  return undefined;
}

/**
 * Whether the operator may configure an external reranker (Cohere, Aleph
 * Alpha, …) for an endpoint serving this space. Only on an explicit
 * `reranker: external`: an external reranker reads the full text of every
 * candidate, and in the most closed space that is everything. There is no
 * default that opens it, for any space.
 */
export function spaceAllowsExternalReranker(space: TrustSpace | undefined): boolean {
  return space?.reranker === "external";
}

/** Whether a space lets the edge suggestions ask a model outside (ADR 0111). */
export type LlmConsent = "local" | "external";

/** As `parseRerankerConsent`: the caller maps an unreadable value to `local`. */
export function parseLlmConsent(value: unknown): LlmConsent | undefined {
  if (value === "local" || value === "external") return value;
  return undefined;
}

/**
 * Whether the language model of the edge suggestions may be one outside the
 * own network (ADR 0111). Only on an explicit `llm: external`, and only in
 * a space that does not filter: the model gets sections of every level and
 * unconfirmed text, without a check per text. In a filtering space the word
 * would promise a limit nobody enforces, so it opens nothing there.
 */
export function spaceAllowsExternalLlm(space: TrustSpace | undefined): boolean {
  return space !== undefined && space.llm === "external" && !isFilteringSpace(space);
}

/** Whether the knowledge base lets the embedding model stand at a provider (ADR 0120). */
export type EmbedderConsent = "local" | "external";

/** As `parseRerankerConsent`: the caller maps an unreadable value to `local`. */
export function parseEmbedderConsent(value: unknown): EmbedderConsent | undefined {
  if (value === "local" || value === "external") return value;
  return undefined;
}

/**
 * Whether the embedding model may be one outside the own network (ADR 0120).
 * Only on an explicit `embedder: external`, and only in a space that does not
 * filter: the model reads every section of every level, and every search
 * text. In a filtering space the word would promise a limit nobody enforces.
 */
export function spaceAllowsExternalEmbedder(space: TrustSpace | undefined): boolean {
  return space !== undefined && space.embedder === "external" && !isFilteringSpace(space);
}

export interface TrustSpacePolicy {
  /** Ordered most closed first. Never empty. */
  spaces: TrustSpace[];
}

/** The name of the implicit single space used when no policy is curated. */
export const DEFAULT_SPACE_NAME = "default";

/**
 * The default policy: one space containing everything, so nothing is omitted
 * unless a customer configures spaces.
 */
export function defaultTrustSpacePolicy(): TrustSpacePolicy {
  return {
    spaces: [
      {
        name: DEFAULT_SPACE_NAME,
        max_classification: TOP_CLASSIFICATION,
        description: "The single space: contains the whole working tree.",
      },
    ],
  };
}

/**
 * Whether the space filters, i.e. its ceiling is below `secret` (an "opener
 * space"). An unreadable ceiling counts as filtering.
 */
export function isFilteringSpace(space: TrustSpace): boolean {
  const rank = classificationRank(space.max_classification);
  return rank === undefined || rank < CLASSIFICATION_ORDER.length - 1;
}

/**
 * Whether an endpoint of this space may use outbound channels (web search, URL
 * fetch; M4b point 6). Only filtering spaces may: in the space holding
 * `secret`, the search query itself could leak what the model has read
 * (§Werkzeuge nach Modus), so the tool is absent rather than the query checked.
 *
 * Not simply `isFilteringSpace`, which treats an unreadable ceiling as
 * filtering; here an unreadable or unresolved space is refused.
 */
export function spaceAdmitsEgress(space: TrustSpace | undefined): boolean {
  if (space === undefined) return false;
  const ceiling = classificationRank(space.max_classification);
  if (ceiling === undefined) return false;
  return ceiling < CLASSIFICATION_ORDER.length - 1;
}

/**
 * What admission checks look at for one section. `classification_confirmed`
 * is not `trust` (see `isClassificationConfirmed`).
 */
export interface AdmissionInput {
  classification?: Classification | string | undefined;
  classification_confirmed?: boolean;
}

/**
 * Whether `space` admits a section. Fail-closed; a filtering space refuses a
 * section whose level is above its ceiling, missing or unknown (treated as
 * `secret`), or not yet human-confirmed. The most closed space admits
 * everything, so unsettled sections stay visible to the humans who settle them.
 */
export function spaceAdmits(space: TrustSpace, section: AdmissionInput): boolean {
  const ceiling = classificationRank(space.max_classification);
  // A broken policy row admits nothing.
  if (ceiling === undefined) return false;
  if (!isFilteringSpace(space)) return true;

  const level = classificationRank(section.classification);
  if (level === undefined) return false;
  if (level > ceiling) return false;
  return section.classification_confirmed === true;
}

/**
 * Whether the section's level alone would let it into `space`. For the
 * reason of a left-out section, never for admission (`spaceAdmits`): a
 * section left out although its level fits only lacks a confirmation. An
 * unknown level or a broken ceiling does not fit, so the reason given is
 * then confidentiality.
 */
export function levelFitsSpace(space: TrustSpace, section: Pick<AdmissionInput, "classification">): boolean {
  const ceiling = classificationRank(space.max_classification);
  const level = classificationRank(section.classification);
  return ceiling !== undefined && level !== undefined && level <= ceiling;
}

/**
 * Whether a human has settled the section's classification (M4b, question 1).
 *
 * Separate from `trust`, which is about the content: re-opening a section for
 * rewording must not drop it from the cloud index, and a changed level must
 * not ship on an old content confirmation. `classification_confirmed_at` is
 * written only by a human act and never inherited from `defaults`.
 */
export function isClassificationConfirmed(state: Pick<SectionState, "classification_confirmed_at">): boolean {
  const at = state.classification_confirmed_at;
  return typeof at === "string" && at.trim() !== "";
}

/**
 * The classification to apply: the highest of the stored level and every
 * pending proposed level. So a proposed raise protects immediately, while a
 * human can still reverse it. Proposed lowerings have no effect until settled.
 * An unreadable proposal counts as `secret`.
 */
export function effectiveClassification(
  state: Pick<SectionState, "classification" | "proposed_changes">,
): Classification | string | undefined {
  let level: Classification | string | undefined = state.classification;
  let rank = classificationRank(level);
  for (const p of state.proposed_changes ?? []) {
    if (p.key !== "classification") continue;
    const asked = classificationRank(p.to);
    if (asked === undefined) return TOP_CLASSIFICATION;
    if (rank === undefined || asked > rank) {
      level = p.to;
      rank = asked;
    }
  }
  return level;
}

/** Whether a proposal about the section's level awaits a human answer. */
export function hasPendingClassificationProposal(state: Pick<SectionState, "proposed_changes">): boolean {
  return (state.proposed_changes ?? []).some((p) => p.key === "classification");
}

/**
 * The `spaceAdmits` input for a stored section, with pending proposals folded
 * in (keeping `spaceAdmits` itself unchanged). Both effects are
 * fail-closed: the level is `effectiveClassification`, and a pending level
 * proposal counts as unconfirmed, so filtering spaces omit the section until a
 * person answers in the most closed space.
 */
export function admissionInputFor(
  state: Pick<SectionState, "classification" | "classification_confirmed_at" | "proposed_changes">,
): AdmissionInput {
  return {
    classification: effectiveClassification(state),
    classification_confirmed: isClassificationConfirmed(state) && !hasPendingClassificationProposal(state),
  };
}

/** The most closed space: the fail-closed answer to every unresolved question. */
export function mostClosedSpace(policy: TrustSpacePolicy): TrustSpace {
  return policy.spaces[0] as TrustSpace;
}

/** The most open space; never a fallback. */
export function mostOpenSpace(policy: TrustSpacePolicy): TrustSpace {
  return policy.spaces[policy.spaces.length - 1] as TrustSpace;
}

/**
 * Resolves a space by name. Unknown or missing names yield the most closed
 * space: a typo costs reach, not confidentiality.
 */
export function resolveTrustSpace(policy: TrustSpacePolicy, name: string | undefined): TrustSpace {
  if (!name) return mostClosedSpace(policy);
  return policy.spaces.find((s) => s.name === name.trim()) ?? mostClosedSpace(policy);
}

/** True when `name` names a space in the policy. */
export function hasTrustSpace(policy: TrustSpacePolicy, name: string): boolean {
  return policy.spaces.some((s) => s.name === name.trim());
}

/**
 * The most open space whose ceiling admits this level: the `classify` answer.
 * A routing hint, not the boundary itself. Unknown levels yield the most
 * closed space. Confirmation does not matter here, only the level.
 */
export function spaceForClassification(policy: TrustSpacePolicy, classification: unknown): TrustSpace {
  if (!isClassification(classification)) return mostClosedSpace(policy);
  for (let i = policy.spaces.length - 1; i >= 0; i--) {
    const space = policy.spaces[i] as TrustSpace;
    const ceiling = classificationRank(space.max_classification);
    if (ceiling !== undefined && (classificationRank(classification) as number) <= ceiling) {
      return space;
    }
  }
  return mostClosedSpace(policy);
}

/**
 * The model-visible disclosure level for confidentiality omissions, derived
 * from the space alone.
 *
 * There is deliberately no per-bundle setting: the disclosure concerns an
 * answer, and choosing it by the bundles that were hit would derive it from
 * exactly the information it protects.
 */
export function modelDisclosureFor(space: TrustSpace): ModelDisclosure {
  // Unfiltered spaces omit nothing for confidentiality.
  if (!isFilteringSpace(space)) return "L1";
  return space.disclosure ?? DEFAULT_DISCLOSURE;
}

/**
 * Disclosure of a filtering space without an explicit setting. L2, because
 * users should know an answer may be incomplete and why; installations where
 * existence alone is secret (e.g. professional secrecy) set `disclosure: L0`.
 */
const DEFAULT_DISCLOSURE: ModelDisclosure = "L2";

/** The curated space policy; see `parseTrustSpaces`. */
export const TRUST_SPACES_PATH = "schema/trust-spaces.md";

/**
 * Reads the space policy from the `schema/trust-spaces.md` frontmatter:
 *
 *   ---
 *   type: schema
 *   trust_spaces:
 *     - name: local
 *       max_classification: secret
 *       description: In-house model. Holds everything.
 *       llm: external        # optional; edge suggestions, ADR 0111
 *       embedder: external   # optional; embedding model, ADR 0120
 *     - name: cloud
 *       max_classification: internal
 *       disclosure: L1
 *       reranker: external   # optional; absent or unreadable means local
 *       cloud_access: read_write  # optional; absent or unreadable: write_only
 *   ---
 *
 * Which spaces exist is governance and lives here, versioned in the repository
 * (M4b, question 2). Which space an endpoint serves is operations and lives in
 * `TAFLUX_TRUST_SPACE`.
 *
 * A missing file yields the default policy. Unreadable rows are dropped rather
 * than admitted at a guessed level; an empty result yields the default policy.
 */
export function parseTrustSpaces(markdown: string | null | undefined): TrustSpacePolicy {
  if (!markdown || markdown.trim() === "") return defaultTrustSpacePolicy();

  let raw: unknown;
  try {
    raw = parseDocument(markdown).frontmatter.trust_spaces;
  } catch {
    // A broken policy document must not open anything up.
    return defaultTrustSpacePolicy();
  }
  if (!Array.isArray(raw)) return defaultTrustSpacePolicy();

  const seen = new Set<string>();
  const spaces: TrustSpace[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (name === "" || seen.has(name)) continue;
    const max = row.max_classification;
    if (!isClassification(max)) continue;
    const space: TrustSpace = { name, max_classification: max };
    if (typeof row.description === "string") {
      space.description = row.description;
    }
    // An unreadable value means L0; only an absent key takes the (more
    // talkative) default.
    const disclosure = parseDisclosure(row.disclosure);
    if (disclosure) {
      space.disclosure = disclosure;
    } else if (row.disclosure !== undefined) {
      space.disclosure = "L0";
    }
    // Same separation: unreadable means `local`, never `external`.
    const reranker = parseRerankerConsent(row.reranker);
    if (reranker) {
      space.reranker = reranker;
    } else if (row.reranker !== undefined) {
      space.reranker = "local";
    }
    // The same for the language model of the edge suggestions.
    const llm = parseLlmConsent(row.llm);
    if (llm) {
      space.llm = llm;
    } else if (row.llm !== undefined) {
      space.llm = "local";
    }
    // And for the embedding model.
    const embedder = parseEmbedderConsent(row.embedder);
    if (embedder) {
      space.embedder = embedder;
    } else if (row.embedder !== undefined) {
      space.embedder = "local";
    }
    // Same direction: unreadable means write_only.
    if (row.cloud_access === "read_write") {
      space.cloud_access = "read_write";
    } else if (row.cloud_access !== undefined) {
      space.cloud_access = "write_only";
    }
    seen.add(name);
    spaces.push(space);
  }
  if (spaces.length === 0) return defaultTrustSpacePolicy();

  // Most closed first, stable within a level so a curated order survives.
  spaces.sort(
    (a, b) =>
      (classificationRank(b.max_classification) as number) - (classificationRank(a.max_classification) as number),
  );
  return { spaces };
}

/** Serialises a policy (for tests and fixtures; normally hand-written). */
export function serializeTrustSpaces(policy: TrustSpacePolicy): string {
  const rows = policy.spaces
    .map((s) => {
      const lines = [`    - name: ${s.name}`, `      max_classification: ${s.max_classification}`];
      if (s.description) {
        lines.push(`      description: ${JSON.stringify(s.description)}`);
      }
      if (s.disclosure) lines.push(`      disclosure: ${s.disclosure}`);
      if (s.reranker) lines.push(`      reranker: ${s.reranker}`);
      if (s.llm) lines.push(`      llm: ${s.llm}`);
      if (s.embedder) lines.push(`      embedder: ${s.embedder}`);
      return lines.join("\n");
    })
    .join("\n");
  return [
    "---",
    "type: schema",
    "trust_spaces:",
    rows.replace(/^ {4}/gm, "  "),
    "---",
    "",
    "## Trust spaces",
    "",
    "Which spaces exist and how far each one's index reaches. Which space a",
    "given endpoint serves is an operational decision and lives in",
    "`TAFLUX_TRUST_SPACE`, not here.",
    "",
  ].join("\n");
}
