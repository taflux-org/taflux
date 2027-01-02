import {
  type BundleMap,
  type EdgeHit,
  exceptionHolds,
  type IndexPort,
  type PrecedenceNotHere,
  type ReadableBundles,
  relationRole,
  type StoredSection,
  sectionChecksum,
  termForRole,
  type Vocabulary,
} from "@taflux/knowledge-store";
import { contradictionKindReader } from "./contradictions.js";
import {
  type PrecedenceEntry,
  type PrecedenceHidden,
  precedenceFor,
  renderNotHere,
  renderPrecedence,
  renderPrecedenceHidden,
} from "./precedence.js";
import { citeAsLink, linkedTitle, urlOf } from "./section-link.js";

/**
 * `read_sections` (ADR 0130): several sections with their edges in one call.
 *
 * Read from the endpoint's own index only, never from the files, at every
 * endpoint. What the index does not hold — too confidential for this trust
 * space, in quarantine, unknown, or saved a moment ago — is one and the same
 * answer: not here.
 */

export interface SectionAddress {
  file: string;
  section_id: string;
}

/** An edge that says nothing about which text applies; those stand in `precedence`. */
export interface ReadEdge extends SectionAddress {
  /** As it reads from this section: the term, or its reverse for an edge another section owns. */
  rel: string;
  direction: "out" | "in";
  title: string;
  note?: string;
  /** Not decided by a person yet. */
  proposed?: true;
  /** Given when the other section is not current any more. */
  validity?: string;
}

export interface ReadSection extends SectionAddress {
  title: string;
  /** Where a person opens it in the editor (ADR 0135). */
  url?: string;
  depth: number;
  body: string;
  state: StoredSection["state"];
  /** Characters of the whole text. */
  length: number;
  /** Only with the whole text: whoever has read half of it must not replace it. */
  checksum?: string;
  /** `body` is only the beginning. */
  truncated?: true;
  precedence?: PrecedenceEntry[];
  precedence_hidden?: PrecedenceHidden[];
  precedence_not_here?: PrecedenceNotHere;
  edges?: ReadEdge[];
  /** Edges beyond the limit, by kind. */
  edges_left?: { rel: string; count: number }[];
  /** Edges whose other side lies in a bundle the asker may not read. */
  edges_not_readable?: { rel: string; count: number }[];
}

export interface ReadSectionsResult {
  sections: ReadSection[];
  /** Did not fit into this answer; to be asked for in the next call. */
  left_out: (SectionAddress & { title: string; length: number })[];
  not_found: SectionAddress[];
  not_readable: SectionAddress[];
}

export interface ReadSectionsDeps {
  index: IndexPort;
  bundles: BundleMap;
  readable: ReadableBundles;
  vocab: Vocabulary;
  /** ADR 0114: what this endpoint lacks at these sections. */
  notHere: (sections: readonly SectionAddress[]) => Promise<Map<string, PrecedenceNotHere>>;
  /** The address of the editor; without it, no section carries a link. */
  editorBaseUrl?: string;
}

const keyOf = (s: SectionAddress): string => `${s.file}#${s.section_id}`;

export async function readSectionsOp(
  deps: ReadSectionsDeps,
  asked: readonly SectionAddress[],
  limits: { chars: number; edges: number },
): Promise<ReadSectionsResult> {
  const { index, bundles, vocab } = deps;
  if (!index.readSections) throw new Error("this index cannot read sections by address");
  const wanted = [...new Map(asked.map((s) => [keyOf(s), s])).values()];
  const readableIds = new Set(deps.readable.ids);
  // Decided from the path and the manifests alone, so it says nothing about
  // whether the section exists (ADR 0010, point 4).
  const mayRead = (file: string): boolean => readableIds.has(bundles.bundleOf(file)?.bundle_id ?? "");
  const not_readable = wanted.filter((s) => bundles.bundleOf(s.file) !== undefined && !mayRead(s.file));
  const open = wanted.filter((s) => !not_readable.includes(s));
  const found = new Map((await index.readSections(open, deps.readable)).map((s) => [keyOf(s), s]));
  const held = open.flatMap((s) => found.get(keyOf(s)) ?? []);

  // Every edge of the sections once, for both lists below.
  const [out, back] = await Promise.all(
    (["outlinks", "backlinks"] as const).map(
      async (dir) =>
        new Map(
          await Promise.all(
            held.map(async (s) => [keyOf(s), (await index[dir]?.(s.file, s.section_id)) ?? []] as const),
          ),
        ),
    ),
  );
  const at = (m: Map<string, EdgeHit[]> | undefined, file: string, id: string): EdgeHit[] =>
    m?.get(keyOf({ file, section_id: id })) ?? [];
  const terms = {
    contradiction: termForRole(vocab, "contradiction"),
    exception: termForRole(vocab, "exception"),
    refinement: termForRole(vocab, "refinement"),
    parallel: termForRole(vocab, "parallel"),
  };
  const hidden = new Map<string, PrecedenceHidden[]>();
  const [precedence, notHere] = await Promise.all([
    precedenceFor(
      {
        ...unusedIndex,
        outlinks: async (file, id) => at(out, file, id),
        backlinks: async (file, id) => at(back, file, id),
      },
      held,
      terms,
      mayRead,
      hidden,
      contradictionKindReader(bundles),
    ),
    deps.notHere(held),
  ]);

  const result: ReadSectionsResult = {
    sections: [],
    left_out: [],
    not_found: open.filter((s) => !found.has(keyOf(s))),
    not_readable,
  };
  let left = limits.chars;
  for (const s of held) {
    const key = keyOf(s);
    const own = precedence.get(key);
    const more = hidden.get(key);
    const missing = notHere.get(key);
    const section: ReadSection = {
      file: s.file,
      section_id: s.section_id,
      title: s.title,
      ...urlOf(deps.editorBaseUrl, s.section_id),
      depth: s.depth,
      body: s.body,
      state: s.state,
      length: s.body.length,
      checksum: sectionChecksum(s.title, s.body),
      ...(own ? { precedence: own } : {}),
      ...(more ? { precedence_hidden: more } : {}),
      ...(missing ? { precedence_not_here: missing } : {}),
      ...edgesOf(s, at(out, s.file, s.section_id), at(back, s.file, s.section_id), {
        vocab,
        mayRead,
        limit: limits.edges,
        deciding: new Set(Object.values(terms).filter((t): t is string => t !== undefined)),
      }),
    };
    const size = renderSection(section).length;
    if (size <= left) {
      result.sections.push(section);
      left -= size;
      continue;
    }
    if (result.sections.length > 0) {
      result.left_out.push({ file: s.file, section_id: s.section_id, title: s.title, length: s.body.length });
      continue;
    }
    // Longer than a whole answer: its beginning, said so, and without a
    // checksum. Nothing else fits beside it.
    const { checksum: _none, ...rest } = section;
    const room = Math.max(0, left - (size - s.body.length));
    result.sections.push({ ...rest, body: startOf(s.body, room), truncated: true });
    left = 0;
  }
  return result;
}

/** The first `max` characters, not cut within a character of two units. */
function startOf(text: string, max: number): string {
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** `precedenceFor` reads edges only; anything else is a mistake here. */
const unusedIndex: IndexPort = {
  upsert: () => Promise.reject(new Error("read only")),
  remove: () => Promise.reject(new Error("read only")),
  rebuild: () => Promise.reject(new Error("read only")),
  query: () => Promise.reject(new Error("not a search")),
};

function edgesOf(
  self: StoredSection,
  out: readonly EdgeHit[],
  back: readonly EdgeHit[],
  how: {
    vocab: Vocabulary;
    mayRead: (file: string) => boolean;
    limit: number;
    /** The relations `precedence` lists at a current section. */
    deciding: ReadonlySet<string>;
  },
): Pick<ReadSection, "edges" | "edges_left" | "edges_not_readable"> {
  const listed: (ReadEdge & { rank: number })[] = [];
  const closed = new Map<string, number>();
  const count = (m: Map<string, number>, rel: string): void => void m.set(rel, (m.get(rel) ?? 0) + 1);
  const add = (e: EdgeHit, direction: "out" | "in"): void => {
    // Headings and neighbours come with the table of contents.
    if (e.dangling || e.state === "removed" || (e.origin !== "stored" && e.origin !== "text")) return;
    if (e.origin === "stored" && how.deciding.has(e.rel)) {
      if (self.state.validity === "current") return;
      // An exception that does not hold is named at the exception only (ADR 0047).
      if (direction === "in" && e.exception !== undefined && !exceptionHolds(e.exception)) return;
    }
    const rel =
      direction === "out"
        ? e.rel
        : e.origin === "text"
          ? "mentioned_by"
          : (how.vocab.relations.get(e.rel)?.reverse ?? `${e.rel} (from there)`);
    if (!how.mayRead(e.file)) {
      count(closed, rel);
      return;
    }
    listed.push({
      rel,
      direction,
      file: e.file,
      section_id: e.section_id,
      title: e.title ?? "",
      ...(e.note !== undefined ? { note: e.note } : {}),
      ...(e.state === "proposed" ? { proposed: true as const } : {}),
      ...(e.validity !== undefined && e.validity !== "current" ? { validity: e.validity } : {}),
      // What takes a section's place first, a mere mention last.
      rank: e.origin === "text" ? 2 : relationRole(how.vocab, e.rel) === "supersedes" ? 0 : 1,
    });
  };
  for (const e of out) add(e, "out");
  for (const e of back) add(e, "in");
  listed.sort((a, b) => a.rank - b.rank);
  const beyond = new Map<string, number>();
  for (const e of listed.slice(how.limit)) count(beyond, e.rel);
  const edges = listed.slice(0, how.limit).map(({ rank: _rank, ...e }) => e);
  const counts = (m: Map<string, number>) => [...m].map(([rel, n]) => ({ rel, count: n }));
  return {
    ...(edges.length ? { edges } : {}),
    ...(beyond.size ? { edges_left: counts(beyond) } : {}),
    ...(closed.size ? { edges_not_readable: counts(closed) } : {}),
  };
}

/** Whether a section applies, how binding it is, and whether a person stands behind it. */
export function stateLine(s: { validity: string; tier?: string; trust: string }): string {
  const trust =
    s.trust === "confirmed"
      ? "confirmed by a person"
      : s.trust === "confirmed_other_text"
        ? "confirmed by a person, but the text has changed since"
        : "not confirmed by a person";
  return `${s.validity}, ${s.tier ?? "informational"}, ${trust}`;
}

/** One section as the model reads it. */
function renderSection(s: ReadSection): string {
  const list = (l: readonly { rel: string; count: number }[]) => l.map((x) => `${x.count} × ${x.rel}`).join(", ");
  const lines = [
    `## ${s.title}`,
    `[${s.file}#${s.section_id}] ${stateLine(s.state)}${s.checksum ? `, checksum ${s.checksum}` : ""}`,
    ...(s.url ? [`Source: ${linkedTitle(s.title, s.url)}`] : []),
    "",
    s.body.trim(),
  ];
  if (s.truncated) {
    lines.push(
      "",
      `(ONLY THE BEGINNING: the text has ${s.length} characters. Ask for it alone with a higher max_chars. ` +
        "It cannot be changed from here without the whole text.)",
    );
  }
  if (s.precedence) lines.push("", renderPrecedence(s.precedence));
  if (s.precedence_hidden) lines.push(renderPrecedenceHidden(s.precedence_hidden));
  if (s.precedence_not_here) lines.push(renderNotHere(s.precedence_not_here));
  if (s.edges) {
    lines.push("", "Connected:");
    for (const e of s.edges) {
      lines.push(
        `- ${e.rel.replace(/_/g, " ")}: «${e.title}» [${e.file}#${e.section_id}]` +
          (e.proposed ? " (proposed)" : "") +
          (e.validity ? ` (${e.validity})` : "") +
          (e.note ? ` — ${e.note}` : ""),
      );
    }
  }
  if (s.edges_left)
    lines.push(`(more edges, not listed: ${list(s.edges_left)}; list_relations shows all where offered)`);
  if (s.edges_not_readable) {
    lines.push(`(edges to a section in a bundle you may not read: ${list(s.edges_not_readable)})`);
  }
  return `${lines.join("\n")}\n\n`;
}

export function renderSections(r: ReadSectionsResult): string {
  const names = (l: readonly SectionAddress[]) => l.map((s) => `- ${s.file}#${s.section_id}`).join("\n");
  const parts = r.sections.map(renderSection);
  if (r.left_out.length) {
    parts.push(
      "NOT IN THIS ANSWER, it would be too long. Ask for them in another call if you need them:\n" +
        `${r.left_out.map((s) => `- «${s.title}» [${s.file}#${s.section_id}], ${s.length} characters`).join("\n")}\n`,
    );
  }
  if (r.not_found.length) {
    parts.push(
      "NOT HERE. The address is wrong, this endpoint does not have the section, or it was saved a moment ago:\n" +
        `${names(r.not_found)}\n`,
    );
  }
  if (r.not_readable.length) {
    parts.push(`YOU MAY NOT READ the bundle these lie in:\n${names(r.not_readable)}\n`);
  }
  const url = r.sections.find((s) => s.url)?.url;
  if (url) parts.push(citeAsLink(url));
  return parts.join("\n").trimEnd();
}
