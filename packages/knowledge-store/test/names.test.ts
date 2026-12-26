import { describe, expect, it } from "vitest";

import {
  ERROR_REASONS,
  isAllowedFileName,
  isAllowedName,
  isReservedFileName,
  NAME_MAX,
  suggestFileName,
  suggestName,
} from "../src/index.js";

/**
 * The rule for new names (ADR 0063). Both sides in each test: what passes
 * and what is refused.
 */
describe("the rule for new names", () => {
  it("allows a-z, 0-9, - and _, a letter or digit at both ends, at most 60 characters", () => {
    for (const ok of ["a", "notiz", "chat_summary-2026-08-19", "a--b__c", "x".repeat(NAME_MAX)]) {
      expect(isAllowedName(ok), ok).toBe(true);
    }
    for (const bad of [
      "",
      "_views", // a generated folder starts with _
      "-n", // read as an option by git and other programs
      "a-",
      "a_",
      "Gross",
      "über",
      "über", // not in NFC
      "a b",
      ".",
      "..",
      "a/b",
      "x".repeat(NAME_MAX + 1),
    ]) {
      expect(isAllowedName(bad), bad).toBe(false);
    }
  });

  it("a file name ends in .md, in lower case", () => {
    expect(isAllowedFileName("chat_summary.md")).toBe(true);
    expect(isAllowedFileName(`${"x".repeat(NAME_MAX)}.md`)).toBe(true);
    expect(isAllowedFileName("chat.MD")).toBe(false);
    expect(isAllowedFileName("chat")).toBe(false);
    expect(isAllowedFileName(".md")).toBe(false);
    expect(isAllowedFileName("README.md")).toBe(false);
  });

  it("suggests an allowed name from any text: umlauts as ae, oe, ue, other accents dropped", () => {
    expect(suggestName("Grösse & Gewicht: Übersicht")).toBe("groesse-gewicht-uebersicht");
    expect(suggestName("über")).toBe("ueber");
    expect(suggestName("Café crème")).toBe("cafe-creme");
    expect(suggestName("Straße")).toBe("strasse");
    expect(suggestName("chat_summary")).toBe("chat_summary");
    expect(suggestName("_views_")).toBe("views");
    expect(suggestName("!!!")).toBe("notiz");
    expect(suggestName(`${"x".repeat(59)}_yy`)).toBe("x".repeat(59));
    expect(suggestFileName("README.md")).toBe("readme.md");
    expect(suggestFileName("Notiz.MD")).toBe("notiz.md");
  });

  it("index.md and log.md are reserved, and never suggested", () => {
    for (const name of ["index.md", "log.md"]) expect(isReservedFileName(name), name).toBe(true);
    for (const name of ["log-2.md", "changelog.md", "index"]) expect(isReservedFileName(name), name).toBe(false);
    expect(suggestFileName("Log")).toBe("log-note.md");
    expect(suggestFileName("INDEX.md")).toBe("index-note.md");
    for (const s of ["Ä Ö Ü", "日本", "..", "a/b", "x".repeat(200)]) {
      expect(isAllowedName(suggestName(s)), s).toBe(true);
    }
  });

  it("the refusals carry the allowed name for the editor", () => {
    expect(ERROR_REASONS.file_name_invalid).toEqual(["name", "suggestion"]);
    expect(ERROR_REASONS.folder_name_invalid).toEqual(["name", "suggestion"]);
    expect(ERROR_REASONS.inbox_name_taken).toEqual(["file", "suggestion"]);
  });
});
