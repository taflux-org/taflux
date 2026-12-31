import {
  type EdgeHit,
  exceptionHolds,
  type IndexPort,
  type QueryHit,
  type QueryResult,
  type ReadableBundles,
  relationRole,
  type StoredSection,
  type Vocabulary,
} from "@taflux/knowledge-store";

/**
 * The whole texts a search brings along (ADR 0134): of the sections each of its
 * two parts found first, and with `edges` of what is connected to them. Small
 * models answer from the search and do not read on, whatever they are told; so
 * the search follows the edges for them, one step far.
 *
 * Everything comes from the endpoint's own index and only from readable
 * bundles (`outlinks`, `backlinks`, `readSections`), like `read_sections`.
 */

/** A section that is there because of an edge, not because the search found it. */
export interface Neighbour extends StoredSection {
  /** The hit it is connected to, and how, read from that hit. */
  of: { file: string; section_id: string; title: string };
  rel: string;
}

export interface SearchTexts {
  hits: QueryHit[];
  neighbours: Neighbour[];
  /** Belongs here too, but there was no room. */
  left_out: { file: string; section_id: string; title: string }[];
}

type Address = { file: string; section_id: string };
const keyOf = (s: Address): string => `${s.file}#${s.section_id}`;

/** Closest first within the note; the numbers only order. */
const STRUCTURE = ["parent", "child", "next", "prev", "sibling"];

export async function searchTextsOp(
  index: IndexPort,
  found: QueryResult,
  how: {
    /** Follow the edges of the first hits. */
    edges: boolean;
    /** Characters of whole texts in one answer. */
    chars: number;
    strict: boolean;
    readable: ReadableBundles;
    vocab: Vocabulary;
  },
): Promise<SearchTexts> {
  const starts = found.hits.filter((h) => h.start);
  if (!index.readSections || starts.length === 0) return { hits: found.hits, neighbours: [], left_out: [] };

  const connected = how.edges ? await connectedTo(index, starts, how.vocab) : [];
  const texts = new Map(
    (await index.readSections([...starts, ...connected], how.readable)).map((s) => [keyOf(s), s] as const),
  );

  let left = how.chars;
  const whole = new Map<string, string>();
  const neighbours: Neighbour[] = [];
  const left_out: SearchTexts["left_out"] = [];
  const isHit = new Set(found.hits.map(keyOf));
  // A text is never cut: one that does not fit makes room for shorter ones.
  const fits = (s: StoredSection): boolean => {
    if (s.body.length > left) return false;
    left -= s.body.length;
    return true;
  };
  for (const h of starts) {
    const s = texts.get(keyOf(h));
    if (s && fits(s)) whole.set(keyOf(h), s.body);
  }
  for (const c of connected) {
    const s = texts.get(keyOf(c));
    if (!s || whole.has(keyOf(c)) || s.state.validity !== "current") continue;
    if (how.strict && s.state.trust !== "confirmed") continue;
    // A heading without a text of its own: named above its sections already.
    if (s.body.trim() === "") continue;
    if (!fits(s)) {
      // A hit shows an excerpt and its address anyway.
      if (!isHit.has(keyOf(c))) left_out.push({ file: s.file, section_id: s.section_id, title: s.title });
    } else if (isHit.has(keyOf(c))) {
      whole.set(keyOf(c), s.body);
    } else {
      neighbours.push({ ...s, of: c.of, rel: c.rel });
    }
  }
  return {
    hits: found.hits.map((h) => {
      const body = whole.get(keyOf(h));
      if (body === undefined) return h;
      const { excerpt: _excerpt, ...rest } = h;
      return { ...rest, body };
    }),
    neighbours,
    left_out,
  };
}

type Connected = Address & Pick<Neighbour, "of" | "rel">;

/**
 * The far ends of the edges of these sections, each once: first what decides
 * whether they apply, then what stands beside them in the note, then the rest.
 */
async function connectedTo(index: IndexPort, starts: readonly QueryHit[], vocab: Vocabulary): Promise<Connected[]> {
  const all: (Connected & { rank: number; at: number })[] = [];
  await Promise.all(
    starts.map(async (h, at) => {
      const of = { file: h.file, section_id: h.section_id, title: h.title };
      const [out, back] = await Promise.all([
        index.outlinks?.(h.file, h.section_id) ?? [],
        index.backlinks?.(h.file, h.section_id) ?? [],
      ]);
      const add = (e: EdgeHit, direction: "out" | "in"): void => {
        if (e.dangling || e.state === "removed" || (e.validity !== undefined && e.validity !== "current")) return;
        const rank = rankOf(e, direction, vocab);
        if (rank === undefined) return;
        const rel =
          direction === "out"
            ? e.rel
            : e.origin === "text"
              ? "mentioned_by"
              : (vocab.relations.get(e.rel)?.reverse ?? `${e.rel} (from there)`);
        all.push({ file: e.file, section_id: e.section_id, of, rel, rank, at });
      };
      for (const e of out) add(e, "out");
      for (const e of back) add(e, "in");
    }),
  );
  all.sort((a, b) => a.rank - b.rank || a.at - b.at);
  const seen = new Set(starts.map(keyOf));
  return all.filter((c) => {
    if (seen.has(keyOf(c))) return false;
    seen.add(keyOf(c));
    return true;
  });
}

/** Lower comes first; undefined: not followed. */
function rankOf(e: EdgeHit, direction: "out" | "in", vocab: Vocabulary): number | undefined {
  if (e.origin === "structure") {
    // Both directions are stored: `child` is `parent` read from the other side.
    if (direction === "in") return undefined;
    const i = STRUCTURE.indexOf(e.rel);
    return i < 0 ? undefined : 1 + i / STRUCTURE.length;
  }
  if (e.origin === "stored" && e.state !== "proposed") {
    const role = relationRole(vocab, e.rel);
    // An exception that does not hold is named at the exception only (ADR 0047).
    if (role === "exception" && direction === "in" && e.exception !== undefined && !exceptionHolds(e.exception)) {
      return undefined;
    }
    return role === "exception" || role === "contradiction" || role === "refinement" ? 0 : 2;
  }
  // A suggestion nobody decided, a mere mention.
  return 3;
}
