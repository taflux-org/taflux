import { CATALOG_LAYOUT } from "@taflux/retrieval";
import { describe, expect, it } from "vitest";

import { reviewFactsOfFile } from "../src/operations/review-queue.js";
import { confirmedBy, noteText } from "./helpers.js";

/**
 * The directory stores the review facts of every section (layout 4,
 * Schritt 10). They are worked out by `reviewFactsOfFile`. If
 * that changes what it gives for a file, the rows already stored are wrong
 * and nothing notices: the comparison with git sees the same files. Only
 * a new `CATALOG_LAYOUT` makes the index service read every file again.
 *
 * So this test holds what it gives for one section of every kind. When it
 * fails because the review facts were changed on purpose: raise
 * `CATALOG_LAYOUT` (retrieval catalog.ts) and write the new facts and the
 * new layout here. («Neu einlesen» also repairs an existing directory.)
 *
 * Layout 7 (ADR 0038) added a column (`last_valid_at`) for the
 * review cycle; the facts below did not change with it (6 before).
 * Layout 8 (ADR 0047, E2) added a column (`links.approval`)
 * for the approval of an exception; the facts did not change with it
 * either (7 before; docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7).
 * Layout 9 (ADR 0049): `scope` is the bundle's only, a
 * section's own no longer counts; the facts did not change with it (8
 * before).
 * Layout 10 (ADR 0097, ADR 0099): another header key and shorter ids. This
 * test cannot see such a change, because its note is written by the current
 * code; `index-format.test.ts` holds a note as fixed text for that.
 * Layout 11 (ADR 0133) added two columns for agents (`notes.fingerprint`,
 * `notes.agent_sources`); the facts did not change with it (10 before).
 */

const NOTE = noteText({
  title: "Prüfgründe",
  body: [
    "## Nie {#sec-8a0001}\n\nNie.",
    "## Vorschlag {#sec-8a0002}\n\nVorschlag.",
    "## Import {#sec-8a0003}\n\nImport.",
    "## Offen {#sec-8a0004}\n\nOffen.",
    "## Anders {#sec-8a0005}\n\nAnders.",
    "## Kante {#sec-8a0006}\n\nKante.",
    "## Gut {#sec-8a0007}\n\nGut.",
    "## Alt {#sec-8a0008}\n\nAlt.",
    "## Gesperrt {#sec-8a0009}\n\nGesperrt.",
  ].join("\n\n"),
  sections: [
    { id: "sec-8a0001" },
    {
      id: "sec-8a0002",
      classification_confirmed_at: "2026-10-01T09:00:00Z",
      verified: [confirmedBy("Vorschlag.")],
      proposed_changes: [
        { key: "classification", from: "internal", to: "confidential", reason: "Löhne", at: "2026-10-02T09:00:00Z" },
      ],
    },
    { id: "sec-8a0003", origin: "import" },
    {
      id: "sec-8a0004",
      verified: [confirmedBy("Offen.")],
      reopened: { at: "2026-08-01T00:00:00Z", reason: "interval" },
    },
    { id: "sec-8a0005", verified: [confirmedBy("Früher.")] },
    { id: "sec-8a0006", edges: [{ type: "ausnahme_zu", to: "sec-8a0001", state: "proposed" }] },
    { id: "sec-8a0007", classification_confirmed_at: "2026-10-01T09:00:00Z", verified: [confirmedBy("Gut.")] },
    { id: "sec-8a0008", validity: "retired" },
    { id: "sec-8a0009", quarantine: { by: "portal", at: "2026-11-01T00:00:00Z", token: "t-8a0009" } },
  ],
});

describe("the review facts the directory stores", () => {
  it("are what they were when CATALOG_LAYOUT was set; else raise it", () => {
    const facts = Object.fromEntries(reviewFactsOfFile(NOTE));
    const hint =
      "reviewFactsOfFile gives other facts than the directory stores: raise " +
      "CATALOG_LAYOUT (retrieval catalog.ts) so the index service reads every " +
      "file again, then update this test";
    expect({ layout: CATALOG_LAYOUT, facts }, hint).toMatchInlineSnapshot(`
      {
        "facts": {
          "sec-8a0001": {
            "pending": false,
            "tier": "recommended",
            "title": "Nie",
            "trust": "unconfirmed",
            "validity": "current",
          },
          "sec-8a0002": {
            "classification_confirmed_at": "2026-10-01T09:00:00Z",
            "last_reviewed": "2026-07-13T00:00:00Z",
            "pending": false,
            "proposed_changes": [
              {
                "at": "2026-10-02T09:00:00Z",
                "from": "internal",
                "key": "classification",
                "reason": "Löhne",
                "to": "confidential",
              },
            ],
            "tier": "recommended",
            "title": "Vorschlag",
            "trust": "confirmed",
            "validity": "current",
          },
          "sec-8a0003": {
            "origin": "import",
            "pending": false,
            "tier": "recommended",
            "title": "Import",
            "trust": "unconfirmed",
            "validity": "current",
          },
          "sec-8a0004": {
            "last_reviewed": "2026-07-13T00:00:00Z",
            "pending": false,
            "reopened": {
              "at": "2026-08-01T00:00:00Z",
              "reason": "interval",
            },
            "tier": "recommended",
            "title": "Offen",
            "trust": "unconfirmed",
            "validity": "current",
          },
          "sec-8a0005": {
            "last_reviewed": "2026-07-13T00:00:00Z",
            "pending": false,
            "tier": "recommended",
            "title": "Anders",
            "trust": "confirmed_other_text",
            "validity": "current",
          },
          "sec-8a0006": {
            "pending": true,
            "tier": "recommended",
            "title": "Kante",
            "trust": "unconfirmed",
            "validity": "current",
          },
          "sec-8a0007": {
            "classification_confirmed_at": "2026-10-01T09:00:00Z",
            "last_reviewed": "2026-07-13T00:00:00Z",
            "pending": false,
            "tier": "recommended",
            "title": "Gut",
            "trust": "confirmed",
            "validity": "current",
          },
        },
        "layout": 11,
      }
    `);
  });
});
