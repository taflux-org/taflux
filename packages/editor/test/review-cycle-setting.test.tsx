import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { SettingsModal } from "../src/panels/SettingsModal.js";
import { fakeAdapter } from "./helpers.js";
import { I18nProvider } from "../src/lib/i18n.js";

afterEach(() => cleanup());

/**
 * The rolling review cycle in the settings («Prüfrhythmus», 2026-11-19,
 * ADR 0023). Until then the tool `run_review_cycle` existed, but nobody
 * could use it: it is offered to the editor's server only, and the editor
 * had no place for it. Now an admin sees a preview and can run it.
 */

function open(admin: boolean, wouldReopen: number) {
  let ran = false;
  const fake = fakeAdapter((name, args) => {
    if (name === "list_bundles")
      return {
        structuredContent: {
          bundles: [],
          plain_folders: [],
          groups: [],
          warnings: [],
          findings: [],
          admin,
          signed_in: true,
        },
      };
    if (name === "list_vocabulary") return { structuredContent: { terms: [] } };
    if (name === "run_review_cycle") {
      if (args["dry_run"] === false) ran = true;
      return {
        structuredContent: {
          due: [{}, {}, {}],
          reopened: Array.from({ length: wouldReopen }, () => ({})),
          bundles: [
            { bundle: "vorlagen", open: 8, due: 3, selected: wouldReopen },
          ],
          cap: 10,
          dry_run: args["dry_run"] === true,
          commits: [],
        },
      };
    }
    return { structuredContent: {} };
  });
  const changed: number[] = [];
  render(
    <I18nProvider locale="de-CH">
      <SettingsModal
        adapter={fake.adapter}
        initial="review"
        close={() => {}}
        locale="de-CH"
        onFileInbox={() => {}}
        setLocale={() => {}}
        showCanonical={false}
        setShowCanonical={() => {}}
        onToast={() => {}}
        onChanged={() => changed.push(1)}
        onOpenNote={() => {}}
        reloadKey={0}
      />
    </I18nProvider>,
  );
  return { fake, changed, ran: () => ran };
}

const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;

describe("the review cycle in the settings", () => {
  it("an admin: preview first (writes nothing), then «run now»", async () => {
    const { fake, changed, ran } = open(true, 2);
    await screen.findByText("Rollierender Prüfzyklus");
    // Nothing to run before a preview.
    expect(button("Jetzt laufen lassen").disabled).toBe(true);

    fireEvent.click(button("Vorschau"));
    await screen.findByTestId("cycle-preview");
    expect(screen.getByTestId("cycle-preview").textContent).toBe(
      "2 von 3 überfälligen Abschnitten würden geöffnet (höchstens 10 offen je Bundle).",
    );
    expect(screen.getByText("vorlagen")).toBeTruthy();
    expect(ran()).toBe(false);
    expect(fake.calls.find((c) => c.name === "run_review_cycle")?.args).toEqual(
      { dry_run: true },
    );

    fireEvent.click(button("Jetzt laufen lassen"));
    await waitFor(() => expect(ran()).toBe(true));
    await waitFor(() => expect(changed).toEqual([1]));
  });

  it("a preview that would reopen nothing leaves «run now» off", async () => {
    open(true, 0);
    await screen.findByText("Rollierender Prüfzyklus");
    fireEvent.click(button("Vorschau"));
    await screen.findByTestId("cycle-preview");
    expect(button("Jetzt laufen lassen").disabled).toBe(true);
  });

  it("someone who is no admin sees what it is, and that it is the admin's", async () => {
    const { fake } = open(false, 2);
    await screen.findByText("Rollierender Prüfzyklus");
    expect(
      screen.getByText("Nur für admin (Eintrag admins in schema/repo.md)."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Vorschau" })).toBeNull();
    expect(fake.calls.some((c) => c.name === "run_review_cycle")).toBe(false);
  });
});
