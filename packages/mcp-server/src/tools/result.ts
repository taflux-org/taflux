import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type IndexPort, TafluxError } from "@taflux/knowledge-store";
import {
  type PrecedenceEntry,
  type PrecedenceHidden,
  renderPrecedence,
  renderPrecedenceHidden,
} from "../operations/precedence.js";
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
  "rewritten to that form; the answer lists it in rewritten_links.";

/** The rewritten links of a write, as a sentence for the answer text. */
export function rewrittenLinksLine(links: readonly { from: string; to: string }[]): string {
  return links.length === 0
    ? ""
    : ` Rewrote ${links.length} link(s): ${links.map((l) => `${l.from} → ${l.to}`).join(", ")}.`;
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

/** Render a search result as cited text naming each hit's (file, section_id). */
export function renderSearch(result: {
  hits: {
    file: string;
    section_id: string;
    title: string;
    summary: string;
    body?: string;
    state: { validity: string; trust: string };
    score: number;
    precedence?: PrecedenceEntry[];
    precedence_hidden?: PrecedenceHidden[];
  }[];
  toc: { file: string; sections: { section_id: string; title: string }[] }[];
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
    lines.push(`- ${h.title} [${h.file}#${h.section_id}] (${h.state.validity}/${h.state.trust})`);
    if (h.body) lines.push(`  ${h.body.replace(/\s+/g, " ").trim()}`);
    else lines.push(`  ${h.summary}`);
    if (h.precedence?.length) lines.push(renderPrecedence(h.precedence));
    if (h.precedence_hidden?.length) {
      lines.push(renderPrecedenceHidden(h.precedence_hidden));
    }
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
