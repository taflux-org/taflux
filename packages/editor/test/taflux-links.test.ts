import { parseBundleAddress } from "@taflux/knowledge-store";
import { describe, expect, it } from "vitest";
import { targetId } from "../src/lib/corpus.js";
import { SECTION_TARGET } from "../src/panels/Prose.js";

/**
 * The editor reads the address `taflux://<bundle>/<section>` (ADR 0098;
 * docs/graveyard/entwurf/okf-links.md#tfx-e75b9c0). Both sides: the new form names its
 * section, the former `bnd_…:sec-…` names none.
 */
describe("the editor and the taflux address", () => {
  it("targetId reads the section of a taflux address as the store does", () => {
    for (const to of [
      "taflux://bnd_7f3a91/sec-b1e8d4",
      "TAFLUX://BND_7F3A91/sec-b1e8",
      "taflux://bnd_7f3a91/sec-3a7f0",
    ]) {
      expect(targetId(to), to).toBe(parseBundleAddress(to)!.sectionId);
    }
    expect(targetId("sec-3a7f")).toBe("sec-3a7f");
    // Cutting at the last `:` gave «//bnd_7f3a91/sec-b1e8d4».
    expect(targetId("taflux://bnd_7f3a91/sec-b1e8d4")).not.toContain("/");
  });

  it("a link to taflux://… or …#sec-… opens a section; the former bnd_…:sec-… does not", () => {
    const id = (url: string) => SECTION_TARGET.exec(url)?.[1];
    expect(id("taflux://bnd_7f3a91/sec-b1e8")).toBe("sec-b1e8");
    expect(id("/reisen.md#sec-7eab")).toBe("sec-7eab");
    expect(id("#sec-7eab5e")).toBe("sec-7eab5e");
    expect(id("bnd_7f3a91:sec-b1e8d4")).toBeUndefined();
    expect(id("https://example.com/page")).toBeUndefined();
  });
});
