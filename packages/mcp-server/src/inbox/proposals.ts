import { createHash } from "node:crypto";
import {
  type Actor,
  assertCreateInvariants,
  createFile,
  type FileSystemPort,
  footnotesOf,
  type GitAuthor,
  type GitPort,
  getSection,
  insertSection,
  listSections,
  type NoteState,
  normalizeIds,
  noteStateOf,
  nowIso,
  randomSalt,
  SectionChangedError,
  SectionNotFoundError,
  type SectionState,
  WriteRuleError,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import { fitsChecksum } from "../operations/as-read.js";
import { quarantineStamp, UNKNOWN_TYPE } from "../operations/create-section.js";
import { inboxPathFor } from "../operations/inbox.js";
import { parseForWrite, readView } from "../operations/notes.js";
import { citeInBody } from "../operations/sources.js";
import { withUniqueIds } from "../operations/unique-ids.js";
import { finalizeWrite, loadVocabulary } from "../operations/write-path.js";
import { writeSection } from "../operations/write-section.js";

/**
 * Proposals to existing sections (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md
 * §2.6, Schritt 9).
 *
 * At the cloud endpoint `propose_change` writes a note of its own into the
 * inbox repository: the new text as its one section, in quarantine, and in
 * the header the section it is for, a hash of the text the agent saw, and
 * why. The editor backend takes it over like any inbox note (takeover.ts).
 * In the editor a person then takes it over («Übernehmen»: the text goes
 * into the section, checked against the hash, ADR 0019, and the proposal
 * is removed) or discards it as any quarantined note.
 *
 * The endpoint has no main repository (Schritt 11). One that reads compares
 * with its own database first (tools/sections.ts); taking over always
 * compares with the note itself.
 */

const REF_RE = /^[^\s#]{1,400}\.md#sec-[a-z0-9-]{1,40}$/;

/** sha256 of a section body as `sameSectionText` compares it. */
export function bodyHash(body: string): string {
  const normal = body.replace(/\r\n/g, "\n").trim();
  return createHash("sha256").update(normal).digest("hex");
}

/**
 * Whether a section is still what a proposal was made for. Two forms of
 * `proposal_base`: the checksum of title and text, from an endpoint that reads
 * (ADR 0132), and `bodyHash`, from one that only writes and from every proposal
 * made before.
 */
export function unchangedSince(base: string, section: { title: string; body: string }): boolean {
  return base.length === 12 ? fitsChecksum(base, section) : base === bodyHash(section.body);
}

/** Whether header values of a proposal are well-formed (also at takeover). */
export function validProposal(n: NoteState): n is NoteState & { proposal_for: string; proposal_base: string } {
  return (
    typeof n.proposal_for === "string" &&
    REF_RE.test(n.proposal_for) &&
    typeof n.proposal_base === "string" &&
    /^(?:[0-9a-f]{12}|[0-9a-f]{64})$/.test(n.proposal_base) &&
    (n.proposal_reason === undefined || (n.proposal_reason.length <= 500 && !/[\r\n]/.test(n.proposal_reason)))
  );
}

export interface ProposeChangeArgs {
  file: string;
  section_id: string;
  /** The new text of the section. */
  body: string;
  /** What the proposer read: the checksum of the section, or `bodyHash` of its text (`unchangedSince`). */
  base: string;
  reason?: string;
}

export interface ProposeChangeResult {
  file: string;
  commit: string;
  quarantine: { token: string; editor_url: string; client_id: string };
}

export async function proposeChangeOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  args: ProposeChangeArgs,
  quarantine: { clientId: string; editorBaseUrl?: string },
): Promise<ProposeChangeResult> {
  const target = `${args.file}#${args.section_id}`;
  if (!REF_RE.test(target)) {
    throw new SectionNotFoundError(args.file, args.section_id, []);
  }
  if (!args.body || args.body.trim() === "") {
    throw new WriteRuleError("propose_change requires a non-empty `body`.", {
      reason: "body_required",
    });
  }
  const reason = args.reason
    ?.replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 500);
  const stamp = await quarantineStamp(fs, quarantine);
  const bundles = await loadBundleMap(fs);
  const name = `proposal-${args.section_id}-${randomSalt(3).toString("hex")}.md`;
  const file = inboxPathFor(name, bundles);
  let doc = parseForWrite(
    createFile({
      type: UNKNOWN_TYPE,
      generated: { by: `taflux-agent/${quarantine.clientId}`, at: nowIso() },
    }).markdown,
    file,
  );
  doc = (await withUniqueIds(fs, (ids) => normalizeIds(doc, file, ids))).doc;
  const into = doc;
  // Footnotes (ADR 0100): the proposal may cite what the target section
  // cites, the sources the proposer saw in its text, with their entries
  // copied into the proposal note so it passes the gate on its own. A
  // reference to anything else is refused like an unknown one: the answer
  // says nothing about the rest of the target note.
  const tmd = await fs.readFile(args.file);
  const tdoc = tmd === null ? undefined : readView(tmd);
  const tbody = tdoc ? (getSection(tdoc, args.section_id)?.body ?? "") : "";
  const citable = new Set(footnotesOf(tbody).references);
  const tsources = tdoc ? (noteStateOf(tdoc).sources ?? []).filter((s) => citable.has(s.id)) : [];
  const cited = citeInBody("(proposal)", args.body, tsources, [], new Map(), citable);
  const inserted = await withUniqueIds(fs, (ids) =>
    insertSection(into, { title: "Proposed change", body: cited.body, depth: 2 }, ids),
  );
  const state: SectionState = {
    id: inserted.id,
    type: UNKNOWN_TYPE,
    validity: "current",
    tier: "informational",
    classification: "internal",
    curation: "human_only",
    quarantine: stamp.field,
    ...(cited.references.length > 0 ? { sources: cited.references } : {}),
  };
  assertCreateInvariants(state);
  const note: NoteState = {
    proposal_for: target,
    proposal_base: args.base,
    ...(reason ? { proposal_reason: reason } : {}),
    ...(cited.references.length > 0 ? { sources: tsources.filter((x) => cited.references.includes(x.id)) } : {}),
    sections: [state],
  };
  const { commit } = await finalizeWrite(
    fs,
    git,
    author,
    await loadVocabulary(fs),
    file,
    inserted.doc,
    note,
    `taflux: propose_change ${target}`,
    [],
    bundles,
    {
      actor: "agent",
      previous: null,
      generatedBy: `taflux-agent/${quarantine.clientId}`,
    },
  );
  return { file, commit, quarantine: stamp.receipt };
}

export interface ApplyProposalResult {
  target: string;
  commit: string;
  removed: string;
}

/**
 * «Übernehmen» in the editor: writes the proposal's text into the section
 * it names, refused when the section changed since the proposer saw it
 * (ADR 0019), then removes the proposal note. Two commits, under the one
 * write lock the tool holds. A person only: the target becomes
 * unconfirmed like after every change, and leaves the cloud until
 * someone confirms it (§2.6).
 */
export async function applyProposalOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  proposalFile: string,
  actor: Actor,
  /** Must be the file the proposal names; the role check ran on it. */
  targetFile: string,
): Promise<ApplyProposalResult> {
  const md = await fs.readFile(proposalFile);
  if (md === null) throw new SectionNotFoundError(proposalFile, "", []);
  const pdoc = readView(md);
  const pnote = noteStateOf(pdoc);
  if (!validProposal(pnote)) {
    throw new WriteRuleError(`${proposalFile} is not a proposal`, {
      reason: "not_a_proposal",
      params: { file: proposalFile },
    });
  }
  const [section] = listSections(pdoc);
  if (!section) throw new SectionNotFoundError(proposalFile, "", []);
  const [file, sectionId] = pnote.proposal_for.split("#") as [string, string];
  if (file !== targetFile) {
    // The decision point checked the person's rights on target_file.
    throw new SectionNotFoundError(targetFile, sectionId, []);
  }
  const tmd = await fs.readFile(file);
  const current = tmd ? getSection(readView(tmd), sectionId) : undefined;
  if (!current) throw new SectionNotFoundError(file, sectionId, []);
  if (!unchangedSince(pnote.proposal_base, current)) {
    throw new SectionChangedError(file, sectionId);
  }
  const written = await writeSection(fs, git, author, file, sectionId, section.body, actor, false, {
    base_body: current.body,
  });
  if (!fs.deleteFile) throw new Error("this repository cannot delete files");
  await fs.deleteFile(proposalFile);
  await git.commit(
    [proposalFile],
    `taflux: proposal for ${pnote.proposal_for} taken over, ${proposalFile} removed`,
    author,
  );
  return {
    target: pnote.proposal_for,
    commit: written.commit,
    removed: proposalFile,
  };
}
