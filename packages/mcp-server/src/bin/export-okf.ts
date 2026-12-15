#!/usr/bin/env node
import { mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import {
  exportBundleToOkf,
  serializeOkfVersion,
  parseDocument,
  OKF_VERSION,
  bundleIndexPathFor,
  generateBundleIndex,
  notesOfBundle,
  hasTrustSpace,
  resolveTrustSpace,
  noteStateOf,
  refOfEdge,
  nowIso,
  type ExportedFile,
} from "@taflux/knowledge-store";

import { BundleFileSystem } from "../fs-adapter.js";
import {
  loadBundleMap,
  isKnowledgePath,
  titleOfMarkdown,
  descriptionOfMarkdown,
} from "../bundle-registry.js";
import { inboxRoot, isInboxFile } from "../operations.js";
import { loadTrustSpaces } from "../operations/search-index.js";
import { loadVocabulary } from "../operations/write-path.js";
import { FileAuditLog } from "../audit.js";
import { holdingConfirmations, holdingExceptions } from "../operations/exceptions.js";

/**
 * `taflux export` (also `taflux-export`): writes one bundle out as OKF v0.2.
 * FILTERING, not translating (entwurf §6): every file already is an OKF
 * concept; the export removes retired sections and what the target space
 * does not admit, recomputes the fold, and states the omission.
 *
 * A CLI rather than an MCP tool because the export is a build artifact that is
 * never committed back; it only reads the bundle.
 *
 *   taflux export --bundle bundles/retail --space cloud --out /tmp/retail
 *   taflux export --bundle bundles/retail --space cloud --out /tmp/r --plain
 *
 * `--space` is required and must name a space of schema/trust-spaces.md. Not
 * the usual fallback to the most closed space: that space admits everything,
 * and for something that leaves the house a typo must cost the export, not
 * confidentiality.
 *
 * One bundle per run. Edges into other bundles break in the delivery, which
 * OKF §6.1 allows; the export names those bundles on stderr, so the omission
 * is deliberate, not an accident. `--with-includes` went with the
 * inclusions (ADR 0017) and is
 * refused with a message, so a script that still passes it does not get a
 * different delivery than it asked for without noticing.
 */

interface Args {
  root: string;
  bundle: string;
  space: string;
  out: string;
  plain: boolean;
  /** `--with-includes` was given: refused, see above. */
  retiredIncludes: boolean;
}

function parseArgs(argv: string[]): Args | null {
  const out: Partial<Args> = {
    root: process.cwd(),
    plain: false,
    retiredIncludes: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") out.root = argv[++i];
    else if (a === "--bundle") out.bundle = argv[++i] ?? "";
    else if (a === "--space") out.space = argv[++i];
    else if (a === "--out") out.out = argv[++i];
    else if (a === "--with-includes") out.retiredIncludes = true;
    else if (a === "--plain") out.plain = true;
    else if (a === "-h" || a === "--help") return null;
  }
  if (
    out.out === undefined ||
    out.bundle === undefined ||
    out.space === undefined
  ) {
    return null;
  }
  return out as Args;
}

function usage(): void {
  process.stderr.write(
    `taflux export — write a bundle out as OKF v0.2 (filtered, not translated)\n\n` +
      `  --bundle <path>    bundle to export ("" for the repo root)\n` +
      `  --space <name>     target trust space (required; see schema/trust-spaces.md)\n` +
      `  --out <dir>        destination directory (created; must not be inside the repo)\n` +
      `  --root <dir>       repository root (default: cwd)\n` +
      `  --plain            drop the taflux: block and sources[].taflux\n`,
  );
}

async function writeFiles(dir: string, files: ExportedFile[]): Promise<void> {
  for (const f of files) {
    const target = join(dir, f.file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, f.markdown, "utf8");
  }
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  if (!args) {
    usage();
    return 2;
  }
  if (args.retiredIncludes) {
    process.stderr.write(
      `--with-includes is gone: bundles no longer include one another ` +
        `(ADR 0017). Export each bundle the recipient may read in a run of ` +
        `its own.\n`,
    );
    return 2;
  }

  const root = resolve(args.root);
  const out = resolve(args.out);
  if (out.startsWith(`${root}/`) || out === root) {
    process.stderr.write(
      `refusing to export into the repository itself: the export is a build ` +
        `artifact and must not be committed back.\n`,
    );
    return 2;
  }

  const fs = new BundleFileSystem(root);
  // The operator is no longer needed here: every `verified` entry names its
  // actor from the moment a person confirmed (entwurf §6).
  const policy = await loadTrustSpaces(fs);
  if (!hasTrustSpace(policy, args.space)) {
    process.stderr.write(
      `"${args.space}" is not a trust space. Known: ` +
        `${policy.spaces.map((s) => s.name).join(", ")}\n`,
    );
    return 2;
  }
  const space = resolveTrustSpace(policy, args.space);
  const vocab = await loadVocabulary(fs);
  const bundles = await loadBundleMap(fs);
  const target = bundles.byPath(args.bundle);
  if (!target) {
    process.stderr.write(
      `"${args.bundle || "(repo root)"}" is not a bundle. Known: ` +
        `${
          bundles
            .all()
            .map((b) => b.path || "(root)")
            .join(", ") || "(none)"
        }\n`,
    );
    return 1;
  }

  const inbox = inboxRoot(bundles);
  const wanted = [target.path];
  // Bundles that edges of the exported notes point into: their links break.
  const linkedOut = new Set<string>();
  const warnings: string[] = [];
  let written = 0;
  let omittedFiles = 0;

  await rm(out, { recursive: true, force: true });

  for (const path of wanted) {
    const bundle = bundles.byPath(path);
    if (!bundle) continue;
    // The inbox is never exported: its content is unconfirmed and its reader
    // circle the narrowest.
    if (bundle.path === inbox) {
      warnings.push(`skipped "${bundle.path}": the inbox is never exported`);
      continue;
    }

    const notes: { file: string; doc: ReturnType<typeof parseDocument> }[] = [];
    let skippedInbox = 0;
    for (const rel of await fs.listFiles(".")) {
      if (!isKnowledgePath(rel)) continue;
      if (bundles.bundlePathOf(rel) !== bundle.path) continue;
      // Nor a bundle's own inbox: unfiled, unconfirmed.
      if (isInboxFile(rel, bundles)) {
        skippedInbox++;
        continue;
      }
      const md = await fs.readFile(rel);
      if (md === null) continue;
      // Parse without normalising, so no heading ids are invented in the
      // exported copy.
      const doc = parseDocument(md);
      notes.push({ file: rel, doc });
      for (const section of noteStateOf(doc)?.sections ?? []) {
        for (const e of section.edges ?? []) {
          if (e.state === "removed") continue;
          const ref = refOfEdge(e, rel);
          const far = ref?.bundleId
            ? bundles.byId(ref.bundleId)?.path
            : ref?.file
              ? bundles.bundlePathOf(ref.file)
              : undefined;
          if (far !== undefined && far !== null && far !== bundle.path) {
            linkedOut.add(far || "(root)");
          }
        }
      }
    }

    if (skippedInbox > 0) {
      warnings.push(
        `${bundle.path || "(root)"}: skipped ${skippedInbox} note(s) in its ` +
          `inbox: they are not filed yet`,
      );
    }

    // ADR 0047: which exceptions across bundles hold now; only those
    // leave, without their approval block (okf-export.ts).
    const holding = await holdingExceptions(fs, notes);
    // ADR 0048: whose confirmation still holds; the others leave as
    // proposals, and no block leaves at all.
    const confirmed = await holdingConfirmations(fs, notes);
    const result = exportBundleToOkf({
      bundle,
      notes,
      space,
      vocab,
      plain: args.plain,
      exceptionHolds: (file, sectionId, edge) =>
        holding.has(`${file}#${sectionId}|${edge.type}|${edge.to}`),
      confirmationHolds: (file, sectionId, edge) =>
        confirmed.has(`${file}#${sectionId}|${edge.type}|${edge.to}`),
    });
    omittedFiles += result.omitted.length;
    warnings.push(
      ...result.warnings.map((w) => `${bundle.path || "(root)"}: ${w}`),
    );
    for (const o of result.omitted) {
      warnings.push(`${o.file}: omitted — ${o.reason}`);
    }

    // The root index is regenerated from the exported notes so omitted notes
    // are not listed.
    const index = generateBundleIndex({
      bundle,
      notes: notesOfBundle(
        bundle.path,
        result.files.map((f) => ({
          file: bundle.path ? `${bundle.path}/${f.file}` : f.file,
          title: titleOfMarkdown(f.file, f.markdown),
          ...(descriptionOfMarkdown(f.markdown)
            // biome-ignore lint/style/noNonNullAssertion: descriptionOfMarkdown depends on the text only; the same call just before returned a value.
            ? { description: descriptionOfMarkdown(f.markdown)! }
            : {}),
        })),
        [bundle],
      ),
      allBundles: [bundle],
    });

    const dir = wanted.length > 1 ? join(out, bundle.path || "root") : out;
    await writeFiles(dir, result.files);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "index.md"),
      index.markdown.replace(
        /^---\n[\s\S]*?\n---/,
        `---\n${serializeOkfVersion(OKF_VERSION)}\n---`,
      ),
      "utf8",
    );
    written += result.files.length;
  }

  if (linkedOut.size > 0) {
    warnings.push(
      `links into ${[...linkedOut].sort().join(", ")} will not resolve in ` +
        `this delivery. That is legal — consumers must tolerate broken links ` +
        `(§6.1) — but it is a deliberate omission, not an accident. Export ` +
        `those bundles too when the recipient may read them.`,
    );
  }

  // The export is an event worth a line: what left the house, into which
  // space. Best-effort, like every audit line after the fact.
  try {
    await new FileAuditLog(root).append({
      kind: "export",
      at: nowIso(),
      bundle: target.path,
      space: space.name,
      files: written,
      omitted_files: omittedFiles,
      plain: args.plain,
    });
  } catch {
    warnings.push("the audit line for this export could not be written");
  }

  process.stdout.write(
    `Exported ${written} concept(s) from "${target.path || "(repo root)"}" ` +
      `for space "${space.name}" to ${out}\n`,
  );
  for (const w of warnings) process.stdout.write(`  warning: ${w}\n`);
  return 0;
}

const invoked = process.argv[1] ?? "";
if (invoked.includes("taflux-export") || invoked.endsWith("export-okf.js")) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

export { bundleIndexPathFor };
