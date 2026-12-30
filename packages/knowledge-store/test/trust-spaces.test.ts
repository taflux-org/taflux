import { describe, expect, it } from "vitest";

import { CLASSIFICATION_ORDER, classificationRank } from "../src/classification.js";
import { deriveSection } from "../src/derive.js";
import { bodyHash, headerOf, noteStateOf, parseDocument, serializeHeader } from "../src/index.js";
import {
  cloudAccessOf,
  hasTrustSpace,
  isClassificationConfirmed,
  isFilteringSpace,
  modelDisclosureFor,
  mostClosedSpace,
  mostOpenSpace,
  parseTrustSpaces,
  resolveTrustSpace,
  serializeTrustSpaces,
  spaceAdmits,
  spaceAllowsExternalEmbedder,
  spaceAllowsExternalLlm,
  spaceAllowsExternalReranker,
  spaceForClassification,
  type TrustSpace,
} from "../src/trust-spaces.js";

const LOCAL: TrustSpace = { name: "local", max_classification: "secret" };
const CLOUD: TrustSpace = { name: "cloud", max_classification: "internal" };

const POLICY_DOC = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
    description: In-house model. Holds everything.
  - name: cloud
    max_classification: internal
    disclosure: L1
---

## Trust spaces
`;

describe("the ordered scale", () => {
  it("orders public below secret", () => {
    expect(CLASSIFICATION_ORDER).toEqual(["public", "internal", "confidential", "secret"]);
    expect(classificationRank("public")).toBeLessThan(classificationRank("secret") as number);
  });

  it("returns undefined for a level that is not on the scale — never 0", () => {
    // The whole fail-closed story rests on this: an unknown level must not
    // silently become the most open one.
    expect(classificationRank("geheim")).toBeUndefined();
    expect(classificationRank(undefined)).toBeUndefined();
    expect(classificationRank(0)).toBeUndefined();
  });
});

describe("spaceAdmits", () => {
  it("the most closed space admits everything, including the unclear", () => {
    expect(isFilteringSpace(LOCAL)).toBe(false);
    expect(
      spaceAdmits(LOCAL, {
        classification: "secret",
        classification_confirmed: true,
      }),
    ).toBe(true);
    // Unconfirmed and unclassified stay visible where a human can settle them.
    expect(
      spaceAdmits(LOCAL, {
        classification: "secret",
        classification_confirmed: false,
      }),
    ).toBe(true);
    expect(spaceAdmits(LOCAL, {})).toBe(true);
  });

  it("a filtering space refuses anything above its ceiling", () => {
    expect(isFilteringSpace(CLOUD)).toBe(true);
    for (const level of ["confidential", "secret"] as const) {
      expect(
        spaceAdmits(CLOUD, {
          classification: level,
          classification_confirmed: true,
        }),
      ).toBe(false);
    }
    for (const level of ["public", "internal"] as const) {
      expect(
        spaceAdmits(CLOUD, {
          classification: level,
          classification_confirmed: true,
        }),
      ).toBe(true);
    }
  });

  it("a filtering space refuses an absent or unknown level", () => {
    expect(spaceAdmits(CLOUD, { classification_confirmed: true })).toBe(false);
    expect(
      spaceAdmits(CLOUD, {
        classification: "vertraulich",
        classification_confirmed: true,
      }),
    ).toBe(false);
  });

  it("a filtering space refuses an unconfirmed classification", () => {
    // The concept's second omission rule, and the one that is easy to lose:
    // the level is low enough, but nobody here has confirmed that it is right.
    expect(
      spaceAdmits(CLOUD, {
        classification: "public",
        classification_confirmed: false,
      }),
    ).toBe(false);
    expect(spaceAdmits(CLOUD, { classification: "public" })).toBe(false);
  });

  it("refuses through a space whose own ceiling is unreadable", () => {
    const broken = {
      name: "x",
      max_classification: "offen",
    } as unknown as TrustSpace;
    expect(
      spaceAdmits(broken, {
        classification: "public",
        classification_confirmed: true,
      }),
    ).toBe(false);
  });
});

describe("classification confirmation is not trust", () => {
  it("reads the timestamp, not the trust axis", () => {
    expect(
      isClassificationConfirmed({
        classification_confirmed_at: "2026-05-01T09:00:00Z",
      }),
    ).toBe(true);
    expect(isClassificationConfirmed({})).toBe(false);
    expect(isClassificationConfirmed({ classification_confirmed_at: "  " })).toBe(false);
  });

  // Was: "survives a sidecar round-trip and is not inherited from defaults".
  // Defaults no longer carry a classification at all (ADR 0068, point 11), so the second half
  // is now structural; what stays is that the stamp survives the header round
  // trip and that it is independent of the content confirmation.
  it("survives a header round-trip and is independent of the content confirmation", () => {
    const h = bodyHash("Text b.");
    const md = [
      "---",
      "type: guideline",
      "x-taflux-state:",
      "  profile: taflux-okf/2",
      "  classification: internal",
      "  sections:",
      "    - { id: sec-aaaaaa, validity: current, tier: binding, classification: internal, classification_confirmed_at: 2026-05-01T09:00:00Z, curation: human_only }",
      `    - { id: sec-bbbbbb, validity: current, tier: binding, classification: internal, curation: human_only, verified: [{ by: human:eva, at: 2026-05-01T09:00:00Z, hash: "${h}" }] }`,
      "---",
      "",
      "## A {#sec-aaaaaa}",
      "",
      "Text a.",
      "",
      "## B {#sec-bbbbbb}",
      "",
      "Text b.",
      "",
    ].join("\n");
    const doc = parseDocument(md);
    const [a, b] = noteStateOf(doc).sections;
    // Confirmed classification, unconfirmed content: the two axes come apart.
    expect(isClassificationConfirmed(a!)).toBe(true);
    expect(deriveSection(a!, "Text a.").trust).toBe("unconfirmed");
    // Confirmed content, level never settled: a content review is not a
    // review of the level.
    expect(deriveSection(b!, "Text b.").trust).toBe("confirmed");
    expect(isClassificationConfirmed(b!)).toBe(false);
    expect(serializeHeader(headerOf(doc))).toContain("classification_confirmed_at: 2026-05-01T09:00:00Z");
  });
});

describe("the curated policy document", () => {
  it("defaults to one space that holds everything when the file is absent", () => {
    for (const input of [null, undefined, "", "   "]) {
      const policy = parseTrustSpaces(input);
      expect(policy.spaces).toHaveLength(1);
      expect(isFilteringSpace(policy.spaces[0]!)).toBe(false);
      // The point of the default: a customer without a protection need
      // configures nothing and nothing is ever omitted.
      expect(spaceAdmits(policy.spaces[0]!, { classification: "secret" })).toBe(true);
    }
  });

  it("reads spaces and orders them most closed first", () => {
    const policy = parseTrustSpaces(POLICY_DOC);
    expect(policy.spaces.map((s) => s.name)).toEqual(["local", "cloud"]);
    expect(mostClosedSpace(policy).name).toBe("local");
    expect(mostOpenSpace(policy).name).toBe("cloud");
    expect(hasTrustSpace(policy, "cloud")).toBe(true);
    expect(hasTrustSpace(policy, "onprem")).toBe(false);
  });

  it("orders most closed first even when authored the other way round", () => {
    const reversed = POLICY_DOC.replace(
      / {2}- name: local\n {4}max_classification: secret\n {4}description:[^\n]*\n/,
      "",
    ).replace("---\n\n## Trust spaces", "  - name: local\n    max_classification: secret\n---\n\n## Trust spaces");
    const policy = parseTrustSpaces(reversed);
    expect(policy.spaces[0]!.name).toBe("local");
  });

  it("drops a row whose ceiling is unreadable rather than guessing a level", () => {
    const doc = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: broken
    max_classification: halbwegs
  - name: nameless
    max_classification: public
  - name: local
    max_classification: public
---
`;
    const policy = parseTrustSpaces(doc);
    // "broken" dropped; the duplicate "local" ignored, first one wins.
    expect(policy.spaces.map((s) => s.name)).toEqual(["local", "nameless"]);
  });

  it("falls back to the closed default when every row is unusable", () => {
    const doc = `---
type: schema
trust_spaces:
  - name: broken
    max_classification: nope
---
`;
    const policy = parseTrustSpaces(doc);
    expect(policy.spaces).toHaveLength(1);
    expect(isFilteringSpace(policy.spaces[0]!)).toBe(false);
  });

  it("round-trips through serializeTrustSpaces", () => {
    const policy = parseTrustSpaces(POLICY_DOC);
    const again = parseTrustSpaces(serializeTrustSpaces(policy));
    expect(again.spaces).toEqual(policy.spaces);
  });
});

describe("resolveTrustSpace is fail-closed", () => {
  const policy = parseTrustSpaces(POLICY_DOC);

  it("resolves a named space", () => {
    expect(resolveTrustSpace(policy, "cloud").name).toBe("cloud");
    expect(resolveTrustSpace(policy, "  cloud  ").name).toBe("cloud");
  });

  it("falls to the most closed space for a missing or unknown name", () => {
    // A typo in a deployment script must cost reach, never confidentiality.
    expect(resolveTrustSpace(policy, undefined).name).toBe("local");
    expect(resolveTrustSpace(policy, "").name).toBe("local");
    expect(resolveTrustSpace(policy, "cloudd").name).toBe("local");
    expect(resolveTrustSpace(policy, "CLOUD").name).toBe("local");
  });
});

describe("spaceForClassification — the classify answer", () => {
  const policy = parseTrustSpaces(POLICY_DOC);

  it("names the most open space that admits the level", () => {
    expect(spaceForClassification(policy, "public").name).toBe("cloud");
    expect(spaceForClassification(policy, "internal").name).toBe("cloud");
    expect(spaceForClassification(policy, "confidential").name).toBe("local");
    expect(spaceForClassification(policy, "secret").name).toBe("local");
  });

  it("falls closed on an unknown level", () => {
    expect(spaceForClassification(policy, "geheim").name).toBe("local");
    expect(spaceForClassification(policy, undefined).name).toBe("local");
  });
});

describe("disclosure is derived from the space, never configured alone", () => {
  it("gives L2 by default in a filtering space", () => {
    // The default is L2; `disclosure: L0` remains available (below).
    expect(modelDisclosureFor(CLOUD)).toBe("L2");
  });

  it("takes the level the customer wrote into the space, in either direction", () => {
    const policy = parseTrustSpaces(POLICY_DOC);
    expect(modelDisclosureFor(resolveTrustSpace(policy, "cloud"))).toBe("L1");
    // The direction that matters now that the default is loud: writing L0 has
    // to reach the endpoint, or a firm under professional secrecy cannot get
    // the silence it needs.
    const quiet = parseTrustSpaces(POLICY_DOC.replace("disclosure: L1", "disclosure: L0"));
    expect(modelDisclosureFor(resolveTrustSpace(quiet, "cloud"))).toBe("L0");
  });

  it("reads an unreadable disclosure key as L0, not as the default", () => {
    // An unreadable value means L0, never the more talkative default.
    const typo = parseTrustSpaces(POLICY_DOC.replace("disclosure: L1", "disclosure: L9"));
    expect(modelDisclosureFor(resolveTrustSpace(typo, "cloud"))).toBe("L0");
  });

  it("does not let an unfiltered space be set below L1", () => {
    // "Cloud space plus disclosure of confidentiality omissions" must not be
    // representable — and neither must its mirror image, an unfiltered space
    // silently withholding what its own matrix row says is L3 everywhere.
    const odd: TrustSpace = {
      name: "local",
      max_classification: "secret",
      disclosure: "L0",
    };
    expect(modelDisclosureFor(odd)).toBe("L1");
  });
});

describe("consent for the language model of the edge suggestions (ADR 0111)", () => {
  const withLlm = (value: string) =>
    parseTrustSpaces(POLICY_DOC.replace("max_classification: secret", `max_classification: secret\n    llm: ${value}`));

  it("is local by default; `llm: external` opens the closed space, and survives a round trip", () => {
    expect(spaceAllowsExternalLlm(mostClosedSpace(parseTrustSpaces(POLICY_DOC)))).toBe(false);
    expect(spaceAllowsExternalLlm(mostClosedSpace(parseTrustSpaces(null)))).toBe(false);
    expect(spaceAllowsExternalLlm(undefined)).toBe(false);
    const policy = withLlm("external");
    expect(spaceAllowsExternalLlm(mostClosedSpace(policy))).toBe(true);
    expect(spaceAllowsExternalLlm(mostClosedSpace(parseTrustSpaces(serializeTrustSpaces(policy))))).toBe(true);
  });

  it("reads an unreadable value as local, and the reranker's consent does not count for it", () => {
    for (const typo of ["extern", "yes", "true", "External"]) {
      expect(mostClosedSpace(withLlm(typo)).llm).toBe("local");
      expect(spaceAllowsExternalLlm(mostClosedSpace(withLlm(typo)))).toBe(false);
    }
    expect(spaceAllowsExternalLlm({ ...LOCAL, reranker: "external" })).toBe(false);
  });

  it("opens nothing in a filtering space, which would promise a limit nobody checks", () => {
    expect(spaceAllowsExternalLlm({ ...CLOUD, llm: "external" })).toBe(false);
    expect(spaceAllowsExternalLlm({ name: "partner", max_classification: "confidential", llm: "external" })).toBe(
      false,
    );
  });
});

describe("consent for the embedding model: external only at the space that admits secret (ADR 0120)", () => {
  const withEmbedder = (value: string) =>
    parseTrustSpaces(
      POLICY_DOC.replace("max_classification: secret", `max_classification: secret\n    embedder: ${value}`),
    );

  it("is local by default; `embedder: external` opens the closed space, and survives a round trip", () => {
    for (const policy of [parseTrustSpaces(POLICY_DOC), parseTrustSpaces(null)]) {
      expect(spaceAllowsExternalEmbedder(mostClosedSpace(policy))).toBe(false);
    }
    expect(spaceAllowsExternalEmbedder(undefined)).toBe(false);
    const policy = withEmbedder("external");
    expect(spaceAllowsExternalEmbedder(mostClosedSpace(policy))).toBe(true);
    expect(spaceAllowsExternalEmbedder(mostClosedSpace(parseTrustSpaces(serializeTrustSpaces(policy))))).toBe(true);
  });

  it("an unreadable value is local, no other consent counts, and a filtering space opens nothing", () => {
    for (const typo of ["extern", "yes", "true", "External"]) {
      expect(mostClosedSpace(withEmbedder(typo)).embedder).toBe("local");
      expect(spaceAllowsExternalEmbedder(mostClosedSpace(withEmbedder(typo)))).toBe(false);
    }
    expect(spaceAllowsExternalEmbedder({ ...LOCAL, reranker: "external", llm: "external" })).toBe(false);
    expect(spaceAllowsExternalEmbedder({ ...CLOUD, embedder: "external" })).toBe(false);
  });
});

describe("reranker consent: external only where the space says so", () => {
  it("is local by default, in every space including the most closed one", () => {
    const policy = parseTrustSpaces(POLICY_DOC);
    for (const space of policy.spaces) {
      expect(spaceAllowsExternalReranker(space)).toBe(false);
    }
    expect(spaceAllowsExternalReranker(undefined)).toBe(false);
  });

  it("takes an explicit `reranker: external`, and it survives a round trip", () => {
    const doc = POLICY_DOC.replace("    disclosure: L1", "    disclosure: L1\n    reranker: external");
    const policy = parseTrustSpaces(doc);
    expect(spaceAllowsExternalReranker(resolveTrustSpace(policy, "cloud"))).toBe(true);
    // Only where written: the closed space next to it stays local.
    expect(spaceAllowsExternalReranker(resolveTrustSpace(policy, "local"))).toBe(false);
    const again = parseTrustSpaces(serializeTrustSpaces(policy));
    expect(spaceAllowsExternalReranker(resolveTrustSpace(again, "cloud"))).toBe(true);
  });

  it("reads an unreadable value as local, never as external", () => {
    // Same rule as disclosure: a typo must not open anything. "extern",
    // "yes", true — none of them sends texts outside.
    for (const typo of ["extern", "yes", "true", "External"]) {
      const policy = parseTrustSpaces(
        POLICY_DOC.replace("    disclosure: L1", `    disclosure: L1\n    reranker: ${typo}`),
      );
      const cloud = resolveTrustSpace(policy, "cloud");
      expect(cloud.reranker).toBe("local");
      expect(spaceAllowsExternalReranker(cloud)).toBe(false);
    }
  });
});

describe("cloud_access (Schritt 11)", () => {
  const policy = (extra: string) =>
    parseTrustSpaces(`---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
${extra}
---
`);
  const cloud = (extra: string) => policy(extra).spaces.find((s) => s.name === "cloud");

  it("is write_only when absent, and when unreadable", () => {
    expect(cloudAccessOf(cloud(""))).toBe("write_only");
    expect(cloudAccessOf(cloud("    cloud_access: read-write"))).toBe("write_only");
    expect(cloudAccessOf(cloud("    cloud_access: true"))).toBe("write_only");
    expect(cloudAccessOf(undefined)).toBe("write_only");
  });

  it("is read_write only when it says so exactly", () => {
    expect(cloudAccessOf(cloud("    cloud_access: read_write"))).toBe("read_write");
  });
});
