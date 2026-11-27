import { createHash } from "node:crypto";
import { Document } from "yaml";

import type {
  Classification,
  SourceEntry,
  SectionState,
  Tier,
  Vocabulary,
} from "./types.js";
import { WriteRuleError } from "./ports.js";
import { parseDocument, listSections } from "./markdown.js";
import { canonicalizeTerm, defaultTierForType } from "./vocabulary.js";
import { sameTitle } from "./create-file.js";

/**
 * Import (§M3): prepares a markdown file from outside the bundle as taflux
 * notes, one per heading, each with seeded governance axes.
 *
 *  1. **Nothing imported is reviewed.** Every note starts `trust: unconfirmed`
 *     and `curation: human_only`, whoever runs the import.
 *  2. **Nothing is invented.** An uncurated type becomes the placeholder
 *     `unknown_type`, and uncurated tags are dropped and reported; naming
 *     things is left to human curation.
 *
 * Pure text in, text out; the caller mints ids, builds the sidecar and commits.
 */

/** The placeholder type for content nobody has classified yet. */
export const IMPORT_FALLBACK_TYPE = "unknown_type";

export interface ImportOptions {
  /** Raw text of the incoming file. */
  markdown: string;
  vocabulary: Vocabulary;
  /** Overrides the source's frontmatter type when given. */
  type?: string;
  /** Fallback title when the source has neither frontmatter title nor heading. */
  fallbackTitle?: string;
  /**
   * A stable id of the source document (DMS id, ticket number, batch hash).
   * Never a file path: paths often contain personal names, and the history is
   * never rewritten.
   */
  documentId?: string;
  /** The source's own version or revision label, when it has one. */
  revision?: string;
}

export interface ImportPlan {
  /** OKF-valid markdown, ready for normalizeIds. */
  markdown: string;
  title: string;
  type: string;
  /** True when no curated type applied and the placeholder was used. */
  usedFallbackType: boolean;
  /** The tier every imported note gets, from the type vocabulary. */
  tier?: Tier;
  /** Uncurated source tags; not written, but reported to the user. */
  droppedTags: string[];
  /** True when loose text before the first heading was given a note of its own. */
  wrappedPreamble: boolean;
  /** Document id, revision and a hash over the extracted text. Never a path. */
  /**
   * The file-level `sources` entry: document id, version and a hash over the
   * extracted text under `taflux`. Never a path.
   */
  provenance: SourceEntry;
}

export function planImport(opts: ImportOptions): ImportPlan {
  if (opts.markdown.trim() === "") {
    throw new WriteRuleError("import: the file is empty", {
      reason: "import_empty",
    });
  }

  const source = parseDocument(opts.markdown);
  const headings = listSections(source);

  const frontmatterType = source.frontmatter["type"];
  const written =
    opts.type ??
    (typeof frontmatterType === "string" ? frontmatterType : undefined);
  const canonical = written
    ? canonicalizeTerm(opts.vocabulary, "type", written)
    : undefined;
  const usedFallbackType = canonical === undefined;
  const type = canonical ?? IMPORT_FALLBACK_TYPE;

  const frontmatterTitle = source.frontmatter["title"];
  const title =
    (typeof frontmatterTitle === "string" ? frontmatterTitle.trim() : "") ||
    headings.find((s) => s.depth === 1)?.title ||
    headings[0]?.title ||
    opts.fallbackTitle?.trim() ||
    "Untitled";

  const { kept: keptTags, dropped: droppedTags } = partitionTags(
    source.frontmatter["tags"],
    opts.vocabulary,
  );

  const body = stripFrontmatter(opts.markdown).replace(/^\s+/, "");
  const firstHeading = body.search(/^\s{0,3}#{1,6}\s/m);
  const preamble = firstHeading < 0 ? body : body.slice(0, firstHeading);
  const rest = firstHeading < 0 ? "" : body.slice(firstHeading);

  // Text before the first heading gets a section of its own (the file title,
  // at the document's first heading level); otherwise it would be
  // unaddressable and could not be cited, reviewed or superseded.
  const wrappedPreamble = preamble.trim() !== "";
  const openingLevel =
    headings.length > 0 ? Math.max(1, headings[0]!.depth) : 1;
  const opening = wrappedPreamble
    ? `${"#".repeat(openingLevel)} ${title}\n\n${preamble.trim()}\n\n`
    : "";

  // Provenance goes into `sources` with the header the write path composes.
  // The title is stored only where it says more than the first heading
  // (2026-11-14, the rule of `create_section`): taken from the h1, or
  // wrapped around the preamble as its heading, it would only repeat it on
  // every listing. A frontmatter title of its own is kept as the source has
  // it; the result still reports `title`.
  const firstOwnHeading = wrappedPreamble ? title : headings[0]?.title;
  const front: Record<string, unknown> = { type };
  if (noteTitleKept(title, firstOwnHeading)) front["title"] = title;
  if (keptTags.length) front["tags"] = keptTags;
  const yamlText = new Document(front).toString().trimEnd();
  const markdown = `---\n${yamlText}\n---\n\n${opening}${rest}`;

  const plan: ImportPlan = {
    markdown: markdown.replace(/\s*$/, "\n"),
    title,
    type,
    usedFallbackType,
    droppedTags,
    wrappedPreamble,
    provenance: importProvenance({
      markdown: opts.markdown,
      ...(opts.documentId ? { documentId: opts.documentId } : {}),
      ...(opts.revision ? { revision: opts.revision } : {}),
    }),
  };
  // An unclassified import must not carry weight.
  const tier = usedFallbackType
    ? ("informational" as Tier)
    : defaultTierForType(opts.vocabulary, type);
  if (tier) plan.tier = tier;
  return plan;
}

/**
 * The provenance of an import: document, revision and a hash of the text, so a
 * later run can detect changes without keeping a copy. Without a given
 * document id, one is derived from the content hash.
 */
export function importProvenance(args: {
  markdown: string;
  documentId?: string;
  revision?: string;
}): SourceEntry {
  const contentHash = createHash("sha256").update(args.markdown).digest("hex");
  const doc = args.documentId?.trim() || `doc_${contentHash.slice(0, 12)}`;
  const version = args.revision?.trim();
  return {
    id: `src-${contentHash.slice(0, 6)}`,
    // A descriptor, never the source path (OKF §5.1 allows a scope descriptor).
    resource: `imported document ${doc}${version ? ` (${version})` : ""}`,
    taflux: {
      doc,
      ...(version ? { version } : {}),
      hash: `sha256:${contentHash}`,
    },
  };
}

/**
 * The state line of an imported section. Classification, tier and curation
 * are written out (E11); `sources` points at the import's `sources` entry.
 */
export function importedSectionState(args: {
  id: string;
  type: string;
  classification: Classification;
  tier: Tier;
  sourceId?: string;
}): SectionState {
  return {
    id: args.id,
    type: args.type,
    validity: "current",
    tier: args.tier,
    classification: args.classification,
    curation: "human_only",
    // Keeps bulk imports out of the proactive review queue until retrieval
    // surfaces one of their sections, so they do not bury hand-written ones.
    origin: "import",
    ...(args.sourceId ? { sources: [args.sourceId] } : {}),
  };
}

/** Splits source tags into curated (canonicalised, deduplicated) and dropped. */
function partitionTags(
  tags: unknown,
  vocabulary: Vocabulary,
): { kept: string[]; dropped: string[] } {
  const rawTags = Array.isArray(tags)
    ? tags.filter((t): t is string => typeof t === "string")
    : [];
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const tag of rawTags) {
    const canonical = canonicalizeTerm(vocabulary, "tag", tag);
    if (canonical) {
      if (!kept.includes(canonical)) kept.push(canonical);
    } else if (!dropped.includes(tag)) {
      dropped.push(tag);
    }
  }
  return { kept, dropped };
}

function stripFrontmatter(markdown: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(markdown);
  return m ? markdown.slice(m[0].length) : markdown;
}

/** Whether an imported title says more than the note's first heading. */
function noteTitleKept(
  title: string,
  firstHeading: string | undefined,
): boolean {
  return firstHeading === undefined || !sameTitle(title, firstHeading);
}
