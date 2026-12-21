import { parse as parseYaml } from "yaml";

/**
 * A minimal OKF v0.3 CONSUMER, written from the spec (docs/okf/okf-v0.3.md)
 * and deliberately not from taflux's own reader: it uses a plain YAML parser
 * and only what §3.2, §5, §8.1 and §11 say a consumer does. It answers
 * "would a foreign consumer accept this bundle, and what would it read from
 * it?".
 *
 * OKF has no reference implementation to pin; the spec text is pinned in the repository
 * instead (docs/okf/okf-v0.3.md, version 0.3).
 */

export interface ConsumerView {
  type: string;
  /** §5.3, from CURRENT verification events only. */
  tier: "unverified" | "machine-confirmed" | "human-reviewed";
  /**
   * §5.4: absent ⇒ stable. A value outside the vocabulary is kept as it is
   * and is not stable.
   */
  status: string;
  stale_after?: string;
}

const FM_RE = /^---\n([\s\S]*?)\n?---\n?/;

/** §8.1: the keys a bundle-root index.md may carry, beside `x-…`. */
const ROOT_INDEX_KEYS = ["okf_version", "title", "description", "license"];

/**
 * §11.1 conformance problems of one file; empty when conformant. A `.md`
 * without frontmatter or without `type` is not a concept (§3.2) and no
 * problem.
 */
export function okfProblems(path: string, text: string, isBundleRoot: (dir: string) => boolean): string[] {
  const problems: string[] = [];
  const name = path.split("/").pop()!;
  const m = FM_RE.exec(text);
  if (name === "index.md") {
    // §8: no frontmatter, except the bundle metadata of §8.1 at a bundle root.
    if (m) {
      const fm = parseYaml(m[1]!) as Record<string, unknown> | null;
      const keys = Object.keys(fm ?? {});
      const dir = path.includes("/") ? path.slice(0, -"/index.md".length) : "";
      if (!isBundleRoot(dir) || keys.some((k) => !ROOT_INDEX_KEYS.includes(k) && !k.startsWith("x-"))) {
        problems.push(`${path}: index.md frontmatter beyond the bundle metadata of §8.1`);
      }
    }
    return problems;
  }
  if (name === "log.md") {
    // §9: date headings in ISO form, no frontmatter.
    if (m) problems.push(`${path}: log.md carries frontmatter`);
    for (const h of text.matchAll(/^## (.+)$/gm)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h[1]!)) {
        problems.push(`${path}: log heading "${h[1]}" is not YYYY-MM-DD`);
      }
    }
    return problems;
  }
  if (!m) return [];
  let fm: unknown;
  try {
    fm = parseYaml(m[1]!);
  } catch (e) {
    return [`${path}: frontmatter does not parse: ${(e as Error).message}`];
  }
  if (fm !== null && (typeof fm !== "object" || Array.isArray(fm))) {
    return [`${path}: frontmatter is not a mapping`];
  }
  return problems;
}

/** Whether a file is a concept (§3.2): frontmatter with a non-empty `type`. */
export function isConcept(text: string): boolean {
  const m = FM_RE.exec(text);
  if (!m) return false;
  const fm = parseYaml(m[1]!) as Record<string, unknown> | null;
  return typeof fm?.type === "string" && fm.type.trim() !== "";
}

/** An instant as milliseconds; a date alone is the start of that day in UTC (§5). */
function instant(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v !== "string") return Number.NaN;
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : v).getTime();
}

/** What a consumer derives from a concept's frontmatter (§5, §11.2). */
export function consumerView(text: string): ConsumerView {
  const fm = parseYaml(FM_RE.exec(text)![1]!) as Record<string, unknown>;
  const ver = fm.verified;
  // §5.2: a bare mapping is a one-element list.
  const list = (Array.isArray(ver) ? ver : ver ? [ver] : []) as Record<string, unknown>[];
  // §5.2: an event without both `by` and `at` is ignored.
  const events = list.filter((v) => v && typeof v.by === "string" && v.at !== undefined && v.at !== null);
  // §5.3: an event is current when its `at` is not before `generated.at`,
  // or when there is no `generated`.
  const gen = fm.generated as Record<string, unknown> | undefined;
  const genAt = gen && gen.at !== undefined && gen.at !== null ? instant(gen.at) : undefined;
  const current = events.filter((v) => genAt === undefined || instant(v.at) >= genAt);
  const tier =
    current.length === 0
      ? "unverified"
      : current.some((v) => String(v.by).startsWith("human:"))
        ? "human-reviewed"
        : "machine-confirmed";
  // §11.2: null and empty are absent.
  const status = typeof fm.status === "string" && fm.status !== "" ? fm.status : "stable";
  const out: ConsumerView = { type: String(fm.type), tier, status };
  if (typeof fm.stale_after === "string") out.stale_after = fm.stale_after;
  return out;
}

/**
 * §6: where a link in the concept at `from` (a path from the bundle root)
 * points. A URI with a scheme is external (its target is not in the bundle);
 * `/` is the bundle root; any other path is relative to the folder of
 * `from`. Null for a path that leaves the bundle.
 */
export function consumerLinkTarget(href: string, from: string): { path: string; fragment: string } | "external" | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    new URL(href); // §6: a URI; throws if it is not one
    return "external";
  }
  const [rawPath = "", fragment = ""] = href.split("#");
  const base = rawPath.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const seg of decodeURIComponent(rawPath).split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (base.length === 0) return null;
      base.pop();
    } else base.push(seg);
  }
  return { path: base.length === 0 ? from : base.join("/"), fragment };
}
