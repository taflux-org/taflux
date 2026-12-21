import { OPERATIONAL_NOTICES } from "@taflux/knowledge-store";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkLocales } from "../scripts/gen-i18n-types.mjs";
import { I18nProvider } from "../src/lib/i18n.js";
import { type OperationalNotice, OperationalNoticesPanel } from "../src/panels/OperationalNoticesPanel.js";
import { SettingsModal } from "../src/panels/SettingsModal.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «Betriebsmeldungen» (ADR 0065): what the server and the index service
 * noticed, for admins; «erledigt» per notice; the report for the developers,
 * copied or downloaded and passed on by the admin himself — the editor
 * sends nothing.
 */

afterEach(cleanup);

const NOTICES: OperationalNotice[] = [
  {
    reason: "ops_check_differs",
    severity: "error",
    first_at: "2026-11-28T10:00:00.000Z",
    last_at: "2026-11-29T10:00:00.000Z",
    count: 2,
    open: true,
    examples: [{ at: "2026-11-29T10:00:00.000Z", count: 1, params: { bundle: "brandschutz", count: 3 } }],
  },
  {
    reason: "ops_path_not_nfc",
    severity: "hint",
    first_at: "2026-11-27T10:00:00.000Z",
    last_at: "2026-11-27T10:00:00.000Z",
    count: 1,
    done_at: "2026-11-28T09:00:00.000Z",
    open: false,
    examples: [{ at: "2026-11-27T10:00:00.000Z", count: 1, params: {}, path: "brandschutz/über.md" }],
  },
];

function fake(open = 1) {
  return fakeAdapter((name, args) => {
    if (name === "list_operational_notices") {
      return {
        structuredContent: {
          notices: NOTICES,
          open,
          report: args.with_paths ? "report with paths" : "report",
        },
      };
    }
    if (name === "list_bundles") return { structuredContent: { bundles: [], admin: true, signed_in: true } };
    return { structuredContent: {} };
  });
}

describe("every operational notice the server can send", () => {
  it("has a text whose placeholders are exactly its values, and its severity a label", () => {
    const shapes = checkLocales().source.shapes;
    for (const [reason, n] of Object.entries(OPERATIONAL_NOTICES)) {
      const shape = shapes.get(`ops.${reason}`);
      expect(shape, `ops.${reason}`).toBeDefined();
      expect([...shape!.params].sort(), `ops.${reason}`).toEqual([...n.params].sort());
      expect(shapes.get(`ops.sev.${n.severity}`), n.severity).toBeDefined();
    }
  });
});

describe("the notices panel", () => {
  it("shows each notice in its words, marks one done, and offers the report to copy", async () => {
    const made = fake();
    const toasts: string[] = [];
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<OperationalNoticesPanel adapter={made.adapter} onToast={(m) => toasts.push(m)} />);
    const differs = await screen.findByTestId("opnotice-ops_check_differs");
    expect(differs.textContent).toContain("The rolling check found 3 notes in “brandschutz” differing from git.");
    expect(differs.textContent).toContain("Error in taflux");
    // A path the server left in is shown; a notice marked done has no button.
    const nfc = screen.getByTestId("opnotice-ops_path_not_nfc");
    expect(nfc.textContent).toContain("brandschutz/über.md");
    expect(nfc.querySelector("button")).toBeNull();

    fireEvent.click(differs.querySelector("button")!);
    await waitFor(() => expect(made.calls.some((c) => c.name === "mark_operational_notice_done")).toBe(true));
    expect(made.calls.find((c) => c.name === "mark_operational_notice_done")!.args).toEqual({
      reason: "ops_check_differs",
    });

    // The report: copied as it is; with paths only when asked for.
    expect((screen.getByLabelText("Report for the developers") as HTMLTextAreaElement).value).toBe("report");
    fireEvent.click(screen.getByText("Copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("report"));
    fireEvent.click(screen.getByText("Include the paths I may read"));
    await waitFor(() =>
      expect((screen.getByLabelText("Report for the developers") as HTMLTextAreaElement).value).toBe(
        "report with paths",
      ),
    );
    expect(made.calls.filter((c) => c.name === "list_operational_notices").at(-1)!.args).toEqual({ with_paths: true });
    // Nothing is sent anywhere: the panel calls no other tool.
    expect([...new Set(made.calls.map((c) => c.name))].sort()).toEqual([
      "list_operational_notices",
      "mark_operational_notice_done",
    ]);
  });
});

describe("the number of open notices in the settings", () => {
  function settings(admin: boolean, open: number) {
    const made = fakeAdapter((name) => {
      if (name === "list_bundles") return { structuredContent: { bundles: [], admin, signed_in: true } };
      if (name === "list_operational_notices") return { structuredContent: { notices: NOTICES, open, report: "" } };
      return { structuredContent: {} };
    });
    render(
      <I18nProvider locale="en-US">
        <SettingsModal
          adapter={made.adapter}
          initial="bundles"
          close={() => {}}
          locale="en-US"
          setLocale={() => {}}
          showCanonical={false}
          setShowCanonical={() => {}}
          onToast={() => {}}
          onChanged={() => {}}
          onOpenNote={() => {}}
          reloadKey={0}
        />
      </I18nProvider>,
    );
    return made;
  }

  it("shows an admin how many are open beside «Operational notices»", async () => {
    settings(true, 2);
    // A screen reader reads the sentence, the eye sees the digit: an
    // `aria-label` on the span was not read out.
    const said = await screen.findByText("2 open operational notices");
    expect(said.className).toBe("sr-only");
    const digit = said.parentElement?.querySelector('[aria-hidden="true"]');
    expect(digit?.textContent).toBe("2");
  });

  it("asks nothing and shows no number for someone who is no admin", async () => {
    const made = settings(false, 2);
    await waitFor(() => expect(made.calls.some((c) => c.name === "list_bundles")).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(made.calls.some((c) => c.name === "list_operational_notices")).toBe(false);
    expect(screen.queryByText("2 open operational notices")).toBeNull();
    expect(document.querySelector(".opnotice-count")).toBeNull();
  });
});
