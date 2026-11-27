import { describe, it, expect } from "vitest";

import {
  sameSectionText,
  parseDocument,
  replaceSectionBody,
  serializeDocument,
  getSection,
} from "../src/index.js";

/**
 * `sameSectionText` decides whether a save is refused as «changed in the
 * meantime» (ADR 0019). Both directions matter and are stated together:
 * a difference that only comes from how taflux writes Markdown is no
 * change (otherwise a person is told someone else changed their text when
 * they only edited elsewhere in the file), and every difference in what
 * a reader reads is one (otherwise a save overwrites it silently).
 */

describe("the same text, written differently", () => {
  it.each([
    ["list markers", "* eins\n* zwei", "- eins\n- zwei"],
    ["emphasis", "*wichtig*", "_wichtig_"],
    ["strong", "__fett__", "**fett**"],
    ["line endings", "a\r\nb", "a\nb"],
    ["blank lines around", "\n\nText.\n\n", "Text."],
  ])("%s", (_, a, b) => {
    expect(sameSectionText(a, b)).toBe(true);
  });
});

describe("a different text", () => {
  it.each([
    ["a word", "Timeout 30 s.", "Timeout 31 s."],
    ["a list item more", "- eins", "- eins\n- zwei"],
    ["emphasis added", "wichtig", "_wichtig_"],
    ["a link target", "[x](a.md)", "[x](b.md)"],
    ["empty against text", "", "Text."],
  ])("%s", (_, a, b) => {
    expect(sameSectionText(a, b)).toBe(false);
  });
});

it("a body taflux has written compares equal to the hand-written original", () => {
  // The case behind the rule: writing one section re-serializes the whole
  // file, so a hand-written neighbour changes its bytes. Taken from the
  // real write path, not from an assumption about it.
  const md =
    "---\ntype: guideline\n---\n\n" +
    "## A {#sec-aaaaaa}\n\nText A.\n\n" +
    "## B {#sec-bbbbbb}\n\n* eins\n* *zwei*\n";
  const doc = parseDocument(md);
  const before = getSection(doc, "sec-bbbbbb")!.body;
  const after = getSection(
    parseDocument(
      serializeDocument(replaceSectionBody(doc, "sec-aaaaaa", "Neu.")),
    ),
    "sec-bbbbbb",
  )!.body;
  expect(after).not.toBe(before);
  expect(sameSectionText(before, after)).toBe(true);
});
