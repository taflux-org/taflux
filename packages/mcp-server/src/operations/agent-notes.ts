import {
  type BundleMap,
  contradictionBlocks,
  contradictionInForce,
  type EdgeHit,
  exceptionHolds,
  type IndexPort,
  type ReadableBundles,
  type RelationRole,
  relationRole,
  ruleScopeOf,
  SectionNotFoundError,
  type Vocabulary,
} from "@taflux/knowledge-store";
import type { NoteOutline } from "@taflux/retrieval";
import type { Directory, DirectoryLists } from "../directory.js";
import { directoryUnavailable } from "./note-context.js";
import { stateLine } from "./read-sections.js";

/**
 * What an agent learns about whole notes and edges (ADR 0133): from the
 * database only, never from the files. How a note is built and which notes
 * there are comes from the directory, the edges from the search index. Sections in
 * quarantine are left out where the rows are read (ADR 0128).
 *
 * People get more, from the file: `readNote`, `listNotes`, `listRelationsOp`.
 */

/** How long a call waits for the newest commit, usually the agent's own, before it answers with what is there. */
const NEWEST_COMMIT_WAIT_MS = 2000;

async function directoryNow(directory: Directory | undefined): Promise<DirectoryLists> {
  const lists = await directory?.lists?.();
  if (!lists) throw directoryUnavailable();
  if (lists.head && lists.marker !== lists.head) await lists.waitFor(lists.head, NEWEST_COMMIT_WAIT_MS);
  return lists;
}

/** `list_notes`: the notes with a section the agent may see, each under the title it may see. */
export async function agentNotesOp(
  directory: Directory | undefined,
  readable: ReadableBundles,
  prefix?: string,
): Promise<{ file: string; title: string }[]> {
  const { store } = await directoryNow(directory);
  const start = prefix?.replace(/^(\.?\/)+|\/+$/g, "");
  const notes = await store.agentNotes(readable.ids, start === "." ? undefined : start);
  return notes.sort((a, b) => a.file.localeCompare(b.file));
}

/** `read_note`: how the note is built and its sources; `undefined` if there is none for this agent. */
export async function noteOutlineOp(
  directory: Directory | undefined,
  readable: ReadableBundles,
  file: string,
): Promise<NoteOutline | undefined> {
  const { store } = await directoryNow(directory);
  return store.noteOutline(file, readable.ids);
}

export function renderOutline(n: NoteOutline): string {
  const lines = [`# ${n.title}`, `${n.file}${n.type ? `, ${n.type}` : ""}, fingerprint ${n.fingerprint}`, ""];
  for (const s of n.sections) {
    lines.push(
      `${"  ".repeat(Math.max(0, s.depth - 1))}- ${s.title} [${s.section_id}] ` +
        `(${stateLine(s.state)}, ${s.length} characters)`,
    );
  }
  if (n.sources.length) {
    lines.push("", "Sources:");
    for (const s of n.sources) lines.push(`- [^${s.id}] ${[s.title, s.resource].filter(Boolean).join(" — ")}`);
  }
  lines.push("", "Read the texts you need with one call of read_sections.");
  return lines.join("\n");
}

/** One edge as an agent sees it: the fields of `RelationView` the index can answer. */
export interface AgentRelation {
  rel: string;
  target: string;
  file: string;
  section_id: string;
  origin: string;
  dangling: boolean;
  incoming?: true;
  reverse?: string;
  state?: string;
  note?: string;
  title?: string;
  validity?: string;
  trust?: string;
  role?: RelationRole;
  in_force?: false;
  blocks?: false;
  exception?: { status: string };
}

const STRUCTURE = ["parent", "child", "prev", "next", "sibling"];

/** `list_relations`: every edge of one section, both directions, the far ends named. */
export async function agentRelationsOp(
  deps: { index: IndexPort; bundles: BundleMap; readable: ReadableBundles; vocab: Vocabulary },
  at: { file: string; section_id: string },
): Promise<{ file: string; section_id: string; relations: AgentRelation[]; pending: AgentRelation[] }> {
  const { index, bundles, vocab } = deps;
  if (!index.readSections || !index.outlinks || !index.backlinks) throw new Error("this index cannot answer for edges");
  const [self] = await index.readSections([at], deps.readable);
  if (!self) throw new SectionNotFoundError(at.file, at.section_id, []);
  const [out, back] = await Promise.all([
    index.outlinks(at.file, at.section_id),
    index.backlinks(at.file, at.section_id),
  ]);

  const view = (e: EdgeHit, incoming: boolean): AgentRelation => {
    const rel = incoming && e.origin === "text" ? "mentioned_by" : e.rel;
    const v: AgentRelation = {
      rel,
      target: `${e.file}#${e.section_id}`,
      file: e.file,
      section_id: e.section_id,
      origin: incoming ? "incoming" : e.origin,
      dangling: e.dangling,
      ...(incoming ? { incoming: true as const } : {}),
      ...(e.state ? { state: e.state } : {}),
      ...(e.note !== undefined ? { note: e.note } : {}),
      ...(e.title ? { title: e.title } : {}),
      ...(e.validity ? { validity: e.validity } : {}),
      ...(e.trust ? { trust: e.trust } : {}),
      ...(e.exception !== undefined && e.exception !== "legacy" ? { exception: { status: e.exception } } : {}),
    };
    // Named as read from here (ADR 0044).
    const reverse = incoming ? vocab.relations.get(rel)?.reverse : undefined;
    if (reverse) v.reverse = reverse;
    const role = relationRole(vocab, rel);
    if (role) v.role = role;
    if (role === "contradiction" && !e.dangling) {
      const end = (file: string) => ({
        bundleId: bundles.bundleOf(file)?.bundle_id,
        scope: ruleScopeOf(bundles, file),
      });
      // ADR 0036 and ADR 0049, as for people.
      if (!contradictionInForce(end(at.file), end(e.file))) v.in_force = false;
      else if (!contradictionBlocks(end(at.file), end(e.file))) v.blocks = false;
    }
    return v;
  };
  const relations = [
    // A heading beside this one that the index does not hold waits in quarantine.
    ...out.filter((e) => e.origin !== "structure" || !e.dangling).map((e) => view(e, false)),
    ...back
      .filter((e) => e.origin === "stored" || (e.origin === "text" && e.rel === "mentions"))
      // At the rule only while the exception holds (ADR 0047).
      .filter((e) => e.exception === undefined || exceptionHolds(e.exception))
      .map((e) => view(e, true)),
  ];
  const rank = (rel: string): number => (STRUCTURE.includes(rel) ? STRUCTURE.indexOf(rel) : STRUCTURE.length);
  relations.sort(
    (a, b) =>
      rank(a.rel) - rank(b.rel) ||
      a.rel.localeCompare(b.rel) ||
      (a.title ?? a.target).localeCompare(b.title ?? b.target),
  );
  return {
    ...at,
    relations,
    pending: relations.filter((r) => !r.incoming && r.state !== undefined && r.state !== "confirmed"),
  };
}
