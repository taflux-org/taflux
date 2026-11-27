import { describe, it, expect } from "vitest";
import { makeI18n } from "../src/lib/i18n.js";

/**
 * `t(key, params)` with named parameters typed from `en-US.json`. The
 * `@ts-expect-error` lines are the actual assertions: `pnpm typecheck` fails
 * if any of them stops being an error, i.e. if the compiler no longer catches
 * a wrong key or wrong parameters. Before the JSON files, `t` took positional
 * arguments typed from the English functions; the guarantees are the same.
 */

const en = makeI18n("en-US");
const de = makeI18n("de-CH");

describe("the compiler rejects", () => {
  it("wrong keys and wrong parameters", () => {
    // @ts-expect-error unknown key
    expect(() => en.t("no.such.key")).toThrow();
    // @ts-expect-error parameters are required here
    en.t("ax.curateBtn");
    // @ts-expect-error a required parameter is missing
    en.t("vp.dropSynTitle", { syn: "a" });
    // @ts-expect-error a parameter the text does not have
    en.t("ax.curateBtn", { term: "x", extra: 1 });
    // @ts-expect-error a key without parameters takes none
    en.t("md.save", { term: "x" });
    // @ts-expect-error the plural count is a number
    en.t("home.inbox", { count: "3" });
    expect(en.t("ax.curateBtn", { term: "x" })).toBe('Curate "x" and use it');
  });
});

describe("t", () => {
  it("fills named placeholders in any order", () => {
    expect(
      de.t("vp.dropSynTitle", { term: "Weisung", syn: "Richtlinie" }),
    ).toBe("«Richtlinie» nicht mehr auf «Weisung» auflösen");
  });

  it("chooses the plural form by count in English and German", () => {
    expect(en.t("home.inbox", { count: 1 })).toBe("1 note in the inbox");
    expect(en.t("home.inbox", { count: 0 })).toBe("0 notes in the inbox");
    expect(en.t("home.inbox", { count: 3 })).toBe("3 notes in the inbox");
    expect(de.t("home.inbox", { count: 1 })).toBe("1 Notiz im Eingang");
    expect(de.t("home.inbox", { count: 0 })).toBe("0 Notizen im Eingang");
    expect(de.t("home.inbox", { count: 3 })).toBe("3 Notizen im Eingang");
  });

  it("has replaced the (s) makeshifts with real plurals", () => {
    expect(en.t("un.adopted", { count: 1 })).toBe(
      "1 section taken into quarantine.",
    );
    expect(en.t("un.adopted", { count: 2 })).toBe(
      "2 sections taken into quarantine.",
    );
    expect(de.t("vp.willRewrite", { count: 1 })).toBe(
      "1 Stelle wird in einem Commit umgeschrieben:",
    );
    expect(de.t("vp.willRewrite", { count: 4 })).toBe(
      "4 Stellen werden in einem Commit umgeschrieben:",
    );
  });

  it("chooses the plural form by count in Italian and French", () => {
    const it_ = makeI18n("it-CH");
    const fr = makeI18n("fr-CH");
    expect(it_.t("home.inbox", { count: 1 })).toBe("1 nota negli arrivi");
    expect(it_.t("home.inbox", { count: 0 })).toBe("0 note negli arrivi");
    expect(it_.t("home.inbox", { count: 3 })).toBe("3 note negli arrivi");
    // French treats 0 as singular; Intl.PluralRules knows that, the text does not.
    expect(fr.t("home.inbox", { count: 0 })).toBe("0 note dans les arrivées");
    expect(fr.t("home.inbox", { count: 1 })).toBe("1 note dans les arrivées");
    expect(fr.t("home.inbox", { count: 3 })).toBe("3 notes dans les arrivées");
  });

  it("falls back to other where a locale has a category the text omits", () => {
    // Italian and French have `many` (1 000 000); the files leave it out.
    expect(new Intl.PluralRules("fr-CH").select(1_000_000)).toBe("many");
    expect(makeI18n("fr-CH").t("home.inbox", { count: 1_000_000 })).toBe(
      "1000000 notes dans les arrivées",
    );
  });

  it("uses the Swiss quotation marks of each language", () => {
    expect(makeI18n("it-CH").t("vp.renameTitle", { term: "x" })).toBe(
      "Rinomina «x»",
    );
    expect(makeI18n("fr-CH").t("vp.renameTitle", { term: "x" })).toBe(
      "Renommer «\u202Fx\u202F»",
    );
  });

  it("plural texts may carry further placeholders", () => {
    expect(de.t("vp.sitesTitle", { term: "Weisung", count: 2 })).toBe(
      "«Weisung» wird noch an 2 Stellen verwendet",
    );
  });
});
