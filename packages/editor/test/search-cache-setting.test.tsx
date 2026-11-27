import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { SettingsModal } from "../src/panels/SettingsModal.js";
import { fakeAdapter } from "./helpers.js";
import { I18nProvider } from "../src/lib/i18n.js";
import {
  cachedSearch,
  keepSearch,
  searchCacheSize,
} from "../src/lib/search-cache.js";
import { loadSearchCacheMinutes } from "../src/lib/preferences.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * The cache of the search by meaning in the settings (decided 2026-11-24):
 * where it is and when it is dropped, «Clear now», and how long an answer
 * counts (default one hour, 0 off).
 */

function open() {
  const fake = fakeAdapter((name) => {
    if (name === "list_bundles")
      return {
        structuredContent: {
          bundles: [],
          plain_folders: [],
          groups: [],
          warnings: [],
          findings: [],
          admin: false,
          signed_in: true,
        },
      };
    return { structuredContent: {} };
  });
  const toasts: string[] = [];
  keepSearch(fake.adapter, "a", 1, 60_000);
  keepSearch(fake.adapter, "b", 2, 60_000);
  render(
    <I18nProvider locale="de-CH">
      <SettingsModal
        adapter={fake.adapter}
        initial="find"
        close={() => {}}
        locale="de-CH"
        onFileInbox={() => {}}
        setLocale={() => {}}
        showCanonical={false}
        setShowCanonical={() => {}}
        onToast={(m) => toasts.push(m)}
        onChanged={() => {}}
        onOpenNote={() => {}}
        reloadKey={0}
      />
    </I18nProvider>,
  );
  return { adapter: fake.adapter, toasts };
}

describe("the search cache in the settings", () => {
  it("says where it is and how it is dropped, and «Jetzt leeren» empties it", async () => {
    const { adapter, toasts } = open();
    await screen.findByText("Zwischenspeicher der Suche");
    expect(screen.getByText(/Arbeitsspeicher dieses Browser-Tabs/)).toBeTruthy();
    expect(screen.getByTestId("search-cache-count").textContent).toContain("2 Antworten");
    fireEvent.click(screen.getByRole("button", { name: "Jetzt leeren" }));
    // Both halves: the store is empty, and the person is told.
    expect(searchCacheSize(adapter)).toBe(0);
    expect(toasts).toEqual(["Zwischenspeicher der Suche geleert."]);
    expect(screen.getByTestId("search-cache-count").textContent).toContain("0 Antworten");
  });

  it("the duration: one hour by default, kept per browser, 0 turns it off", async () => {
    expect(loadSearchCacheMinutes()).toBe(60);
    open();
    const input = (await screen.findByLabelText("Dauer in Minuten")) as HTMLInputElement;
    expect(input.value).toBe("60");
    fireEvent.change(input, { target: { value: "5" } });
    expect(loadSearchCacheMinutes()).toBe(5);
    fireEvent.change(input, { target: { value: "0" } });
    expect(loadSearchCacheMinutes()).toBe(0);
    expect(input.value).toBe("0");
  });
});

describe("the store itself", () => {
  it("keeps an answer until it is older than the duration; keeps nothing at 0", () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    keepSearch(adapter, "k", "v", 1000, 0);
    expect(cachedSearch(adapter, "k", 1000, 1000)).toBe("v");
    expect(cachedSearch(adapter, "k", 1000, 1001)).toBeUndefined();
    keepSearch(adapter, "k", "v", 0, 0);
    expect(searchCacheSize(adapter)).toBe(0);
  });

  it("one store per connection", () => {
    const one = fakeAdapter(() => ({ structuredContent: {} })).adapter;
    const two = fakeAdapter(() => ({ structuredContent: {} })).adapter;
    keepSearch(one, "k", "v", 1000);
    expect(cachedSearch(two, "k", 1000)).toBeUndefined();
  });
});
