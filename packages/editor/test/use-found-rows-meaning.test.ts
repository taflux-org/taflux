import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";

import { useFoundRows } from "../src/lib/use-found-rows.js";
import { SEARCH_CACHE_SIZE, clearSearchCache } from "../src/lib/search-cache.js";
import type { Adapter } from "../src/lib/adapter.js";
import type { Context, ParsedQuery } from "../src/lib/query.js";

/**
 * The list ranked by meaning (docs/entwurf/suche-nach-bedeutung-im-editor.md
 * #tfx-2585362): one answer, ranked, for the text sent; the rows before stay
 * while it is on its way (`searching`); answers kept until the next reload;
 * the search panel (`rank: "words"`) never asks for a ranking.
 */

type Call = Record<string, unknown>;

function adapter(
  answer: (a: Call) => Record<string, unknown> | Promise<Record<string, unknown>>,
): { adapter: Adapter; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    adapter: {
      callTool: async (name: string, a: Call = {}) => {
        if (name !== "find_sections") throw new Error(`unexpected ${name}`);
        calls.push(a);
        return { content: [], structuredContent: await answer(a) };
      },
    } as unknown as Adapter,
  };
}

const row = (id: string) => ({ id, file: `x/${id}.md`, title: id });
const page = (ids: string[], extra: Record<string, unknown> = {}) => ({
  rows: ids.map(row),
  total: ids.length,
  precedence: {},
  ...extra,
});
const ranked = (c: Call) => c["ranking"] === "meaning";
const first = (c: Call) => ((c["words"] as string[] | undefined) ?? [])[0] ?? "";
/** The calls for the list itself (the bare count asks with `limit: 1`). */
const listCalls = (calls: Call[]) => calls.filter((c) => c["limit"] !== 1);

interface Props {
  terms: string[];
  reload?: number;
}

function setup(
  a: Adapter,
  terms: string[],
  opts: { view?: Context; filters?: ParsedQuery["filters"]; rank?: "meaning" | "words" } = {},
) {
  return renderHook(
    (p: Props) =>
      useFoundRows(a, {
        view: opts.view ?? "all",
        parsed: { terms: p.terms, filters: opts.filters ?? {} },
        cutoff: "2026-11-23",
        locale: "de-CH",
        reload: p.reload ?? 0,
        ownWrite: false,
        enabled: true,
        rank: opts.rank ?? "meaning",
        onError: () => undefined,
      }),
    { initialProps: { terms } as Props },
  );
}

describe("the list ranked by meaning", () => {
  it("asks once, ranked, with the same filters; no literal answer first", async () => {
    const { adapter: a, calls } = adapter((c) =>
      ranked(c) ? page(["ranked-1", "literal-1"], { ranked_by_meaning: true }) : page(["literal-1"]),
    );
    const { result } = setup(a, ["zahnrad"], { filters: { folder: ["klein"] } });
    await waitFor(() =>
      expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-1", "literal-1"]),
    );
    expect(result.current.rankedByMeaning).toBe(true);
    expect(result.current.searching).toBe(false);
    // Both halves: exactly one call for the list, and it is the ranked one.
    expect(listCalls(calls)).toHaveLength(1);
    expect(listCalls(calls)[0]!["ranking"]).toBe("meaning");
    expect(listCalls(calls)[0]!["filters"]).toEqual({ folder: ["klein"] });
  });

  it("keeps the rows before while the answer is on its way, and says so", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const { adapter: a } = adapter(async (c) => {
      if (first(c) === "zwei") await held;
      return page([`ranked-${first(c)}`], { ranked_by_meaning: true });
    });
    const { result, rerender } = setup(a, ["eins"]);
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-eins"]));
    act(() => rerender({ terms: ["zwei"] }));
    await waitFor(() => expect(result.current.searching).toBe(true));
    expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-eins"]);
    expect(result.current.current).toBe(false);
    act(() => release());
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-zwei"]));
    expect(result.current.searching).toBe(false);
  });

  it("an answer to an older query that comes late is dropped", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const { adapter: a } = adapter(async (c) => {
      if (first(c) === "eins") await held;
      return page([`ranked-${first(c)}`], { ranked_by_meaning: true });
    });
    const { result, rerender } = setup(a, ["eins"]);
    act(() => rerender({ terms: ["zwei"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-zwei"]));
    act(() => release());
    await new Promise((r) => setTimeout(r, 30));
    expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-zwei"]);
  });

  it("asks for no ranking without words, in the review view, or for the search panel", async () => {
    for (const [terms, view, rank] of [
      [[], "all", "meaning"],
      [["zahnrad"], "review", "meaning"],
      [["zahnrad"], "all", "words"],
    ] as const) {
      const { adapter: a, calls } = adapter(() => page(["a"]));
      const { result } = setup(a, [...terms], { view, rank });
      await waitFor(() => expect(result.current.rows).not.toBeNull());
      expect(result.current.searching).toBe(false);
      expect(calls.some(ranked), `${view} ${rank} ${terms.join()}`).toBe(false);
    }
  });

  it("keeps the literal rows and says so when the search by meaning cannot run", async () => {
    const { adapter: a } = adapter(() => page(["literal-1"], { meaning_unavailable: true }));
    const { result } = setup(a, ["zahnrad"]);
    await waitFor(() => expect(result.current.meaningUnavailable).toBe(true));
    expect(result.current.rankedByMeaning).toBe(false);
    expect(result.current.rows?.map((r) => r.id)).toEqual(["literal-1"]);
  });
});

describe("«Gründlicher suchen» (ADR 0072)", () => {
  it("offers it only when the answer says the search by meaning is incomplete, asks again with thorough, and forgets it with the next query", async () => {
    const { adapter: a, calls } = adapter((c) =>
      c["thorough"] === true
        ? page(["ranked-all"], { ranked_by_meaning: true })
        : first(c) === "zahnrad"
          ? page(["ranked-some"], { ranked_by_meaning: true, meaning_incomplete: true })
          : page(["ranked-other"], { ranked_by_meaning: true }),
    );
    const { result, rerender } = setup(a, ["zahnrad"], { filters: { folder: ["statik"] } });
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-some"]));
    // The useful half: the question is offered, and the first call was
    // the usual one.
    expect(result.current.meaningIncomplete).toBe(true);
    expect(listCalls(calls)[0]!["thorough"]).toBeUndefined();
    act(() => result.current.searchThoroughly());
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-all"]));
    expect(listCalls(calls).at(-1)!["thorough"]).toBe(true);
    expect(listCalls(calls).at(-1)!["filters"]).toEqual({ folder: ["statik"] });
    // After the thorough answer the question is gone.
    expect(result.current.meaningIncomplete).toBe(false);
    // The other half: a new query is asked the usual way, and an answer
    // without the flag offers nothing.
    act(() => rerender({ terms: ["getriebe"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-other"]));
    expect(listCalls(calls).at(-1)!["thorough"]).toBeUndefined();
    expect(result.current.meaningIncomplete).toBe(false);
  });
});

describe("answers kept", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("a search sent again shows at once, without asking; a reload empties the store", async () => {
    const { adapter: a, calls } = adapter((c) =>
      page([`ranked-${first(c)}`], { ranked_by_meaning: true }),
    );
    const { result, rerender } = setup(a, ["eins"]);
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-eins"]));
    act(() => rerender({ terms: ["zwei"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-zwei"]));
    const before = listCalls(calls).length;
    act(() => rerender({ terms: ["eins"] }));
    // At once: no `searching` and no call.
    expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-eins"]);
    expect(result.current.searching).toBe(false);
    expect(listCalls(calls).length).toBe(before);
    // After a write or reload the same search is asked again.
    act(() => rerender({ terms: ["eins"], reload: 1 }));
    await waitFor(() => expect(listCalls(calls).length).toBe(before + 1));
  });

  it("keeps no literal fallback, and at most SEARCH_CACHE_SIZE answers", async () => {
    let unavailable = true;
    const { adapter: a, calls } = adapter((c) =>
      unavailable
        ? page(["literal"], { meaning_unavailable: true })
        : page([`ranked-${first(c)}`], { ranked_by_meaning: true }),
    );
    const { result, rerender } = setup(a, ["w0"]);
    await waitFor(() => expect(result.current.meaningUnavailable).toBe(true));
    unavailable = false;
    act(() => rerender({ terms: ["other"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-other"]));
    // The fallback was not kept: sent again, w0 is asked again and ranked.
    act(() => rerender({ terms: ["w0"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-w0"]));
    // Fill the store past its size: the oldest (w0) falls out.
    for (let i = 1; i <= SEARCH_CACHE_SIZE; i++) {
      act(() => rerender({ terms: [`w${i}`] }));
      await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual([`ranked-w${i}`]));
    }
    const before = listCalls(calls).filter((c) => first(c) === "w0").length;
    act(() => rerender({ terms: ["w0"] }));
    await waitFor(() =>
      expect(listCalls(calls).filter((c) => first(c) === "w0").length).toBe(before + 1),
    );
  });

  it("an answer older than the duration is asked again; 0 keeps nothing", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    window.localStorage.setItem("taflux.searchCacheMinutes", "2");
    const { adapter: a, calls } = adapter((c) =>
      page([`ranked-${first(c)}`], { ranked_by_meaning: true }),
    );
    const asked = (w: string) => listCalls(calls).filter((c) => first(c) === w).length;
    const { result, rerender } = setup(a, ["eins"]);
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-eins"]));
    act(() => rerender({ terms: ["zwei"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-zwei"]));
    // Within two minutes: kept.
    now += 119_000;
    act(() => rerender({ terms: ["eins"] }));
    expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-eins"]);
    expect(asked("eins")).toBe(1);
    // Past them: asked again.
    now += 2_000;
    act(() => rerender({ terms: ["zwei"] }));
    await waitFor(() => expect(asked("zwei")).toBe(2));
    // 0: nothing kept, every search asks.
    window.localStorage.setItem("taflux.searchCacheMinutes", "0");
    act(() => rerender({ terms: ["eins"] }));
    await waitFor(() => expect(asked("eins")).toBe(2));
    act(() => rerender({ terms: ["zwei"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-zwei"]));
    act(() => rerender({ terms: ["eins"] }));
    await waitFor(() => expect(asked("eins")).toBe(3));
  });

  it("cleared by hand: the same search is asked again", async () => {
    const { adapter: a, calls } = adapter((c) =>
      page([`ranked-${first(c)}`], { ranked_by_meaning: true }),
    );
    const asked = (w: string) => listCalls(calls).filter((c) => first(c) === w).length;
    const { result, rerender } = setup(a, ["eins"]);
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-eins"]));
    act(() => rerender({ terms: ["zwei"] }));
    await waitFor(() => expect(result.current.rows?.map((r) => r.id)).toEqual(["ranked-zwei"]));
    expect(clearSearchCache(a)).toBe(2);
    act(() => rerender({ terms: ["eins"] }));
    await waitFor(() => expect(asked("eins")).toBe(2));
  });
});
