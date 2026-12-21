import { describe, it, expect, afterEach, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import type { NavIntent, Route } from "../src/lib/route.js";
import {
  pageStateOf,
  snapshotOf,
  useRouteSync,
  type NavData,
  type PageState,
} from "../src/lib/use-route.js";
import {
  NAV_PREFIX,
  clearNavRecords,
  loadNavRecord,
  saveNavRecord,
} from "../src/lib/nav-store.js";

/**
 * The history hook in jsdom: which moves write an entry, what Back hands
 * back, and the leave question at the Back button (entwurf-seitenmodell.md
 * §3.2). The real editor and the real guard are covered by the browser tests
 * (`e2e/navigation.e2e.ts`); here the guard is a stand-in whose answers the
 * test gives.
 */

afterEach(cleanup);

const LIST: PageState = {
  started: true,
  ctx: "all",
  q: "spesen",
  mode: "simple",
  sel: null,
  selQ: null,
  hits: null,
  session: null,
};
const noteOf = (id: string, file = "n/a.md"): PageState => ({
  ...LIST,
  sel: { id, file },
});

interface Harness {
  go: (intent: NavIntent | null, next: PageState) => void;
  applied: { route: Route; data: NavData | null }[];
  /** The stand-in guard: true while «text is unsaved». */
  dirty: { value: boolean };
  /** What the guard was asked to run once answered. */
  asked: (() => void)[];
  state: () => PageState;
}

function mount(initial: PageState): Harness {
  const h: Harness = {
    go: () => {},
    applied: [],
    dirty: { value: false },
    asked: [],
    state: () => initial,
  };
  const leave = {
    hasUnsaved: () => h.dirty.value,
    guard: (go: () => void) => {
      if (h.dirty.value) h.asked.push(go);
      else go();
    },
  };
  function Host(): null {
    const [p, setP] = useState(initial);
    h.state = () => p;
    const { intend } = useRouteSync({
      snapshot: snapshotOf(p),
      apply: (route, data) => {
        h.applied.push({ route, data });
        setP(pageStateOf(route, data, "all"));
      },
      leave,
    });
    h.go = (intent, next) => {
      if (intent) intend(intent);
      setP(next);
    };
    return null;
  }
  render(<Host />);
  return h;
}

/** History traversal is asynchronous in jsdom, as in browsers. */
async function back(): Promise<void> {
  // Waits for the move itself, not for a fixed time: with 20 ms the test
  // failed under load, when the traversal came later.
  await act(async () => {
    const moved = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => setTimeout(resolve, 0), {
        once: true,
      }),
    );
    window.history.back();
    await moved;
  });
}

describe("which moves leave a step for Back", () => {
  it("the first render gives the entry an address and a state", () => {
    mount(LIST);
    expect(window.location.hash).toBe("#/list/all");
    expect(window.history.state).toMatchObject({
      v: 1,
      ctx: "all",
      q: "spesen",
    });
  });

  it("opening a hit adds a step; taking another section does not", () => {
    const h = mount(LIST);
    const before = window.history.length;
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    expect(window.history.length).toBe(before + 1);
    expect(window.location.hash).toBe("#/note/sec-aaaaaa");
    act(() => h.go("focus-section", noteOf("sec-bbbbbb")));
    expect(window.history.length).toBe(before + 1);
    expect(window.location.hash).toBe("#/note/sec-bbbbbb");
  });

  it("typing replaces: no step per keystroke, and the text is in the entry", () => {
    const h = mount(LIST);
    const before = window.history.length;
    for (const q of ["s", "sp", "spe"]) act(() => h.go(null, { ...LIST, q }));
    expect(window.history.length).toBe(before);
    expect(window.history.state.q).toBe("spe");
    // Both halves: in the state, and not in the address.
    expect(window.location.href).not.toContain("spe");
  });

  it("without an intent a change replaces: a forgotten intent costs a step, never adds one", () => {
    const h = mount(LIST);
    const before = window.history.length;
    act(() => h.go(null, noteOf("sec-aaaaaa")));
    expect(window.history.length).toBe(before);
  });

  it("an intent whose change never came is not applied to a later change", () => {
    const h = mount(LIST);
    const before = window.history.length;
    // Same state: nothing changes, nothing is written.
    act(() => h.go("open-hit", { ...LIST }));
    act(() => h.go(null, { ...LIST, q: "x" }));
    expect(window.history.length).toBe(before);
  });

  it("an intent made before the previous render's effect ran still adds a step", () => {
    // A click right after a render, before that render's useEffect ran
    // (search results arriving, then a hit clicked at once). React runs the
    // pending effect first; it must not spend the click's intent, or the
    // note replaces the list's entry and has no way Back. The layout effect
    // below calls in exactly that window.
    let bump: (n: number) => void = () => {};
    function Host(): null {
      const [p, setP] = useState(LIST);
      const [n, setN] = useState(0);
      bump = setN;
      const { intend } = useRouteSync({
        snapshot: snapshotOf(p),
        apply: (route, data) => setP(pageStateOf(route, data, "all")),
        leave: { hasUnsaved: () => false, guard: (go: () => void) => go() },
      });
      useLayoutEffect(() => {
        if (n !== 1) return;
        intend("open-hit");
        setP(noteOf("sec-aaaaaa"));
      }, [n, intend]);
      return null;
    }
    render(<Host />);
    const before = window.history.length;
    act(() => bump(1));
    // Both halves: a step was added, and it knows where it came from.
    expect(window.history.length).toBe(before + 1);
    expect(window.location.hash).toBe("#/note/sec-aaaaaa");
    expect(window.history.state.from?.hash).toBe("#/list/all");
  });

  it("a push gets its own entry key, a replace keeps it", () => {
    const h = mount(LIST);
    const first = window.history.state.key;
    act(() => h.go(null, { ...LIST, q: "x" }));
    expect(window.history.state.key).toBe(first);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    expect(window.history.state.key).not.toBe(first);
  });
});

describe("§4.1: an entry remembers where it was reached from", () => {
  it("a push records the entry left; a replace keeps that origin", () => {
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    expect(window.history.state.from).toEqual({
      hash: "#/list/all",
      ctx: "all",
      q: "spesen",
    });
    // Another section: still reached from the list, not from the section.
    act(() => h.go("focus-section", noteOf("sec-bbbbbb")));
    expect(window.history.state.from?.hash).toBe("#/list/all");
    // Another note by a relation: reached from the note left, with its file.
    act(() => h.go("follow-edge", noteOf("sec-cccccc", "n/c.md")));
    expect(window.history.state.from).toMatchObject({
      hash: "#/note/sec-bbbbbb",
      file: "n/a.md",
    });
  });

  it("the first entry of a tab has no origin", () => {
    mount(noteOf("sec-aaaaaa"));
    expect(window.history.state.from).toBeUndefined();
  });

  it("Back with unsaved text puts the entry back with its origin", async () => {
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    h.dirty.value = true;
    await back();
    expect(window.history.state.from?.hash).toBe("#/list/all");
  });
});

describe("Back hands back the page of the entry", () => {
  it("with search text and context", async () => {
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    await back();
    expect(window.location.hash).toBe("#/list/all");
    expect(h.state()).toEqual(LIST);
    expect(h.applied).toHaveLength(1);
  });

  it("a typed address without state opens its page and gets a state", async () => {
    const h = mount(LIST);
    await act(async () => {
      window.location.hash = "#/list/review";
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(h.state().ctx).toBe("review");
    expect(h.state().q).toBe("");
    expect(window.history.state).toMatchObject({ v: 1, ctx: "review" });
  });

  it("popstate and the hashchange that follows it apply once", async () => {
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    await back();
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      window.dispatchEvent(
        new PopStateEvent("popstate", { state: window.history.state }),
      );
    });
    expect(h.applied).toHaveLength(1);
  });
});

describe("§3.2: Back with unsaved text", () => {
  it("puts the address back at once and asks; nothing is applied yet", async () => {
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    h.dirty.value = true;
    await back();
    // The address bar never shows a page that is not shown.
    expect(window.location.hash).toBe("#/note/sec-aaaaaa");
    expect(h.state().sel?.id).toBe("sec-aaaaaa");
    expect(h.applied).toHaveLength(0);
    expect(h.asked).toHaveLength(1);
  });

  it("«Keep editing»: stays, and the address stays", async () => {
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    h.dirty.value = true;
    await back();
    h.asked.length = 0; // the answer is «cancel»: the guard drops `go`
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(window.location.hash).toBe("#/note/sec-aaaaaa");
    expect(h.applied).toHaveLength(0);
  });

  it("«Discard»: goes exactly one step back, without asking a second time", async () => {
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    h.dirty.value = true;
    await back();
    // The guard has dropped the text and runs what was asked for.
    h.dirty.value = false;
    const spy = vi.spyOn(window.history, "back");
    await act(async () => {
      h.asked[0]!();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe("#/list/all");
    expect(h.state()).toEqual(LIST);
    expect(h.applied).toHaveLength(1);
    expect(h.asked).toHaveLength(1);
    spy.mockRestore();
  });

  it("the bypass is spent by the one move it was for", async () => {
    // If it stayed set, the next Back with unsaved text would go unasked.
    const h = mount(LIST);
    act(() => h.go("open-hit", noteOf("sec-aaaaaa")));
    act(() => h.go("open-hit", noteOf("sec-bbbbbb", "n/b.md")));
    h.dirty.value = true;
    await back();
    h.dirty.value = false;
    await act(async () => {
      h.asked[0]!();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(window.location.hash).toBe("#/note/sec-aaaaaa");
    h.dirty.value = true;
    await back();
    expect(window.location.hash).toBe("#/note/sec-aaaaaa");
    expect(h.asked).toHaveLength(2);
  });
});

describe("the session record of an entry (§3.3)", () => {
  it("lives in sessionStorage under taflux.nav.<key>, never in localStorage", () => {
    saveNavRecord("k1", { listScroll: 120 });
    expect(window.sessionStorage.getItem(`${NAV_PREFIX}k1`)).toBe(
      '{"listScroll":120}',
    );
    expect(loadNavRecord("k1")).toEqual({ listScroll: 120 });
    expect(
      Object.keys(window.localStorage).some((k) => k.startsWith("taflux.nav")),
    ).toBe(false);
  });

  it("a damaged record restores nothing rather than something wrong", () => {
    window.sessionStorage.setItem(`${NAV_PREFIX}k2`, "{not json");
    expect(loadNavRecord("k2")).toEqual({});
    window.sessionStorage.setItem(`${NAV_PREFIX}k3`, '{"listScroll":-5}');
    expect(loadNavRecord("k3")).toEqual({});
  });

  it("clearing removes every navigation record and nothing else", () => {
    saveNavRecord("a", { listScroll: 1 });
    saveNavRecord("b", { listScroll: 2 });
    window.sessionStorage.setItem("other", "stays");
    clearNavRecords();
    expect(loadNavRecord("a")).toEqual({});
    expect(loadNavRecord("b")).toEqual({});
    expect(window.sessionStorage.getItem("other")).toBe("stays");
  });
});
