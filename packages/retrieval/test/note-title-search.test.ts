import { BundleMap, type IndexEntry, readableBundlesFor } from "@taflux/knowledge-store";
import { describe, expect, it } from "vitest";

import { HashingEmbedder } from "../src/index.js";
import { pgIndex } from "./pg-index.js";

/**
 * ADR 0073: the word search reads the title of the note too, at weight 2,
 * below the section's own title (5). Seen in the demo: «Sonnenhalde» stood
 * only in the titles of two notes of `projekte/sonnenhalde`, and the search
 * did not find them.
 *
 * Both sides: a word that stands only in the note's title finds the note's
 * sections; a section with the word in its own title still ranks above.
 */

const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

function entry(file: string, id: string, title: string, body: string, noteTitle?: string): IndexEntry {
  return {
    file,
    section_id: id,
    title,
    body,
    ...(noteTitle ? { note_title: noteTitle } : {}),
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 2,
  };
}

describe("the title of the note in the word search", () => {
  it("finds a section by its note's title, and ranks a section with the word in its own title above it", async () => {
    const index = await pgIndex({ embedder: new HashingEmbedder(16) });
    await index.rebuild([
      entry("p/beschrieb.md", "sec-a1", "Lage", "Drei Häuser am Hang.", "Wohnüberbauung Sonnenhalde, Winterthur"),
      entry(
        "p/beschrieb.md",
        "sec-a2",
        "Bauherrschaft",
        "Eine Genossenschaft.",
        "Wohnüberbauung Sonnenhalde, Winterthur",
      ),
      entry("q/referenzen.md", "sec-b1", "Sonnenhalde als Referenz", "Wir nennen das Projekt.", "Referenzen"),
      entry("r/anderes.md", "sec-c1", "Lage", "Drei Häuser am See.", "Seeblick"),
    ]);
    const arms = await index.meaningArms("Sonnenhalde", { bundles: UNBUNDLED });
    const ids = arms.fts.map((k) => k.section_id);
    // The useful side: both sections of the note are found by its title.
    expect(ids).toContain("sec-a1");
    expect(ids).toContain("sec-a2");
    // The other side: the section's own title weighs more than the note's.
    expect(ids[0]).toBe("sec-b1");
    // And a note without the word is not found by words.
    expect(ids).not.toContain("sec-c1");
  });
});
