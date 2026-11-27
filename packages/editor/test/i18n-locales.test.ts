import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkLocales, render, OUTPUT } from "../scripts/gen-i18n-types.mjs";

/**
 * The locale files are checked by the same code that `typecheck` and `test`
 * run as `gen-i18n-types.mjs --check`. The cases below pin down what that
 * check refuses, so that loosening it shows up as a red test rather than as a
 * language that silently shows an English fallback or a raw `{placeholder}`.
 */

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function fixture(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taflux-i18n-"));
  dirs.push(dir);
  for (const [locale, entries] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, `${locale}.json`), JSON.stringify(entries));
  }
  return dir;
}

const EN = {
  "a.plain": "Plain",
  "a.param": 'Curate "{term}"',
  "a.plural": { one: "{count} section", other: "{count} sections" },
};

describe("the shipped locale files", () => {
  it("agree with en-US in keys, placeholders and plural categories", () => {
    const result = checkLocales();
    expect(result.problems).toEqual([]);
    expect(result.locales).toEqual(["de-CH", "en-US", "fr-CH", "it-CH"]);
  });

  it("match the checked-in generated types", () => {
    expect(fs.readFileSync(OUTPUT, "utf8")).toBe(render(checkLocales().source));
  });
});

describe("the locale check refuses", () => {
  it("a missing key and a key en-US does not have", () => {
    const dir = fixture({
      "en-US": EN,
      "de-CH": { "a.param": "«{term}»", "a.plural": EN["a.plural"], "a.x": "" },
    });
    expect(checkLocales(dir).problems).toEqual([
      "de-CH: missing a.plain",
      "de-CH: a.x is not in en-US",
    ]);
  });

  it("a renamed, missing or extra placeholder", () => {
    const dir = fixture({
      "en-US": EN,
      "de-CH": { ...EN, "a.param": "«{name}» kuratieren" },
    });
    expect(checkLocales(dir).problems).toEqual([
      "de-CH: a.param has placeholders {name}, en-US has {term}",
    ]);
  });

  it("a plural in one language that is a plain string in another", () => {
    const dir = fixture({
      "en-US": EN,
      "de-CH": { ...EN, "a.plural": "{count} Abschnitt(e)" },
    });
    expect(checkLocales(dir).problems).toEqual([
      "de-CH: a.plural must be a plural object, as in en-US",
    ]);
  });

  it("a plural category the locale does not have, and a missing one or other", () => {
    const dir = fixture({
      "en-US": EN,
      "de-CH": { ...EN, "a.plural": { few: "{count} x", other: "{count} y" } },
      "fr-CH": { ...EN, "a.plural": { one: "{count} x" } },
    });
    expect(checkLocales(dir).problems).toEqual([
      'de-CH: a.plural: plural category "few" does not exist in de-CH (has one, other)',
      'de-CH: a.plural: plural needs "one" in de-CH',
      'fr-CH: a.plural: plural needs "other"',
    ]);
  });

  it("allows many where the locale has it, since it falls back to other", () => {
    const dir = fixture({
      "en-US": EN,
      "it-CH": {
        ...EN,
        "a.plural": { one: "{count} a", many: "{count} b", other: "{count} c" },
      },
    });
    expect(checkLocales(dir).problems).toEqual([]);
  });

  it("a stray brace, which would print literally", () => {
    const dir = fixture({
      "en-US": EN,
      "de-CH": { ...EN, "a.param": "«{term}» {kuratieren" },
    });
    expect(checkLocales(dir).problems).toEqual([
      'de-CH: a.param: stray brace in "«{term}» {kuratieren"',
    ]);
  });

  it("anything but a string or a plural object", () => {
    const dir = fixture({ "en-US": { ...EN, "a.fn": ["x"] } });
    expect(checkLocales(dir).problems).toEqual([
      "en-US: a.fn: must be a string or a plural object",
    ]);
  });
});
