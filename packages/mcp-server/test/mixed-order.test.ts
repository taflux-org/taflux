import { describe, it, expect } from "vitest";

import { mixedOrder, DEFAULT_MEANING_LAYOUT } from "../src/operations/find-sections.js";
import { meaningLayout } from "../src/operations/search-index.js";

/**
 * The editor's mixed list (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-96b59f4,
 * §8.3c, the user's rule of 2026-11-26), on hand-made arms.
 */

const k = (id: string) => ({ file: `${id}.md`, section_id: id });
const v = (id: string, cosine: number) => ({ ...k(id), cosine });
const ids = (o: ReturnType<typeof mixedOrder>) =>
  o.order.map((x) => (x.byMeaning ? `~${x.section_id}` : x.section_id));

describe("mixedOrder", () => {
  it("block 1: the 3 best word hits and every hit of both arms, by summed rank; block 2: 3 more by meaning", () => {
    const arms = {
      // word ranks 1..7
      fts: ["w1", "w2", "w3", "both4", "w5", "both6", "w7"].map(k),
      // vector ranks 1..6; «both4» second, «both6» fifth
      vec: [v("m1", 0.8), v("both4", 0.7), v("m3", 0.6), v("w1", 0.55), v("both6", 0.5), v("m6", 0.4)],
    };
    const o = mixedOrder(arms, DEFAULT_MEANING_LAYOUT);
    // w1: 1 + 4 = 5; w2: 2 + 7 = 9; w3: 3 + 7 = 10; both4: 4 + 2 = 6;
    // both6: 6 + 5 = 11; w5 is neither among the best 3 nor in both arms.
    expect(ids(o).slice(0, o.compact)).toEqual(["w1", "both4", "w2", "w3", "both6", "~m1", "~m3", "~m6"]);
    expect(o.compact).toBe(8);
    // After the first view: the remaining word hits, then nothing (all
    // sections by meaning are shown).
    expect(ids(o).slice(o.compact)).toEqual(["w5", "w7"]);
  });

  it("the bound keeps out what only the vector search found, never a word hit", () => {
    const arms = {
      fts: [k("w1")],
      vec: [v("w1", 0.1), v("noise", 0.3), v("ok", 0.5)],
    };
    const o = mixedOrder(arms, DEFAULT_MEANING_LAYOUT);
    // The useful side: a word hit stays, even with a low cosine; the
    // protecting side: «noise» below 0,35 is nowhere in the list.
    expect(ids(o)).toEqual(["w1", "~ok"]);
  });

  it("nothing twice; a request nothing answers gives an empty list", () => {
    const o = mixedOrder({ fts: [], vec: [v("a", 0.2), v("b", 0.3)] }, DEFAULT_MEANING_LAYOUT);
    expect(o).toEqual({ order: [], compact: 0 });
    const twice = mixedOrder(
      { fts: [k("a"), k("b")], vec: [v("a", 0.9), v("b", 0.9), v("c", 0.9)] },
      DEFAULT_MEANING_LAYOUT,
    );
    expect(ids(twice)).toEqual(["a", "b", "~c"]);
  });
});

describe("TAFLUX_MEANING_*", () => {
  it("defaults, own values, and a start refused on a bad value (fail closed)", () => {
    expect(meaningLayout({})).toEqual({ fetch: 6, shown: 3, minCosine: 0.35 });
    expect(
      meaningLayout({ TAFLUX_MEANING_FETCH: "10", TAFLUX_MEANING_SHOWN: "5", TAFLUX_MEANING_MIN_COSINE: "0.4" }),
    ).toEqual({ fetch: 10, shown: 5, minCosine: 0.4 });
    expect(() => meaningLayout({ TAFLUX_MEANING_FETCH: "0" })).toThrow(/TAFLUX_MEANING_FETCH/);
    expect(() => meaningLayout({ TAFLUX_MEANING_SHOWN: "7" })).toThrow(/TAFLUX_MEANING_SHOWN/);
    expect(() => meaningLayout({ TAFLUX_MEANING_MIN_COSINE: "0,35" })).toThrow(/TAFLUX_MEANING_MIN_COSINE/);
  });
});
