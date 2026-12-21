import { describe, it, expect } from "vitest";

import { BundleMap, readableBundlesFor, type IndexEntry } from "@taflux/knowledge-store";

import { HashingEmbedder } from "../src/index.js";
import { wordBeginnings } from "../src/postgres-index.js";
import { pgIndex } from "./pg-index.js";

/**
 * ADR 0076: in a search for a person, a word of 5 letters or more also finds
 * the words that begin with it, weighted below an exact hit. Seen in the
 * demo: «absturz» found nothing by words in `arbeitssicherheit/absturz.md`,
 * whose heading is «Absturzsicherung».
 *
 * Both sides: the beginning finds the longer word; an exact hit ranks above
 * it; a short word does not count as a beginning.
 */

const UNBUNDLED = readableBundlesFor(new BundleMap([]), "agent");

function entry(file: string, id: string, title: string, body: string): IndexEntry {
  return {
    file,
    section_id: id,
    title,
    body,
    classification: "internal",
    classification_confirmed: true,
    validity: "current",
    trust: "confirmed",
    trust_admits_cloud: true,
    depth: 2,
  };
}

describe("word beginnings (ADR 0076)", () => {
  it("takes words of 5 letters or more, once each, in lower case", () => {
    expect(wordBeginnings("Absturz am Bau, absturz Häuser")).toBe("absturz häuser");
    expect(wordBeginnings("Bau Haus")).toBe("");
  });

  it("a beginning finds the longer word; an exact hit ranks above it", async () => {
    const index = await pgIndex({ embedder: new HashingEmbedder(16) });
    await index.rebuild([
      entry("a/sicherung.md", "sec-a1", "Absturzsicherung", "Ab 2 m Höhe ein Seitenschutz."),
      entry("a/plaene.md", "sec-a2", "Pläne", "Die Brandschutzpläne liegen im Ordner."),
      entry("a/absturz.md", "sec-a3", "Absturz", "Was nach einem Sturz zu tun ist."),
      entry("a/anderes.md", "sec-a4", "Treppen", "Geländer an jeder Treppe."),
    ]);
    const ids = async (q: string): Promise<string[]> =>
      (await index.meaningArms(q, { bundles: UNBUNDLED })).fts.map((k) => k.section_id);

    const absturz = await ids("absturz");
    // The useful side: the heading «Absturzsicherung» is found.
    expect(absturz).toContain("sec-a1");
    // The exact heading «Absturz» comes first.
    expect(absturz[0]).toBe("sec-a3");
    expect(absturz).not.toContain("sec-a4");
    // In the text too: «brandschutz» finds «Brandschutzpläne».
    expect(await ids("brandschutz")).toContain("sec-a2");
  });

  it("a word of fewer than 5 letters is no beginning", async () => {
    const index = await pgIndex({ embedder: new HashingEmbedder(16) });
    await index.rebuild([
      entry("b/ordnung.md", "sec-b1", "Hausordnung", "Ruhe ab 22 Uhr."),
      entry("b/haus.md", "sec-b2", "Haus", "Das Haus am Hang."),
    ]);
    const ids = (await index.meaningArms("Haus", { bundles: UNBUNDLED })).fts.map((k) => k.section_id);
    expect(ids).toContain("sec-b2");
    expect(ids).not.toContain("sec-b1");
  });
});
