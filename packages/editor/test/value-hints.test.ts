import { describe, expect, it } from "vitest";

import { makeI18n, VALUE_ALIAS } from "../src/lib/i18n.js";
import { deviationsOf, valueHint } from "../src/panels/NotePanel.js";

/**
 * The line under a section's title: «offen» said nothing of
 * what was open, had no tooltip, and stood red even at a superseded section
 * nobody is to review any more.
 */
const de = makeI18n("de-CH");

const section = (validity: string, trust: string) =>
  ({
    state: { id: "sec-000001", validity, type: "policy" },
    derived: { trust },
  }) as never;

describe("what a value in the line under the title means", () => {
  it("«nicht bestätigt» instead of «offen», with what it means", () => {
    expect(de.valueLabel("reviewed", "unconfirmed")).toBe("nicht bestätigt");
    expect(valueHint(de, "reviewed", "unconfirmed")).toBe(
      "Nicht bestätigt: Kein Mensch hat diese Fassung des Textes bestätigt.",
    );
  });

  it("every value of every axis says what it means", () => {
    expect(valueHint(de, "classification", "confidential")).toContain("«vertraulich»");
    expect(valueHint(de, "kind", "policy")).toContain("policy");
    for (const v of [
      "superseded",
      "retired",
      "binding",
      "recommended",
      "informational",
      "human_only",
      "confirmed_other_text",
    ]) {
      expect(valueHint(de, "x", v), v).toBeTruthy();
    }
  });

  it("the old spellings still filter: a saved «geprüft:offen» keeps working", () => {
    for (const old of ["offen", "aperto", "ouvert"]) {
      expect(VALUE_ALIAS[old], old).toBe("unconfirmed");
    }
    expect(VALUE_ALIAS.nicht_bestätigt).toBe("unconfirmed");
    expect(VALUE_ALIAS.nicht_bestaetigt).toBe("unconfirmed");
  });
});

describe("the line names the review only where it is to be done", () => {
  it("a current section that nobody confirmed: red, with its tooltip", () => {
    const d = deviationsOf(section("current", "unconfirmed"), { validity: "current", kind: "policy" }, false, de);
    expect(d).toEqual([
      {
        text: "nicht bestätigt",
        warn: true,
        hint: "Nicht bestätigt: Kein Mensch hat diese Fassung des Textes bestätigt.",
      },
    ]);
  });

  it("a superseded one: «abgelöst» only, no call to review it", () => {
    const d = deviationsOf(section("superseded", "unconfirmed"), { validity: "current", kind: "policy" }, false, de);
    expect(d.map((x) => x.text)).toEqual(["abgelöst"]);
    expect(d[0]!.hint).toContain("Abgelöst");
  });
});
