import {
  exceptionStatusIndexed,
  type FileSystemPort,
  isPersonEntry,
  type MeaningArms,
  noteStateOf,
  type Person,
  type Principal,
  parseDocument,
  readableBundlesFor,
  TafluxError,
  type Vocabulary,
} from "@taflux/knowledge-store";
import { type CatalogFind, type CatalogFindRow, foldWord, type PostgresCatalog, type Settler } from "@taflux/retrieval";

import { personActor, pseudonymOf } from "../attribution.js";
import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { isInboxFile } from "./inbox.js";
import { contradictionKindOf, exceptionKind } from "./precedence.js";
import { listReviewQueueOp, type ReviewFacts, type ReviewItem, reviewItemOf } from "./review-queue.js";

/**
 * `find_sections`: the editor's lists, read from the directory one page at a time.
 *
 * Only the editor (people, not agents) may call it: it returns titles and text of
 * every readable section, quarantined ones too, and no agent search returns those.
 *
 * If no usable directory is available, the call is refused (`directory_unavailable`).
 * It does not fall back to reading every file, because with 20 000 notes that
 * would not answer in time.
 */

/** Rows per page */
export const FIND_PAGE_SIZE = 100;
/** How long a list waits for a commit */
export const OWN_COMMIT_WAIT_MS = 5000;

export type FindView = "all" | "current" | "review" | "quarantine";

/** The editor's filters, by canonical key (`query.ts`, `FilterKey`) */
export interface FindFilters {
  kind?: string[];
  classification?: string[];
  validity?: string[];
  bindingness?: string[];
  maintenance?: string[];
  reviewed?: string[];
  folder?: string[];
  reason?: string[];
  confirmed?: string[];
  arrived?: string[];
}

export interface FindArgs {
  words?: string[];
  /** Choosing an edge's target: see `CatalogFind.targetWords`. */
  targetWords?: string[];
  except?: { file: string; section_id: string };
  filters?: FindFilters;
  view?: FindView;
  offset?: number;
  limit?: number;
  /** The review view's cut-off (`list_review_queue` `since`). */
  since?: string;
  /** A commit of the asker's own: wait until the directory has read it. */
  commit?: string;
  /**
   * Just after one of the asker's own writes, when the write did not name
   * its commit: wait for the commit that is newest now (it holds the
   * write), with the same limit. Some write tools answer without the
   * commit; this way the editor need not know which.
   */
  fresh?: boolean;
  /** The display language, for ordering titles */
  locale?: string;
  /**
   * `meaning`: with words, rank by meaning (full text, vectors and, where
   * the space allows it, the reranker). Views «all» and
   * «current» only; the others stay literal.
   */
  ranking?: "meaning";
  /**
   * Only these sections: which entries of a review run still
   * wait, without the whole list
   */
  sections?: { file: string; section_id: string }[];
  /**
   * The review view: only what the asker can settle (ADR 0125); the answer
   * says in `others` how many more wait for someone else.
   */
  mine?: boolean;
  /**
   * After an answer that said `meaning_incomplete` (see ADR 0072)
   */
  thorough?: boolean;
}

/** One row of a list, in the editor's `Row` shape (corpus.ts). */
export interface FoundRow {
  file: string;
  noteTitle: string;
  noteUntitled?: true;
  folder: string;
  id: string;
  title: string;
  depth: number;
  /** The title of the section it stands below in its note; absent at the top. */
  parent?: string;
  body: string;
  state: {
    id: string;
    type?: string;
    validity: string;
    tier: string;
    classification: string;
    curation: string;
    quarantine?: { by: string; at?: string };
  };
  derived: { trust: string; last_reviewed?: string };
  contradicted?: true;
  exception?: true;
  review?: ReviewItem;
  category?: Category;
}

/** The review categories, in the editor's order (review.ts). */
export const CATEGORIES = ["contradiction", "asked", "never", "outdated", "stale", "withdrawn"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Copy of `categoryOf` (editor review.ts); a test holds both equal. */
export function categoryOf(item: ReviewItem): Category {
  if ((item.proposed_changes ?? []).length > 0) return "asked";
  if (item.confirmation_outdated) return "outdated";
  if (!item.last_reviewed) return "never";
  if (item.trust === "unconfirmed") return "withdrawn";
  return "stale";
}

/** One line under a hit (editor corpus.ts, `PrecedenceLine`). */
export interface FoundPrecedence {
  lines: {
    kind:
      | "has_exception"
      | "contradicts"
      | "contradicted_locally"
      | "exception_to"
      | "exception_requested"
      | "exception_lapsed"
      | "exception_rejected"
      | "refined_by"
      | "refines"
      | "parallel";
    others: { file: string; id: string; title: string; proposed: boolean }[];
  }[];
}

export interface FindResult {
  rows: FoundRow[];
  total: number;
  /** With `mine`: readable sections that wait and pass the filters, for others to settle. */
  others?: number;
  offset: number;
  limit: number;
  /** Per row id: the lines on precedence, as the editor showed them. */
  precedence: Record<string, FoundPrecedence>;
  indexed_commit: string;
  /**
   * The directory has not read the newest commit yet: the list may lack
   * the latest changes. With `commit` given, also when the wait ran out.
   */
  behind?: true;
  /** The rows are ranked by meaning (`ranking: "meaning"` was given). */
  ranked_by_meaning?: true;
  /**
   * The mixed list (docs/graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4):
   * `meaning_rows` names the rows of this page that came by meaning only
   * (`file#id`); the others came by words. The first `compact` rows of the
   * whole list are the first view (block 1, then block 2); after them the
   * remaining word hits, then the remaining ones by meaning.
   */
  meaning_rows?: string[];
  compact?: number;
  /**
   * `ranking: "meaning"` was asked for, but the search by meaning could not
   * run (no embedding service, no index): the rows are the literal ones.
   */
  meaning_unavailable?: true;
  /**
   * Ranked by meaning with filters, and the search by meaning did not
   * compare the request with every section the filters let through: one
   * that fits may be missing (ADR 0072). The word search is complete. The
   * editor asks «Ist das Gesuchte nicht dabei?» and offers to search again
   * with `thorough`.
   */
  meaning_incomplete?: true;
}

/** The relation names of each role, as the editor took them (edges.ts). */
export function roleTypes(vocab: Vocabulary | undefined): {
  contradiction: string[];
  exception: string[];
  refinement: string[];
  /** ADR 0036. */
  parallel: string[];
  /** The new section holds the edge, it points at the old one. */
  supersedes: string[];
} {
  const relations = [...(vocab?.relations ?? new Map()).entries()];
  const byRole = (role: string): string[] => relations.filter(([, e]) => e?.role === role).map(([t]) => t);
  const contradiction = (() => {
    const claims = byRole("contradiction");
    if (claims.length === 1) return claims;
    const out = new Set<string>(["contradicts"]);
    for (const [t, e] of relations) {
      if ((e?.synonyms ?? []).includes("contradicts")) out.add(t);
    }
    return [...out];
  })();
  const one = (role: string): string[] => {
    const claims = byRole(role);
    return claims.length === 1 ? claims : [];
  };
  return {
    contradiction,
    exception: one("exception"),
    refinement: one("refinement"),
    parallel: one("parallel"),
    supersedes: one("supersedes"),
  };
}

/** The editor's folder of a file (`folderOf`, corpus.ts). */
export function folderOf(file: string): string {
  const i = file.lastIndexOf("/");
  const dir = i < 0 ? "" : file.slice(0, i);
  return dir.replace(/^bundles\//, "").replace(/^bundles$/, "");
}

/** A word as the editor matched it (`wordHits`): without a leading `#`. */
function wordOf(w: string): string {
  return foldWord(w.replace(/^#/, ""));
}

/** The text a word is looked for in, folded like the directory folds it. */
function hay(r: { title: string; body: string; id: string }): string {
  return foldWord(`${r.title} ${r.body} ${r.id}`);
}

function toRow(r: CatalogFindRow): FoundRow {
  return {
    file: r.path,
    noteTitle: r.note_title,
    ...(r.own_title ? {} : { noteUntitled: true as const }),
    folder: folderOf(r.path),
    id: r.section_id,
    title: r.title,
    depth: r.depth,
    body: r.body,
    state: {
      id: r.section_id,
      ...(r.type ? { type: r.type } : {}),
      validity: r.validity,
      tier: r.tier,
      classification: r.classification,
      curation: r.curation,
      ...(r.quarantine_by
        ? {
            quarantine: {
              by: r.quarantine_by,
              ...(r.quarantine_at ? { at: r.quarantine_at } : {}),
            },
          }
        : {}),
    },
    derived: {
      trust: r.trust,
      ...(r.last_reviewed ? { last_reviewed: r.last_reviewed } : {}),
    },
    ...(r.contradicted ? { contradicted: true as const } : {}),
    ...(r.exception ? { exception: true as const } : {}),
  };
}

/** The filters that `CONTEXT_IMPLIES` adds for a view (query.ts). */
const VIEW_IMPLIES: Record<FindView, { trust?: string; validity?: string }> = {
  all: {},
  current: { trust: "confirmed", validity: "current" },
  review: {},
  quarantine: {},
};

/** `T00:00:00Z` after a bare date; the editor compared the text. */
function instantOf(cut: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(cut) ? `${cut}T00:00:00Z` : cut;
}

export interface FindDeps {
  fs: FileSystemPort;
  directory?: Directory;
  who: Person | Principal;
  vocab?: Vocabulary;
  /**
   * The search by meaning of the asker's own space, keys best first; only
   * with `ranking: "meaning"`. Throws when it cannot run (no embedding
   * service): the list falls back to the literal one and says so.
   */
  meaning?: (
    words: string,
    opts: {
      anyValidity: boolean;
      strict: boolean;
      only?: readonly { file: string; section_id: string }[];
      limit: number;
      /** See FindArgs.thorough. */
      thorough?: boolean;
      /** Called when the search by meaning could not compare every one. */
      onIncomplete?: () => void;
    },
  ) => Promise<{ file: string; section_id: string }[]>;
  /**
   * The two arms (fts anf vec search) of the search apart, for the mixed list; used
   * instead of `meaning` when given. Absent: `meaning` as before.
   */
  meaningArms?: (
    words: string,
    opts: {
      anyValidity: boolean;
      strict: boolean;
      only?: readonly { file: string; section_id: string }[];
      /** See FindArgs.thorough. */
      thorough?: boolean;
    },
  ) => Promise<MeaningArms>;
  /** How the mixed list is cut (TAFLUX_MEANING_*); defaults when absent. */
  meaningLayout?: MeaningLayout;
}

/**
 * How the mixed list is cut: `fetch` sections
 * per arm count for the first view, `shown` of each block are always in it,
 * and a section found by meaning only needs a cosine of at least
 * `minCosine` (0,35: below it lay only requests nothing answers).
 */
export interface MeaningLayout {
  fetch: number;
  shown: number;
  minCosine: number;
}

export const DEFAULT_MEANING_LAYOUT: MeaningLayout = { fetch: 6, shown: 3, minCosine: 0.35 };

/**
 * The order of the mixed list, from the two arms (fts anf vec search):
 *  - block 1: the `shown` best of the word search, and every section both
 *    arms found among their `fetch` best; ordered by rank in the word
 *    search plus rank in the vector search (`fetch` + 1 where the vector
 *    search lacks it), ties by the word search;
 *  - block 2: the `shown` best of the vector search not in block 1, with a
 *    cosine at least `minCosine`;
 *  - then the remaining word hits in their order, then the remaining
 *    sections by meaning at least `minCosine`.
 * Nothing twice. A word hit stays a word hit, whatever its cosine; the
 * bound applies to what is shown by meaning. In block 2 a section counts
 * as by meaning even if the word search found it further down.
 */
export function mixedOrder(
  arms: MeaningArms,
  layout: MeaningLayout,
): { order: { file: string; section_id: string; byMeaning: boolean }[]; compact: number } {
  const key = (k: { file: string; section_id: string }): string => `${k.file}#${k.section_id}`;
  const vecRank = new Map(arms.vec.slice(0, layout.fetch).map((k, i) => [key(k), i + 1]));
  const firstWords = arms.fts.slice(0, layout.fetch).map((k, i) => ({ k, w: i + 1, v: vecRank.get(key(k)) }));
  const block1 = firstWords
    .filter((x) => x.w <= layout.shown || x.v !== undefined)
    .sort((a, b) => a.w + (a.v ?? layout.fetch + 1) - (b.w + (b.v ?? layout.fetch + 1)) || a.w - b.w)
    .map((x) => x.k);
  const taken = new Set(block1.map(key));
  const words = new Set(arms.fts.map(key));
  const meaningOnly = arms.vec.filter((k) => !words.has(key(k)) && k.cosine >= layout.minCosine);
  // Block 2 as measured (Prüf-Suchen, table «Anzeige im Editor»): the best
  // of the vector search not yet shown, even if the word search found it
  // further down than `fetch`.
  const block2 = arms.vec
    .slice(0, layout.fetch)
    .filter((k) => !taken.has(key(k)) && k.cosine >= layout.minCosine)
    .slice(0, layout.shown);
  for (const k of block2) taken.add(key(k));
  const restWords = arms.fts.filter((k) => !taken.has(key(k)));
  const restMeaning = meaningOnly.filter((k) => !taken.has(key(k)));
  const plain = (k: { file: string; section_id: string }) => ({ file: k.file, section_id: k.section_id });
  const order = [
    ...block1.map((k) => ({ ...plain(k), byMeaning: false })),
    ...block2.map((k) => ({ ...plain(k), byMeaning: true })),
    ...restWords.map((k) => ({ ...plain(k), byMeaning: false })),
    ...restMeaning.map((k) => ({ ...plain(k), byMeaning: true })),
  ];
  return { order, compact: block1.length + block2.length };
}

/**
 * The readable bundles a review may draw from: without the areas (ADR
 * 0078). Their only reader keeps them herself; nothing there is put before
 * her for review. A note moved out into a team bundle comes up there as
 * any other.
 */
export function reviewable(
  bundleMap: Awaited<ReturnType<typeof loadBundleMap>>,
  readable: readonly string[],
): string[] {
  const areas = new Set(
    bundleMap
      .all()
      // biome-ignore lint/style/noNonNullAssertion: the length is checked to be 1 just before.
      .filter((b) => b.readers.length === 1 && isPersonEntry(b.readers[0]!))
      .map((b) => b.bundle_id),
  );
  return readable.filter((id) => !areas.has(id));
}

/**
 * What the asker can settle (ADR 0125): the bundles of `readable` where she
 * holds the role, never one she may not read, even if a manifest edited by
 * hand names her there. Undefined without a signed-in person: then there
 * are no roles (ADR 0014, point 7). "" is a file outside every bundle,
 * which has none either.
 */
export function settlerOf(
  bundleMap: Awaited<ReturnType<typeof loadBundleMap>>,
  readable: readonly string[],
  who: Person | Principal,
): Settler | undefined {
  if (typeof who !== "object") return undefined;
  const with_ = (role: "maintainer" | "confirmer"): string[] =>
    readable.filter((id) => {
      const b = bundleMap.byId(id);
      return b ? bundleMap.personHasRole(b.path, role, who) : id === "";
    });
  const confirm = with_("confirmer");
  const name = personActor(who);
  return {
    confirm,
    fourEyes: confirm.filter((id) => bundleMap.byId(id)?.four_eyes === true),
    change: with_("maintainer"),
    names: [name, pseudonymOf(name)],
  };
}

/** `settledBySql` (catalog.ts) for a list read from files; a test holds both equal. */
function settles(who: Settler, bundleId: string, item: ReviewItem, lastChangeBy: string | null | undefined): boolean {
  if ((item.proposed_changes ?? []).length > 0 && who.change.includes(bundleId)) return true;
  if (!who.confirm.includes(bundleId)) return false;
  return !(who.fourEyes.includes(bundleId) && lastChangeBy != null && who.names.includes(lastChangeBy));
}

/**
 * Which items of the list she can settle. Who changed a section last comes
 * from the directory's row; for a file changed since, from the file.
 */
async function settledItems(
  fs: FileSystemPort,
  bundleMap: Awaited<ReturnType<typeof loadBundleMap>>,
  who: Settler,
  items: readonly ReviewItem[],
  fromList: ReadonlyMap<string, CatalogFindRow>,
): Promise<Set<ReviewItem>> {
  const authors = new Map<string, Map<string, string | undefined>>();
  const out = new Set<ReviewItem>();
  for (const i of items) {
    const bundleId = bundleMap.bundleOf(i.file)?.bundle_id ?? "";
    let by: string | null | undefined;
    if (who.fourEyes.includes(bundleId)) {
      const row = fromList.get(`${i.file}#${i.section_id}`);
      if (row) by = row.last_change_by;
      else {
        let of = authors.get(i.file);
        if (!of) {
          const text = await fs.readFile(i.file);
          const sections = text === null ? [] : noteStateOf(parseDocument(text)).sections;
          of = new Map(sections.map((s) => [s.id, s.last_change?.by]));
          authors.set(i.file, of);
        }
        by = of.get(i.section_id);
      }
    }
    if (settles(who, bundleId, i, by)) out.add(i);
  }
  return out;
}

export async function findSectionsOp(deps: FindDeps, args: FindArgs): Promise<FindResult> {
  const lists = await deps.directory?.lists?.();
  if (!lists) {
    throw new TafluxError(
      "directory_unavailable",
      "The directory is not ready (no pass of the index service yet, or " +
        "its database is not reachable). Nothing was read; ask again later.",
      { reason: "directory_unavailable" },
    );
  }
  let behind = false;
  const waitFor = args.commit ?? (args.fresh ? (lists.head ?? undefined) : undefined);
  if (waitFor) {
    behind = !(await lists.waitFor(waitFor, OWN_COMMIT_WAIT_MS));
  }
  const marker = (await lists.store.indexedCommit()) ?? lists.marker;
  if (lists.head && marker !== lists.head) behind = true;

  const view = args.view ?? "all";
  const limit = Math.min(Math.max(args.limit ?? FIND_PAGE_SIZE, 1), FIND_PAGE_SIZE);
  const offset = Math.max(args.offset ?? 0, 0);
  const f = args.filters ?? {};
  const words = (args.words ?? []).map(wordOf);

  // Resolved on every call, never cached, as everywhere at the boundary.
  const bundleMap = await loadBundleMap(deps.fs);
  // '' is a file outside every bundle: a person sees it (`readerView`).
  const readable = [...readableBundlesFor(bundleMap, deps.who).ids, ""];
  const roles = roleTypes(deps.vocab);

  let rows: FoundRow[];
  let total: number;
  let others: number | undefined;
  let rankedByMeaningFlag = false;
  let meaningUnavailable = args.ranking === "meaning" && words.length > 0 && !deps.meaning && !deps.meaningArms;
  let meaningRows: string[] | undefined;
  let compact: number | undefined;
  let meaningIncomplete = false;
  if (view === "review") {
    // Up to date (the directory has read the newest commit): order and
    // page in the database, one query (Schritt 10, under 100 ms at 2000
    // notes). Behind it: the list with the changed files read from disk,
    // ordered here, as before.
    const page = { words, offset, limit };
    const from = reviewable(bundleMap, readable);
    const settler = args.mine ? settlerOf(bundleMap, from, deps.who) : undefined;
    ({ rows, total, others } =
      lists.head !== null && marker === lists.head
        ? await reviewPageInDb(lists.store, bundleMap, from, roles, args, page, settler)
        : await reviewPage(deps, lists.store, from, roles, args, page, settler));
  } else {
    const implied = VIEW_IMPLIES[view];
    const reason = f.reason;
    // Outside the review view a row has a category only when a
    // contradiction touches it (`rowsOf`); every other reason finds none.
    const reasonNone = reason !== undefined && !reason.includes("contradiction");
    if (reasonNone) {
      rows = [];
      total = 0;
    } else {
      const both = (a: string | undefined, b: string[] | undefined): string[] | undefined =>
        a === undefined ? b : b === undefined ? [a] : b.filter((v) => v === a);
      const filtersOf = (w: string[]): CatalogFind => ({
        readable,
        words: w,
        ...(args.targetWords ? { targetWords: args.targetWords.map((w) => foldWord(w)) } : {}),
        ...(args.except ? { except: { path: args.except.file, section_id: args.except.section_id } } : {}),
        ...(f.kind ? { types: f.kind } : {}),
        ...(f.classification ? { classification: f.classification } : {}),
        ...(() => {
          const v = both(implied.validity, f.validity);
          return v ? { validity: v } : {};
        })(),
        ...(f.bindingness ? { tier: f.bindingness } : {}),
        ...(f.maintenance ? { curation: f.maintenance } : {}),
        ...(() => {
          const v = both(implied.trust, f.reviewed);
          return v ? { trust: v } : {};
        })(),
        ...(f.folder ? { folders: f.folder } : {}),
        ...(f.confirmed?.[0] !== undefined ? { confirmedBefore: instantOf(f.confirmed[0]) } : {}),
        ...(view === "quarantine" ? { quarantined: true } : {}),
        ...(reason ? { contradictedOnly: true } : {}),
        roles,
      });
      const byMeaning =
        args.ranking === "meaning" &&
        words.length > 0 &&
        (view === "all" || view === "current") &&
        !args.targetWords &&
        (deps.meaning !== undefined || deps.meaningArms !== undefined);
      let res: { rows: CatalogFindRow[]; total: number };
      if (byMeaning && deps.meaningArms) {
        try {
          const mixed = await mixedByMeaning(
            lists.store,
            deps.meaningArms,
            deps.meaningLayout ?? DEFAULT_MEANING_LAYOUT,
            {
              // biome-ignore lint/style/noNonNullAssertion: byMeaning needs words.length > 0, and words comes from args.words.
              words: args.words!.join(" "),
              filtersOf,
              narrowed: Object.keys(f).length > 0 || args.except !== undefined,
              anyValidity: implied.validity === undefined,
              strict: implied.trust === "confirmed",
              offset,
              limit,
              thorough: args.thorough === true,
            },
          );
          res = mixed;
          meaningRows = mixed.meaningRows;
          compact = mixed.compact;
          meaningIncomplete = mixed.incomplete;
          rankedByMeaningFlag = true;
        } catch {
          meaningUnavailable = true;
          res = await lists.store.findSections({ ...filtersOf(words), limit, offset });
        }
      } else if (byMeaning) {
        try {
          // biome-ignore lint/style/noNonNullAssertion: byMeaning needs deps.meaning or deps.meaningArms, and this is the branch without deps.meaningArms.
          const ranked = await rankedByMeaning(lists.store, deps.meaning!, {
            // biome-ignore lint/style/noNonNullAssertion: byMeaning needs words.length > 0, and words comes from args.words.
            words: args.words!.join(" "),
            filtersOf,
            narrowed: Object.keys(f).length > 0 || args.except !== undefined,
            anyValidity: implied.validity === undefined,
            strict: implied.trust === "confirmed",
            offset,
            limit,
            thorough: args.thorough === true,
          });
          res = ranked;
          meaningIncomplete = ranked.incomplete;
          rankedByMeaningFlag = true;
        } catch {
          meaningUnavailable = true;
          res = await lists.store.findSections({ ...filtersOf(words), limit, offset });
        }
      } else {
        res = await lists.store.findSections({ ...filtersOf(words), limit, offset });
      }
      rows = res.rows.map(toRow).map((r) => (r.contradicted ? { ...r, category: "contradiction" as const } : r));
      if (view === "quarantine" && f.arrived?.[0]) {
        // The quarantine list filtered by arrival in the browser; the
        // directory's rows carry the time, so the filter stays here.
        const since = f.arrived[0];
        rows = rows.filter((r) => (r.state.quarantine?.at ?? "") >= since);
      }
      total = res.total;
    }
  }

  const [precedence, parents] = await Promise.all([
    precedenceOf(lists.store, readable, roles, rows),
    lists.store.parentTitles(
      rows.map((r) => ({ path: r.file, section_id: r.id })),
      readable,
    ),
  ]);
  const parentOf = new Map(parents.map((p) => [`${p.path}#${p.section_id}`, p.title]));
  rows = rows.map((r) => {
    const parent = parentOf.get(`${r.file}#${r.id}`);
    return parent === undefined ? r : { ...r, parent };
  });
  return {
    rows,
    total,
    ...(others !== undefined ? { others } : {}),
    offset,
    limit,
    precedence,
    indexed_commit: marker,
    ...(behind ? { behind: true as const } : {}),
    ...(rankedByMeaningFlag ? { ranked_by_meaning: true as const } : {}),
    ...(meaningRows ? { meaning_rows: meaningRows, compact: compact ?? 0 } : {}),
    ...(meaningUnavailable && !rankedByMeaningFlag ? { meaning_unavailable: true as const } : {}),
    ...(meaningIncomplete && rankedByMeaningFlag ? { meaning_incomplete: true as const } : {}),
  };
}

/**
 * The mixed list (fts anf vec search results, `mixedOrder`): the two arms
 * of the search over the sections the filters let through (as in `rankedByMeaning`),
 * then the rows of one page from the directory, the filters again as a second line.
 */
async function mixedByMeaning(
  store: PostgresCatalog,
  arms: NonNullable<FindDeps["meaningArms"]>,
  layout: MeaningLayout,
  q: {
    words: string;
    filtersOf: (w: string[]) => CatalogFind;
    narrowed: boolean;
    anyValidity: boolean;
    strict: boolean;
    offset: number;
    limit: number;
    thorough: boolean;
  },
): Promise<{
  rows: CatalogFindRow[];
  total: number;
  meaningRows: string[];
  compact: number;
  incomplete: boolean;
}> {
  const only = q.narrowed
    ? (await store.findSections({ ...q.filtersOf([]), noBody: true })).rows.map((r) => ({
        file: r.path,
        section_id: r.section_id,
      }))
    : undefined;
  const found = await arms(q.words, {
    anyValidity: q.anyValidity,
    strict: q.strict,
    ...(only ? { only } : {}),
    ...(q.thorough ? { thorough: true } : {}),
  });
  const incomplete = found.incomplete === true;
  // «Gründlicher suchen» on a list that would show nothing (ADR 0072): the
  // nearest sections in the filters by meaning, also below the bound for
  // hits by meaning only. Without it the button would bring the same empty
  // page again whenever the search had already compared every section.
  const first = mixedOrder(found, layout);
  const { order, compact } =
    q.thorough && first.order.length === 0 ? mixedOrder(found, { ...layout, minCosine: -1 }) : first;
  const page = order.slice(q.offset, q.offset + q.limit);
  if (page.length === 0) return { rows: [], total: order.length, meaningRows: [], compact, incomplete };
  const got = await store.findSections({
    ...q.filtersOf([]),
    only: page.map((k) => ({ path: k.file, section_id: k.section_id })),
  });
  const byKey = new Map(got.rows.map((r) => [`${r.path}#${r.section_id}`, r]));
  const rows: CatalogFindRow[] = [];
  const meaningRows: string[] = [];
  for (const k of page) {
    const r = byKey.get(`${k.file}#${k.section_id}`);
    if (!r) continue;
    rows.push(r);
    if (k.byMeaning) meaningRows.push(`${k.file}#${k.section_id}`);
  }
  return { rows, total: order.length, meaningRows, compact, incomplete };
}

/**
 * The list ranked by meaning:
 *  1. with filters, the sections they let through, from the directory
 *     (without words, without texts): only these compete, in both arms of
 *     the search, before ranking — a small folder gets its best sections;
 *  2. the search by meaning over them, at most one page;
 *  3. the literal hits (as without `ranking`) not among them, after them;
 *  4. the rows of that order from the directory, one page.
 * Differs from the draft in one point: the literal hits are not fused into
 * the ranking but follow it. The directory gives them in path order, not
 * by relevance; fused, that order would have counted as one.
 */
async function rankedByMeaning(
  store: PostgresCatalog,
  meaning: NonNullable<FindDeps["meaning"]>,
  q: {
    words: string;
    filtersOf: (w: string[]) => CatalogFind;
    narrowed: boolean;
    anyValidity: boolean;
    strict: boolean;
    offset: number;
    limit: number;
    thorough: boolean;
  },
): Promise<{ rows: CatalogFindRow[]; total: number; incomplete: boolean }> {
  const words = q.words.split(/\s+/).filter(Boolean).map(wordOf);
  let incomplete = false;
  const only = q.narrowed
    ? (await store.findSections({ ...q.filtersOf([]), noBody: true })).rows.map((r) => ({
        file: r.path,
        section_id: r.section_id,
      }))
    : undefined;
  const ranked = await meaning(q.words, {
    anyValidity: q.anyValidity,
    strict: q.strict,
    ...(only ? { only } : {}),
    limit: FIND_PAGE_SIZE,
    ...(q.thorough ? { thorough: true } : {}),
    onIncomplete: () => {
      incomplete = true;
    },
  });
  const literal = await store.findSections({
    ...q.filtersOf(words),
    noBody: true,
    limit: FIND_PAGE_SIZE,
    offset: 0,
  });
  const order: { file: string; section_id: string }[] = [];
  const seen = new Set<string>();
  for (const k of [...ranked, ...literal.rows.map((r) => ({ file: r.path, section_id: r.section_id }))]) {
    const key = `${k.file}#${k.section_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    order.push(k);
  }
  const page = order.slice(q.offset, q.offset + q.limit);
  if (page.length === 0) return { rows: [], total: order.length, incomplete };
  // The rows, with texts, of exactly these sections; the filters again, so
  // a hit of the search by meaning outside them (a second line behind
  // `only`) is not shown.
  const got = await store.findSections({
    ...q.filtersOf([]),
    only: page.map((k) => ({ path: k.file, section_id: k.section_id })),
  });
  const byKey = new Map(got.rows.map((r) => [`${r.path}#${r.section_id}`, r]));
  const rows = page.flatMap((k) => {
    const r = byKey.get(`${k.file}#${k.section_id}`);
    return r ? [r] : [];
  });
  return { rows, total: order.length, incomplete };
}

/**
 * The review view (`reviewRows` and `applyQuery`, editor corpus.ts and
 * query.ts): one row per queue item, joined with the directory for depth,
 * text and state; filtered and ordered here, then one page. The queue is
 * what `list_review_queue` gives the editor, filtered by the reader groups.
 */
async function reviewPage(
  deps: FindDeps,
  store: PostgresCatalog,
  readable: string[],
  roles: ReturnType<typeof roleTypes>,
  args: FindArgs,
  page: { words: string[]; offset: number; limit: number },
  settler: Settler | undefined,
): Promise<{ rows: FoundRow[]; total: number; others?: number }> {
  // The directory's rows come with the list (one query, Schritt 10).
  const fromList = new Map<string, CatalogFindRow>();
  const queue = await listReviewQueueOp(
    deps.fs,
    { ...(args.since ? { since: args.since } : {}), readable },
    deps.directory,
    { roles, rows: fromList },
  );
  const bundleMap = await loadBundleMap(deps.fs);
  const mayRead = new Set(readable);
  const asked = args.sections ? new Set(args.sections.map((x) => `${x.file}#${x.section_id}`)) : undefined;
  const items = queue.items.filter(
    (i) =>
      mayRead.has(bundleMap.bundleOf(i.file)?.bundle_id ?? "") && (!asked || asked.has(`${i.file}#${i.section_id}`)),
  );
  // Rows the list did not bring (a file changed since the directory's
  // marker, or no usable directory), and with words every text: fetched.
  // Without words the texts are left out: the list may hold thousands of
  // rows, one page is shown (its texts fetched below).
  const missing = items.filter((i) => page.words.length > 0 || !fromList.has(`${i.file}#${i.section_id}`));
  const joined = missing.length
    ? await store.findSections({
        readable,
        only: missing.map((i) => ({ path: i.file, section_id: i.section_id })),
        roles,
        ...(page.words.length ? {} : { noBody: true }),
      })
    : { rows: [] };
  const byKey = new Map(fromList);
  for (const r of joined.rows) byKey.set(`${r.path}#${r.section_id}`, r);
  const rows: (FoundRow & { position: number })[] = items.map((item) => {
    const hit = byKey.get(`${item.file}#${item.section_id}`);
    const base: FoundRow = hit
      ? toRow(hit)
      : {
          // Fallback when the directory lacks the section (not read yet):
          // the queue's own fields, as reviewRows did for a file not loaded.
          file: item.file,
          noteTitle: item.file.split("/").pop()?.replace(/\.md$/, "") ?? item.file,
          folder: folderOf(item.file),
          id: item.section_id,
          title: item.title,
          depth: 1,
          body: "",
          state: {
            id: item.section_id,
            validity: item.validity,
            curation: "human_only",
            ...(item.tier ? { tier: item.tier } : { tier: "informational" }),
            classification: "secret",
            ...(item.type ? { type: item.type } : {}),
          },
          derived: {
            trust: item.trust,
            ...(item.last_reviewed ? { last_reviewed: item.last_reviewed } : {}),
          },
        };
    const contradicted = hit?.contradicted === true;
    return {
      ...base,
      review: item,
      category: contradicted ? "contradiction" : categoryOf(item),
      position: hit ? hit.position : Number.MAX_SAFE_INTEGER,
    };
  });

  const hers = settler ? await settledItems(deps.fs, bundleMap, settler, items, fromList) : undefined;
  const isHers = (r: FoundRow): boolean => !hers || (r.review !== undefined && hers.has(r.review));

  // A document's urgency comes from all its rows on the list, before any
  // filter, as in reviewRows: a document with an open contradiction stays
  // first even when the filter shows only its other sections. Only rows she
  // can settle count, when the list holds only those.
  const rank = (c: Category | undefined): number => (c === undefined ? 99 : CATEGORIES.indexOf(c));
  const urgency = new Map<string, number>();
  for (const r of rows.filter(isHers)) {
    urgency.set(r.file, Math.min(urgency.get(r.file) ?? 99, rank(r.category)));
  }

  const f = args.filters ?? {};
  const axis: [keyof FindFilters, (r: FoundRow) => string][] = [
    ["kind", (r) => r.state.type ?? ""],
    ["classification", (r) => r.state.classification],
    ["validity", (r) => r.state.validity],
    ["bindingness", (r) => r.state.tier],
    ["maintenance", (r) => r.state.curation],
    ["reviewed", (r) => r.derived.trust],
  ];
  let out = rows;
  for (const [key, value] of axis) {
    const vals = f[key];
    if (vals) out = out.filter((r) => vals.includes(value(r)));
  }
  if (f.folder) {
    const vals = f.folder;
    out = out.filter((r) => vals.some((v) => r.folder === v || r.folder.startsWith(`${v}/`)));
  }
  if (f.reason) {
    const wanted = f.reason;
    out = out.filter((r) => r.category !== undefined && wanted.includes(r.category));
  }
  // `confirmed` is the queue's `since` in this view (query.ts).
  if (page.words.length) {
    out = out.filter((r) => {
      const h = hay(r);
      return page.words.every((w) => h.includes(w));
    });
  }

  const passing = out.length;
  out = out.filter(isHers);

  // Order: documents by their most urgent category, then by title (in the
  // display language), then file; within a document, document order.
  const collator = new Intl.Collator(args.locale);
  out.sort(
    (a, b) =>
      (urgency.get(a.file) ?? 99) - (urgency.get(b.file) ?? 99) ||
      collator.compare(a.noteTitle, b.noteTitle) ||
      collator.compare(a.file, b.file) ||
      a.position - b.position,
  );
  const shown = out.slice(page.offset, page.offset + page.limit);
  if (!page.words.length) {
    // The texts of the page's rows (left out of the join above).
    const bodies = await store.findSections({
      readable,
      only: shown.map((r) => ({ path: r.file, section_id: r.id })),
      roles,
    });
    const body = new Map(bodies.rows.map((r) => [`${r.path}#${r.section_id}`, r.body]));
    for (const r of shown) r.body = body.get(`${r.file}#${r.id}`) ?? r.body;
  }
  return {
    rows: shown.map(({ position: _p, ...r }) => r),
    total: out.length,
    ...(hers ? { others: passing - out.length } : {}),
  };
}

/**
 * The review view in the database (`reviewOrder`, catalog.ts): the same
 * rows, categories and order as `reviewPage`, for a directory that has
 * read the newest commit. Only the page's rows come back; their list item
 * is made from the stored facts (`reviewItemOf`), as the list makes it.
 */
async function reviewPageInDb(
  store: PostgresCatalog,
  bundleMap: Awaited<ReturnType<typeof loadBundleMap>>,
  readable: string[],
  roles: ReturnType<typeof roleTypes>,
  args: FindArgs,
  page: { words: string[]; offset: number; limit: number },
  settler: Settler | undefined,
): Promise<{ rows: FoundRow[]; total: number; others?: number }> {
  const f = args.filters ?? {};
  const res = await store.findSections({
    readable,
    words: page.words,
    ...(f.kind ? { types: f.kind } : {}),
    ...(f.classification ? { classification: f.classification } : {}),
    ...(f.validity ? { validity: f.validity } : {}),
    ...(f.bindingness ? { tier: f.bindingness } : {}),
    ...(f.maintenance ? { curation: f.maintenance } : {}),
    ...(f.reviewed ? { trust: f.reviewed } : {}),
    ...(f.folder ? { folders: f.folder } : {}),
    ...(args.sections ? { only: args.sections.map((x) => ({ path: x.file, section_id: x.section_id })) } : {}),
    waiting: { since: args.since },
    reviewOrder: {
      categories: CATEGORIES,
      ...(f.reason ? { reasons: f.reason } : {}),
      collation: await store.collationFor(args.locale),
      ...(settler ? { settler } : {}),
    },
    roles,
    limit: page.limit,
    offset: page.offset,
  });
  const rows = res.rows.map((r) => {
    const { review, ...plain } = r as CatalogFindRow & { review: Record<string, unknown> };
    const item = reviewItemOf(
      r.path,
      r.section_id,
      review as unknown as ReviewFacts,
      bundleMap.bundlePathOf(r.path),
      args.since,
      new Set(),
    );
    const row = toRow(plain);
    return {
      ...row,
      ...(item && item !== "withheld" ? { review: item } : {}),
      category: (r.category ?? row.category) as Category,
    };
  });
  return { rows, total: res.total, ...(res.others !== undefined ? { others: res.others } : {}) };
}

/**
 * The lines on precedence under each current row of the page
 * (`precedenceBriefs`, editor corpus.ts): exceptions, contradictions,
 * refinements and «ruled differently» with other readable, current
 * sections. A contradiction between two local rules of different bundles
 * is no contradiction (ADR 0036) and reads as «ruled differently».
 *
 * Edges to sections the person may not read are not counted here any
 * more (ADR 0037): the open note says it, under
 * «Details» and before «Confirm».
 */
async function precedenceOf(
  store: PostgresCatalog,
  readable: string[],
  roles: ReturnType<typeof roleTypes>,
  rows: readonly FoundRow[],
): Promise<Record<string, FoundPrecedence>> {
  const current = rows.filter((r) => r.state.validity === "current");
  if (current.length === 0) return {};
  const contra = new Set(roles.contradiction);
  const exception = new Set(roles.exception);
  const refinement = new Set(roles.refinement);
  const parallel = new Set(roles.parallel);
  const kinds = [
    "has_exception",
    "contradicts",
    // ADR 0049: at a shared rule, contradicted by a local rule of another
    // bundle (precedence.ts, `contradictionKindOf`).
    "contradicted_locally",
    "exception_to",
    // ADR 0047: an exception across bundles that does not hold, named at
    // the exception only (precedence.ts, `exceptionKind`).
    "exception_requested",
    "exception_lapsed",
    "exception_rejected",
    "refined_by",
    "refines",
    "parallel",
  ] as const;
  type Kind = (typeof kinds)[number];
  const ids = new Set(current.map((r) => r.id));
  const byId = new Map<string, Map<Kind, FoundPrecedence["lines"][number]>>();
  const add = (id: string, kind: Kind, other: FoundPrecedence["lines"][number]["others"][number]): void => {
    if (!ids.has(id)) return;
    let m = byId.get(id);
    if (!m) {
      m = new Map();
      byId.set(id, m);
    }
    const line = m.get(kind);
    if (line) line.others.push(other);
    else m.set(kind, { kind, others: [other] });
  };
  for (const e of await store.liveEdges([...ids], readable)) {
    const proposed = e.state === "proposed";
    const there = { file: e.dst_path, id: e.dst_id, title: e.dst_title, proposed };
    const here = { file: e.src_path, id: e.src_id, title: e.src_title, proposed };
    if (exception.has(e.rel)) {
      const status = e.approval ? exceptionStatusIndexed(e.approval, { s: e.src_fp, t: e.dst_fp }) : undefined;
      const out = exceptionKind("out", status);
      if (out) add(e.src_id, out as Kind, there);
      if (exceptionKind("in", status)) add(e.dst_id, "has_exception", here);
    } else if (contra.has(e.rel)) {
      const src = {
        bundleId: e.src_bundle || undefined,
        scope: e.src_scope === "local" ? ("local" as const) : ("shared" as const),
      };
      const dst = {
        bundleId: e.dst_bundle || undefined,
        scope: e.dst_scope === "local" ? ("local" as const) : ("shared" as const),
      };
      // Each end for itself (ADR 0049): a shared rule contradicted by a
      // local rule of another bundle is `contradicted_locally`, the local
      // one `contradicts`.
      add(e.src_id, contradictionKindOf(src, dst), there);
      add(e.dst_id, contradictionKindOf(dst, src), here);
    } else if (refinement.has(e.rel)) {
      add(e.src_id, "refines", there);
      add(e.dst_id, "refined_by", here);
    } else if (parallel.has(e.rel)) {
      add(e.src_id, "parallel", there);
      add(e.dst_id, "parallel", here);
    }
  }

  const out: Record<string, FoundPrecedence> = {};
  for (const r of current) {
    const m = byId.get(r.id);
    if (!m) continue;
    out[r.id] = {
      lines: kinds.flatMap((k) => {
        const line = m.get(k);
        return line ? [line] : [];
      }),
    };
  }
  return out;
}

/** What the start page and the search field show of the base (Stufe 3). */
export interface OverviewResult {
  /** Readable notes. */
  notes: number;
  /** Notes per navigation folder; the editor builds its tree from it. */
  folders: { folder: string; notes: number }[];
  /**
   * The readable bundles, as navigation folders like `folders`: the editor
   * marks them in its tree. A list of its own, because a bundle whose
   * notes all lie in subfolders is not among `folders`
   * (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb). Only readable ones: as in
   * `list_bundles`, someone who may not read a bundle is not told that
   * its folder is one.
   */
  bundles: string[];
  /** The sections' own types, sorted as the editor sorted them. */
  kinds: string[];
  /** Notes with text written outside taflux, for the quarantine view. */
  unaddressed: { file: string; title: string; count: number; outside_bundles?: true }[];
  /** The three sections confirmed last, newest first. */
  recent: FoundRow[];
  /**
   * The review counts of the start page (Schritt 10), so the editor need
   * not load the whole list with `list_review_queue` at start and after
   * every save: the sections waiting, without held-
   * back imports (as the list's items), the imports held back (over every
   * bundle, as `list_review_queue` counts them: a number, no text), and
   * the notes in an inbox. With `since` as the list's. `waiting` counts
   * what the asker can settle, `others` the readable rest (ADR 0125).
   */
  review: { waiting: number; others: number; withheld_imports: number; inbox: number };
  indexed_commit: string;
  behind?: true;
}

/**
 * `directory_overview` (Teil C, Schritt 10, Stufe 3): the counts and lists
 * the editor worked out over every note loaded at start — `folderTree`,
 * `totalNotes`, the kinds for the search field, `unaddressedNotes`, the
 * start page's «recently confirmed» — from the directory. Refused like
 * `find_sections` when the directory is not usable (Entscheid 32).
 */
export async function overviewOp(
  deps: FindDeps,
  args: { fresh?: boolean; since?: string } = {},
): Promise<OverviewResult> {
  const lists = await deps.directory?.lists?.();
  if (!lists) {
    throw new TafluxError(
      "directory_unavailable",
      "The directory is not ready (no pass of the index service yet, or " +
        "its database is not reachable). Nothing was read; ask again later.",
      { reason: "directory_unavailable" },
    );
  }
  let behind = false;
  if (args.fresh && lists.head) {
    behind = !(await lists.waitFor(lists.head, OWN_COMMIT_WAIT_MS));
  }
  const marker = (await lists.store.indexedCommit()) ?? lists.marker;
  if (lists.head && marker !== lists.head) behind = true;
  const bundleMap = await loadBundleMap(deps.fs);
  const readable = [...readableBundlesFor(bundleMap, deps.who).ids, ""];
  const roles = roleTypes(deps.vocab);
  const o = await lists.store.overview(readable);
  const recent = (await lists.store.lastConfirmed(readable, 3, roles)).map(toRow);
  const review = await reviewCountsOf(deps, lists.store, bundleMap, readable, args.since, behind);
  // A file in no bundle, once the tree has bundles (list_notes,
  // `outside_bundles`): nothing may be written there.
  const outside = bundleMap.size > 0;
  const mayRead = new Set(readable);
  const bundles = bundleMap
    .all()
    .filter((b) => b.path !== "" && mayRead.has(b.bundle_id))
    .map((b) => folderOf(`${b.path}/x.md`))
    .filter((f) => f !== "")
    .sort();
  return {
    notes: o.notes,
    folders: o.folders,
    bundles,
    // As the editor sorted them: `[...found].sort()`.
    kinds: [...o.kinds].sort(),
    unaddressed: o.unaddressed.map((u) => ({
      file: u.path,
      title: u.title,
      count: u.unaddressed,
      ...(outside && u.bundle_id === "" ? { outside_bundles: true as const } : {}),
    })),
    recent,
    review,
    indexed_commit: marker,
    ...(behind ? { behind: true as const } : {}),
  };
}

/**
 * The start page's review counts. Up to date: counted in the directory
 * (and the inbox notes by name, none read). Behind the newest commit: from
 * the list itself, which reads the changed files (exact, slower).
 */
async function reviewCountsOf(
  deps: FindDeps,
  store: PostgresCatalog,
  bundleMap: Awaited<ReturnType<typeof loadBundleMap>>,
  readable: string[],
  since: string | undefined,
  behind: boolean,
): Promise<OverviewResult["review"]> {
  const all = [...bundleMap.all().map((b) => b.bundle_id), ""];
  const toReview = reviewable(bundleMap, readable);
  const settler = settlerOf(bundleMap, toReview, deps.who);
  if (!behind) {
    const [counts, candidates] = await Promise.all([
      store.reviewCounts(toReview, all, since, settler),
      store.inboxCandidates(readable),
    ]);
    return {
      waiting: counts.waiting,
      others: counts.others,
      withheld_imports: counts.imports,
      inbox: candidates.filter((p) => isInboxFile(p, bundleMap)).length,
    };
  }
  const rows = new Map<string, CatalogFindRow>();
  const queue = await listReviewQueueOp(
    deps.fs,
    { ...(since ? { since } : {}), readable: all },
    deps.directory,
    // The rows say who changed a section last (four eyes).
    settler ? { roles: { contradiction: [], exception: [] }, rows } : undefined,
  );
  const mayRead = new Set(readable);
  const ok = (f: string) => mayRead.has(bundleMap.bundleOf(f)?.bundle_id ?? "");
  const mayReview = new Set(toReview);
  const okReview = (f: string) => mayReview.has(bundleMap.bundleOf(f)?.bundle_id ?? "");
  const waiting = queue.items.filter((i) => okReview(i.file));
  const hers = settler ? (await settledItems(deps.fs, bundleMap, settler, waiting, rows)).size : waiting.length;
  return {
    waiting: hers,
    others: waiting.length - hers,
    withheld_imports: queue.withheld_imports,
    inbox: queue.inbox.filter((i) => ok(i.file)).length,
  };
}
