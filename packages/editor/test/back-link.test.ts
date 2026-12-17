import { describe, expect, it } from "vitest";
import { makeI18n } from "../src/lib/i18n.js";
import { backLabel } from "../src/shell/back-link.js";

/**
 * The label of the link back (shell/back-link.ts, ADR 0094): named after
 * where one came from. Without a locale the text is English, as in every
 * test of the interface.
 */

const { t } = makeI18n("en-US");
const here = { q: "pump", ctx: "all" as const, count: 7 };
const noTitle = (): string | undefined => undefined;

describe("the link back says where it leads", () => {
  it("leads to the start page without an origin (a deep link)", () => {
    expect(backLabel({ kind: "start" }, here, noTitle, t)).toBe(t("back.start"));
  });

  it("names a note seen before in this tab by its title, and one not seen without", () => {
    const titles = (f: string): string | undefined => (f === "a.md" ? "Pumps" : undefined);
    expect(backLabel({ kind: "note", file: "a.md" }, here, titles, t)).toBe(t("back.note", { title: "Pumps" }));
    expect(backLabel({ kind: "note", file: "b.md" }, here, titles, t)).toBe(t("back.notePlain"));
    expect(backLabel({ kind: "note" }, here, titles, t)).toBe(t("back.notePlain"));
  });

  it("names a list without search text by its view", () => {
    expect(backLabel({ kind: "list", ctx: "review", q: " " }, here, noTitle, t)).toBe(t("ctx.review"));
  });

  it("gives the count only for the list shown now, with the same text and view", () => {
    expect(backLabel({ kind: "list", ctx: "all", q: "pump" }, here, noTitle, t)).toBe(
      t("back.results", { q: "pump", count: 7 }),
    );
    expect(backLabel({ kind: "list", ctx: "review", q: "pump" }, here, noTitle, t)).toBe(
      t("back.resultsPlain", { q: "pump" }),
    );
    expect(backLabel({ kind: "list", ctx: "all", q: "valve" }, here, noTitle, t)).toBe(
      t("back.resultsPlain", { q: "valve" }),
    );
  });
});
