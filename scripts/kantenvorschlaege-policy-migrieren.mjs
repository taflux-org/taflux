#!/usr/bin/env node
// Rewrites schema/edge-suggestions.md of a repository from the old format
// (relation types per bundle, `bundles[].enabled`) to the new one
// (docs/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-949c06f, ADR 0087).
//
// Run after `pnpm build` (it reads the built knowledge-store):
//
//   node scripts/kantenvorschlaege-policy-migrieren.mjs <repository>             # shows only
//   node scripts/kantenvorschlaege-policy-migrieren.mjs <repository> --schreiben # writes, one commit
//
// What it does:
//  - `bundles[]` with `enabled: false` becomes `excluded_bundles`, with the
//    bundle id from the bundle's manifest (the id decides; a renamed folder
//    stays excluded);
//  - `relations` and `bundles[].relations` fall away: the model is offered
//    every type, and what set_relation would refuse is never suggested;
//  - every other value and the task for the model stay; `across_bundles`
//    and `my_areas` keep their value, or get the new default (true) where
//    the file had none.
// It stops without writing when a bundle in the file has no manifest, or
// is a personal area: excluding nothing there would let it take part, and
// a personal area takes part or not only together with all others
// (my_areas). A file already in the new format is left as it is.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const storeDist = join(here, "..", "packages", "knowledge-store", "dist", "index.js");
if (!existsSync(storeDist)) {
  console.error("packages/knowledge-store/dist fehlt. Zuerst: pnpm build");
  process.exit(2);
}
const ks = await import(pathToFileURL(storeDist).href);

const args = process.argv.slice(2);
const write = args.includes("--schreiben");
const repo = args.find((a) => !a.startsWith("--"));
if (!repo) {
  console.error("Aufruf: node scripts/kantenvorschlaege-policy-migrieren.mjs <repository> [--schreiben]");
  process.exit(2);
}
const root = resolve(repo);
const file = join(root, ks.EDGE_SUGGESTIONS_PATH);
if (!existsSync(file)) {
  console.log(`Keine Policy in ${root} (${ks.EDGE_SUGGESTIONS_PATH}): nichts zu tun.`);
  process.exit(0);
}
const text = readFileSync(file, "utf8");

// Already the new format: nothing to do.
try {
  ks.parseEdgeSuggestionPolicy(text);
  console.log("Die Policy hat schon das neue Format: nichts zu tun.");
  process.exit(0);
} catch {
  // the old format, or broken: read below
}

const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8" });

const front = ks.parseDocument(text).frontmatter;
const old = front?.edge_suggestions;
if (!old || typeof old !== "object" || Array.isArray(old)) {
  console.error(`${ks.EDGE_SUGGESTIONS_PATH}: der Schlüssel edge_suggestions fehlt; nichts geschrieben.`);
  process.exit(1);
}

// The bundles of the repository, from their manifests in git.
const bundles = new Map();
for (const m of git("ls-files", "--", ks.MANIFEST_FILENAME, `**/${ks.MANIFEST_FILENAME}`)
  .split("\n")
  .filter(Boolean)) {
  const manifest = ks.parseManifest(readFileSync(join(root, m), "utf8"));
  if (!manifest) continue;
  const path = dirname(m) === "." ? "" : dirname(m);
  bundles.set(path, { bundle_id: manifest.bundle_id, readers: manifest.readers ?? [] });
}

const problems = [];
const excluded = [];
const dropped = [];
if (Array.isArray(old.relations) && old.relations.length) {
  dropped.push(`relations: ${old.relations.join(", ")}`);
}
for (const b of Array.isArray(old.bundles) ? old.bundles : []) {
  const path = String(b?.path ?? "").trim();
  if (Array.isArray(b?.relations)) dropped.push(`bundles[${path}].relations: ${b.relations.join(", ")}`);
  if (b?.enabled !== false) continue;
  const found = bundles.get(path);
  if (!found) {
    problems.push(`«${path}» ist ausgenommen, hat aber kein Manifest (${ks.MANIFEST_FILENAME}).`);
  } else if (ks.isPersonalArea(found)) {
    problems.push(
      `«${path}» ist ein eigener Bereich: eigene Bereiche nehmen nur gemeinsam teil (my_areas).`,
    );
  } else {
    excluded.push({ bundle_id: found.bundle_id, path });
  }
}
if (problems.length) {
  console.error("Nichts geschrieben:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const keep = {};
for (const k of [
  "list_days",
  "quiet_minutes",
  "candidates",
  "across_bundles",
  "max_per_run_per_bundle",
  "max_open_per_section",
  "visible_to_groups",
  "my_areas",
]) {
  if (old[k] !== undefined) keep[k] = old[k];
}
const draft = ks.serializeEdgeSuggestionPolicy({
  ...ks.EDGE_SUGGESTION_DEFAULTS,
  ...keep,
  visible_to_groups: keep.visible_to_groups ?? [],
  excluded_bundles: excluded,
  within_bundle_only: [],
  instructions: text.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "").trim(),
});
// Read back with the parser the server uses: what it would refuse is
// refused here, before anything is written.
const policy = ks.parseEdgeSuggestionPolicy(draft);

console.log("Neues Format:");
console.log(`  across_bundles: ${policy.across_bundles}${old.across_bundles === undefined ? " (neue Voreinstellung)" : ""}`);
console.log(`  my_areas: ${policy.my_areas}${old.my_areas === undefined ? " (neue Voreinstellung)" : ""}`);
console.log(`  ganz ausgenommen: ${excluded.map((e) => `${e.path} (${e.bundle_id})`).join(", ") || "—"}`);
console.log(`  fällt weg: ${dropped.join("; ") || "—"}`);

if (!write) {
  console.log("\nNur gezeigt. Schreiben mit --schreiben.");
  process.exit(0);
}
if (git("status", "--porcelain", "--", ks.EDGE_SUGGESTIONS_PATH).trim() !== "") {
  console.error(`${ks.EDGE_SUGGESTIONS_PATH} hat nicht committete Änderungen; nichts geschrieben.`);
  process.exit(1);
}
writeFileSync(file, draft, "utf8");
git("add", "--", ks.EDGE_SUGGESTIONS_PATH);
git("commit", "-q", "-m", "taflux: migrate schema/edge-suggestions.md to the new format (ADR 0087)", "--", ks.EDGE_SUGGESTIONS_PATH);
console.log(`\nGeschrieben und committet: ${git("rev-parse", "--short", "HEAD").trim()}`);
