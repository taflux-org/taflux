import { describe, it, expect, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ContradictionsPanel } from "../src/panels/ContradictionsPanel.js";
import { I18nProvider } from "../src/lib/i18n.js";
import { fakeAdapter } from "./helpers.js";

/**
 * The admin's list «Contradictions» (ADR 0037, 2026-11-23), under «Index
 * and import» → «?». What the server answers (`list_open_contradictions`)
 * is shown as it comes: the pairs nobody can resolve first, with what would
 * let a group, then those a group can resolve; an end the admin may not
 * read only by its bundle.
 */

afterEach(() => cleanup());

const PAIRS = [
  {
    bundles: ["brandschutz", "projekte/projekt-b"],
    count: 1,
    resolvers: [],
    hints: [
      { group: "projekt-b", bundle: "brandschutz", missing: ["maintainer", "confirmer"] },
      { group: "sicherheit", bundle: "projekte/projekt-b", missing: ["reader", "maintainer", "confirmer"] },
    ],
    scope_local_possible: true,
    items: [
      {
        a: { bundle: "projekte/projekt-b" },
        b: {
          bundle: "brandschutz",
          file: "brandschutz/fluchtwege.md",
          section_id: "sec-99d274",
          title: "Länge der Fluchtwege",
        },
      },
    ],
  },
  {
    bundles: ["personal"],
    count: 2,
    resolvers: ["geschaeftsleitung"],
    items: [],
  },
];

function show(admin: boolean | undefined, answer = { pairs: PAIRS }) {
  const made = fakeAdapter((name) =>
    name === "list_open_contradictions"
      ? { structuredContent: answer }
      : { structuredContent: {} },
  );
  const opened: { file: string; id?: string }[] = [];
  let roles = 0;
  render(
    <I18nProvider locale="de-CH">
      <ContradictionsPanel
        adapter={made.adapter}
        admin={admin}
        onOpenNote={(file, id) => opened.push({ file, ...(id ? { id } : {}) })}
        onOpenRoles={() => roles++}
      />
    </I18nProvider>,
  );
  return { ...made, opened, roles: () => roles };
}

describe("the admin's list «Widersprüche»", () => {
  it("first the pairs nobody can resolve, with what would let a group, then the rest", async () => {
    const s = show(true);
    const stuck = await screen.findByTestId("oc-stuck");
    expect(stuck.textContent).toContain("brandschutz ↔ projekte/projekt-b");
    expect(stuck.textContent).toContain("1 offener Widerspruch");
    expect(stuck.textContent).toContain("Keine Gruppe allein hat alle nötigen Rechte");
    expect(stuck.textContent).toContain(
      "Gruppe «projekt-b» in «brandschutz» ergänzen als: ändernd, bestätigend.",
    );
    expect(stuck.textContent).toContain(
      "Gruppe «sicherheit» in «projekte/projekt-b» ergänzen als: lesend, ändernd, bestätigend.",
    );
    expect(stuck.textContent).toContain("gilt nur in diesem Bundle");
    // An end the admin may not read: only its bundle.
    expect(stuck.textContent).toContain(
      "ein Abschnitt in «projekte/projekt-b», den du nicht lesen darfst",
    );
    const solvable = screen.getByTestId("oc-solvable");
    expect(solvable.textContent).toContain("personal: 2 offene Widersprüche.");
    expect(solvable.textContent).toContain("Auflösen kann die Gruppe geschaeftsleitung.");
    // Stuck before solvable.
    expect(
      stuck.compareDocumentPosition(solvable) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Länge der Fluchtwege" }));
    expect(s.opened).toEqual([{ file: "brandschutz/fluchtwege.md", id: "sec-99d274" }]);
    fireEvent.click(screen.getByRole("button", { name: "Zu «Rollen je Bundle»" }));
    expect(s.roles()).toBe(1);
  });

  it("says when there are none", async () => {
    show(true, { pairs: [] });
    expect(await screen.findByText("Keine offenen Widersprüche.")).toBeTruthy();
  });

  it("asks nothing for someone who is not an admin, and says why", async () => {
    const s = show(false);
    expect(await screen.findByText(/Nur für admin/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(s.calls.some((c) => c.name === "list_open_contradictions")).toBe(false);
  });

  it("shows the server's refusal", async () => {
    const made = fakeAdapter(() => ({
      isError: true,
      text: "not ready",
      structuredContent: { error: { reason: "directory_unavailable" } },
    }));
    render(
      <I18nProvider locale="de-CH">
        <ContradictionsPanel adapter={made.adapter} admin={true} />
      </I18nProvider>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() =>
      expect(made.calls.map((c) => c.name)).toEqual(["list_open_contradictions"]),
    );
  });
});
