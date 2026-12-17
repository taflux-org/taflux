import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "../src/lib/i18n.js";
import { type SettingsCategory, SettingsModal } from "../src/panels/SettingsModal.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * The settings and the roles (ADR 0014): the settings
 * are also an overview, so what the person may not do stays visible and is
 * greyed out, with the reason. Only what would tell something about
 * bundles the person may not read is left out — and that the server
 * already does not send: an admin sees such a bundle without a count of
 * its notes. The log of deliveries holds everyone's queries: admins only.
 */

const ADMIN_ONLY = "Nur für admin (Eintrag admins in schema/repo.md).";

function open(cat: SettingsCategory, admin: boolean) {
  const fake = fakeAdapter((name) => {
    if (name === "list_bundles")
      return {
        structuredContent: {
          bundles: [
            {
              path: "brandschutz",
              bundle_id: "bnd_000004",
              readers: ["everyone"],
              readers_declared: true,
              includes: [],
              notes: 3,
              notes_in_subtree: 3,
              depth: 1,
              readable: true,
              may_change: false,
              may_confirm: false,
            },
            ...(admin
              ? [
                  {
                    path: "personal",
                    bundle_id: "bnd_000009",
                    readers: ["geschaeftsleitung"],
                    readers_declared: true,
                    includes: [],
                    depth: 1,
                    readable: false,
                    may_change: false,
                    may_confirm: false,
                  },
                ]
              : []),
          ],
          plain_folders: [],
          groups: [],
          warnings: [],
          findings: [],
          admin,
          signed_in: true,
        },
      };
    if (name === "get_accountability")
      return {
        structuredContent: {
          git_author: "pseudonym",
          audit_person: "never",
          audit_person_retention_months: 12,
        },
      };
    if (name === "list_vocabulary")
      return {
        structuredContent: {
          terms: [
            {
              kind: "type",
              term: "policy",
              synonyms: [],
              usage: 3,
            },
          ],
        },
      };
    if (name === "list_inbox") return { structuredContent: { inbox: [] } };
    if (name === "list_deliveries") return { structuredContent: { deliveries: [], available: true } };
    return { structuredContent: {} };
  });
  render(
    <I18nProvider locale="de-CH">
      <SettingsModal
        adapter={fake.adapter}
        initial={cat}
        close={() => {}}
        locale="de-CH"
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
  return fake;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("settings for someone who is no admin", () => {
  it("bundles: «+ Neues Bundle» greyed out, with the reason; a row without a role has no menu", async () => {
    open("bundles", false);
    await screen.findByText("brandschutz");
    await waitFor(() => expect(button("+ Neues Bundle").disabled).toBe(true));
    expect(button("+ Neues Bundle").title).toBe(ADMIN_ONLY);
    // The menu «…» shows only what the person may do at that row
    // (docs/graveyard/entwurf/ordner-verwalten.md#tfx-5944f4d): here nothing.
    expect(screen.queryByRole("button", { name: "Aktionen für «brandschutz»" })).toBeNull();
  });

  it("import and index: rebuilding and resetting greyed out; importing too without the role maintainer", async () => {
    open("index", false);
    await waitFor(() => expect(button(/Index neu bauen/).disabled).toBe(true));
    expect(button(/Index neu bauen/).title).toBe(ADMIN_ONLY);
    expect(button(/zurücksetzen/i).disabled).toBe(true);
    expect(button("Importieren").disabled).toBe(true);
  });

  it("vocabulary: changing is greyed out, the list stays", async () => {
    open("kinds", false);
    await screen.findByText("policy");
    await waitFor(() => expect(button(/zusammenführen/).disabled).toBe(true));
    expect(button(/zusammenführen/).title).toBe(ADMIN_ONLY);
  });

  it("accountability: shown, not changeable", async () => {
    open("accountability", false);
    await waitFor(() => expect((screen.getAllByRole("combobox")[0] as HTMLSelectElement).disabled).toBe(true));
    // Every field greyed out, and nothing to save: the form has no «Save»
    // of its own, and the bar of the dialog comes only for an admin.
    for (const c of screen.getAllByRole("combobox")) expect((c as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByRole("spinbutton") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Speichern/ })).toBeNull();
  });

  it("deliveries: not even asked for; the page says why", async () => {
    const { calls } = open("delivery", false);
    await screen.findByText(/enthält die Suchanfragen aller Personen/);
    expect(calls.some((c) => c.name === "list_deliveries")).toBe(false);
  });
});

describe("settings for an admin", () => {
  it("a bundle he may not read is shown without a count of its notes", async () => {
    open("bundles", true);
    await screen.findByText("personal");
    // The row of the common folder tree (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988).
    const row = screen.getByText("personal").closest(".ftv-row")!;
    expect(row.querySelector(".ns-count")!.textContent).toBe("—");
    await waitFor(() => expect(button("+ Neues Bundle").disabled).toBe(false));
    // The admin manages the bundle; a subfolder in it is its maintainers'
    // — and he may not even read it.
    fireEvent.click(button("Aktionen für «personal»"));
    await screen.findAllByRole("menuitem");
    const entries = screen.getAllByRole("menuitem").map((m) => m.textContent);
    expect(entries).toEqual(["Umbenennen…", "Löschen", "Prüfen…", "Rollen…"]);
  });

  it("deliveries are shown", async () => {
    const { calls } = open("delivery", true);
    await waitFor(() => expect(calls.some((c) => c.name === "list_deliveries")).toBe(true));
  });
});
