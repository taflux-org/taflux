import { describe, expect, it } from "vitest";
import { seenHash } from "../src/index.js";

/** What counts as another text for whoever confirms (`seenHash`). */
describe("seenHash", () => {
  const base = seenHash("Länge", "Höchstens 35 m, siehe [Norm](taflux://bnd_1c0002/sec-9581).\n\n- eins\n- zwei");

  it("another word in the text or in the title is a change", () => {
    expect(seenHash("Länge", "Höchstens 45 m.")).not.toBe(seenHash("Länge", "Höchstens 35 m."));
    expect(seenHash("Mindestlänge", "35 m.")).not.toBe(seenHash("Höchstlänge", "35 m."));
    // Title and text do not run into each other.
    expect(seenHash("a b", "c")).not.toBe(seenHash("a", "b c"));
  });

  it("the address of a link and the way the Markdown is written are none", () => {
    expect(
      seenHash(" Länge ", "Höchstens 35 m, siehe [Norm](../x/norm.md#sec-9581).\r\n\r\n* eins\r\n* zwei\r\n"),
    ).toBe(base);
  });

  it("a link to another section is a change", () => {
    expect(seenHash("Länge", "Siehe [Norm](#sec-9581).")).not.toBe(seenHash("Länge", "Siehe [Norm](#sec-9582)."));
  });
});
