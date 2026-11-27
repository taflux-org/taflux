import { Document, parseDocument as parseYamlDoc } from "yaml";

import type { Edge, NoteState } from "./types.js";
import {
  isWithinPath,
  normalizeBundlePath,
  type BundleInfo,
} from "./bundles.js";
import { refOfEdge } from "./relations.js";

/**
 * The referrer register.
 *
 * An edge is stored once, at its owning section; within one repository the
 * index answers "who points here". Across bundles that may live in other
 * repositories, nothing does, so each bundle publishes its outgoing
 * references; a periodic run resolves them and files broken ones as "source
 * changed" review events, reusing the source watcher's mechanism.
 */

/** The published register of one bundle. */
export const REFERRER_FILENAME = ".taflux-referrers.yaml";

export function referrerPathFor(bundle: string): string {
  const ns = normalizeBundlePath(bundle);
  return ns === "" ? REFERRER_FILENAME : `${ns}/${REFERRER_FILENAME}`;
}

/** One published outgoing reference. */
export interface ReferrerEntry {
  /** Address of the far end, `bnd_7f3a91:sec-b1e8d4`. */
  target: string;
  /** Which of our sections points there. */
  from_section: string;
  from_file: string;
  rel: string;
}

export interface ReferrerRegister {
  bundle_id: string;
  references: ReferrerEntry[];
}

/**
 * The outgoing references of one bundle: stored edges whose far end lies in
 * another bundle. Structural edges and mentions are not stored, and an edge
 * written `sec-…` never leaves its file.
 */
export function collectOutgoingReferences(
  bundle: BundleInfo,
  // Only the sections' ids and edges are read: a note summary
  // (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md) serves as well as a full state.
  notes: readonly {
    file: string;
    state: Pick<NoteState, "sections"> | {
      sections: readonly { id: string; edges?: readonly Pick<Edge, "type" | "to">[] }[];
    };
  }[],
  bundlePathOf: (file: string) => string | null,
  bundleIdOf: (bundleId: string) => BundleInfo | undefined,
): ReferrerEntry[] {
  const ns = normalizeBundlePath(bundle.path);
  const out: ReferrerEntry[] = [];
  for (const note of notes) {
    if (!isWithinPath(ns, note.file)) continue;
    // Skip files of nested bundles.
    if (bundlePathOf(note.file) !== ns) continue;
    for (const state of note.state.sections) {
      for (const e of state.edges ?? []) {
        const ref = refOfEdge(e, note.file);
        if (!ref || !ref.bundleId) continue;
        const targetNs = bundleIdOf(ref.bundleId)?.path ?? null;
        // Edges within this bundle are answered by the index.
        if (targetNs !== null && normalizeBundlePath(targetNs) === ns) continue;
        out.push({
          target: e.to,
          from_section: state.id,
          from_file: note.file,
          rel: e.type,
        });
      }
    }
  }
  return out.sort(
    (a, b) =>
      a.from_file.localeCompare(b.from_file) ||
      a.from_section.localeCompare(b.from_section) ||
      a.rel.localeCompare(b.rel) ||
      a.target.localeCompare(b.target),
  );
}

export function serializeReferrerRegister(register: ReferrerRegister): string {
  const doc = new Document({
    bundle_id: register.bundle_id,
    references: register.references.map((r) => ({
      from_file: r.from_file,
      from_section: r.from_section,
      rel: r.rel,
      target: r.target,
    })),
  });
  return String(doc);
}

export function parseReferrerRegister(
  text: string | null | undefined,
): ReferrerRegister | null {
  if (!text || text.trim() === "") return null;
  const parsed = parseYamlDoc(text).toJS() as unknown;
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  const bundleId = obj["bundle_id"];
  if (typeof bundleId !== "string") return null;
  const raw = obj["references"];
  const references = Array.isArray(raw)
    ? (raw.filter((r) => r && typeof r === "object") as ReferrerEntry[])
    : [];
  return { bundle_id: bundleId, references };
}
