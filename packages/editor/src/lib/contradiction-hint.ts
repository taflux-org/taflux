import type { Rights } from "./bundle-rights.js";
import type { EdgeBrief } from "./corpus.js";
import type { useI18n } from "./i18n.js";

type T = ReturnType<typeof useI18n>["t"];

/**
 * What a person can do about an open contradiction of a section she reads
 * (decided 2026-11-25, docs/entwurf/demo-ausbau.md#tfx-b86f4b1). Resolving
 * needs maintainer AND confirmer in BOTH bundles (roles.ts,
 * `resolve_contradiction`); until then the reading view said «read, then
 * Confirm» from the rights here alone, and «resolve under Related» to
 * everyone, even to whom the server would refuse it.
 *
 * Only for a contradiction whose other end she may read: the other case is
 * BlockedHiddenNote, which names nothing of that end.
 */
export interface ContradictionHint {
  /**
   * For the note beside the section (decided 2026-11-25): which section it
   * contradicts, and that confirming waits for the resolution. Until then
   * this stood in the line «Waiting for review» at the top, for the whole
   * note, and read as if nothing in the note could be confirmed.
   */
  blocked: string;
  /** What she can do: where to resolve, or what she lacks and who has it. */
  how: string;
  /** Why «Resolve…» is greyed out; null when she may resolve. */
  lacks: string | null;
}

/** The open contradiction among a section's edges, if its other end is readable. */
export function contradictionEdge(
  edges: readonly EdgeBrief[],
): EdgeBrief | undefined {
  return edges.find((e) => e.role === "contradiction" && e.title !== "" && e.file !== "");
}

type Missing = "change" | "confirm" | "both";

function missing(r: Rights): Missing | null {
  if (r.mayChange && r.mayConfirm) return null;
  if (!r.mayChange && !r.mayConfirm) return "both";
  return r.mayChange ? "confirm" : "change";
}

export function contradictionHint(
  edge: EdgeBrief,
  here: Rights,
  there: Rights,
  t: T,
): ContradictionHint {
  const otherBundle = there.bundle ?? "";
  // Here first, then there; each bundle named once, also when both ends lie
  // in the same bundle.
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const r of [here, there]) {
    const name = r.bundle ?? "";
    if (seen.has(name)) continue;
    seen.add(name);
    const m = missing(r);
    if (m === "change") parts.push(t("rb.contra.missChange", { bundle: name }));
    else if (m === "confirm")
      parts.push(t("rb.contra.missConfirm", { bundle: name }));
    else if (m === "both") parts.push(t("rb.contra.missBoth", { bundle: name }));
  }
  const blocked = t("rb.contra.blocked", {
    title: edge.title,
    bundle: otherBundle,
  });
  if (parts.length === 0) {
    return { blocked, how: t("rb.contra.mayHow"), lacks: null };
  }
  const list = parts.join(t("rb.contra.listSep"));
  const then = here.mayConfirm ? ` ${t("rb.contra.thenConfirm")}` : "";
  const who = whoMay([here, there], t);
  const lacks = `${t("sec.mayNotResolveWhere", { missing: list })}${who}`;
  return { blocked, how: `${lacks}${then}`, lacks };
}

/**
 * Who could resolve it instead (decided 2026-11-25, after the demo: Nina
 * Frei learnt what she lacks, not whom to ask). Per bundle the groups with
 * both roles; taflux knows groups, not their members (ADR 0011), so a
 * person in a group on each side is the one. Empty when the roles of a
 * bundle are unknown (an older server): then nothing is said rather than
 * «no group».
 */
function whoMay(ends: readonly Rights[], t: T): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const r of ends) {
    const name = r.bundle ?? "";
    if (seen.has(name)) continue;
    seen.add(name);
    if (r.maintainers.length === 0 && r.confirmers.length === 0) return "";
    const both = r.maintainers.filter((g) => r.confirmers.includes(g));
    parts.push(
      t("rb.contra.whoIn", {
        bundle: name,
        groups: both.length ? both.join(", ") : t("rb.contra.whoNone"),
      }),
    );
  }
  return ` ${t("rb.contra.who", { list: parts.join(t("rb.contra.listSep")) })}`;
}

/**
 * The line «Waiting for review» at the top of a note, about contradictions
 * (decided 2026-11-25): the blocked sections named in a short sentence
 * (shown also after «Understood»: it is about this note, not help), and
 * whether a section without contradiction waits too. Only then the hint by
 * role («read, then Confirm») is right; for a blocked section it was wrong.
 */
export function blockedSummary(
  sections: readonly { id: string; title: string }[],
  waiting: ReadonlySet<string>,
  contradicted: ReadonlySet<string>,
  t: T,
): { line: string | null; othersWait: boolean } {
  const blocked = sections.filter((s) => contradicted.has(s.id));
  const othersWait = sections.some(
    (s) => waiting.has(s.id) && !contradicted.has(s.id),
  );
  const line =
    blocked.length === 1
      ? t("rb.contra.one", { section: blocked[0]!.title })
      : blocked.length > 1
        ? t("rb.contra.many", { n: blocked.length })
        : null;
  return { line, othersWait };
}
