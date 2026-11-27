import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import {
  ERROR_REASONS,
  TREE_FINDING_REASONS,
  REVIEW_REASONS,
} from "@taflux/knowledge-store";
import { checkLocales } from "../scripts/gen-i18n-types.mjs";
import { I18nProvider, makeI18n } from "../src/lib/i18n.js";
import { errorReason, type ReviewItem } from "../src/lib/adapter.js";
import { BundleTree } from "../src/panels/BundleTree.js";
import { reviewReasonText } from "../src/panels/NotePanel.js";
import { fakeAdapter } from "./helpers.js";

/**
 * Server messages in the interface language. The server names a message with
 * an identifier and its values next to the English text (`reasons.ts` in the
 * knowledge store); the editor has one text per identifier. The English text
 * stays what the model reads, and is the fallback for an identifier this
 * build does not know.
 */

afterEach(cleanup);

const shapes = checkLocales().source.shapes;
const en = makeI18n("en-US");
const de = makeI18n("de-CH");

describe("every identifier the server can send", () => {
  it("has a text whose placeholders are exactly its values", () => {
    const registries = { ...ERROR_REASONS, ...TREE_FINDING_REASONS };
    for (const [reason, params] of Object.entries(registries)) {
      const shape = shapes.get(`srv.${reason}`);
      expect(shape, `srv.${reason}`).toBeDefined();
      expect([...shape!.params].sort(), `srv.${reason}`).toEqual(
        [...params].sort(),
      );
    }
  });

  it("including why a section is up for review", () => {
    for (const reason of REVIEW_REASONS) {
      const shape = shapes.get(`rq.${reason}`);
      expect(shape, `rq.${reason}`).toBeDefined();
      expect([...shape!.params]).toEqual(
        reason === "proposal" ? ["changes"] : [],
      );
    }
  });
});

describe("serverMessage", () => {
  const failed = (error: Record<string, unknown>, text = "error (x): y") => ({
    isError: true,
    content: [{ type: "text", text }],
    structuredContent: { error },
  });

  it("translates a known identifier and fills in its values", () => {
    const res = failed({
      code: "write_rule_violation",
      reason: "tree_no_bundle",
      params: { file: "a.md" },
      message: 'bundle: "a.md" is in no bundle. …',
    });
    expect(de.serverMessage(res, "fallback")).toBe(
      "«a.md» liegt in keinem Bundle. Nichts sagt, wer es lesen darf, also erreicht es keinen Index und keinen Export. Für seinen Ordner ein Bundle anlegen oder es in eines verschieben.",
    );
  });

  it("shows the English message for an identifier it does not know", () => {
    const res = failed({ reason: "from_a_newer_server", message: "english" });
    expect(de.serverMessage(res, "fallback")).toBe("english");
  });

  it("shows the message without the code prefix the model reads", () => {
    const res = failed({ code: "write_rule_violation", message: "english" });
    expect(en.serverMessage(res, "fallback")).toBe("english");
  });

  it("falls back to the text, then to the local fallback", () => {
    expect(
      en.serverMessage(
        { content: [{ type: "text", text: "plain" }] },
        "fallback",
      ),
    ).toBe("plain");
    expect(en.serverMessage({ content: [] }, "fallback")).toBe("fallback");
  });

  it("errorReason reads the identifier, and nothing when there is none", () => {
    expect(errorReason(failed({ reason: "operator_missing" }))).toBe(
      "operator_missing",
    );
    expect(errorReason(failed({ message: "…set_operator…" }))).toBeUndefined();
  });
});

describe("tree-shape findings", () => {
  it("are shown in the interface language, with the root named in it", async () => {
    const { adapter } = fakeAdapter((name) =>
      name === "list_bundles"
        ? {
            structuredContent: {
              bundles: [],
              plain_folders: [],
              warnings: ['bundle: "bundles/a" is a bundle inside …'],
              findings: [
                {
                  reason: "tree_nested",
                  params: { path: "bundles/a", outer: "" },
                  message: 'bundle: "bundles/a" is a bundle inside …',
                },
              ],
            },
          }
        : { structuredContent: {} },
    );
    render(
      <I18nProvider locale="de-CH">
        <BundleTree
          adapter={adapter}
          activeFile={null}
          onOpen={() => {}}
          onFileInbox={() => {}}
          onMutated={() => {}}
          onToast={() => {}}
          reloadKey={0}
        />
      </I18nProvider>,
    );
    await waitFor(() =>
      screen.getByText(
        /«bundles\/a» ist ein Bundle im Bundle unter «\(Repository-Wurzel\)»/,
      ),
    );
    expect(screen.queryByText(/is a bundle inside/)).toBeNull();
  });
});

describe("why a section is up for review", () => {
  const item = (over: Partial<ReviewItem>): ReviewItem => ({
    file: "a.md",
    section_id: "sec-000001",
    title: "A",
    validity: "current",
    trust: "unconfirmed",
    reason: "english from the server",
    ...over,
  });

  it("is translated from its identifier", () => {
    expect(reviewReasonText(item({ reason_code: "never" }), de)).toBe(
      "noch nie von einem Menschen bestätigt",
    );
  });

  it("names a proposal's axis and value in the interface language", () => {
    const asked = item({
      reason_code: "proposal",
      proposed_changes: [
        { key: "classification", to: "secret", at: "2026-09-01" },
        // `validity` (was `status` before taflux-okf/1).
        { key: "validity", to: "superseded", at: "2026-09-01" },
      ],
    });
    expect(reviewReasonText(asked, de)).toBe(
      "ein Agent möchte ändern: klassifizierung → geheim, gültigkeit → abgelöst",
    );
  });

  it("keeps the server's English where the server sends no identifier", () => {
    expect(reviewReasonText(item({}), de)).toBe("english from the server");
  });
});
