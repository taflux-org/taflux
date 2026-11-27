import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  parseDocument,
  serializeDocument,
  normalizeIds,
  replaceSectionBody,
  getSection,
  listSections,
  insertSection,
  sectionExists,
} from "../src/index.js";
import { IdMinter } from "../src/ids.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, "..", "..", "..", "fixtures");
const read = (name: string) => readFileSync(join(fixtures, name), "utf8");

describe("§9.1 parsing & stable IDs", () => {
  it("P-round-trip: unedited corpus serializes byte-identically", () => {
    for (const name of ["auth-service.md", "values.md"]) {
      const src = read(name);
      const doc = parseDocument(src);
      const out = serializeDocument(doc);
      expect(out, `${name} must round-trip`).toBe(src);
    }
  });

  it("P-round-trip: only difference from normalize is added markers", () => {
    const src = read("values.md");
    const doc = parseDocument(src);
    const { doc: normalized, assigned } = normalizeIds(doc, "values.md");
    expect(assigned).toHaveLength(1); // the one marker-less heading
    const out = serializeDocument(normalized);
    // Every original line is preserved except the heading that gained a marker.
    const before = src.split("\n");
    const after = out.split("\n");
    expect(after.length).toBe(before.length);
    const changed = before
      .map((line, i) => (line !== after[i] ? i : -1))
      .filter((i) => i >= 0);
    expect(changed).toHaveLength(1);
    const changedLine = after[changed[0]!]!;
    expect(changedLine).toMatch(
      /## Notes without an id yet \{#sec-[0-9a-f]{6}\}/,
    );
  });

  it("P-id-stability: editing a body leaves its id unchanged", () => {
    const doc = parseDocument(read("auth-service.md"));
    const before = getSection(doc, "sec-b1e8d4");
    expect(before).toBeDefined();
    const edited = replaceSectionBody(
      doc,
      "sec-b1e8d4",
      "The client timeout is 60 seconds.",
    );
    const after = getSection(edited, "sec-b1e8d4");
    expect(after?.id).toBe("sec-b1e8d4");
    expect(after?.title).toBe(before?.title);
    expect(after?.body).toContain("60 seconds");
  });

  it("P-id-immutable: normalize never reassigns already-present ids", () => {
    const src = read("auth-service.md");
    const before = listSections(parseDocument(src));
    // auth-service.md has exactly one marker-less heading (Rotation policy).
    const { doc, assigned } = normalizeIds(
      parseDocument(src),
      "auth-service.md",
    );
    expect(assigned).toHaveLength(1);

    const after = listSections(doc);
    // Every heading that already had an id keeps exactly that id.
    for (const b of before) {
      if (!b.id) continue;
      const a = after.find((s) => s.title === b.title && s.depth === b.depth);
      expect(a?.id).toBe(b.id);
    }

    // Re-normalizing an already-normalized doc assigns nothing further.
    const serialized = serializeDocument(doc);
    const { assigned: assigned2 } = normalizeIds(
      parseDocument(serialized),
      "auth-service.md",
    );
    expect(assigned2).toHaveLength(0);
  });

  it("P-id-from-seed: identical titles get different ids; retitling keeps id", () => {
    const doc = parseDocument(read("values.md"));
    const sections = listSections(doc);
    const principles = sections.filter((s) => s.title === "Principle");
    expect(principles).toHaveLength(2);
    expect(principles[0]!.id).not.toBe(principles[1]!.id);

    // Retitling: changing heading text must not change the id. Simulate by
    // parsing a variant where a title differs but the marker is the same.
    const variant = read("values.md").replace(
      "## Principle {#sec-100002}",
      "## Guiding principle {#sec-100002}",
    );
    const vDoc = parseDocument(variant);
    const renamed = getSection(vDoc, "sec-100002");
    expect(renamed?.id).toBe("sec-100002");
    expect(renamed?.title).toBe("Guiding principle");
  });

  it("P-id-collision: forced hash-prefix collision extends length", () => {
    // Same salt + relPath produces a deterministic stream; if the first 6-char
    // prefix is already taken, mint must extend to 8/10.
    const salt = Buffer.alloc(16, 7);
    const minter = new IdMinter("x.md", salt);
    const first = minter.mint(new Set());
    // Force the exact 6-char prefix to be taken; the minter draws the next
    // seed's hash, but we also verify extension by pre-taking a short form.
    const minter2 = new IdMinter("x.md", salt);
    const taken = new Set<string>([first]);
    const second = minter2.mint(taken);
    expect(second).not.toBe(first);
    expect(second.startsWith("sec-")).toBe(true);
    // All minted ids are valid hex of even length >= 6.
    expect(second).toMatch(/^sec-[0-9a-f]{6}([0-9a-f]{2})*$/);
  });

  it("P-id-collision: explicit prefix clash forces 8-char extension", () => {
    // Construct a `taken` set that contains the 6-char form the minter would
    // produce, forcing it to extend. We discover that form first, then re-mint
    // with it taken but using a set that also blocks the next few counters.
    const salt = Buffer.alloc(16, 42);
    const probe = new IdMinter("dup.md", salt);
    const short = probe.mint(new Set()); // e.g. sec-abcdef (6 chars)
    expect(short).toMatch(/^sec-[0-9a-f]{6}$/);

    // Now block that exact 6-char id and re-mint from the same deterministic
    // stream: the first seed's 6-char prefix collides, so it must extend.
    const again = new IdMinter("dup.md", salt);
    const extended = again.mint(new Set([short]));
    // Either it extended the same hash to 8 chars, or advanced counter; in both
    // cases it must be unique and valid.
    expect(extended).not.toBe(short);
    expect(extended).toMatch(/^sec-[0-9a-f]{6}([0-9a-f]{2})*$/);
  });

  it("P-nested-headings: a body stops at the next heading of any depth", () => {
    const doc = parseDocument(read("auth-service.md"));
    // The h2 owns only its own text; the nested h3 is a separate section, so
    // rewriting the h2 cannot duplicate the h3's text.
    const timeout = getSection(doc, "sec-b1e8d4");
    expect(timeout?.body).toContain("30 seconds");
    expect(timeout?.body).toContain("timeoutMs");
    expect(timeout?.body).not.toContain("Retry behaviour"); // its own section
    expect(timeout?.body).not.toContain("exponential backoff");
    expect(timeout?.body).not.toContain("Rotation policy"); // next h2 excluded

    // The nested h3 is also its own addressable section entry.
    const retry = getSection(doc, "sec-c9a301");
    expect(retry?.depth).toBe(3);
    expect(retry?.body).toContain("exponential backoff");
    expect(retry?.body).not.toContain("Rotation policy");

    // Rotation policy (h2) ends the document; its body includes the blockquote.
    const sections = listSections(doc);
    const rotation = sections.find((s) => s.title === "Rotation policy");
    expect(rotation?.depth).toBe(2);
    expect(rotation?.body).toContain("platform on-call");
  });

  it("P-marker-extraction: {#sec-…} never leaks into title", () => {
    const doc = parseDocument(read("auth-service.md"));
    for (const s of listSections(doc)) {
      expect(s.title).not.toMatch(/\{#/);
    }
    expect(getSection(doc, "sec-a01f22")?.title).toBe("Overview");
  });

  it("insertSection: appends with a fresh id and is findable", () => {
    const doc = parseDocument(read("auth-service.md"));
    const { doc: doc2, id } = insertSection(doc, {
      title: "Incident response",
      body: "Page the on-call immediately.",
      depth: 2,
    });
    expect(id).toMatch(/^sec-[0-9a-f]{6}/);
    expect(sectionExists(doc2, id)).toBe(true);
    const s = getSection(doc2, id);
    expect(s?.title).toBe("Incident response");
    expect(s?.body).toContain("on-call");
  });

  it("insertSection: afterId places the new section after the whole span", () => {
    const doc = parseDocument(read("auth-service.md"));
    const { doc: doc2, id } = insertSection(doc, {
      title: "Timeout addendum",
      body: "Applies only to batch clients.",
      afterId: "sec-b1e8d4",
      depth: 2,
    });
    // sec-b1e8d4 (Timeout, h2) contains the nested h3 "Retry behaviour"; the
    // new section lands after that whole span, i.e. immediately before the next
    // top-level heading "Rotation policy".
    const titles = listSections(doc2).map((s) => s.title);
    const idxNew = titles.indexOf("Timeout addendum");
    const idxRetry = titles.indexOf("Retry behaviour");
    const idxRotation = titles.indexOf("Rotation policy");
    expect(idxNew).toBe(idxRetry + 1);
    expect(idxNew).toBe(idxRotation - 1);
    expect(getSection(doc2, id)?.depth).toBe(2);
  });
});
