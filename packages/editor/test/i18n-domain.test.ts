import { describe, it, expect } from "vitest";
import {
  KEY_ALIASES,
  VALUE_ALIASES,
  buildAliases,
  makeI18n,
} from "../src/lib/i18n.js";
import { normalizeKey, normalizeValue, parseQuery } from "../src/lib/query.js";

/**
 * The domain layer: display forms of canonical values and keys, and the
 * aliases the query language accepts. Stored values stay canonical English;
 * these tables only ever change what is shown and what may be typed.
 */

describe("aliases of all locales", () => {
  it("never make one spelling mean two canonical forms", () => {
    expect(KEY_ALIASES.collisions).toEqual([]);
    expect(VALUE_ALIASES.collisions).toEqual([]);
  });

  it("report a word that two locales use for different values", () => {
    const { collisions, aliases } = buildAliases({
      "de-CH": { current: "aktuell" },
      "xx-XX": { stale: "aktuell" },
    });
    expect(collisions).toEqual(["aktuell (xx-XX): current or stale"]);
    // The first meaning stays; the test above is what keeps this from shipping.
    expect(aliases["aktuell"]).toBe("current");
  });

  it("report a collision that only appears once accents are dropped", () => {
    const { collisions } = buildAliases({
      "de-CH": { current: "gültig" },
      "xx-XX": { stale: "gultig" },
    });
    expect(collisions).toEqual(["gultig (xx-XX): current or stale"]);
  });

  it("report an alias that is itself another canonical value", () => {
    const { collisions } = buildAliases({
      "de-CH": { current: "aktuell", stale: "current" },
    });
    expect(collisions).toEqual(["current (de-CH): canonical current or stale"]);
  });

  it("accept the same word for the same value in two locales", () => {
    const { collisions } = buildAliases({
      "de-CH": { public: "public" },
      "fr-CH": { public: "public" },
    });
    expect(collisions).toEqual([]);
  });
});

describe("German spellings", () => {
  it("accept the umlaut, its ASCII form and the bare letter", () => {
    for (const k of ["gültigkeit", "gueltigkeit", "gultigkeit"]) {
      expect(normalizeKey(k)).toBe("validity");
    }
    for (const v of ["abgelöst", "abgeloest", "abgelost"]) {
      expect(normalizeValue("validity", v)).toBe("superseded");
    }
  });

  it("still parse the query the umlaut test has always parsed", () => {
    expect(parseQuery("gueltigkeit:abgeloest").filters).toEqual({
      validity: ["superseded"],
    });
  });
});

describe("the classification key", () => {
  it("is shown as Classification in every language", () => {
    expect(makeI18n("en-US").axisLabel("classification")).toBe(
      "Classification",
    );
    expect(makeI18n("de-CH").axisLabel("classification")).toBe(
      "Klassifizierung",
    );
    expect(makeI18n("de-CH").keyLabel("classification")).toBe(
      "klassifizierung",
    );
    expect(makeI18n("de-CH").t("ba.classification")).toBe("Klassifizierung");
  });

  it("still accepts visibility, sichtbarkeit and the short klasse", () => {
    for (const k of [
      "classification",
      "klassifizierung",
      "classificazione",
      "visibility",
      "sichtbarkeit",
      "klasse",
    ]) {
      expect(parseQuery(`${k}:intern`).filters).toEqual({
        classification: ["internal"],
      });
    }
  });
});

describe("Italian and French spellings", () => {
  it("normalise to the canonical form, with and without accents", () => {
    for (const k of ["validità", "validita", "validité", "validite"]) {
      expect(normalizeKey(k)).toBe("validity");
    }
    for (const v of ["désaffecté", "desaffecte", "dismesso"]) {
      expect(normalizeValue("validity", v)).toBe("retired");
    }
    for (const v of ["jamais_vérifié", "jamais_verifie", "mai_verificato"]) {
      expect(normalizeValue("reason", v)).toBe("never");
    }
    expect(
      parseQuery("classificazione:interno gestione:solo_umano").filters,
    ).toEqual({ classification: ["internal"], maintenance: ["human_only"] });
    expect(parseQuery("validite:remplace verifie:confirme").filters).toEqual({
      validity: ["superseded"],
      reviewed: ["confirmed"],
    });
  });

  it("display the canonical value in the chosen language", () => {
    const it_ = makeI18n("it-CH");
    const fr = makeI18n("fr-CH");
    expect(it_.valueLabel("validity", "superseded")).toBe("sostituito");
    expect(it_.keyLabel("validity")).toBe("validità");
    expect(fr.valueLabel("validity", "superseded")).toBe("remplacé");
    expect(fr.keyLabel("validity")).toBe("validité");
    expect(fr.valueLabel("validity", "withdrawn")).toBe("retiré");
    expect(fr.valueLabel("validity", "retired")).toBe("désaffecté");
    expect(makeI18n("fr-CH", true).valueLabel("validity", "retired")).toBe(
      "retired",
    );
  });

  it("never translate kind or folders", () => {
    expect(makeI18n("fr-CH").valueLabel("kind", "policy")).toBe("policy");
    expect(makeI18n("it-CH").valueLabel("folder", "steuern")).toBe("steuern");
  });
});

describe("display", () => {
  it("translates only where a table exists and the canonical switch is off", () => {
    expect(makeI18n("de-CH").valueLabel("validity", "superseded")).toBe(
      "abgelöst",
    );
    expect(makeI18n("de-CH", true).valueLabel("validity", "superseded")).toBe(
      "superseded",
    );
    expect(makeI18n("en-US").valueLabel("validity", "superseded")).toBe(
      "superseded",
    );
    expect(makeI18n("en-US").keyLabel("validity")).toBe("validity");
  });
});
