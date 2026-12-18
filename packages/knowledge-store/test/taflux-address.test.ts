import { describe, expect, it } from "vitest";

import {
  bundleAddress,
  extractMentions,
  type IdPolicy,
  idCandidates,
  insertSection,
  isSectionId,
  linkHref,
  normalizeIds,
  parseBundleAddress,
  parseDocument,
  parseLinkTarget,
  parseRef,
  refOfEdge,
} from "../src/index.js";
import { consumerLinkTarget } from "./okf-consumer.js";

/**
 * Links by OKF v0.3, the address `taflux://<bundle>/<section>`, and section
 * ids unique in the whole base (ADR 0098, ADR 0099;
 * docs/graveyard/entwurf/okf-links.md#tfx-2a9d4f6). Each test checks both sides of its
 * rule: what is read, and what is refused.
 */

describe("the address taflux://<bundle>/<section> (E-L1)", () => {
  it("is written in lower case and read back to the same parts", () => {
    const address = bundleAddress("bnd_7f3a91", "sec-b1e8d4");
    expect(address).toBe("taflux://bnd_7f3a91/sec-b1e8d4");
    expect(parseBundleAddress(address)).toEqual({ bundleId: "bnd_7f3a91", sectionId: "sec-b1e8d4" });
    // A URI parser returns the bundle id as a part of its own.
    const url = new URL(address);
    expect([url.protocol, url.host, url.pathname]).toEqual(["taflux:", "bnd_7f3a91", "/sec-b1e8d4"]);
  });

  it("reads scheme and bundle regardless of case, the section id not", () => {
    expect(parseBundleAddress("TAFLUX://BND_7F3A91/sec-b1e8d4")).toEqual({
      bundleId: "bnd_7f3a91",
      sectionId: "sec-b1e8d4",
    });
    expect(parseBundleAddress("taflux://bnd_7f3a91/SEC-B1E8D4")).toBeNull();
  });

  it("refuses a query, a fragment, a second path segment, user info, a port and the form without //", () => {
    for (const s of [
      "taflux://bnd_7f3a91/sec-b1e8d4?x=1",
      "taflux://bnd_7f3a91/sec-b1e8d4#sec-b1e8d4",
      "taflux://bnd_7f3a91/sec-b1e8d4/sec-aaaa",
      "taflux://bnd_7f3a91/notes/sec-b1e8d4",
      "taflux://me@bnd_7f3a91/sec-b1e8d4",
      "taflux://bnd_7f3a91:80/sec-b1e8d4",
      "taflux:bnd_7f3a91/sec-b1e8d4",
      "taflux://bnd_7f3a91/",
      "bnd_7f3a91:sec-b1e8d4",
    ]) {
      expect(parseBundleAddress(s), s).toBeNull();
    }
  });
});

describe("two readings: tool input from the repository root, a link by OKF v0.3 (E-L3, E-L4)", () => {
  const file = "bundles/alpha/projekte/kunde.md";
  const root = "bundles/alpha";

  it("reads a path without / from the repository root as input, from the folder as a link", () => {
    expect(parseRef("bundles/alpha/regeln.md#sec-1234", file, root)).toEqual({
      file: "bundles/alpha/regeln.md",
      sectionId: "sec-1234",
    });
    expect(parseLinkTarget("regeln.md#sec-1234", file, root)).toEqual({
      file: "bundles/alpha/projekte/regeln.md",
      sectionId: "sec-1234",
    });
    expect(parseLinkTarget("../regeln%20alt.md#sec-1234", file, root)).toEqual({
      file: "bundles/alpha/regeln alt.md",
      sectionId: "sec-1234",
    });
    expect(parseLinkTarget("/regeln.md#sec-1234", file, root)).toEqual({
      file: "bundles/alpha/regeln.md",
      sectionId: "sec-1234",
    });
  });

  it("a link that leaves the bundle is external: no reference, no edge", () => {
    expect(parseLinkTarget("../../beta/x.md#sec-1234", file, root)).toBeNull();
    expect(parseLinkTarget("../../../../x.md#sec-1234", file, root)).toBeNull();
    expect(extractMentions("[weg](../../beta/x.md#sec-1234)", file, root)).toEqual([]);
  });

  it("the former bnd_…:sec-… is no reference as input, and a broken link in a text", () => {
    expect(parseRef("bnd_7f3a91:sec-b1e8d4", file, root)).toBeNull();
    expect(parseLinkTarget("bnd_7f3a91:sec-b1e8d4", file, root)).toBeNull();
    expect(extractMentions("[alt](bnd_7f3a91:sec-b1e8d4)", file, root)).toEqual([]);
    expect(extractMentions("[neu](taflux://bnd_7f3a91/sec-b1e8d4)", file, root)).toEqual([
      { bundleId: "bnd_7f3a91", file: "", sectionId: "sec-b1e8d4" },
    ]);
  });

  it("another scheme is external, a taflux address is a reference", () => {
    expect(parseLinkTarget("https://example.com/x#sec-1234", file, root)).toBeNull();
    expect(parseRef("taflux://bnd_7f3a91/sec-b1e8d4", file, root)).toEqual({
      bundleId: "bnd_7f3a91",
      file: "",
      sectionId: "sec-b1e8d4",
    });
  });

  it("a stored edge names sec-… or a taflux address, never a path", () => {
    expect(refOfEdge({ to: "sec-1234" }, file)).toEqual({ file, sectionId: "sec-1234" });
    expect(refOfEdge({ to: "taflux://bnd_7f3a91/sec-1234" }, file)?.bundleId).toBe("bnd_7f3a91");
    expect(refOfEdge({ to: "regeln.md#sec-1234" }, file)).toBeNull();
    expect(refOfEdge({ to: "bnd_7f3a91:sec-1234" }, file)).toBeNull();
  });
});

describe("a foreign OKF consumer reads what taflux writes (§6, §11.2)", () => {
  const alpha = { path: "bundles/alpha", bundle_id: "bnd_a1a1a1" };
  const beta = { path: "bundles/beta", bundle_id: "bnd_b2b2b2" };

  it("follows a link in the same bundle to the same file taflux reads", () => {
    const from = "bundles/alpha/projekte/kunde.md";
    const href = linkHref({ file: "bundles/alpha/regeln.md", sectionId: "sec-1234" }, from, { from: alpha, to: alpha });
    expect(href).toBe("/regeln.md#sec-1234");
    expect(consumerLinkTarget(href, "projekte/kunde.md")).toEqual({ path: "regeln.md", fragment: "sec-1234" });
    expect(parseLinkTarget(href, from, alpha.path)?.file).toBe("bundles/alpha/regeln.md");
  });

  it("reads a path without / from the folder, as taflux does", () => {
    expect(consumerLinkTarget("regeln.md#sec-1234", "projekte/kunde.md")).toEqual({
      path: "projekte/regeln.md",
      fragment: "sec-1234",
    });
    expect(parseLinkTarget("regeln.md#sec-1234", "bundles/alpha/projekte/kunde.md", alpha.path)?.file).toBe(
      "bundles/alpha/projekte/regeln.md",
    );
  });

  it("takes a link into another bundle as a valid URI without a target", () => {
    const href = linkHref({ file: "bundles/beta/x.md", sectionId: "sec-1234" }, "bundles/alpha/k.md", {
      from: alpha,
      to: beta,
    });
    expect(href).toBe("taflux://bnd_b2b2b2/sec-1234");
    expect(consumerLinkTarget(href, "k.md")).toBe("external");
  });
});

describe("section ids: 4 hex digits, unique in the whole base (ADR 0099)", () => {
  it("tries the first 4 digits, then alternately a step of 1 to 15 and one more digit", () => {
    // The steps come from the hash, read from the end: 2 → +3, 5 → +6.
    const full = `3a7f0c12${"0".repeat(54)}52`;
    expect(idCandidates(full).slice(0, 5)).toEqual(["sec-3a7f", "sec-3a82", "sec-3a820", "sec-3a826", "sec-3a826c"]);
    // A digit 0 is a step of 1, an f (15) one of 1 as well: never 0.
    expect(idCandidates(`ffff${"0".repeat(60)}`).slice(0, 2)).toEqual(["sec-ffff", "sec-10000"]);
    expect(idCandidates(`0000${"0".repeat(59)}f`)[1]).toBe("sec-0001");
    // Known in advance, the same on every call: one question to the index.
    expect(idCandidates(full)).toEqual(idCandidates(full));
    expect(idCandidates(full).every(isSectionId)).toBe(true);
  });

  it("accepts 4 and more digits, nothing shorter", () => {
    expect(isSectionId("sec-3a7f")).toBe(true);
    expect(isSectionId("sec-3a7f0")).toBe(true);
    expect(isSectionId("sec-3a7")).toBe(false);
  });

  it("a free id stays at 4 digits; one the index reports taken moves one step, not elsewhere", () => {
    const doc = parseDocument("# A\n\nText.\n");
    const policy = (reserved: string[]): IdPolicy => ({
      salt: Buffer.alloc(16, 7),
      reserved: new Set(reserved),
      drawn: [],
    });
    const free = policy([]);
    const [first] = normalizeIds(doc, "a.md", free).assigned;
    expect(first).toMatch(/^sec-[0-9a-f]{4}$/);
    // Every candidate of the drawn hash is collected, for one question.
    expect(free.drawn[0]).toBe(first);
    expect(free.drawn.length).toBeGreaterThan(10);

    const taken = policy([first!]);
    const [second] = normalizeIds(doc, "a.md", taken).assigned;
    expect(second).toBe(free.drawn[1]);
  });

  it("inserting a section skips ids taken elsewhere, too", () => {
    const doc = parseDocument("# A {#sec-aaaa}\n\nText.\n");
    const probe: IdPolicy = { salt: Buffer.alloc(16, 3), reserved: new Set(), drawn: [] };
    const { id } = insertSection(doc, { title: "B", body: "x" }, probe);
    const again: IdPolicy = { salt: Buffer.alloc(16, 3), reserved: new Set([id]), drawn: [] };
    expect(insertSection(doc, { title: "B", body: "x" }, again).id).toBe(probe.drawn[1]);
  });
});
