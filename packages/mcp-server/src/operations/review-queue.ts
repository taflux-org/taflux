import {
  addressableView,
  type FileSystemPort,
  headerOf,
  listSections,
  noteStateOf,
  type ParsedDocument,
  type ProposedChange,
  parseDocument,
  pendingEdges,
  type ReviewReason,
  type Tier,
} from "@taflux/knowledge-store";
import type { CatalogFindRow } from "@taflux/retrieval";
import { loadBundleMap, titleOfMarkdown } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { withoutQuarantine } from "../quarantine-guard.js";
import { isInboxFile } from "./inbox.js";
import { derivedOf, isKnowledgeFile, stateOrClosed, titleOf } from "./notes.js";

export interface ReviewItem {
  file: string;
  section_id: string;
  title: string;
  type?: string;
  tier?: Tier;
  validity: string;
  /** Derived (§3.2). */
  trust: string;
  bundle?: string;
  /** Set for imported text; such items are held back until retrieval hits them. */
  origin?: string;
  /** When a person last confirmed this section. Absent means: never. */
  classification_confirmed_at?: string;
  /**
   * Latest human `verified` entry, also for an older text (the last
   * sighting); absent means the text was never read. Derived.
   */
  last_reviewed?: string;
  /** Set when a review run reopened the section, with its reason. */
  reopened?: { at: string; reason: string };
  /** Set when the item is here because its confirmation predates `since`. */
  stale_confirmation?: boolean;
  /**
   * Set when the section is confirmed but its text has changed since, so the
   * reviewer knows a re-read suffices rather than a fresh judgement.
   */
  confirmation_outdated?: boolean;
  /** Axis changes an agent is asking for and a human has not answered. */
  proposed_changes?: ProposedChange[];
  /** Why this item is in front of the reviewer. */
  reason: string;
  /** `reason` as an identifier, for a client that shows it in its own language. */
  reason_code: ReviewReason;
}

export interface ReviewQueueResult {
  items: ReviewItem[];
  /** Number of imported sections held back from the queue. */
  withheld_imports: number;
  inbox: { file: string; title: string; proposed_location?: string }[];
}

/**
 * The sections a human is asked to review.
 *
 * Imported sections stay out of the queue until retrieval surfaces them
 * (`surfaced` holds those ids). They remain indexed and usable; holding them
 * back keeps a bulk import from burying hand-written notes in a backlog that
 * would never be worked through.
 */
/**
 * What the review list needs of one section, taken from its file header
 * (Schritt 10). The index service stores it in the directory
 * (`catalog.sections.review`) for every current section outside quarantine,
 * so the list is built without reading the files; for a file changed since
 * the directory's marker it is taken from the file as before. Texts are
 * kept verbatim (dates as written), so both ways give the same items.
 */
export interface ReviewFacts {
  title: string;
  type?: string;
  tier?: Tier;
  validity: string;
  trust: string;
  last_reviewed?: string;
  classification_confirmed_at?: string;
  reopened?: { at: string; reason: string };
  proposed_changes?: ProposedChange[];
  origin?: string;
  pending: boolean;
}

/**
 * The facts of every section of a file that the review list may show:
 * current, outside quarantine. Used by the index service (catalog-rows.ts)
 * and for files changed since the directory's marker.
 */
export function reviewFactsOfFile(md: string): Map<string, ReviewFacts> {
  return reviewFactsOfParsed(parseDocument(md));
}

/**
 * The same from a file parsed already (`parseDocument`), for the index
 * service, which parses each note once (Schritt 10).
 */
export function reviewFactsOfParsed(parsed: ParsedDocument): Map<string, ReviewFacts> {
  const doc = addressableView(parsed);
  const note = noteStateOf(parsed);
  const fileType = headerOf(doc).type;
  const out = new Map<string, ReviewFacts>();
  for (const section of listSections(doc)) {
    const state = stateOrClosed(note, section.id);
    if (state.validity !== "current") continue;
    // Quarantined sections have their own list; they are not reviewed
    // here before a human has freed or committed them.
    if (state.quarantine !== undefined) continue;
    const derived = derivedOf(state, section.body, note, fileType);
    const reopened = derived.trust === "unconfirmed" && state.reopened !== undefined ? state.reopened : undefined;
    out.set(section.id, {
      title: section.title,
      ...(state.type ? { type: state.type } : {}),
      ...(state.tier ? { tier: state.tier } : {}),
      validity: state.validity,
      trust: derived.trust,
      ...(derived.last_reviewed ? { last_reviewed: derived.last_reviewed } : {}),
      ...(state.classification_confirmed_at ? { classification_confirmed_at: state.classification_confirmed_at } : {}),
      ...(reopened ? { reopened } : {}),
      ...((state.proposed_changes ?? []).length ? { proposed_changes: state.proposed_changes } : {}),
      ...(state.origin ? { origin: state.origin } : {}),
      pending: pendingEdges(state).length > 0,
    });
  }
  return out;
}

/**
 * One item of the list from a section's facts, or why there is none:
 * `null` it does not wait, `"withheld"` an import not yet surfaced.
 */
export function reviewItemOf(
  rel: string,
  sectionId: string,
  f: ReviewFacts,
  ns: string | null,
  since: string | undefined,
  surfaced: ReadonlySet<string>,
): ReviewItem | "withheld" | null {
  // Besides unconfirmed sections, `since` lets the caller re-queue
  // confirmations older than a policy date (e.g. a quarterly re-review).
  const staleConfirmation =
    since !== undefined && (f.classification_confirmed_at === undefined || f.classification_confirmed_at < since);
  // Open proposals and outdated confirmations are always queued.
  // Proposals do not expire: they are folded fail-closed while pending.
  const proposals = f.proposed_changes ?? [];
  const outdated = f.trust === "confirmed_other_text";
  const reopened = f.reopened;
  if (f.trust === "confirmed" && !staleConfirmation && proposals.length === 0) {
    return null;
  }
  const pending = f.pending;
  if (f.origin === "import" && !surfaced.has(sectionId)) return "withheld";
  return {
    file: rel,
    section_id: sectionId,
    title: f.title,
    ...(f.type ? { type: f.type } : {}),
    ...(f.tier ? { tier: f.tier } : {}),
    validity: f.validity,
    trust: f.trust,
    ...(f.classification_confirmed_at ? { classification_confirmed_at: f.classification_confirmed_at } : {}),
    ...(f.last_reviewed ? { last_reviewed: f.last_reviewed } : {}),
    ...(reopened ? { reopened } : {}),
    ...(staleConfirmation ? { stale_confirmation: true } : {}),
    ...(outdated ? { confirmation_outdated: true } : {}),
    ...(proposals.length ? { proposed_changes: proposals } : {}),
    ...(ns !== null ? { bundle: ns } : {}),
    ...(f.origin ? { origin: f.origin } : {}),
    reason_code:
      proposals.length > 0
        ? "proposal"
        : f.origin === "import"
          ? "import"
          : outdated
            ? "outdated"
            : reopened
              ? "reopened"
              : pending
                ? "pending_edges"
                : "never",
    reason:
      proposals.length > 0
        ? `an agent asks to change ${proposals.map((p) => `${p.key} → ${p.to}`).join(", ")}`
        : f.origin === "import"
          ? "retrieval surfaced this imported section"
          : outdated
            ? "confirmed, but the text has changed since"
            : reopened
              ? `reopened for review (${reopened.reason})`
              : pending
                ? "edge changes are waiting to be seen"
                : "never confirmed by a human",
  };
}

export async function listReviewQueueOp(
  fs: FileSystemPort,
  args: {
    surfaced?: string[];
    limit?: number;
    since?: string;
    /**
     * The bundles the asker may read ('' for files outside every bundle).
     * With it and a usable directory the list comes from the directory's
     * review facts (Schritt 10); without it, as before.
     */
    readable?: string[];
    /**
     * The bundles whose items the asker may see ('' for files outside
     * every bundle); absent: every item. Applied before `limit`: cutting
     * the list first and dropping the unreadable items after would let
     * `limit: 20` return fewer than 20 items although more are waiting.
     * The count of held-back imports
     * stays over `readable`.
     */
    readableItems?: string[];
    /**
     * An agent asks: an inbox note whose sections all wait in quarantine is
     * left out, and a title comes from what the agent may see (ADR 0128).
     * `items` never holds a section in quarantine, for anyone.
     */
    agent?: boolean;
  } = {},
  /**
   * Since Schritt 7: only the files with a section for the
   * list (directory) and the notes waiting in an inbox (by name, no read),
   * plus every file changed since the directory's marker. Without it,
   * every file, as before.
   */
  directory?: Directory,
  /**
   * For find_sections' review view: the directory's row of each item that
   * came from it (key `file#section_id`, texts left out), with
   * `contradicted` by these relation names. Items from a changed file have
   * none: the caller fetches theirs.
   */
  join?: {
    roles: { contradiction: readonly string[]; exception: readonly string[] };
    rows: Map<string, CatalogFindRow>;
  },
): Promise<ReviewQueueResult> {
  const bundles = await loadBundleMap(fs);
  const surfaced = new Set(args.surfaced ?? []);
  const items: ReviewItem[] = [];
  const inbox: ReviewQueueResult["inbox"] = [];
  let withheld = 0;
  // A note's bundle once per note, not once per section.
  const nsOf = new Map<string, string | null>();
  const add = (rel: string, id: string, f: ReviewFacts): void => {
    let ns = nsOf.get(rel);
    if (ns === undefined) {
      ns = bundles.bundlePathOf(rel);
      nsOf.set(rel, ns);
    }
    const item = reviewItemOf(rel, id, f, ns, args.since, surfaced);
    if (item === "withheld") withheld++;
    else if (item) items.push(item);
  };

  const itemsIn = args.readableItems ? new Set(args.readableItems) : undefined;
  const mayList = (rel: string): boolean => !itemsIn || itemsIn.has(bundles.bundleOf(rel)?.bundle_id ?? "");

  // With a limit, the page from the database (Aufgabe C): the
  // first `limit` items in the list's order, cut there, plus the items of
  // the files changed since the directory's marker, read from disk and
  // sorted in below. Measured at 20 000 notes (60 000 sections waiting),
  // `limit: 20`: 1.6–6.7 s before, when every waiting section became an
  // item and the list was cut at the end. Not for find_sections' review
  // view (`join`): it needs every row.
  const page =
    args.limit && !join && args.readable && directory?.reviewQueue
      ? await directory.reviewQueue({
          readable: args.readableItems ?? args.readable,
          importsIn: args.readable,
          ...(args.since !== undefined ? { since: args.since } : {}),
          surfaced: [...surfaced],
          limit: args.limit,
        })
      : undefined;
  if (page) withheld += page.withheld;

  // From the directory (Schritt 10): the facts the index service stored,
  // and the files changed since its marker read from disk. No other file
  // is read: at 2000 notes about 5 s before, every file parsed.
  const source = page
    ? { rows: page.rows, paths: page.paths, changed: page.changed, removed: page.removed }
    : args.readable && directory?.reviewSource
      ? await directory.reviewSource(args.readable, args.since, join?.roles)
      : undefined;
  let files: string[];
  if (source) {
    const fresh = new Set([...source.changed, ...source.removed]);
    for (const r of source.rows) {
      if (fresh.has(r.path)) continue;
      add(r.path, r.section_id, r.review as unknown as ReviewFacts);
      // Only find_sections passes `join`, and then the rows are its own
      // (reviewSource, with every column); a page (above) comes without.
      join?.rows.set(`${r.path}#${r.section_id}`, r as unknown as CatalogFindRow);
    }
    // Read from disk: the changed files, and the inbox notes (few; their
    // title and proposed place come from the file).
    files = [
      ...new Set([...source.changed, ...source.paths.filter((r) => isKnowledgeFile(r) && isInboxFile(r, bundles))]),
    ].sort();
  } else {
    const narrowed = await directory?.narrow((store) => store.reviewPaths(args.since));
    files = narrowed
      ? [
          ...new Set([
            ...narrowed,
            ...(await fs.listFiles(".")).filter((r) => isKnowledgeFile(r) && isInboxFile(r, bundles)),
          ]),
        ].sort()
      : await fs.listFiles(".");
  }
  const changed = new Set(source?.changed ?? []);
  for (const rel of files) {
    if (!isKnowledgeFile(rel)) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    // Every inbox: the general one and each bundle's own.
    const parsed = isInboxFile(rel, bundles) ? parseDocument(md) : undefined;
    const seen = parsed && args.agent ? withoutQuarantine(parsed) : undefined;
    if (parsed && !seen?.empty) {
      const note = noteStateOf(parsed);
      inbox.push({
        file: rel,
        title: seen ? titleOf(rel, seen.doc) : titleOfMarkdown(rel, md),
        ...(note.proposed_location ? { proposed_location: note.proposed_location } : {}),
      });
    }
    // With the directory, an unchanged inbox note's sections came from it.
    if (source && !changed.has(rel)) continue;
    for (const [id, f] of reviewFactsOfFile(md)) add(rel, id, f);
  }

  // Ordered by risk, not usage: proposals first, then by tier.
  const tierRank: Record<string, number> = {
    binding: 0,
    recommended: 1,
    informational: 2,
  };
  // Proposals come first because the section is excluded from filtered
  // spaces until someone answers.
  items.sort(
    (a, b) =>
      Number(!!b.proposed_changes) - Number(!!a.proposed_changes) ||
      (tierRank[a.tier ?? "informational"] ?? 2) - (tierRank[b.tier ?? "informational"] ?? 2) ||
      a.file.localeCompare(b.file) ||
      a.section_id.localeCompare(b.section_id),
  );

  const listed = itemsIn ? items.filter((i) => mayList(i.file)) : items;
  return {
    items: args.limit ? listed.slice(0, args.limit) : listed,
    withheld_imports: withheld,
    inbox: inbox.sort((a, b) => a.file.localeCompare(b.file)),
  };
}

/**
 * The notes waiting in an inbox, for the editor (`list_inbox`, Aufgabe C): the
 * bundle tree and the window «Einordnen» showed
 * only `inbox` of `list_review_queue`, and for it the server worked out
 * every waiting section (1.1–1.3 s at 20 000 notes, 60 000 waiting). Here
 * only the inbox notes are read: with a usable directory its candidates
 * (paths with a folder `inbox`), plus the files changed since its marker;
 * without it every path, as `list_review_queue` does. The same entries as
 * its `inbox` for the same readable bundles (a test holds the two equal).
 */
export async function listInboxOp(
  fs: FileSystemPort,
  /** The bundles the asker may read ('' for files outside every bundle). */
  readable: readonly string[],
  directory?: Directory,
): Promise<ReviewQueueResult["inbox"]> {
  const bundles = await loadBundleMap(fs);
  const may = new Set(readable);
  const paths = (await directory?.narrow((store) => store.inboxCandidates(readable))) ?? (await fs.listFiles("."));
  const inbox: ReviewQueueResult["inbox"] = [];
  for (const rel of [...new Set(paths)].sort()) {
    if (!isKnowledgeFile(rel) || !isInboxFile(rel, bundles)) continue;
    // The directory's candidates are readable already; a changed file or a
    // path without the directory is checked here.
    if (!may.has(bundles.bundleOf(rel)?.bundle_id ?? "")) continue;
    const md = await fs.readFile(rel);
    if (md === null) continue;
    const note = noteStateOf(parseDocument(md));
    inbox.push({
      file: rel,
      title: titleOfMarkdown(rel, md),
      ...(note.proposed_location ? { proposed_location: note.proposed_location } : {}),
    });
  }
  return inbox.sort((a, b) => a.file.localeCompare(b.file));
}
