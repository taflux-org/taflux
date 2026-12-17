import {
  contradictionBlocks,
  contradictionInForce,
  type EdgeHit,
  type ExceptionStatus,
  exceptionHolds,
  exceptionStatusIndexed,
  type IndexPort,
  type QueryHit,
  type RuleScope,
} from "@taflux/knowledge-store";

/**
 * What a search hit says about precedence (docs/entwurf/vorrang.md#tfx-b0d34e4): for each
 * open contradiction or decided exception the hit takes part in, the other
 * side's address and title (not its text), who wins, and the note.
 *
 * Read from the endpoint's own index only. Its edge table holds an edge only
 * when both ends are admitted to that space, so a section the caller may
 * not see is never named here — not even its existence.
 */
export interface PrecedenceEntry {
  /**
   * `exception_to` — this hit is the exception and wins where it applies;
   * `has_exception` — the other side is an exception to this hit and wins
   * there; `contradicts` — open, nobody has decided; `refines` — this hit
   * states the other more precisely, both hold; `refined_by` — the other
   * side states this hit more precisely, both hold (ADR 0018). A
   * refinement is listed so that whoever finds the general rule learns
   * there is a more precise one, and the reverse. `parallel` — both
   * hold, each where it is meant to, no precedence (ADR 0036): the edge
   * of that role, or a contradiction between two rules that each hold
   * only in their own bundle (`contradictionInForce`).
   * `contradicted_locally` (ADR 0049) — at a rule that holds
   * beyond its bundle (`shared`): a rule of another bundle that holds only
   * there (`local`) contradicts it. This rule applies everywhere else
   * (`wins: this`); in that bundle the question is open, and there the
   * other side carries `contradicts`.
   *
   * ADR 0047 (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-331d651): an
   * exception across bundles that does not hold is named only at the
   * exception, with `wins: other`: `exception_requested` (asked for, not
   * approved), `exception_lapsed` (approved, but a text changed since),
   * `exception_rejected`. At the rule it gives no entry and no count: the
   * rule holds unchanged (Entscheid 4 and 8 of §15).
   */
  kind:
    | "exception_to"
    | "exception_requested"
    | "exception_lapsed"
    | "exception_rejected"
    | "has_exception"
    | "contradicts"
    | "contradicted_locally"
    | "refines"
    | "refined_by"
    | "parallel";
  /** `file#section_id` of the other side. */
  other: string;
  title?: string;
  wins: "this" | "other" | "open" | "both";
  note?: string;
}

/**
 * Edges of a hit whose other side lies in a bundle the asker may not read
 * (ADR 0017): left out of the entries, counted here by kind. Names nothing
 * of the other side — neither address, title nor note.
 */
export interface PrecedenceHidden {
  kind: PrecedenceEntry["kind"];
  count: number;
}

export interface PrecedenceTerms {
  contradiction?: string;
  exception?: string;
  refinement?: string;
  /** ADR 0036. */
  parallel?: string;
}

/** What a contradiction edge is at one of its ends (ADR 0036, ADR 0049). */
export type ContradictionKind = "contradicts" | "contradicted_locally" | "parallel";

/** Who applies, for each kind of contradiction entry. */
const WINS_OF: Record<ContradictionKind, PrecedenceEntry["wins"]> = {
  contradicts: "open",
  contradicted_locally: "this",
  parallel: "both",
};

/**
 * The kind at `self`, from both ends' bundle and scope: none when it counts
 * as no contradiction (ADR 0036), `contradicted_locally` when it blocks
 * only the other end (ADR 0049).
 */
export function contradictionKindOf(
  self: { bundleId: string | undefined; scope: RuleScope },
  other: { bundleId: string | undefined; scope: RuleScope },
): ContradictionKind {
  if (!contradictionInForce(self, other)) return "parallel";
  return contradictionBlocks(self, other) ? "contradicts" : "contradicted_locally";
}

/** The entry of an exception that does not hold, seen from the exception. */
const NOT_HOLDING: Record<Exclude<ExceptionStatus, "approved" | "legacy">, PrecedenceEntry["kind"]> = {
  requested: "exception_requested",
  lapsed: "exception_lapsed",
  rejected: "exception_rejected",
};

/**
 * What an exception edge gives, seen from its owner (`out`) or its target
 * (`in`): the kind, or nothing. Without a status (no approval block) it
 * holds.
 */
export function exceptionKind(
  dir: "out" | "in",
  status: ExceptionStatus | undefined,
): PrecedenceEntry["kind"] | undefined {
  if (status === undefined || exceptionHolds(status)) {
    return dir === "out" ? "exception_to" : "has_exception";
  }
  // Fail-closed: the rule holds; only the exception says so.
  return dir === "out" ? NOT_HOLDING[status as keyof typeof NOT_HOLDING] : undefined;
}

const live = (e: EdgeHit): boolean =>
  e.origin === "stored" &&
  e.state !== "removed" &&
  !e.dangling &&
  // Archive takes no part: the search never serves it as current.
  (e.validity === undefined || e.validity === "current");

/**
 * What `precedenceFor` needs of a hit. A search hit fits; so does a section
 * of a note read whole (`read_note`, for the hidden counts
 * in the editor's result list).
 */
export type PrecedenceSubject = Pick<QueryHit, "file" | "section_id"> & {
  state: Pick<QueryHit["state"], "validity">;
};

export async function precedenceFor(
  index: IndexPort,
  hits: readonly PrecedenceSubject[],
  terms: PrecedenceTerms,
  /**
   * Whether the asker may read the far side's file. An entry carries the far
   * side's title and the edge note (text of the far bundle), so an entry
   * whose far side lies in a bundle the asker cannot read is left out — the
   * same as for a far side the trust space does not admit (docs/entwurf/vorrang.md
   * §5). Absent: every side counts as readable, as for the comparisons in
   * `hiddenPrecedenceFor`, which only count and go to the audit log.
   */
  mayRead: (file: string) => boolean = () => true,
  /** Filled with the edges left out because of `mayRead`, per hit. */
  hidden?: Map<string, PrecedenceHidden[]>,
  /**
   * What a contradiction between the hit (`a`) and the far side (`b`) is
   * at the hit (`contradictionKindReader`): `contradicts`, `parallel` when
   * it counts as none (ADR 0036), `contradicted_locally` when it blocks
   * only the far side (ADR 0049). Absent: every one is `contradicts`.
   */
  contradictionKind: (
    a: { file: string; section_id: string },
    b: { file: string; section_id: string },
  ) => Promise<ContradictionKind> = async () => "contradicts",
): Promise<Map<string, PrecedenceEntry[]>> {
  const out = new Map<string, PrecedenceEntry[]>();
  if (!terms.contradiction && !terms.exception && !terms.refinement && !terms.parallel) return out;
  if (!index.outlinks || !index.backlinks) return out;
  for (const h of hits) {
    if (h.state.validity !== "current") continue;
    const entries: PrecedenceEntry[] = [];
    const left = new Map<PrecedenceEntry["kind"], number>();
    const add = (e: EdgeHit, kind: PrecedenceEntry["kind"], wins: PrecedenceEntry["wins"]): void => {
      if (!mayRead(e.file)) {
        left.set(kind, (left.get(kind) ?? 0) + 1);
        return;
      }
      entries.push({
        kind,
        other: `${e.file}#${e.section_id}`,
        ...(e.title ? { title: e.title } : {}),
        wins,
        ...(e.note !== undefined ? { note: e.note } : {}),
      });
    };
    const contradiction = async (e: EdgeHit): Promise<void> => {
      const kind = await contradictionKind(h, e);
      add(e, kind, WINS_OF[kind]);
    };
    for (const e of await index.outlinks(h.file, h.section_id)) {
      if (!live(e)) continue;
      if (e.rel === terms.exception) {
        // biome-ignore lint/style/noNonNullAssertion: for dir out, exceptionKind returns a kind for every status: NOT_HOLDING names each one that does not hold.
        const kind = exceptionKind("out", e.exception)!;
        add(e, kind, kind === "exception_to" ? "this" : "other");
      } else if (e.rel === terms.contradiction) await contradiction(e);
      else if (e.rel === terms.refinement) add(e, "refines", "both");
      else if (e.rel === terms.parallel) add(e, "parallel", "both");
    }
    for (const e of await index.backlinks(h.file, h.section_id)) {
      if (!live(e)) continue;
      if (e.rel === terms.exception) {
        if (exceptionKind("in", e.exception)) add(e, "has_exception", "other");
      } else if (e.rel === terms.contradiction) await contradiction(e);
      else if (e.rel === terms.refinement) add(e, "refined_by", "both");
      else if (e.rel === terms.parallel) add(e, "parallel", "both");
    }
    if (entries.length) out.set(`${h.file}#${h.section_id}`, entries);
    if (hidden && left.size) {
      hidden.set(
        `${h.file}#${h.section_id}`,
        [...left].map(([kind, count]) => ({ kind, count })),
      );
    }
  }
  return out;
}

/** The same lines as text, for the model's reading of the result. */
export function renderPrecedence(entries: readonly PrecedenceEntry[]): string {
  return entries
    .map((p) => {
      const who = p.title ? `«${p.title}» (${p.other})` : p.other;
      const head =
        p.kind === "exception_to"
          ? `  ↳ exception to ${who}: THIS one applies where it is meant to`
          : p.kind === "exception_requested"
            ? `  ↳ an exception to ${who} is asked for, not approved: THAT rule applies`
            : p.kind === "exception_lapsed"
              ? `  ↳ the exception to ${who} has lapsed (a text changed since it was approved): THAT rule applies`
              : p.kind === "exception_rejected"
                ? `  ↳ the exception to ${who} was rejected: THAT rule applies`
                : p.kind === "has_exception"
                  ? `  ↳ ${who} is an exception to this: THAT one applies where it is meant to`
                  : p.kind === "refines"
                    ? `  ↳ states ${who} more precisely: BOTH apply`
                    : p.kind === "refined_by"
                      ? `  ↳ ${who} states this more precisely: BOTH apply, read it too`
                      : p.kind === "parallel"
                        ? `  ↳ ${who} rules the same differently: BOTH apply, each only where it is meant to — do not mix them`
                        : p.kind === "contradicted_locally"
                          ? `  ↳ ${who} contradicts this but holds only in its own bundle: THIS one applies everywhere else; in that bundle it is open`
                          : `  ↳ contradicts ${who}: OPEN, not decided — name both, do not pick one`;
      return p.note ? `${head} — ${p.note}` : head;
    })
    .join("\n");
}

/** The left-out edges as text: how many of which kind, nothing more. */
export function renderPrecedenceHidden(hidden: readonly PrecedenceHidden[]): string {
  return hidden.map((h) => `  ↳ ${h.count} more (${h.kind}) with a section in a bundle you may not read`).join("\n");
}

/**
 * `precedence_hidden` from the directory (Schritt 10):
 * the same counts as `precedenceFor` with `hidden`, for many sections in
 * one query instead of two index queries per section. A test holds both
 * equal (test/hidden-precedence.test.ts). `readableIds` without '' (a file
 * outside every bundle counts as not readable, as in `hiddenPrecedenceOf`).
 */
export async function hiddenFromDirectory(
  store: {
    hiddenPrecedence(
      keys: readonly { path: string; section_id: string }[],
      readable: readonly string[],
      rels: readonly string[],
    ): Promise<
      {
        path: string;
        section_id: string;
        dir: "out" | "in";
        rel: string;
        in_force?: boolean;
        /** ADR 0049; absent: blocks. */
        blocks?: boolean;
        approval?: string | null;
        src_fp?: string | null;
        dst_fp?: string | null;
      }[]
    >;
  },
  hits: readonly PrecedenceSubject[],
  terms: PrecedenceTerms,
  readableIds: readonly string[],
): Promise<Map<string, PrecedenceHidden[]>> {
  const out = new Map<string, PrecedenceHidden[]>();
  const rels = [terms.exception, terms.contradiction, terms.refinement, terms.parallel].filter((r): r is string => !!r);
  const current = hits.filter((h) => h.state.validity === "current");
  const rows = await store.hiddenPrecedence(
    current.map((h) => ({ path: h.file, section_id: h.section_id })),
    readableIds,
    rels,
  );
  const kindOf = (
    dir: "out" | "in",
    rel: string,
    inForce: boolean,
    blocks: boolean,
    status: ExceptionStatus | undefined,
  ): PrecedenceEntry["kind"] | undefined =>
    rel === terms.exception
      ? exceptionKind(dir, status)
      : rel === terms.contradiction
        ? !inForce
          ? "parallel"
          : blocks
            ? "contradicts"
            : "contradicted_locally"
        : rel === terms.refinement
          ? dir === "out"
            ? "refines"
            : "refined_by"
          : rel === terms.parallel
            ? "parallel"
            : undefined;
  const left = new Map<string, Map<PrecedenceEntry["kind"], number>>();
  for (const r of rows) {
    const status = r.approval ? exceptionStatusIndexed(r.approval, { s: r.src_fp, t: r.dst_fp }) : undefined;
    const kind = kindOf(r.dir, r.rel, r.in_force !== false, r.blocks !== false, status);
    if (!kind) continue;
    const key = `${r.path}#${r.section_id}`;
    let m = left.get(key);
    if (!m) {
      m = new Map();
      left.set(key, m);
    }
    m.set(kind, (m.get(kind) ?? 0) + 1);
  }
  for (const [key, m] of left) {
    out.set(
      key,
      [...m].map(([kind, count]) => ({ kind, count })),
    );
  }
  return out;
}
