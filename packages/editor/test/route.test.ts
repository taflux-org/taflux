import { describe, it, expect } from "vitest";
import { isSectionId } from "@taflux/knowledge-store";
import {
  historyMode,
  isSectionIdLike,
  parseRoute,
  routeHash,
  type NavIntent,
  type Route,
} from "../src/lib/route.js";
import {
  backLinkOf,
  pageStateOf,
  readNavState,
  snapshotOf,
  type NavData,
  type PageState,
} from "../src/lib/use-route.js";
import { CONTEXTS } from "../src/lib/query.js";

/**
 * Addresses of the editor's pages (entwurf-seitenmodell.md §2, §3.1).
 */

describe("a route names a page and nothing else", () => {
  const routes: Route[] = [
    { page: "start" },
    ...CONTEXTS.map((ctx) => ({ page: "list" as const, ctx })),
    { page: "note", sectionId: "sec-d1a95a" },
    { page: "note", sectionId: "sec-d1a95a0f" },
    { page: "quarantine" },
    { page: "unaddressed" },
  ];

  it("builds and parses back every page", () => {
    for (const r of routes) expect(parseRoute(routeHash(r))).toEqual(r);
  });

  it("the bare editor address is the start page", () => {
    expect(parseRoute("")).toEqual({ page: "start" });
    expect(parseRoute("#")).toEqual({ page: "start" });
    expect(parseRoute("#/")).toEqual({ page: "start" });
  });

  it("refuses what names no page, instead of guessing one", () => {
    for (const bad of [
      "#list/all",
      "#/list",
      "#/list/everything",
      "#/list/all/more",
      "#/note",
      "#/note/",
      "#/note/abc",
      "#/note/sec-XYZ123",
      "#/note/sec-d1a95a/extra",
      "#/note/sec-d1a95",
      "#/note/..%2Fetc",
      "#/quarantine/x",
      "#/settings/profile",
      "#/what",
    ]) {
      expect(parseRoute(bad), bad).toBeNull();
    }
  });

  it("a section id is checked like the store checks it", () => {
    // A copy of the store's rule (a value import would pull node modules into
    // the browser bundle); both must agree, or a valid section has no address.
    for (const s of [
      "sec-d1a95a",
      "sec-d1a95a0f",
      "sec-d1a95a0",
      "sec-D1A95A",
      "sec-d1a95",
      "sec-",
      "xsec-d1a95a",
      "sec-d1a95a ",
      "sec-gggggg",
    ]) {
      expect(isSectionIdLike(s), s).toBe(isSectionId(s));
    }
  });

  it("carries no search text and no file path: there is nowhere to put them", () => {
    // The route type has no field for either; the only free text in a hash is
    // the section id, and that is an opaque, checked id.
    for (const r of routes) {
      expect(routeHash(r)).toMatch(
        /^#\/(?:|list\/[a-z]+|note\/sec-[0-9a-f]+|quarantine|unaddressed)$/,
      );
    }
  });
});

describe("§3.1: Back leads to where one decided to go", () => {
  const start: Route = { page: "start" };
  const all: Route = { page: "list", ctx: "all" };
  const review: Route = { page: "list", ctx: "review" };
  const noteA: Route = { page: "note", sectionId: "sec-aaaaaa" };
  const noteB: Route = { page: "note", sectionId: "sec-bbbbbb" };
  const quar: Route = { page: "quarantine" };

  // [what happens, intent, from, to, same note?, expected]
  const table: [
    string,
    NavIntent,
    Route,
    Route,
    boolean,
    "push" | "replace",
  ][] = [
    [
      "start → results (search sent)",
      "open-results",
      start,
      all,
      false,
      "push",
    ],
    [
      "start → results (context chosen)",
      "switch-context",
      start,
      review,
      false,
      "push",
    ],
    ["search text or filter changed", "refine", all, all, false, "replace"],
    // Not in §3.1 as written; decided 2026-10-03.
    [
      "another context on the results page",
      "switch-context",
      all,
      review,
      false,
      "push",
    ],
    [
      "choosing the context already shown",
      "switch-context",
      all,
      all,
      false,
      "replace",
    ],
    [
      "a context on the start page itself",
      "switch-context",
      start,
      start,
      false,
      "replace",
    ],
    ["hit opened → note", "open-hit", all, noteA, false, "push"],
    ["section taken into work", "focus-section", noteA, noteB, true, "replace"],
    ["relation into another note", "follow-edge", noteA, noteB, false, "push"],
    [
      "relation into the same note",
      "follow-edge",
      noteA,
      noteB,
      true,
      "replace",
    ],
    [
      "review: confirm → next, in another note",
      "review-step",
      noteA,
      noteB,
      false,
      "replace",
    ],
    [
      "review: the last one confirmed → list",
      "review-step",
      noteA,
      review,
      false,
      "replace",
    ],
    [
      "new section created and opened",
      "create-section",
      noteA,
      noteB,
      true,
      "replace",
    ],
    // Until step 7 a hit opened beside the note, in the same note, was a
    // replace; the list no longer stands beside the note. The one way left
    // from a note to a section by «open-hit» is the settings' «open note»
    // link: a deliberate move, so Back returns from it.
    [
      "settings link from a note to another of its sections",
      "open-hit",
      noteA,
      noteB,
      true,
      "push",
    ],
    ["quarantine entry opened", "open-entry", review, quar, false, "push"],
    [
      "another quarantine entry beside the open one",
      "open-entry",
      quar,
      quar,
      false,
      "replace",
    ],
    ["the brand: back to start", "home", noteA, start, false, "push"],
    [
      "a receipt resolved, an entry done",
      "settle",
      quar,
      review,
      false,
      "replace",
    ],
  ];

  it.each(table)("%s", (_what, intent, from, to, sameNote, expected) => {
    expect(historyMode(intent, from, to, sameNote)).toBe(expected);
  });
});

describe("an entry restores the page it was written for", () => {
  const data: NavData = { ctx: "review", q: "spesen", mode: "advanced" };

  const states: [string, PageState, string?][] = [
    [
      "start, with a search typed",
      {
        started: false,
        ctx: "review",
        q: "spe",
        mode: "simple",
        sel: null,
        selQ: null,
        hits: null,
        session: null,
      },
    ],
    [
      "a list",
      {
        started: true,
        ctx: "all",
        q: "spesen type:policy",
        mode: "advanced",
        sel: null,
        selQ: null,
        hits: null,
        session: null,
      },
    ],
    [
      "a note in review",
      {
        started: true,
        ctx: "review",
        q: "",
        mode: "simple",
        sel: { id: "sec-aaaaaa", file: "n/a.md" },
        selQ: null,
        hits: null,
        session: null,
      },
      "n/a.md",
    ],
    [
      "a quarantine entry",
      {
        started: true,
        ctx: "quarantine",
        q: "",
        mode: "simple",
        sel: null,
        selQ: "n/a.md#sec-aaaaaa",
        hits: null,
        session: null,
      },
    ],
    [
      "an unaddressed file",
      {
        started: true,
        ctx: "quarantine",
        q: "",
        mode: "simple",
        sel: null,
        selQ: "unaddr:n/a.md",
        hits: null,
        session: null,
      },
    ],
  ];

  it.each(states)("%s", (_what, state, file) => {
    const snap = snapshotOf(state, file);
    expect(pageStateOf(snap.route, snap.data, "all")).toEqual(state);
    // And through the hash, as a reload reads it.
    const route = parseRoute(routeHash(snap.route))!;
    expect(pageStateOf(route, snap.data, "all")).toEqual(state);
  });

  it("a note with a hit bar keeps its hits through the entry and the hash", () => {
    const state: PageState = {
      started: true,
      ctx: "all",
      q: "pauschale",
      mode: "simple",
      sel: { id: "sec-aaaaaa", file: "n/a.md" },
      selQ: null,
      hits: ["sec-aaaaaa", "sec-bbbbbb"],
      session: null,
    };
    const snap = snapshotOf(state, "n/a.md");
    expect(snap.data.hits).toEqual(["sec-aaaaaa", "sec-bbbbbb"]);
    expect(routeHash(snap.route)).toBe("#/note/sec-aaaaaa");
    expect(pageStateOf(snap.route, snap.data, "all")).toEqual(state);
  });

  it("a stored hit list keeps only section ids", () => {
    expect(
      readNavState({
        v: 1,
        key: "k",
        ctx: "all",
        q: "",
        hits: ["sec-aaaaaa", "<img onerror>", 3, "sec-bbbbbb"],
        session: null,
      })?.hits,
    ).toEqual(["sec-aaaaaa", "sec-bbbbbb"]);
  });

  it("a deep link knows only the id; the note opens in «All notes»", () => {
    expect(
      pageStateOf({ page: "note", sectionId: "sec-aaaaaa" }, null, "review"),
    ).toEqual({
      started: true,
      ctx: "all",
      q: "",
      mode: "simple",
      sel: { id: "sec-aaaaaa" },
      selQ: null,
      hits: null,
      session: null,
    });
  });

  it("a note never opens in the quarantine context, which shows no notes", () => {
    const p = pageStateOf(
      { page: "note", sectionId: "sec-aaaaaa" },
      { ...data, ctx: "quarantine" },
      "quarantine",
    );
    expect(p.ctx).toBe("all");
    expect(p.sel?.id).toBe("sec-aaaaaa");
  });

  it("a quarantine address does not open an unaddressed file, nor the reverse", () => {
    expect(
      pageStateOf(
        { page: "quarantine" },
        { ...data, selQ: "unaddr:x.md" },
        "all",
      ).selQ,
    ).toBeNull();
    expect(
      pageStateOf(
        { page: "unaddressed" },
        { ...data, selQ: "x.md#sec-aaaaaa" },
        "all",
      ).selQ,
    ).toBeNull();
  });

  it("the search text lives in the entry's state, never in its route", () => {
    const snap = snapshotOf(states[1]![1]);
    expect(snap.data.q).toBe("spesen type:policy");
    expect(routeHash(snap.route)).not.toContain("spesen");
  });

  it("a state from elsewhere is not taken over", () => {
    expect(readNavState(null)).toBeNull();
    expect(readNavState("x")).toBeNull();
    expect(readNavState({ v: 2, key: "k", ctx: "all", q: "" })).toBeNull();
    expect(
      readNavState({ v: 1, key: "k", ctx: "everything", q: "" }),
    ).toBeNull();
    expect(readNavState({ v: 1, key: "k", ctx: "all" })).toBeNull();
    expect(
      readNavState({ v: 1, key: "k", ctx: "all", q: "a", mode: "x", file: 3 }),
    ).toEqual({ v: 1, key: "k", ctx: "all", q: "a", mode: "simple" });
  });
});

describe("§4.1: the back link names where one came from", () => {
  const from = (hash: string, q = "", file?: string) => ({
    hash,
    ctx: "all" as const,
    q,
    ...(file ? { file } : {}),
  });

  it("no origin (a deep link): the start page", () => {
    expect(backLinkOf(null)).toEqual({ kind: "start" });
  });

  it("from the start page: the start page", () => {
    expect(backLinkOf(from("#/"))).toEqual({ kind: "start" });
  });

  it("from a list: that list, with its search text", () => {
    expect(backLinkOf(from("#/list/review", "spesen"))).toEqual({
      kind: "list",
      ctx: "review",
      q: "spesen",
    });
  });

  it("from another note: that note", () => {
    expect(backLinkOf(from("#/note/sec-aaaaaa", "", "n/a.md"))).toEqual({
      kind: "note",
      file: "n/a.md",
    });
  });

  it("from an entry page: the quarantine list", () => {
    expect(backLinkOf(from("#/unaddressed"))).toEqual({
      kind: "list",
      ctx: "quarantine",
      q: "",
    });
  });

  it("an unreadable origin is the start page, not a guess", () => {
    expect(backLinkOf(from("#/whatever"))).toEqual({ kind: "start" });
  });
});
