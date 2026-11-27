import { describe, it, expect, afterEach } from "vitest";
import { createHash } from "node:crypto";

import {
  makeBundle,
  type Bundle,
  connectAs,
  REPO_MD,
  CONFIRMER,
} from "./helpers.js";

/**
 * Creating a section does not date its level; confirming it does.
 *
 * Otherwise every new note would be cloud-eligible immediately
 * (Betriebshandbuch §4b). This is only safe because "Save + Mark reviewed" sets
 * all three fields on the next act, so both halves are asserted together.
 */

const FILE = "inbox/probe.md";

let bundle: Bundle;
afterEach(async () => {
  await bundle?.cleanup();
});

describe("create, then Save + Mark reviewed", () => {
  it("leaves the level undated at creation and dates it on the confirming act", async () => {
    bundle = await makeBundle();
    // Confirming attributes the review to the operator, so it is named.
    await bundle.write("schema/repo.md", REPO_MD);
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "operator"]);
    const { client, close } = await connectAs(bundle.root, "human", {
      person: CONFIRMER,
    });
    try {
      const created = (await client.callTool({
        name: "create_section",
        arguments: {
          note_title: "",
          file: FILE,
          title: "Probe",
          body: "Ein Satz.",
          classification: "internal",
          type: "guideline",
        },
      })) as { isError?: boolean; structuredContent?: Record<string, unknown> };
      expect(created.isError).not.toBe(true);

      const madeState = created.structuredContent?.["state"] as Record<
        string,
        unknown
      >;
      // Trust is derived since taflux-okf/1 (was a stored `state.trust`).
      const madeDerived = created.structuredContent?.["derived"] as Record<
        string,
        unknown
      >;
      expect(madeDerived["trust"]).toBe("unconfirmed");
      expect(madeState["classification_confirmed_at"]).toBeUndefined();

      // "Save + Mark reviewed" — one act, and it must reach the content and
      // the level together.
      const confirmed = (await client.callTool({
        name: "write_section",
        arguments: {
          file: created.structuredContent?.["file"],
          section_id: created.structuredContent?.["section_id"],
          body: "Ein Satz, geprueft.",
          // The editor shows the level next to the button; this act settles
          // it as shown (confirm_section asks for seen_classification, E8).
          confirm: true,
        },
      })) as { isError?: boolean; structuredContent?: Record<string, unknown> };
      expect(confirmed.isError).not.toBe(true);

      const state = confirmed.structuredContent?.["state"] as {
        classification_confirmed_at?: string;
        verified?: { by: string; at: string; hash: string }[];
      };
      const derived = confirmed.structuredContent?.["derived"] as Record<
        string,
        string
      >;
      expect(derived["trust"]).toBe("confirmed");
      expect(state.classification_confirmed_at).toBeTruthy();
      // Before taflux-okf/1: `last_reviewed` (today) and `reviewed_body_hash`.
      // Both now live in one `verified` entry: who, when (today), which text.
      const entry = state.verified!.at(-1)!;
      expect(entry.by).toBe("human:mmuster");
      expect(entry.at.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
      // Anchored to the text being saved, not to the text that was there.
      expect(entry.hash).toBe(
        "sha256:" +
          createHash("sha256").update("Ein Satz, geprueft.").digest("hex"),
      );
    } finally {
      await close();
    }
  });
});
