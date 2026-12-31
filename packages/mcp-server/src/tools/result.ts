import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type IndexPort, type PrecedenceNotHere, type QueryHit, TafluxError } from "@taflux/knowledge-store";
import { z } from "zod";
import {
  type PrecedenceEntry,
  type PrecedenceHidden,
  renderNotHere,
  renderPrecedence,
  renderPrecedenceHidden,
} from "../operations/precedence.js";
import { stateLine } from "../operations/read-sections.js";
import { type SectionView, VocabularyDecisionRequired } from "../operations.js";
import type { ToolContext } from "./context.js";

/** Shared helpers for the tool handlers: results, rendering, write context. */

/** `registerTool`, filtered by the endpoint profile (see registerTools). */
export type RegisterTool = McpServer["registerTool"];

export type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent: Record<string, unknown>;
  isError?: boolean;
};

export function ok(text: string, structured: Record<string, unknown>): ToolResult {
  return { content: [{ type: "text", text }], structuredContent: structured };
}

export function fail(err: unknown): ToolResult {
  const code = err instanceof TafluxError ? err.code : "error";
  const message = err instanceof Error ? err.message : String(err);
  // A vocabulary decision carries its near-miss evidence in structured form
  // so the editor can show a dialogue instead of the raw error.
  const proposal = err instanceof VocabularyDecisionRequired ? { vocabulary_proposal: err.proposal } : {};
  // `reason` and `params` let a human-facing client name the message in its
  // own language; the text the model reads is unchanged.
  const detail =
    err instanceof TafluxError && err.detail
      ? {
          reason: err.detail.reason,
          ...(err.detail.params ? { params: err.detail.params } : {}),
        }
      : {};
  return {
    content: [{ type: "text", text: `error (${code}): ${message}` }],
    structuredContent: { error: { code, message, ...detail }, ...proposal },
    isError: true,
  };
}

/** Restated write rules for the model to read (§2.4, §6.4). */
export const WRITE_RULES_NOTE =
  "Write rules enforced by taflux: write_section changes only the section body — " +
  "it never changes any governance axis. Trust is derived from human " +
  "confirmations of the exact text, so any rewrite leaves the section " +
  "unconfirmed until a person confirms it again. The agent can never confirm, " +
  "never lower a section's classification (raising is allowed), and never " +
  "reinterpret a current section as superseded or retired. New sections are " +
  "always unconfirmed and curation: human_only. " +
  "A link to a section in a text is stored as #sec-… (same note), " +
  "/path/note.md#sec-… (same bundle, from the bundle root) or " +
  "taflux://bnd_…/sec-… (another bundle). A link you write with a path from " +
  "the repository root, from the note's folder or by its id alone is " +
  "rewritten to that form; the answer lists it in rewritten_links. " +
  "To cite a source, put the footnote [^id] after the claim, where id is a " +
  "source of the note (read_note shows them under sources). For a new source " +
  "give it in `sources` with id, title and resource (a URL or a " +
  "description). taflux writes the footnote definition itself; do not write " +
  "one. Change a source with set_source.";

/**
 * New `sources` entries a write brings along (ADR 0100, point 5). A schema
 * of its own, shared by write_section and create_section, so both promise
 * the same.
 */
export const SOURCES_INPUT = z
  .array(
    z.object({
      id: z.string().describe("The footnote label: [^id] in the text. 1–64 characters, no spaces or brackets."),
      title: z.string().optional().describe("A short name of the source, one line."),
      resource: z.string().describe("A URL (http/https) or a description where to find it, one line."),
    }),
  )
  .max(20)
  .optional()
  .describe(
    "New sources the text cites with [^id]. Only for ids the note does not " +
      "have yet; an existing source is cited as it is. A source given here " +
      "must be cited in the text.",
  );

/** The rewritten links of a write, as a sentence for the answer text. */
export function rewrittenLinksLine(links: readonly { from: string; to: string }[]): string {
  return links.length === 0
    ? ""
    : ` Rewrote ${links.length} link(s): ${links.map((l) => `${l.from} → ${l.to}`).join(", ")}.`;
}

/** The new checksum after a change (ADR 0132), so the next one needs no reading in between. */
export function checksumLine(checksum: string | undefined): string {
  return checksum ? ` New checksum: ${checksum}.` : "";
}

/** One sentence on the footnote definitions a write wrote (ADR 0100), or "". */
export function footnotesLine(
  f: { inserted: string[]; replaced: string[]; removed: string[] } | undefined,
  added?: readonly string[],
): string {
  const parts: string[] = [];
  if (added && added.length > 0) parts.push(`added source(s) ${added.join(", ")}`);
  if (f?.inserted.length) parts.push(`wrote the footnote definition of ${f.inserted.join(", ")}`);
  if (f?.replaced.length) parts.push(`replaced the definition of ${f.replaced.join(", ")} by the one from its source`);
  if (f?.removed.length) parts.push(`removed definition(s) without a footnote: ${f.removed.join(", ")}`);
  return parts.length === 0 ? "" : ` Footnotes: ${parts.join("; ")}.`;
}

/**
 * The index for a write, or undefined if it cannot be built (e.g. embedder
 * down). Writes still commit; the index is derived and can be rebuilt.
 */
export async function safeIndex(ctx: ToolContext): Promise<IndexPort | undefined> {
  try {
    return await ctx.getIndex();
  } catch {
    return undefined;
  }
}

/**
 * The blind-write quarantine context, derived only from the endpoint profile:
 * set under write_only, undefined otherwise.
 *
 * buildServer requires TAFLUX_CLIENT_ID for write_only, so the fallback id
 * should never appear; if it does, it marks a mis-wired endpoint.
 */
export function quarantineFor(
  ctx: ToolContext,
): { clientId: string; editorBaseUrl?: string; newFileOnly?: boolean } | undefined {
  // An endpoint with an inbox repository: every new note in quarantine,
  // written once (Schritt 8).
  if (ctx.inbox) {
    return {
      clientId: ctx.inbox.clientId,
      newFileOnly: true,
      ...(ctx.editorBaseUrl ? { editorBaseUrl: ctx.editorBaseUrl } : {}),
    };
  }
  if (ctx.profile?.mode !== "write_only") return undefined;
  return {
    clientId: ctx.profile.clientId ?? "unknown-write-only-client",
    ...(ctx.editorBaseUrl ? { editorBaseUrl: ctx.editorBaseUrl } : {}),
  };
}

/** What an excerpt shows (ADR 0131), as the model reads it. */
const EXCERPT_FROM: Record<NonNullable<QueryHit["excerpt"]>["from"], string> = {
  match: "Excerpt where the words stand",
  start: "Beginning, no word found in the text",
  whole: "Whole text",
};

/** Render a search result as cited text naming each hit's (file, section_id). */
export function renderSearch(result: {
  hits: {
    file: string;
    section_id: string;
    title: string;
    length: number;
    excerpt?: QueryHit["excerpt"];
    body?: string;
    checksum?: string;
    state: QueryHit["state"];
    precedence?: PrecedenceEntry[];
    precedence_hidden?: PrecedenceHidden[];
    /** ADR 0114. */
    precedence_not_here?: PrecedenceNotHere;
  }[];
  trust_signal?: string;
  vector_incomplete?: true;
}): string {
  // ADR 0072: said also with no hit, where it matters most.
  const incomplete = result.vector_incomplete
    ? "(search by meaning did not compare every section in the folders; " +
      "something fitting may be missing — ask again with thorough: true)"
    : undefined;
  if (result.hits.length === 0) {
    return incomplete ? `No matching sections found.\n${incomplete}` : "No matching sections found.";
  }
  const lines: string[] = [];
  if (incomplete) lines.push(`${incomplete}\n`);
  if (result.trust_signal === "weak_match") {
    lines.push("(weak match — no reliable rule found; treat with caution)\n");
  }
  for (const h of result.hits) {
    lines.push(`- ${h.title} [${h.file}#${h.section_id}] (${stateLine(h.state)})`);
    if (h.body !== undefined) {
      lines.push(`  Whole text${h.checksum ? `, checksum ${h.checksum}` : ""}:`, `  ${h.body.trim()}`);
    } else if (h.excerpt) {
      lines.push(`  ${EXCERPT_FROM[h.excerpt.from]}, ${h.length} characters in all: ${h.excerpt.text}`);
    }
    if (h.precedence?.length) lines.push(renderPrecedence(h.precedence));
    if (h.precedence_hidden?.length) {
      lines.push(renderPrecedenceHidden(h.precedence_hidden));
    }
    if (h.precedence_not_here) lines.push(renderNotHere(h.precedence_not_here));
  }
  if (result.hits.some((h) => h.excerpt && h.excerpt.from !== "whole")) {
    lines.push("\nThese are excerpts. Read the sections you need with one call of read_sections before you answer.");
  }
  return lines.join("\n");
}

export function renderNote(file: string, sections: SectionView[]): string {
  const lines = [`# ${file}`, ""];
  for (const s of sections) {
    lines.push(`${"#".repeat(s.depth)} ${s.title} {#${s.id}}  [${s.state.validity}/${s.derived.trust}]`);
    if (s.body.trim()) lines.push("", s.body.trim());
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}
