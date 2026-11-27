import type { Adapter } from "./adapter.js";
import { foldText } from "./query.js";

/**
 * What the editor needs to know about typed edges beyond one section: the
 * curated relation terms, which of them means a contradiction, and which
 * sections an edge may point at.
 */

/** The longest edge note the server accepts (knowledge-store EDGE_NOTE_MAX). */
export const EDGE_NOTE_MAX = 200;

/**
 * The name a contradiction edge goes by in every vocabulary: either the term
 * itself or one of its synonyms. The term's own name is free (the demo calls
 * it `widerspricht`); the synonym is how the editor recognises it, so no list
 * of relation names is kept in code.
 */
export const CONTRADICTION_MARKER = "contradicts";

/** A curated relation term, as `list_vocabulary` returns it. */
export interface RelationTerm {
  term: string;
  description?: string;
  synonyms: string[];
  /** What the code reads into it (docs/entwurf/vorrang.md#tfx-5aeddbd). */
  role?: "contradiction" | "exception" | "supersedes" | "refinement" | "parallel";
  /**
   * The name read from the target's end (ADR 0044): «gilt mit Ausnahme von»
   * for `ausnahme_von`. A symmetric term names itself (`widerspricht`).
   */
  reverse?: string;
}

/** The relation terms of the vocabulary; empty when it cannot be read. */
export async function loadRelationTerms(
  adapter: Adapter,
): Promise<RelationTerm[]> {
  try {
    const res = await adapter.callTool("list_vocabulary", {});
    if (res.isError) return [];
    const terms = res.structuredContent?.["terms"];
    if (!Array.isArray(terms)) return [];
    return (
      terms as {
        kind?: string;
        term?: string;
        description?: string;
        synonyms?: string[];
        role?: RelationTerm["role"];
        reverse?: string;
      }[]
    )
      .filter((t) => t.kind === "relation" && typeof t.term === "string")
      .map((t) => ({
        term: t.term!,
        ...(t.description ? { description: t.description } : {}),
        synonyms: Array.isArray(t.synonyms) ? t.synonyms : [],
        ...(t.role ? { role: t.role } : {}),
        ...(t.reverse ? { reverse: t.reverse } : {}),
      }));
  } catch {
    return [];
  }
}

/**
 * The relation names that mean a contradiction: the term with
 * `role: contradiction`; without one, every term with the synonym
 * `contradicts` (how it was marked before roles, 2026-11-09).
 */
export function contradictionTypes(terms: readonly RelationTerm[]): string[] {
  const byRole = terms.filter((t) => t.role === "contradiction");
  if (byRole.length === 1) return [byRole[0]!.term];
  const out = new Set<string>([CONTRADICTION_MARKER]);
  for (const t of terms) {
    if (t.synonyms.includes(CONTRADICTION_MARKER)) out.add(t.term);
  }
  return [...out];
}

/** Each relation's name read from the target's end (ADR 0044). */
export function reverseNames(
  terms: readonly RelationTerm[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of terms) if (t.reverse) out[t.term] = t.reverse;
  return out;
}

/**
 * The name of an edge as read from one of its ends (ADR 0044): from the
 * section holding it, the term («ausnahme von»); from the target, the
 * vocabulary's `reverse` («gilt mit Ausnahme von»). The vocabulary requires
 * `reverse` for every relation; only when it cannot be read at all does
 * the incoming edge fall back to «← term», marked as the other's.
 */
export function edgeName(
  type: string,
  incoming: boolean,
  reverse: Readonly<Record<string, string>> | undefined,
): string {
  const name = type.replace(/_/g, " ");
  if (!incoming) return name;
  return reverse?.[type] ?? `← ${name}`;
}

/** The relation names that mean an exception (`role: exception`). */
export function exceptionTypes(terms: readonly RelationTerm[]): string[] {
  const byRole = terms.filter((t) => t.role === "exception");
  return byRole.length === 1 ? [byRole[0]!.term] : [];
}

/**
 * The relation names that mean a supersession (`role: supersedes`): the
 * edge points from the new section to the old one. Read from the other end
 * it says «superseded by», not «supersedes» (2026-11-25: «← ersetzt» at the
 * old section read as if it replaced the new one).
 */
export function supersedeTypes(terms: readonly RelationTerm[]): string[] {
  const byRole = terms.filter((t) => t.role === "supersedes");
  return byRole.length === 1 ? [byRole[0]!.term] : [];
}

/**
 * The relation names that mean a refinement (`role: refinement`, ADR 0018):
 * one section states the other more precisely, both hold. For the lines
 * under a hit in the result list (2026-11-19).
 */
export function refinementTypes(terms: readonly RelationTerm[]): string[] {
  const byRole = terms.filter((t) => t.role === "refinement");
  return byRole.length === 1 ? [byRole[0]!.term] : [];
}

/**
 * The relation names that mean «both hold, each for itself» (`role:
 * parallel`, ADR 0036): no precedence, no block.
 */
export function parallelTypes(terms: readonly RelationTerm[]): string[] {
  const byRole = terms.filter((t) => t.role === "parallel");
  return byRole.length === 1 ? [byRole[0]!.term] : [];
}

/**
 * How the edge form finds the sections a new edge may point at, as the
 * person types (Schritt 10, Stufe 4): the app asks the server
 * (`find_sections`, `target_words`). Until then the form got every section
 * of the notes loaded at start and searched them itself (`findTargets`).
 */
export type TargetSearch = (
  query: string,
  self: { file: string; id: string },
) => Promise<TargetCandidate[]>;

/** A search over a list in hand, by `findTargets` (tests, small lists). */
export function targetSearchOver(list: readonly TargetCandidate[]): TargetSearch {
  return async (query, self) => findTargets(query, list, self);
}

/** A section an edge may be pointed at. */
export interface TargetCandidate {
  file: string;
  id: string;
  title: string;
  noteTitle: string;
  folder: string;
}

/**
 * The sections matching what the person typed, by section title, note
 * title or folder; words may come in any order. The section itself is left
 * out. Until 2026-11-18 also what the bundle rules would refuse (an edge only
 * into an included bundle); inclusions are retired (ADR 0017), and the
 * candidates are what the person may read.
 */
export function findTargets(
  query: string,
  candidates: readonly TargetCandidate[],
  self: { file: string; id: string },
  limit = 8,
): TargetCandidate[] {
  // Folded like the server's search (NFC, then lower case; since
  // 2026-11-21): the server answers the same question for the editor now
  // (`find_sections`, `target_words`), and a test holds both equal.
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const out: TargetCandidate[] = [];
  for (const c of candidates) {
    if (c.file === self.file && c.id === self.id) continue;
    const hay = foldText(`${c.title} ${c.noteTitle} ${c.folder} ${c.id}`);
    if (!words.every((w) => hay.includes(w))) continue;
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}
