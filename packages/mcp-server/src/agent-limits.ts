/**
 * How much an agent gets at once (ADR 0130, ADR 0131). What it may see is decided by
 * the endpoint; this only bounds the size of an answer, per endpoint, because
 * taflux does not reliably know which model asks.
 *
 * The defaults are starting values, not measured ones.
 */
export interface AgentLimits {
  /** TAFLUX_READ_SECTIONS: sections one call of `read_sections` may name. */
  readSections: number;
  /** TAFLUX_READ_CHARS: characters of one answer, when the caller names no number. */
  readChars: number;
  /** TAFLUX_READ_CHARS_MAX: the most a caller may ask for. */
  readCharsMax: number;
  /** TAFLUX_READ_EDGES: edges listed per section, exceptions and contradictions not counted. */
  readEdges: number;
  /** TAFLUX_SEARCH_HITS: hits of a search, when the caller names no number. */
  searchHits: number;
  /** TAFLUX_SEARCH_EXCERPT: characters of the excerpt at each hit. */
  searchExcerpt: number;
  /** TAFLUX_SEARCH_WHOLE: the longest text the first hit brings along as a whole; 0: never. */
  searchWhole: number;
}

export const DEFAULT_AGENT_LIMITS: AgentLimits = {
  readSections: 20,
  readChars: 12_000,
  readCharsMax: 40_000,
  readEdges: 10,
  searchHits: 10,
  searchExcerpt: 300,
  searchWhole: 1500,
};

/** The most hits one search may ask for. */
export const SEARCH_HITS_MAX = 50;

/** Below this an answer could not hold a heading and a few sentences. */
export const READ_CHARS_MIN = 500;

/** Read at the start; a value that makes no sense stops it, as every other setting does. */
export function agentLimits(env: NodeJS.ProcessEnv = process.env): AgentLimits {
  const num = (key: string, fallback: number, min: number, max: number): number => {
    const raw = env[key]?.trim();
    if (raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new Error(`${key} must be a whole number from ${min} to ${max} (got "${raw}")`);
    }
    return n;
  };
  const d = DEFAULT_AGENT_LIMITS;
  const readCharsMax = num("TAFLUX_READ_CHARS_MAX", d.readCharsMax, READ_CHARS_MIN, 1_000_000);
  return {
    readSections: num("TAFLUX_READ_SECTIONS", d.readSections, 1, 100),
    readCharsMax,
    // A lower maximum alone lowers the default too, instead of refusing to start.
    readChars: num("TAFLUX_READ_CHARS", Math.min(d.readChars, readCharsMax), READ_CHARS_MIN, readCharsMax),
    readEdges: num("TAFLUX_READ_EDGES", d.readEdges, 0, 200),
    searchHits: num("TAFLUX_SEARCH_HITS", d.searchHits, 1, SEARCH_HITS_MAX),
    // Below 50 an excerpt could not hold a found word and what stands around it.
    searchExcerpt: num("TAFLUX_SEARCH_EXCERPT", d.searchExcerpt, 50, 2_000),
    searchWhole: num("TAFLUX_SEARCH_WHOLE", d.searchWhole, 0, 40_000),
  };
}
