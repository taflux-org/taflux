import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseEdgeSuggestionPolicy } from "@taflux/knowledge-store";

/**
 * The script that rewrites a policy of the old format
 * (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-949c06f, ADR 0087).
 * An excluded bundle stays excluded, now by its id; the relation types
 * fall away; the task for the model stays. Where it cannot tell which
 * bundle is meant, it writes nothing.
 */

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "scripts",
  "kantenvorschlaege-policy-migrieren.mjs",
);

let root: string;
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-C", root, ...args], {
    encoding: "utf8",
  });
// The script commits as whoever runs it (git's own configuration). The
// test names that person itself: in the Docker build git has none, and a
// test that relied on the developer's configuration failed only there.
const script = (...args: string[]) =>
  execFileSync("node", [SCRIPT, root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  });

const OLD = (bundles: string) =>
  "---\ntype: schema\nedge_suggestions:\n  list_days: 14\n  quiet_minutes: 1\n" +
  "  relations: [betrifft, verfeinert]\n" +
  `  bundles:\n${bundles}` +
  "---\n\nSchlage nur vor, was ein Mensch sofort versteht.\n";

async function manifest(path: string, id: string, readers: string): Promise<void> {
  await mkdir(join(root, path), { recursive: true });
  await writeFile(join(root, path, ".taflux.yaml"), `bundle_id: ${id}\nreaders:\n  - ${readers}\n`);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-policy-migration-"));
  git("init", "-q");
  await manifest("personal", "bnd_00aa01", "geschaeftsleitung");
  await manifest("brandschutz", "bnd_00aa02", "everyone");
  await manifest("bereiche/anna", "bnd_00aa03", "person:anna");
  await mkdir(join(root, "schema"), { recursive: true });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("migrating the policy of edge suggestions (ADR 0087)", () => {
  it("shows first and writes nothing; with --schreiben one commit, the excluded bundle by its id, the types gone, the rest kept", async () => {
    await writeFile(
      join(root, "schema/edge-suggestions.md"),
      OLD(
        "    - path: personal\n      enabled: false\n" +
          "    - path: brandschutz\n      relations: [verfeinert]\n",
      ),
    );
    git("add", "-A");
    git("commit", "-qm", "old");
    const shown = script();
    expect(shown).toContain("personal (bnd_00aa01)");
    expect(shown).toContain("relations: betrifft, verfeinert");
    expect(git("status", "--porcelain").trim()).toBe("");

    const before = Number(git("rev-list", "--count", "HEAD").trim());
    script("--schreiben");
    expect(Number(git("rev-list", "--count", "HEAD").trim())).toBe(before + 1);
    const policy = parseEdgeSuggestionPolicy(await readFile(join(root, "schema/edge-suggestions.md"), "utf8"))!;
    expect(policy.excluded_bundles).toEqual([{ bundle_id: "bnd_00aa01", path: "personal" }]);
    expect(policy.within_bundle_only).toEqual([]);
    expect(policy.list_days).toBe(14);
    expect(policy.quiet_minutes).toBe(1);
    // Not in the old file: the new defaults.
    expect(policy.across_bundles).toBe(true);
    expect(policy.my_areas).toBe(true);
    expect(policy.instructions).toBe("Schlage nur vor, was ein Mensch sofort versteht.");
    // Run again: the new format is left as it is.
    expect(script("--schreiben")).toContain("schon das neue Format");
  });

  it("writes nothing when an excluded bundle has no manifest or is a personal area: it would take part afterwards", async () => {
    for (const bundles of [
      "    - path: gibtsnicht\n      enabled: false\n",
      "    - path: bereiche/anna\n      enabled: false\n",
    ]) {
      const text = OLD(bundles);
      await writeFile(join(root, "schema/edge-suggestions.md"), text);
      git("add", "-A");
      git("commit", "-qm", "old");
      expect(() => script("--schreiben")).toThrow();
      expect(await readFile(join(root, "schema/edge-suggestions.md"), "utf8")).toBe(text);
    }
  });
});
