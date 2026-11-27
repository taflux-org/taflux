import { describe, it, expect, beforeEach } from "vitest";
import { addRecentSearch, loadRecentSearches } from "../src/lib/preferences.js";

/**
 * Recent searches end with the tab (decided 2026-10-03): `sessionStorage`,
 * never `localStorage`. A search can be confidential, and on a shared
 * computer it must not outlast the session (entwurf-seitenmodell.md §3.3).
 */
describe("recent searches", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("are kept for the session only", () => {
    addRecentSearch([], "kündigung müller");
    // Both halves: remembered in the tab, and nothing lasting written.
    expect(loadRecentSearches()).toEqual(["kündigung müller"]);
    expect(window.localStorage.getItem("taflux.recent")).toBeNull();
    expect(window.sessionStorage.getItem("taflux.recent")).toContain("müller");
  });

  it("a lasting list from an older editor is removed, not taken over", () => {
    window.localStorage.setItem("taflux.recent", '["alt geheim"]');
    expect(loadRecentSearches()).toEqual([]);
    expect(window.localStorage.getItem("taflux.recent")).toBeNull();
  });

  it("a damaged record reads as empty", () => {
    window.sessionStorage.setItem("taflux.recent", '{"x":1}');
    expect(loadRecentSearches()).toEqual([]);
    window.sessionStorage.setItem("taflux.recent", '["ok", 3]');
    expect(loadRecentSearches()).toEqual(["ok"]);
  });
});
