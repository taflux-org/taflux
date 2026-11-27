import { describe, it, expect } from "vitest";
import { headingLevel } from "../src/panels/NotePanel.js";

/**
 * Section headings show their level by size (absolute, see NotePanel
 * `headingLevel`). What held before: every section heading looked the same.
 */
describe("heading level", () => {
  it("one class per level up to 4; from 4 on the same look", () => {
    expect([1, 2, 3, 4, 5, 6].map((d) => headingLevel(d).className)).toEqual([
      "lvl-1",
      "lvl-2",
      "lvl-3",
      "lvl-4",
      "lvl-4",
      "lvl-4",
    ]);
  });

  it("aria-level one below the note title, never beyond 6", () => {
    expect([1, 2, 5, 6].map((d) => headingLevel(d)["aria-level"])).toEqual([
      2, 3, 6, 6,
    ]);
  });

  it("out-of-range depths are clamped, not passed on", () => {
    expect(headingLevel(0)).toEqual({ className: "lvl-1", "aria-level": 2 });
    expect(headingLevel(9).className).toBe("lvl-4");
  });
});
