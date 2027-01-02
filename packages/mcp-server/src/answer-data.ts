/**
 * The data of an answer to an agent, without what its text already says
 * (ADR 0136).
 *
 * Every answer has a text for the model and the same as data for programs.
 * Some agent apps give the model both, so it read every hit twice, and the
 * request at the end of the text stood in the middle. What a program needs
 * stays: which sections, where to open them, and what is missing or decides
 * whether one applies.
 */

/** TAFLUX_ANSWER_DATA: `full` for a program that reads the texts from the data. */
export function wantsShortData(env: NodeJS.ProcessEnv): boolean {
  const raw = env.TAFLUX_ANSWER_DATA?.trim() || "minimal";
  if (raw !== "minimal" && raw !== "full") {
    throw new Error(`TAFLUX_ANSWER_DATA must be minimal or full (got "${raw}")`);
  }
  return raw === "minimal";
}

const IN_THE_TEXT = new Set(["body", "excerpt", "state", "depth", "under", "length", "score", "edges"]);
const LISTS: Record<string, readonly string[]> = {
  search_knowledge: ["hits", "neighbours"],
  read_sections: ["sections"],
};

export function withoutRepeats(tool: string, data: Record<string, unknown>): Record<string, unknown> {
  const lists = LISTS[tool];
  if (!lists) return data;
  const short = (item: unknown): unknown =>
    typeof item === "object" && item !== null
      ? Object.fromEntries(Object.entries(item).filter(([k]) => !IN_THE_TEXT.has(k)))
      : item;
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => [k, lists.includes(k) && Array.isArray(v) ? v.map(short) : v]),
  );
}
