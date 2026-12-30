import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "../src/lib/i18n.js";
import { BundlePicker, offeredOf } from "../src/panels/BundlePicker.js";
import { BundleTable } from "../src/panels/BundleTable.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * The roles in «Bundles und Rollen» in the settings (ADR 0014): every person
 * sees who may read, change and confirm; only an admin changes it, through
 * `set_bundle_roles`. The four-eyes principle is switched in the same
 * dialog (ADR 0019).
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
  {
    path: "lokal",
    bundle_id: "bnd_000002",
    readers: ["everyone"],
    readers_declared: true,
    maintainers: ["sicherheit"],
    confirmers: ["sicherheit"],
    confirmers_declared: true,
    scope: "local",
    readable: false,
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
    if (name === "set_bundle_roles") return { structuredContent: { path: "grundlagen", commit: "abc" } };
    return { structuredContent: {} };
  });
  render(
    <I18nProvider locale="de-CH">
      <BundleTable adapter={fake.adapter} onToast={(m) => toasts.push(m)} onMutated={() => {}} reloadKey={0} />
    </I18nProvider>,
  );
  return { ...fake, toasts };
}

/** Opens the roles of a bundle from the menu of its row. */
async function editRoles(path: string): Promise<HTMLElement> {
  const name = `Aktionen für «${path}»`;
  fireEvent.click(await screen.findByRole("button", { name }));
  // Only in this row's menu: the menu of another row, just closed, stays on
  // the page until the next frame, and its entry has the same name.
  const menu = await screen.findByRole("menu", { name });
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Rollen…" }));
  return screen.findByRole("group", { name: `Rollen von ${path}` });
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

  it("the four-eyes principle stands in the row where it holds, with what it means, and only there", async () => {
    open(false);
    const mark = await screen.findByText("Vier-Augen-Prinzip");
    expect(mark.closest("tr")!.getAttribute("data-bundle")).toBe("grundlagen");
    expect(mark.getAttribute("title")).toMatch(/zuletzt geändert/);
  });

  it("an admin switches it in the dialog; the hint names the two people it needs", async () => {
    const { calls } = open(true);
    const box = await editRoles("brandschutz");
    const toggle = within(box).getByRole("checkbox", {
      name: "Vier-Augen-Prinzip",
    }) as HTMLInputElement;
    expect(toggle.disabled).toBe(false);
    expect(toggle.checked).toBe(false);
    expect(box.textContent).toMatch(/mindestens zwei Personen/);
    fireEvent.click(toggle);
    fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(calls.find((c) => c.name === "set_bundle_roles")?.args.four_eyes).toBe(true));
  });

  // ADR 0036. Both halves: switched, the scope is sent; not touched, no
  // scope is sent, so a manifest without the key stays without it.
  it("where the rules hold: shown in the table, sent only when changed", async () => {
    const { calls } = open(true);
    await screen.findByRole("button", { name: "Aktionen für «brandschutz»" });
    const row = (path: string) => document.querySelector(`tr[data-bundle="${path}"]`)!;
    expect(row("brandschutz").textContent).not.toContain("gilt nur in diesem Bundle");
    expect(row("lokal").textContent).toContain("gilt nur in diesem Bundle");
    const plain = await editRoles("grundlagen");
    fireEvent.click(within(plain).getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(calls.some((c) => c.name === "set_bundle_roles")).toBe(true));
    expect(calls.find((c) => c.name === "set_bundle_roles")!.args).not.toHaveProperty("scope");
    calls.length = 0;
    const box = await editRoles("brandschutz");
    fireEvent.click(within(box).getByRole("checkbox", { name: "Die Regeln gelten nur in diesem Bundle" }));
    expect(box.textContent).toMatch(/Styleguide/);
    fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(calls.find((c) => c.name === "set_bundle_roles")?.args.scope).toBe("local"));
  });

  it("a bundle the admin may not read: its roles and no count, and no way here to change the roles", async () => {
    open(true);
    fireEvent.click(await screen.findByRole("button", { name: "Aktionen für «lokal»" }));
    const items = (await screen.findAllByRole("menuitem")).map((m) => m.textContent);
    expect(items).toEqual(["Umbenennen…", "Prüfen…", "Löschen"]);
    expect(document.querySelector('tr[data-bundle="lokal"] .bt-count')!.textContent).toBe("—");
  });

  it("someone who is not admin gets no way to change", async () => {
    open(false);
    await screen.findByText(/Nur ein admin/);
    expect(screen.queryByRole("button", { name: /Aktionen für/ })).toBeNull();
  });

  it("an admin changes them; empty confirmers means «the maintainers confirm»", async () => {
    const { calls, toasts } = open(true);
    const box = await editRoles("grundlagen");
    fireEvent.change(within(box).getByLabelText("maintainers – dürfen ändern"), {
      target: { value: "geschaeftsleitung, sicherheit" },
    });
    fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(calls.find((c) => c.name === "set_bundle_roles")?.args).toEqual({
        bundle: "grundlagen",
        readers: ["everyone"],
        maintainers: ["geschaeftsleitung", "sicherheit"],
        confirmers: [],
        // Sent as it stands (ADR 0019); unchanged here.
        four_eyes: true,
      }),
    );
    await waitFor(() => expect(toasts).toContain("Rollen von «grundlagen» gespeichert"));
  });

  // Both halves: the saved form closes, the one opened meanwhile stays, with
  // what was typed in it.
  it("saving closes only its own form, not that of another bundle opened while it ran", async () => {
    let saved: () => void = () => {};
    const { adapter, calls } = open(true);
    const answer = adapter.callTool;
    adapter.callTool = async (name, args) => {
      if (name === "set_bundle_roles") await new Promise<void>((resolve) => (saved = resolve));
      return answer(name, args);
    };
    const first = await editRoles("grundlagen");
    fireEvent.click(within(first).getByRole("button", { name: "Speichern" }));
    const second = await editRoles("brandschutz");
    const readers = within(second).getByLabelText(/^readers/) as HTMLInputElement;
    fireEvent.change(readers, { target: { value: "sicherheit" } });
    saved();
    await waitFor(() => expect(calls.filter((c) => c.name === "list_bundles")).toHaveLength(2));
    expect(screen.getByRole("group", { name: "Rollen von brandschutz" })).toBe(second);
    expect(readers.value).toBe("sicherheit");
  });

  it("without another form open, saving closes the form", async () => {
    open(true);
    const box = await editRoles("grundlagen");
    fireEvent.click(within(box).getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Rollen von grundlagen" })).toBeNull());
  });

  it("refuses to save without a maintainer group", async () => {
    open(true);
    const box = await editRoles("brandschutz");
    fireEvent.change(within(box).getByLabelText("maintainers – dürfen ändern"), { target: { value: " " } });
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
