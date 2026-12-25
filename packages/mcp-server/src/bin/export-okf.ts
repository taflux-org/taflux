#!/usr/bin/env node
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import {
  assertExportSpace,
  bundleIndexPathFor,
  type ExportedFile,
  type ExportLinks,
  ExportRefusedError,
  exportBundleToOkf,
  generateBundleIndex,
  hasTrustSpace,
  type LinkOutsideReason,
  noteStateOf,
  notesOfBundle,
  nowIso,
  OKF_VERSION,
  parseDocument,
  refOfEdge,
  resolveTrustSpace,
  serializeOkfVersion,
} from "@taflux/knowledge-store";
import { FileAuditLog } from "../audit.js";
import { descriptionOfMarkdown, isKnowledgePath, loadBundleMap, titleOfMarkdown } from "../bundle-registry.js";
import { BundleFileSystem } from "../fs-adapter.js";
import { holdingConfirmations, holdingExceptions } from "../operations/exceptions.js";
import { loadTrustSpaces } from "../operations/search-index.js";
import { loadVocabulary } from "../operations/write-path.js";
import { inboxRoot, isInboxFile } from "../operations.js";

/**
 * `taflux export` (also `taflux-export`): writes one bundle out as OKF v0.3,
 * a copy for in-house use (ADR 0098, point 7;
 * docs/graveyard/entwurf/okf-links.md#tfx-0c5e7a3, E-L5): for a move to another OKF
 * system, or for a script that processes the files.
 *
 * Whoever runs it reads the repository from the file system and sees every
 * file anyway, so the tool protects nothing; it is more convenient than a
 * copy from git, and it warns. Hence:
 *
 *  - only for the unrestricted trust space (the one up to `secret`); a
 *    restricted one is refused, here and in `exportBundleToOkf`;
 *  - `secret` goes with the copy, and the report at the end names how many
 *    sections are `secret` and that the copy must not leave the house;
 *  - links to sections that do not go with the copy stay (`--links keep`,
 *    the default) or lose their target and keep their text
 *    (`--links remove`); the report names them by reason, or that there
 *    are none.
 *
 * A delivery outside the house (partner, customer, auditor, website, a
 * foreign AI tool) is not this: it needs an export inside the server that
 * filters by classification and is released by two persons (concept,
 * «Der Bundle-Export ist eine Kopie für den Gebrauch im Haus»).
 *
 * A CLI rather than an MCP tool because the export is a build artifact that is
 * never committed back; it only reads the bundle.
 *
 *   taflux export --bundle bundles/retail --space local --out /tmp/retail
 *   taflux export --bundle bundles/retail --space local --out /tmp/r --links remove --plain
 *
 * `--space` is required and must name a space of schema/trust-spaces.md: a
 * typo must cost the export, not be read as some space. One bundle per run.
 * `--with-includes` went with the inclusions (ADR 0017) and is refused with a
 * message, so a script that still passes it does not get a different copy
 * than it asked for without noticing.
 */

interface Args {
  root: string;
  bundle: string;
  space: string;
  out: string;
  plain: boolean;
  /** `--links`, as given; checked in `main`. */
  links: string;
  /** `--with-includes` was given: refused, see above. */
  retiredIncludes: boolean;
}

function parseArgs(argv: string[]): Args | null {
  const out: Partial<Args> = {
    root: process.cwd(),
    plain: false,
    links: "keep",
    retiredIncludes: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") out.root = argv[++i];
    else if (a === "--bundle") out.bundle = argv[++i] ?? "";
    else if (a === "--space") out.space = argv[++i];
    else if (a === "--out") out.out = argv[++i];
    else if (a === "--links") out.links = argv[++i] ?? "";
    else if (a === "--with-includes") out.retiredIncludes = true;
    else if (a === "--plain") out.plain = true;
    else if (a === "-h" || a === "--help") return null;
  }
  if (out.out === undefined || out.bundle === undefined || out.space === undefined) {
    return null;
  }
  return out as Args;
}

function usage(): void {
  process.stderr.write(
    `taflux export — copy a bundle as OKF v0.3, for in-house use\n\n` +
      `  --bundle <path>    bundle to export ("" for the repo root)\n` +
      `  --space <name>     the unrestricted trust space (required; see schema/trust-spaces.md)\n` +
      `  --out <dir>        destination directory (new or empty; must not be inside the repo)\n` +
      `  --root <dir>       repository root (default: cwd)\n` +
      `  --links keep|remove  links to sections not in the copy: keep them (default),\n` +
      `                     or remove the link and keep its text\n` +
      `  --plain            drop the x-taflux-state: block and sources[].x-taflux-source\n`,
  );
}

/**
 * Why the destination cannot be used, or null. It must be new or empty: the
 * export never deletes anything. Emptying it would cost the whole folder if
 * `--out` names the wrong one, and writing among older files would leave
 * notes in the copy that the bundle no longer has.
 */
async function destinationProblem(dir: string): Promise<string | null> {
  try {
    const entries = await readdir(dir);
    return entries.length === 0 ? null : `${dir} is not empty`;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    if (code === "ENOTDIR") return `${dir} is not a directory`;
    throw err;
  }
}

async function writeFiles(dir: string, files: ExportedFile[]): Promise<void> {
  for (const f of files) {
    const target = join(dir, f.file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, f.markdown, "utf8");
  }
}

/** The order the report names the reasons in. */
const REASONS: readonly LinkOutsideReason[] = [
  "retired",
  "quarantine",
  "successor",
  "inbox",
  "other_bundle",
  "invalid_link",
];

/**
 * The lines the report ends with (E-L5): whether the copy is complete, with
 * the links that point at sections not in it, by reason; and a warning with
 * the number of `secret` sections, if there are any. English, like every
 * message of the CLI.
 */
export function exportReport(
  linksOutside: Partial<Record<LinkOutsideReason, number>>,
  links: ExportLinks,
  secretSections: number,
): string[] {
  const lines: string[] = [];
  const counted = REASONS.filter((r) => (linksOutside[r] ?? 0) > 0);
  if (counted.length === 0) {
    lines.push("No links to sections outside the export found.");
  } else {
    const total = counted.reduce((n, r) => n + (linksOutside[r] ?? 0), 0);
    lines.push(
      `The export is not complete: ${total} link(s) point at sections not in the copy ` +
        `(${counted.map((r) => `${r}: ${linksOutside[r]}`).join(", ")}); ` +
        (links === "remove" ? "they were removed, their text kept." : "they were kept (--links keep)."),
    );
  }
  if (secretSections > 0) {
    lines.push(
      `This copy contains ${secretSections} section(s) classified secret. It is meant for ` +
        `in-house use and must not leave the house.`,
    );
  }
  return lines;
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
  if (args.links !== "keep" && args.links !== "remove") {
    process.stderr.write(`--links must be keep or remove (got "${args.links}")\n`);
    return 2;
  }
  const links: ExportLinks = args.links;

  const root = resolve(args.root);
  const out = resolve(args.out);
  if (out.startsWith(`${root}/`) || out === root) {
    process.stderr.write(
      `refusing to export into the repository itself: the export is a build ` +
        `artifact and must not be committed back.\n`,
    );
    return 2;
  }
  const problem = await destinationProblem(out);
  if (problem) {
    process.stderr.write(`${problem}. The export deletes nothing: name a new directory, or empty this one yourself.\n`);
    return 2;
  }

  const fs = new BundleFileSystem(root);
  const policy = await loadTrustSpaces(fs);
  if (!hasTrustSpace(policy, args.space)) {
    process.stderr.write(
      `"${args.space}" is not a trust space. Known: ` + `${policy.spaces.map((s) => s.name).join(", ")}\n`,
    );
    return 2;
  }
  const space = resolveTrustSpace(policy, args.space);
  // Before anything is read or written: a restricted space gets no copy.
  try {
    assertExportSpace(space);
  } catch (err) {
    if (!(err instanceof ExportRefusedError)) throw err;
    process.stderr.write(`${err.message}\n`);
    return 2;
  }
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
  const bundle = target;
  // Bundles that edges of the exported notes point into: their edges break.
  const linkedOut = new Set<string>();
  const warnings: string[] = [];

  // The inbox is never exported: its content is unconfirmed and its reader
  // groups the narrowest.
  const isInbox = bundle.path === inbox;
  if (isInbox) warnings.push(`skipped "${bundle.path}": the inbox is never exported`);
  const allFiles = new Set((await fs.listFiles(".")).filter(isKnowledgePath));
  const notes: { file: string; doc: ReturnType<typeof parseDocument> }[] = [];
  let skippedInbox = 0;
  for (const rel of [...allFiles].sort()) {
    if (isInbox || bundles.bundlePathOf(rel) !== bundle.path) continue;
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
    warnings.push(`${bundle.path || "(root)"}: skipped ${skippedInbox} note(s) in its inbox: they are not filed yet`);
  }

  // ADR 0047: which exceptions across bundles hold now; only those
  // go with the copy, without their approval block (okf-export.ts).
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
    links,
    // Where a linked file outside the copy lies (E-L5): an inbox, another
    // bundle; any other path names no knowledge file (`invalid_link`).
    placeOf: (file) =>
      !allFiles.has(file)
        ? undefined
        : isInboxFile(file, bundles) || bundles.bundlePathOf(file) === inbox
          ? "inbox"
          : bundles.bundlePathOf(file) !== bundle.path
            ? "other_bundle"
            : undefined,
    exceptionHolds: (file, sectionId, edge) => holding.has(`${file}#${sectionId}|${edge.type}|${edge.to}`),
    confirmationHolds: (file, sectionId, edge) => confirmed.has(`${file}#${sectionId}|${edge.type}|${edge.to}`),
  });
  warnings.push(...result.warnings.map((w) => `${bundle.path || "(root)"}: ${w}`));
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
          ? // biome-ignore lint/style/noNonNullAssertion: descriptionOfMarkdown depends on the text only; the same call just before returned a value.
            { description: descriptionOfMarkdown(f.markdown)! }
          : {}),
      })),
      [bundle],
    ),
    allBundles: [bundle],
  });

  if (!isInbox) {
    await writeFiles(out, result.files);
    await mkdir(out, { recursive: true });
    await writeFile(
      join(out, "index.md"),
      index.markdown.replace(/^---\n[\s\S]*?\n---/, `---\n${serializeOkfVersion(OKF_VERSION)}\n---`),
      "utf8",
    );
  }

  if (linkedOut.size > 0) {
    warnings.push(
      `edges into ${[...linkedOut].sort().join(", ")} will not resolve in ` +
        `this copy. That is legal — consumers must tolerate broken links ` +
        `(§6.1) — but it is a deliberate omission, not an accident.`,
    );
  }

  // Every export is an event worth a line: which bundle, with which options.
  // Best-effort, like every audit line after the fact.
  try {
    await new FileAuditLog(root).append({
      kind: "export",
      at: nowIso(),
      bundle: target.path,
      space: space.name,
      files: result.files.length,
      omitted_files: result.omitted.length,
      plain: args.plain,
      links,
    });
  } catch {
    warnings.push("the audit line for this export could not be written");
  }

  process.stdout.write(
    `Exported ${result.files.length} concept(s) from "${target.path || "(repo root)"}" ` +
      `for space "${space.name}" to ${out}\n`,
  );
  for (const w of warnings) process.stdout.write(`  warning: ${w}\n`);
  for (const line of exportReport(result.linksOutside, links, result.secretSections)) {
    process.stdout.write(`${line}\n`);
  }
  return 0;
}

const invoked = process.argv[1] ?? "";
if (invoked.includes("taflux-export") || invoked.endsWith("export-okf.js")) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

export { bundleIndexPathFor };
