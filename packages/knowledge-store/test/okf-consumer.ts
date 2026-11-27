import { parse as parseYaml } from "yaml";

/**
 * A minimal OKF v0.2 CONSUMER, written from the spec (docs/okf/okf-v0.2.md)
 * and deliberately not from taflux's own reader: it uses a plain YAML parser
 * and only what §11 and §5 say a consumer does. It answers "would a foreign
 * consumer accept this bundle, and what would it read from it?".
 *
 * Replaces the "pinned OKF commit" the CI comment used to promise: OKF has no
 * reference implementation to pin; the spec text is pinned in the repository
 * instead (docs/okf/okf-v0.2.md, version 0.2).
 */

export interface ConsumerView {
  type: string;
  /** §5.3 */
  tier: "unverified" | "machine-confirmed" | "human-reviewed";
  /** §5.4: absent ⇒ stable. */
  status: "draft" | "stable" | "deprecated";
  stale_after?: string;
}

const FM_RE = /^---\n([\s\S]*?)\n?---\n?/;

/** §11 conformance problems of one file; empty when conformant. */
export function okfProblems(
  path: string,
  text: string,
  isBundleRoot: (dir: string) => boolean,
): string[] {
  const problems: string[] = [];
  const name = path.split("/").pop()!;
  const m = FM_RE.exec(text);
  if (name === "index.md") {
    // §8: no frontmatter, except okf_version in a bundle-root index.
    if (m) {
      const fm = parseYaml(m[1]!) as Record<string, unknown> | null;
      const keys = Object.keys(fm ?? {});
      const dir = path.slice(0, -"/index.md".length);
      if (!isBundleRoot(dir) || keys.some((k) => k !== "okf_version")) {
        problems.push(
          `${path}: index.md frontmatter beyond okf_version at a bundle root`,
        );
      }
    }
    return problems;
  }
  if (name === "log.md") {
    // §9: date headings in ISO form.
    for (const h of text.matchAll(/^## (.+)$/gm)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h[1]!)) {
        problems.push(`${path}: log heading "${h[1]}" is not YYYY-MM-DD`);
      }
    }
    return problems;
  }
  if (!m) return [`${path}: no frontmatter`];
  let fm: unknown;
  try {
    fm = parseYaml(m[1]!);
  } catch (e) {
    return [`${path}: frontmatter does not parse: ${(e as Error).message}`];
  }
  if (!fm || typeof fm !== "object" || Array.isArray(fm)) {
    return [`${path}: frontmatter is not a mapping`];
  }
  const type = (fm as Record<string, unknown>)["type"];
  if (typeof type !== "string" || type.trim() === "") {
    problems.push(`${path}: no non-empty type`);
  }
  return problems;
}

/** What a consumer derives from a concept's frontmatter (§5). */
export function consumerView(text: string): ConsumerView {
  const fm = parseYaml(FM_RE.exec(text)![1]!) as Record<string, unknown>;
  const ver = fm["verified"];
  // §5.2: a bare mapping is a one-element list.
  const list = Array.isArray(ver) ? ver : ver ? [ver] : [];
  const bys = list.map((v) => String((v as Record<string, unknown>)["by"]));
  const tier =
    list.length === 0
      ? "unverified"
      : bys.some((b) => b.startsWith("human:"))
        ? "human-reviewed"
        : "machine-confirmed";
  const status =
    (fm["status"] as ConsumerView["status"] | undefined) ?? "stable";
  const out: ConsumerView = { type: String(fm["type"]), tier, status };
  if (typeof fm["stale_after"] === "string")
    out.stale_after = fm["stale_after"];
  return out;
}
