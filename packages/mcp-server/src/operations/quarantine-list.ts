import {
  type Classification,
  type FileSystemPort,
  getSection,
  getSectionState,
  listSections,
  noteStateOf,
  seenHash,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { unchangedSince, validProposal } from "../inbox/proposals.js";
import { isKnowledgeFile, readView } from "./notes.js";

/** The target's text now, and whether it changed since the proposal. */
async function proposalTarget(
  fs: FileSystemPort,
  ref: string,
  base: string,
): Promise<{ target_body?: string; target_changed: boolean }> {
  const [file, id] = ref.split("#") as [string, string];
  const md = await fs.readFile(file);
  const section = md ? getSection(readView(md), id) : undefined;
  if (!section) return { target_changed: true };
  return {
    target_body: section.body,
    target_changed: !unchangedSince(base, section),
  };
}

/**
 * One quarantined section. The three `quarantined_*` fields are the parts of
 * the header's `quarantine: { by, at, token }`, kept flat in this output so
 * the editor's list and the receipt lookup need no change.
 */
export interface QuarantineItem {
  file: string;
  section_id: string;
  title: string;
  body: string;
  /** The checksum of title and text, for «Release and confirm» (`seenHash`). */
  seen_hash: string;
  /** Which write-only client produced it (§3.5 quota, editor filter). */
  quarantined_by?: string;
  /** The token bound to this section; the receipt URL carries it. */
  quarantine_token?: string;
  /**
   * When the blind write landed. Output only and set server-side, since a
   * client-chosen date could make text look older or fresher than it is.
   */
  quarantined_at?: string;
  type?: string;
  classification?: Classification;
  bundle?: string;
  /**
   * A proposal to an existing section (Schritt 9): the section it is for
   * (`file#sec-…`), why, and that section's text now, for the view side
   * by side. `target_changed`: the section changed since the proposer saw
   * it; taking it over is then refused (ADR 0019).
   */
  proposal_for?: string;
  proposal_reason?: string;
  target_body?: string;
  target_changed?: boolean;
}

export interface QuarantineListResult {
  items: QuarantineItem[];
}

/**
 * Lists quarantined sections so a human can release, commit or discard them
 * (E5-a §3.4). Human-only: this is the one place blind-written text is meant
 * to be read, and it is read from the worktree since quarantined sections are
 * never indexed.
 *
 * Optional filters:
 *  - `token`: the single section a receipt URL points to; an unknown token
 *    yields an empty list rather than an error.
 *  - `client_id`: sections produced by one write-only client.
 *  - `file`: sections in one note.
 */
export async function listQuarantineOp(
  fs: FileSystemPort,
  args: { token?: string; client_id?: string; file?: string } = {},
  /**
   * Since Schritt 7: only the files the directory names, plus
   * those changed since its marker; every file without it.
   */
  directory?: Directory,
): Promise<QuarantineListResult> {
  const bundles = await loadBundleMap(fs);
  const items: QuarantineItem[] = [];
  const files =
    (await directory?.narrow((store) => store.quarantinePaths(args.client_id))) ?? (await fs.listFiles("."));

  for (const rel of files) {
    if (!isKnowledgeFile(rel)) continue;
    if (args.file !== undefined && rel !== args.file) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    const doc = readView(md);
    const note = noteStateOf(doc);
    const ns = bundles.bundlePathOf(rel);
    const proposal = validProposal(note) ? await proposalTarget(fs, note.proposal_for, note.proposal_base) : undefined;

    for (const section of listSections(doc)) {
      const state = getSectionState(note, section.id);
      const q = state?.quarantine;
      if (!state || !q) continue;
      if (args.token !== undefined && q.token !== args.token) continue;
      if (args.client_id !== undefined && q.by !== args.client_id) continue;
      items.push({
        file: rel,
        section_id: section.id,
        title: section.title,
        body: section.body,
        seen_hash: seenHash(section.title, section.body),
        quarantined_by: q.by,
        quarantine_token: q.token,
        quarantined_at: q.at,
        ...(state.type ? { type: state.type } : {}),
        ...(state.classification ? { classification: state.classification } : {}),
        ...(ns !== null ? { bundle: ns } : {}),
        ...(proposal
          ? {
              // biome-ignore lint/style/noNonNullAssertion: proposal is set only when validProposal(note) holds, and that needs proposal_for.
              proposal_for: note.proposal_for!,
              ...(note.proposal_reason ? { proposal_reason: note.proposal_reason } : {}),
              ...proposal,
            }
          : {}),
      });
    }
  }

  items.sort((a, b) => a.file.localeCompare(b.file) || a.section_id.localeCompare(b.section_id));
  return { items };
}
