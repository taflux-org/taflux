import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { App } from "../src/App.js";
import { loadLocale } from "../src/lib/preferences.js";
import { fakeAdapter } from "./helpers.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** Enough of a backend for the shell to render: every list is empty. */
function emptyBackend() {
  return fakeAdapter(() => ({
    structuredContent: {
      notes: [],
      items: [],
      inbox: [],
      withheld_imports: 0,
      relations: [],
      pending: [],
      bundles: [],
    },
  }));
}

function languageButton(): HTMLElement {
  return screen.getByRole("button", {
    name: /^(Sprache|Language|Lingua|Langue)$/,
  });
}

describe("the language switch in the header", () => {
  // A menu since 2026-11-14; until then the button stepped DE → IT → FR →
  // EN → DE, so reaching one language meant passing the others.
  it("is a menu: the national languages, then English, each named in itself", async () => {
    const { adapter } = emptyBackend();
    render(<App adapter={withFindSections(adapter)} initialLocale="de-CH" />);
    await screen.findByRole("button", { name: "Einstellungen" });
    expect(languageButton().textContent).toBe("DE");
    fireEvent.click(languageButton());
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((x) => x.textContent)).toEqual([
      "Deutsch (Schweiz)DE",
      "Italiano (Svizzera)IT",
      "Français (Suisse)FR",
      "English (United States)EN",
    ]);
    expect(items[0]!.getAttribute("aria-checked")).toBe("true");
    // Straight to French, past Italian; the interface follows, and the
    // choice is remembered under the old key.
    fireEvent.click(items[2]!);
    expect(
      await screen.findByRole("button", { name: "Paramètres" }),
    ).toBeTruthy();
    expect(languageButton().textContent).toBe("FR");
    expect(window.localStorage.getItem("taflux.locale")).toBe("fr-CH");
    expect(document.documentElement.lang).toBe("fr-CH");
  });
});

describe("the language setting", () => {
  it("names every language in that language", async () => {
    const { adapter } = emptyBackend();
    render(<App adapter={withFindSections(adapter)} initialLocale="fr-CH" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paramètres" }));
    fireEvent.click(screen.getByRole("button", { name: "Langue et région" }));
    const select = screen.getByRole("combobox", {
      name: "Langue",
    }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "Deutsch (Schweiz)",
      "English (United States)",
      "Italiano (Svizzera)",
      "Français (Suisse)",
    ]);
    fireEvent.change(select, { target: { value: "it-CH" } });
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Lingua e regione" }),
      ).toBeTruthy(),
    );
  });
});

describe("the stored language", () => {
  it("opens in a stored Italian or French choice", async () => {
    window.localStorage.setItem("taflux.locale", "it-CH");
    const { adapter } = emptyBackend();
    render(<App adapter={withFindSections(adapter)} />);
    expect(
      await screen.findByRole("button", { name: "Impostazioni" }),
    ).toBeTruthy();
  });

  it("falls back to the default for a value it does not know", async () => {
    // This used to be cast unchecked, and makeI18n threw on the first render.
    window.localStorage.setItem("taflux.locale", "fr-FR");
    expect(loadLocale()).toBeNull();
    const { adapter } = emptyBackend();
    render(<App adapter={withFindSections(adapter)} />);
    expect(
      await screen.findByRole("button", { name: "Einstellungen" }),
    ).toBeTruthy();
  });
});

describe("every language", () => {
  it.each(["de-CH", "en-US", "it-CH", "fr-CH"] as const)(
    "%s renders the shell and the settings without an unfilled placeholder",
    async (locale) => {
      const { adapter } = emptyBackend();
      render(<App adapter={withFindSections(adapter)} initialLocale={locale} />);
      await waitFor(() => expect(document.body.textContent).not.toBe(""));
      const settings = {
        "de-CH": "Einstellungen",
        "en-US": "Settings",
        "it-CH": "Impostazioni",
        "fr-CH": "Paramètres",
      }[locale];
      fireEvent.click(screen.getByRole("button", { name: settings }));
      await screen.findByRole("dialog");
      expect(document.body.innerHTML).not.toMatch(/\{[A-Za-z]+\}/);
    },
  );
});
