import {
  addressableView,
  listSections,
  noteStateOf,
  parseDocument,
  refOfEdge,
  relationRole,
  bindsConfirmation,
  edgeClassOfRole,
  edgeConfirmationStatus,
  termsOf,
  type Actor,
  type FileSystemPort,
  type IndexPort,
  type RelationRole,
  type NoteState,
  type ParsedDocument,
} from "@taflux/knowledge-store";
import { fingerprintIn } from "./fingerprints.js";

import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { resolveRef } from "../ref-resolver.js";
import { actingRights } from "./acting-rights.js";
import { isKnowledgeFile, stateOrClosed } from "./notes.js";
import { loadVocabulary } from "./write-path.js";

/**
 * One open edge waiting for a person who may decide it
 * (`list_edge_proposals`, C5, decided 2026-11-26,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0).
 */
export interface EdgeProposal {
  /** The section that owns the edge (the file it is stored in). */
  file: string;
  section_id: string;
  title: string;
  /** The owner's bundle path; absent outside every bundle. */
  bundle?: string;
  rel: string;
  /** What the code reads into the edge type (vocabulary `role`). */
  role?: RelationRole;
  /** The target as stored: pass it to `settle_relation` unchanged. */
  target: string;
  /**
   * `proposed`: someone proposes it (every edge set with set_relation is a
   * proposal first, ADR 0048); `removed`: someone asks to remove a
   * confirmed edge; `lapsed`: a person confirmed it, and one of the two
   * texts has changed since (ADR 0048, point 4).
   */
  state: "proposed" | "removed" | "lapsed";
  note?: string;
  target_file: string;
  target_section_id: string;
  target_title: string;
  /** The target's bundle path; absent outside every bundle. */
  target_bundle?: string;
}

export interface EdgeProposalsResult {
  items: EdgeProposal[];
  /** Every open edge the asker may decide, also those after this page. */
  total: number;
  offset: number;
}

/** The longest page; the editor asks for less. */
export const EDGE_PROPOSALS_MAX = 200;

/**
 * The open edges the asker may decide: in a file where she holds
 * `confirmer`, with a far end she may read (ADR 0046, point 3). Only
 * current sections; a far end that cannot be found is left out (nothing
 * to read, nothing to decide on).
 *
 * Fail-closed: an edge whose owner file she may not confirm in, or whose
 * far end she may not read, is not shown and not counted. A count of
 * edges into a bundle she cannot read would tell that such edges exist;
 * here, unlike a refusal, nothing needs explaining.
 *
 * Which files are read: with a usable directory, those of the readable
 * bundles that store an open edge (`catalog.links`), plus every file
 * changed since its marker; without it, every file. The file is the
 * truth: the roles and the far ends are checked on what is read.
 */
export async function listEdgeProposalsOp(
  fs: FileSystemPort,
  actor: Actor,
  args: {
    /** The bundles the asker may read ('' for files outside every bundle). */
    readable: readonly string[];
    limit?: number;
    offset?: number;
  },
  ctx: { index?: IndexPort | undefined; directory?: Directory | undefined } = {},
): Promise<EdgeProposalsResult> {
  const bundles = await loadBundleMap(fs);
  const vocab = await loadVocabulary(fs);
  const rights = await actingRights(fs, actor);
  // The relations whose confirmation may lapse (ADR 0048, point 4).
  const bound = termsOf(vocab, "relation").filter((t) => bindsConfirmation(vocab, t));
  const paths =
    (await ctx.directory?.narrow(async (store) => [
      ...(await store.openEdgePaths(args.readable)),
      ...(await store.confirmedEdgePaths(args.readable, bound)),
    ])) ?? (await fs.listFiles("."));

  // A far end's document once per call (for its fingerprint).
  const docs = new Map<string, { doc: ParsedDocument; note: NoteState } | null>();
  const sectionAt = async (file: string): Promise<{ doc: ParsedDocument; note: NoteState } | null> => {
    if (!docs.has(file)) {
      const md = await fs.readFile(file);
      if (md === null) docs.set(file, null);
      else {
        const doc = parseDocument(md);
        docs.set(file, { doc, note: noteStateOf(doc) });
      }
    }
    return docs.get(file) ?? null;
  };

  // A far end's title once per section, its file once per call.
  const titles = new Map<string, Map<string, string> | null>();
  const titleIn = async (file: string, id: string): Promise<string | undefined> => {
    if (!titles.has(file)) {
      const md = await fs.readFile(file);
      titles.set(
        file,
        md === null
          ? null
          : new Map(
              listSections(addressableView(parseDocument(md))).map((s) => [s.id, s.title]),
            ),
      );
    }
    return titles.get(file)?.get(id);
  };

  const items: EdgeProposal[] = [];
  for (const file of [...new Set(paths)].sort((a, b) => a.localeCompare(b))) {
    if (!isKnowledgeFile(file)) continue;
    // Checked before the file is read: no confirmer, nothing of it shown.
    if (!rights.mayConfirm(file)) continue;
    const md = await fs.readFile(file);
    if (md === null) continue;
    const parsed = parseDocument(md);
    const note = noteStateOf(parsed);
    const ownBundle = bundles.bundlePathOf(file);
    for (const section of listSections(addressableView(parsed))) {
      const state = stateOrClosed(note, section.id);
      if (state.validity !== "current") continue;
      for (const e of state.edges ?? []) {
        const role = relationRole(vocab, e.type);
        // ADR 0048, point 3: a proposal without a role only widens the
        // search; it may stay a proposal and is decided under
        // «Zusammenhang». A removal wish is listed for every class.
        if (e.state === "proposed" && edgeClassOfRole(role) === 0) continue;
        const open = e.state === "proposed" || e.state === "removed";
        if (!open && !e.confirmation) continue;
        const ref = refOfEdge(e, file);
        if (!ref) continue;
        const far = await resolveRef({ fs, bundles, index: ctx.index }, ref);
        const farFile = far.file ?? (ref.file || undefined);
        if (!farFile || !rights.mayRead(farFile)) continue;
        let itemState: EdgeProposal["state"];
        if (open) itemState = e.state as "proposed" | "removed";
        else {
          const at = await sectionAt(farFile);
          const status = edgeConfirmationStatus(e, {
            s: fingerprintIn(parsed, note, section.id),
            t: at ? fingerprintIn(at.doc, at.note, ref.sectionId) : undefined,
          });
          if (status !== "lapsed") continue;
          itemState = "lapsed";
        }
        const farTitle = await titleIn(farFile, ref.sectionId);
        if (farTitle === undefined) continue;
        const farBundle = bundles.bundlePathOf(farFile);
        items.push({
          file,
          section_id: section.id,
          title: section.title,
          ...(ownBundle !== null ? { bundle: ownBundle } : {}),
          rel: e.type,
          ...(role ? { role } : {}),
          target: e.to,
          state: itemState,
          ...(e.note !== undefined ? { note: e.note } : {}),
          target_file: farFile,
          target_section_id: ref.sectionId,
          target_title: farTitle,
          ...(farBundle !== null ? { target_bundle: farBundle } : {}),
        });
      }
    }
  }

  const offset = Math.max(0, Math.floor(args.offset ?? 0));
  const limit = Math.min(
    EDGE_PROPOSALS_MAX,
    Math.max(1, Math.floor(args.limit ?? EDGE_PROPOSALS_MAX)),
  );
  return { items: items.slice(offset, offset + limit), total: items.length, offset };
}
