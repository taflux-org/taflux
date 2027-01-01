/**
 * Which sections an answer to an agent contains, for the encrypted log
 * (delivery-log.ts, ADR 0113). Every tool an agent may call names one of
 * these readers in the capability table (tool-registry.ts, `delivers`).
 *
 * Read from `structuredContent`: the text of an answer never names a section
 * that is missing there. test/delivery-log.test.ts compares both with what
 * is recorded, tool by tool.
 */

/** Section ids of one answer; a section with its text is not listed under `title` again. */
export interface DeliveredSections {
  /** Their text, or a part of it, was in the answer. */
  text: string[];
  /** Only their title was. */
  title: string[];
}

export type Delivers = (structured: Record<string, unknown>) => DeliveredSections;

type Item = Record<string, unknown>;

const items = (v: unknown): Item[] =>
  Array.isArray(v) ? v.filter((x): x is Item => typeof x === "object" && x !== null) : [];

/** The section id at the end of `sec-…`, `file.md#sec-…` or `taflux://bnd_…/sec-…`. */
function idOf(v: unknown): string[] {
  const m = typeof v === "string" ? /(?:^|[#/])(sec-[^#/\s]+)$/.exec(v) : null;
  return m?.[1] ? [m[1]] : [];
}

function sections(text: string[], title: string[]): DeliveredSections {
  const t = new Set(text);
  return { text: [...t], title: [...new Set(title)].filter((id) => !t.has(id)) };
}

/**
 * The tool returns no text and no title of a stored section: only names,
 * ids, states, or what the caller sent itself.
 */
export const noSections: Delivers = () => ({ text: [], title: [] });

/** `search_knowledge`: the hits, an excerpt counts as text; the other side of an exception or contradiction, and
 * the connected sections that had no room, as titles. */
export const searchHits: Delivers = (s) => {
  const hits = items(s.hits);
  const connected = items(s.neighbours);
  return sections(
    [...hits, ...connected].flatMap((h) => idOf(h.section_id)),
    [
      ...[...hits, ...connected].flatMap((h) => items(h.precedence).flatMap((p) => idOf(p.other))),
      ...items(s.left_out).flatMap((x) => idOf(x.section_id)),
    ],
  );
};

/** `read_note`: how the note is built, no text (ADR 0133). */
export const noteOutline: Delivers = (s) =>
  sections(
    [],
    items(s.sections).flatMap((x) => idOf(x.section_id)),
  );

/** `read_sections`: the texts, also of one only begun; the titles at its edges, and of those that did not fit. */
export const readSections: Delivers = (s) => {
  const read = items(s.sections);
  return sections(
    read.flatMap((x) => idOf(x.section_id)),
    [
      ...read.flatMap((x) => items(x.precedence).flatMap((p) => idOf(p.other))),
      ...read.flatMap((x) => items(x.edges).flatMap((e) => idOf(e.section_id))),
      ...items(s.left_out).flatMap((x) => idOf(x.section_id)),
    ],
  );
};

/** `list_relations`: the other ends. A dangling edge has no title. */
export const relationEnds: Delivers = (s) =>
  sections(
    [],
    [...items(s.relations), ...items(s.pending)]
      .filter((r) => typeof r.title === "string")
      .flatMap((r) => idOf(r.section_id)),
  );

/** `list_review_queue`. */
export const reviewItems: Delivers = (s) =>
  sections(
    [],
    items(s.items).flatMap((i) => idOf(i.section_id)),
  );

/** `create_section`: the hint at a similar section names its title. */
export const similarSection: Delivers = (s) =>
  sections([], idOf((s.staleness_proposal as Item | undefined)?.candidate_section_id));

/** `set_heading`: its preview names the section, its subsections and their parents. */
export const movedHeadings: Delivers = (s) => {
  const parents = items(s.parents);
  return sections(
    [],
    [
      ...(s.title ? idOf(s.section_id) : []),
      ...items(s.levels).flatMap((l) => idOf(l.section_id)),
      ...parents.flatMap((p) => idOf(p.section_id)),
      ...parents.flatMap((p) => items([p.from, p.to]).flatMap((x) => idOf(x.section_id))),
    ],
  );
};

/**
 * A refused call may name the title of a section too (`set_heading`: the
 * subsection that would get a level Markdown does not have).
 */
export const titleInRefusal: Delivers = (s) => {
  const params = (s.error as Item | undefined)?.params as Item | undefined;
  return sections([], typeof params?.title === "string" ? idOf(params.section) : []);
};
