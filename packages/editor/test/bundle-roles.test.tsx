import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { BundleRoles } from "../src/panels/BundleRoles.js";
import { I18nProvider } from "../src/lib/i18n.js";
import { BundlePicker, offeredOf } from "../src/panels/BundlePicker.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * «Rollen je Bundle» in the settings (ADR 0014, 2026-11-18): every person
 * sees who may read, change and confirm; only an admin changes it, through
 * `set_bundle_roles`. The four-eyes principle is switched in the same
 * dialog (ADR 0019). Until 2026-11-18 it was shown disabled with «noch
 * nicht umgesetzt», because it was stored without effect.
 */

const BUNDLES = [
  {
    path: "brandschutz",
    bundle_id: "bnd_000004",
    readers: ["everyone"],
    readers_declared: true,
    maintainers: ["sicherheit"],
    confirmers: ["sicherheit", "geschaeftsleitung"],
    confirmers_declared: true,
    four_eyes: false,
    readable: true,
    may_change: true,
    may_confirm: true,
  },
  {
    path: "grundlagen",
    bundle_id: "bnd_000001",
    readers: ["everyone"],
    readers_declared: true,
    maintainers: ["geschaeftsleitung"],
    confirmers: ["geschaeftsleitung"],
    confirmers_declared: false,
    four_eyes: true,
    readable: true,
    may_change: false,
    may_confirm: false,
  },
];

function open(admin: boolean) {
  const toasts: string[] = [];
  const fake = fakeAdapter((name) => {
    if (name === "list_bundles")
      return {
        structuredContent: {
          bundles: BUNDLES,
          groups: ["geschaeftsleitung", "sicherheit"],
          admin,
        },
      };
    if (name === "set_bundle_roles")
      return { structuredContent: { path: "grundlagen", commit: "abc" } };
    return { structuredContent: {} };
  });
  render(
    <I18nProvider locale="de-CH">
      <BundleRoles
        adapter={fake.adapter}
        onToast={(m) => toasts.push(m)}
        onChanged={() => {}}
      />
    </I18nProvider>,
  );
  return { ...fake, toasts };
}

describe("roles per bundle in the settings", () => {
  it("shows readers, maintainers and confirmers; «wie maintainers» without a list of its own", async () => {
    open(false);
    await screen.findByText("wie maintainers");
    const row = document.querySelector('tr[data-bundle="grundlagen"]')!;
    expect(row.textContent).toContain("geschaeftsleitung");
    expect(row.textContent).toContain("wie maintainers");
    const bs = document.querySelector('tr[data-bundle="brandschutz"]')!;
    expect(bs.textContent).toContain("sicherheit, geschaeftsleitung");
  });

  it("the four-eyes setting is shown in the table, with what it means", async () => {
    open(true);
    const boxes = await screen.findAllByRole("checkbox", {
      name: /Vier-Augen-Prinzip/,
    });
    expect(boxes).toHaveLength(2);
    for (const b of boxes) {
      // In the table only shown; it is switched in the dialog.
      expect((b as HTMLInputElement).disabled).toBe(true);
      expect(b.getAttribute("title")).toMatch(/zuletzt geändert/);
      expect(b.getAttribute("title")).not.toMatch(/Noch nicht umgesetzt/);
    }
    // Stored values are shown as they are.
    expect((boxes[1] as HTMLInputElement).checked).toBe(true);
  });

  it("an admin switches it in the dialog; the hint names the two people it needs", async () => {
    const { calls } = open(true);
    fireEvent.click(
      await screen.findByRole("button", { name: "Rollen von brandschutz" }),
    );
    const box = screen.getByRole("group", { name: "Rollen von brandschutz" });
    const toggle = within(box).getByRole("checkbox", {
      name: "Vier-Augen-Prinzip",
    }) as HTMLInputElement;
    expect(toggle.disabled).toBe(false);
    expect(toggle.checked).toBe(false);
    expect(box.textContent).toMatch(/mindestens zwei Personen/);
    fireEvent.click(toggle);
    fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.name === "set_bundle_roles")?.args["four_eyes"],
      ).toBe(true),
    );
  });

  // ADR 0036. Both halves: switched, the scope is sent; not touched, no
  // scope is sent, so a manifest without the key stays without it.
  it("where the rules hold: shown in the table, sent only when changed", async () => {
    const { calls } = open(true);
    await screen.findByRole("button", { name: "Rollen von brandschutz" });
    const row = document.querySelector('tr[data-bundle="brandschutz"]')!;
    expect(row.textContent).toContain("gilt übergreifend");
    fireEvent.click(screen.getByRole("button", { name: "Rollen von grundlagen" }));
    const plain = screen.getByRole("group", { name: "Rollen von grundlagen" });
    fireEvent.click(within(plain).getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(calls.some((c) => c.name === "set_bundle_roles")).toBe(true));
    expect(calls.find((c) => c.name === "set_bundle_roles")!.args).not.toHaveProperty("scope");
    calls.length = 0;
    fireEvent.click(await screen.findByRole("button", { name: "Rollen von brandschutz" }));
    const box = screen.getByRole("group", { name: "Rollen von brandschutz" });
    fireEvent.click(within(box).getByRole("checkbox", { name: "Die Regeln gelten nur in diesem Bundle" }));
    expect(box.textContent).toMatch(/Styleguide/);
    fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(calls.find((c) => c.name === "set_bundle_roles")?.args["scope"]).toBe("local"),
    );
  });

  it("someone who is not admin gets no way to change", async () => {
    open(false);
    await screen.findByText(/Nur ein admin/);
    expect(screen.queryByRole("button", { name: /Rollen von/ })).toBeNull();
  });

  it("an admin changes them; empty confirmers means «the maintainers confirm»", async () => {
    const { calls, toasts } = open(true);
    fireEvent.click(
      await screen.findByRole("button", { name: "Rollen von grundlagen" }),
    );
    const box = screen.getByRole("group", { name: "Rollen von grundlagen" });
    fireEvent.change(
      within(box).getByLabelText("maintainers – dürfen ändern"),
      { target: { value: "geschaeftsleitung, sicherheit" } },
    );
    fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(calls.find((c) => c.name === "set_bundle_roles")?.args).toEqual({
        bundle: "grundlagen",
        readers: ["everyone"],
        maintainers: ["geschaeftsleitung", "sicherheit"],
        confirmers: [],
        // Sent as it stands since 2026-11-18 (ADR 0019); unchanged here.
        four_eyes: true,
      }),
    );
    await waitFor(() =>
      expect(toasts).toContain("Rollen von «grundlagen» gespeichert"),
    );
  });

  it("refuses to save without a maintainer group", async () => {
    open(true);
    fireEvent.click(
      await screen.findByRole("button", { name: "Rollen von brandschutz" }),
    );
    const box = screen.getByRole("group", { name: "Rollen von brandschutz" });
    fireEvent.change(
      within(box).getByLabelText("maintainers – dürfen ändern"),
      { target: { value: " " } },
    );
    expect(
      (
        within(box).getByRole("button", {
          name: "Speichern",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});

describe("a new note names only bundles where the person may change", () => {
  it("offeredOf leaves out bundles without the role maintainer", () => {
    expect(offeredOf(BUNDLES).map((b) => b.path)).toEqual(["brandschutz"]);
  });

  it("the picker offers the same", async () => {
    const { adapter } = fakeAdapter(() => ({
      structuredContent: { bundles: BUNDLES },
    }));
    render(
      <I18nProvider locale="de-CH">
        <BundlePicker adapter={adapter} value="" onChange={() => {}} />
      </I18nProvider>,
    );
    await screen.findByRole("option", { name: "brandschutz" });
    expect(screen.queryByRole("option", { name: "grundlagen" })).toBeNull();
  });
});
