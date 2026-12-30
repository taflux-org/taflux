import { describe, expect, it } from "vitest";
import { makeI18n } from "../src/lib/i18n.js";
import { backLabel, backTitle } from "../src/shell/back-link.js";

/**
 * The link back and its tooltip (shell/back-link.ts, ADR 0094): named after
 * where one came from. Without a locale the text is English, as in every
 * test of the interface.
 */

const { t } = makeI18n("en-US");
const here = { q: "pump", ctx: "all" as const, count: 7 };
const noTitle = (): string | undefined => undefined;

describe("the link back is a word or two", () => {
  it("«Results» after a search, else the view, the note or the start", () => {
    expect(backLabel({ kind: "list", ctx: "all", q: "pump" }, t)).toBe("Results");
    expect(backLabel({ kind: "list", ctx: "review", q: " " }, t)).toBe("To review");
    expect(backLabel({ kind: "note", file: "a.md" }, t)).toBe("Previous note");
    expect(backLabel({ kind: "start" }, t)).toBe("Start");
  });
});

describe("its tooltip says where it leads", () => {
  it("leads to the start page without an origin (a deep link)", () => {
    expect(backTitle({ kind: "start" }, here, noTitle, t)).toBe(t("back.start"));
  });

  it("names a note seen before in this tab by its title, and one not seen without", () => {
    const titles = (f: string): string | undefined => (f === "a.md" ? "Pumps" : undefined);
    expect(backTitle({ kind: "note", file: "a.md" }, here, titles, t)).toBe(t("back.note", { title: "Pumps" }));
    expect(backTitle({ kind: "note", file: "b.md" }, here, titles, t)).toBe(t("back.notePlain"));
    expect(backTitle({ kind: "note" }, here, titles, t)).toBe(t("back.notePlain"));
  });

  it("names a list without search text by its view", () => {
    expect(backTitle({ kind: "list", ctx: "review", q: " " }, here, noTitle, t)).toBe(t("ctx.review"));
  });

  it("gives the count only for the list shown now, with the same text and view", () => {
    expect(backTitle({ kind: "list", ctx: "all", q: "pump" }, here, noTitle, t)).toBe(
      t("back.results", { q: "pump", count: 7 }),
    );
    expect(backTitle({ kind: "list", ctx: "review", q: "pump" }, here, noTitle, t)).toBe(
      t("back.resultsPlain", { q: "pump" }),
    );
    expect(backTitle({ kind: "list", ctx: "all", q: "valve" }, here, noTitle, t)).toBe(
      t("back.resultsPlain", { q: "valve" }),
    );
  });
});
