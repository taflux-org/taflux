import { describe, it, expect } from "vitest";

import {
  anchorHash,
  bodyHash,
  confirmSection,
  deriveSection,
  extractMentions,
  linkHref,
  parseRef,
  rewriteLinks,
  type NoteState,
} from "../src/index.js";

/**
 * Links between sections (2026-11-09): the OKF bundle-relative form
 * `/path.md#sec-…`, the href taflux writes, rewriting on a move, and a
 * confirmation that survives a rewritten address.
 */

const FOUNDATION = { path: "bundles/foundation", bundle_id: "bnd_f0a001" };
const ALPHA = { path: "bundles/alpha", bundle_id: "bnd_f0a003" };

describe("the bundle-relative link form (OKF §6.1)", () => {
  it("resolves `/path.md#sec-…` against the bundle root of the linking file", () => {
    expect(
      parseRef(
        "/reisen.md#sec-7eab5e",
        "bundles/foundation/spesen.md",
        "bundles/foundation",
      ),
    ).toEqual({
      file: "bundles/foundation/reisen.md",
      sectionId: "sec-7eab5e",
    });
    // A repository root as bundle root.
    expect(parseRef("/a/b.md#sec-7eab5e", "x.md", "")).toEqual({
      file: "a/b.md",
      sectionId: "sec-7eab5e",
    });
  });

  it("without a bundle root keeps no file: it is found by its id", () => {
    expect(
      parseRef("/reisen.md#sec-7eab5e", "bundles/foundation/spesen.md"),
    ).toEqual({
      file: "",
      sectionId: "sec-7eab5e",
    });
  });

  it("counts as a mention", () => {
    const refs = extractMentions(
      "Siehe [Bahnregel](/reisen.md#sec-7eab5e).",
      "bundles/foundation/spesen.md",
      "bundles/foundation",
    );
    expect(refs).toEqual([
      { file: "bundles/foundation/reisen.md", sectionId: "sec-7eab5e" },
    ]);
  });
});

describe("the href taflux writes", () => {
  const to = { file: "bundles/foundation/reisen.md", sectionId: "sec-7eab5e" };
  it("same file: the jump mark", () => {
    expect(
      linkHref(to, "bundles/foundation/reisen.md", {
        from: FOUNDATION,
        to: FOUNDATION,
      }),
    ).toBe("#sec-7eab5e");
  });
  it("same bundle: bundle-relative, readable by any OKF reader", () => {
    expect(
      linkHref(to, "bundles/foundation/spesen.md", {
        from: FOUNDATION,
        to: FOUNDATION,
      }),
    ).toBe("/reisen.md#sec-7eab5e");
  });
  it("another bundle: the bundle id, which OKF has no form for", () => {
    expect(
      linkHref(to, "bundles/alpha/kunde.md", { from: ALPHA, to: FOUNDATION }),
    ).toBe("bnd_f0a001:sec-7eab5e");
  });
});

describe("rewriting links", () => {
  it("changes only the targets the map answers, and keeps the texts", () => {
    const body =
      "A [eins](bnd_f0a001:sec-7eab5e), B [zwei](/x.md#sec-111111), C [web](https://example.com).";
    const out = rewriteLinks(
      body,
      "bundles/alpha/k.md",
      "bundles/alpha",
      (ref) =>
        ref.sectionId === "sec-7eab5e" ? "bnd_f0a002:sec-7eab5e" : undefined,
    );
    expect(out).toBe(
      "A [eins](bnd_f0a002:sec-7eab5e), B [zwei](/x.md#sec-111111), C [web](https://example.com).",
    );
  });
});

describe("a confirmation covers the text, not the address of its links", () => {
  const before = "Abweichend von der [Bahnregel](bnd_f0a001:sec-85877d).";
  const after = "Abweichend von der [Bahnregel](bnd_f0a002:sec-85877d).";

  it("the anchor hash is the same for both addresses, the exact one is not", () => {
    expect(anchorHash(before)).toBe(anchorHash(after));
    expect(bodyHash(before)).not.toBe(bodyHash(after));
    // Another target section is another text.
    expect(anchorHash(before)).not.toBe(
      anchorHash("Abweichend von der [Bahnregel](bnd_f0a001:sec-999999)."),
    );
  });

  it("a new confirmation writes the anchor hash and survives a moved target", () => {
    const note: NoteState = {
      sections: [{ id: "sec-f11487", validity: "current" }],
    } as NoteState;
    const confirmed = confirmSection(note, "sec-f11487", "human", {
      by: "human:demo",
      at: "2026-11-09T10:00:00Z",
      body: before,
    } as Parameters<typeof confirmSection>[3]);
    const state = confirmed.sections[0]!;
    expect(state.verified![0]!.hash).toBe(anchorHash(before));
    expect(deriveSection(state, before).trust).toBe("confirmed");
    expect(deriveSection(state, after).trust).toBe("confirmed");
  });

  it("an older entry with the exact hash still counts for its exact text", () => {
    const state = {
      verified: [
        {
          by: "human:demo",
          at: "2026-06-01T09:00:00Z",
          hash: bodyHash(before),
        },
      ],
    };
    expect(deriveSection(state, before).trust).toBe("confirmed");
    // Its link rewritten, it no longer matches: back to review once.
    expect(deriveSection(state, after).trust).toBe("confirmed_other_text");
  });
});
