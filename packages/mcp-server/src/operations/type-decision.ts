import {
  parseVocabulary,
  canonicalizeTerm,
  proposeTerm,
  addTermToVocabularyMarkdown,
  WriteRuleError,
  type FileSystemPort,
  type Vocabulary,
  type Actor,
  type TermProposal,
} from "@taflux/knowledge-store";
import type { EmbedderPort } from "@taflux/knowledge-store";
import { type TypeDecision } from "./create-section.js";
import {
  EMPTY_VOCABULARY,
  SCHEMA_VOCAB_PATH,
  type ExtraWrite,
} from "./write-path.js";

/**
 * The vocabulary protocol for an unknown type: the first write is refused with
 * similar terms, and the second carries a human's decision.
 */

/**
 * Raised when a write names an unknown term and no decision was given. Nothing
 * is written; the proposal lets the editor ask the human, and tells an agent
 * to stop rather than invent a term.
 */
export class VocabularyDecisionRequired extends WriteRuleError {
  constructor(public readonly proposal: TermProposal) {
    super(
      `type "${proposal.written}" is not in the curated vocabulary. ` +
        proposal.question +
        (proposal.known_terms.length
          ? ` Curated types: ${proposal.known_terms.join(", ")}.`
          : ` No curated types are defined in the vocabulary yet.`),
    );
    this.name = "VocabularyDecisionRequired";
  }
}

interface TypeDecisionResult {
  type: string;
  extra?: ExtraWrite;
  vocab?: Vocabulary;
}

/**
 * Resolves an unknown type with a human's decision, or raises the question.
 * `create_new` and `synonym_of` change the vocabulary and are human-only. The
 * changed `schema/vocabulary.md` is returned as an extra write, so the term and
 * its first use share one commit.
 */
export async function applyTypeDecision(
  fs: FileSystemPort,
  vocab: Vocabulary,
  written: string,
  decision: TypeDecision | undefined,
  actor: Actor,
  embedder: EmbedderPort | undefined,
): Promise<TypeDecisionResult> {
  if (!decision) {
    const proposal = await proposeTerm(vocab, "type", written, { embedder });
    throw new VocabularyDecisionRequired(proposal);
  }

  if (decision.kind === "use_existing") {
    const canonical = canonicalizeTerm(vocab, "type", decision.term);
    if (!canonical) {
      throw new WriteRuleError(
        `use_existing: "${decision.term}" is not in the curated type vocabulary`,
        { reason: "type_unknown", params: { term: String(decision.term) } },
      );
    }
    return { type: canonical };
  }

  if (actor !== "human") {
    throw new WriteRuleError(
      `only a human may change the curated vocabulary — an agent may propose ` +
        `"${written}" but not add it. Re-run with a human decision, or pick an ` +
        `existing type.`,
      { reason: "type_add_human_only", params: { term: written } },
    );
  }

  const current = (await fs.readFile(SCHEMA_VOCAB_PATH)) ?? EMPTY_VOCABULARY;

  if (decision.kind === "synonym_of") {
    const canonical = canonicalizeTerm(vocab, "type", decision.term);
    if (!canonical) {
      throw new WriteRuleError(
        `synonym_of: "${decision.term}" is not in the curated type vocabulary`,
        { reason: "type_unknown", params: { term: String(decision.term) } },
      );
    }
    const text = addTermToVocabularyMarkdown(current, {
      kind: "type",
      term: written,
      synonymOf: canonical,
      ...(decision.description ? { description: decision.description } : {}),
    });
    return {
      type: canonical,
      extra: { path: SCHEMA_VOCAB_PATH, text },
      vocab: parseVocabulary(text),
    };
  }

  const text = addTermToVocabularyMarkdown(current, {
    kind: "type",
    term: written.trim(),
    ...(decision.description ? { description: decision.description } : {}),
    ...(decision.default_tier ? { default_tier: decision.default_tier } : {}),
    ...(decision.default_review_interval
      ? { default_review_interval: decision.default_review_interval }
      : {}),
    ...(decision.curation_cap ? { curation_cap: decision.curation_cap } : {}),
  });
  return {
    type: written.trim(),
    extra: { path: SCHEMA_VOCAB_PATH, text },
    vocab: parseVocabulary(text),
  };
}
