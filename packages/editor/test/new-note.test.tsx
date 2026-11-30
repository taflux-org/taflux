import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";

import { NewNote, fileNameFor } from "../src/panels/NewNote.js";
import { BundlePicker } from "../src/panels/BundlePicker.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «Neue Notiz» (2026-11-17, docs/entwurf/eingang-je-bundle.md). Before, the
 * editor could not begin a note at all. Now it can, and it always asks for
 * the bundle first: the note waits in that bundle's inbox, read by its
 * readers. Offered are only bundles the person may read, never the general
 * inbox.
 */

afterEach(cleanup);

const BUNDLES = [
  {
    path: "bundles/a",
    readable: true,
    general_inbox: false,
    readers: ["projekt-a"],
  },
  {
    path: "bundles/b",
    readable: false,
    general_inbox: false,
    readers: ["projekt-b"],
  },
  {
    path: "inbox",
    readable: true,
    general_inbox: true,
    readers: ["verwaltung"],
  },
].map((b, i) => ({ ...b, bundle_id: `bnd_00000${i}` }));

function box(opts: { refuse?: boolean } = {}) {
  const toasts: string[] = [];
  const created: [string, string][] = [];
  const made = fakeAdapter((name) => {
    if (name === "list_bundles") {
      return { structuredContent: { bundles: BUNDLES } };
    }
    if (name === "create_section") {
      if (opts.refuse) {
        return {
          isError: true,
          text: "refused",
          structuredContent: {
            error: { reason: "target_unknown", params: { target: "x" } },
          },
        };
      }
      return {
        structuredContent: {
          file: "bundles/a/inbox/reise.md",
          section_id: "sec-000001",
        },
      };
    }
    return { structuredContent: {} };
  });
  render(
    <NewNote
      adapter={made.adapter}
      open
      onClose={() => undefined}
      onCreated={(f, id) => created.push([f, id])}
      onToast={(m) => toasts.push(m)}
    />,
  );
  return { ...made, toasts, created };
}

const fill = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe("a new note in the editor", () => {
  it("offers only bundles the person may read, never the general inbox, and nothing preselected", async () => {
    box();
    const select = (await screen.findByLabelText(
      "Destination bundle",
    )) as HTMLSelectElement;
    await waitFor(() =>
      expect([...select.options].map((o) => o.value)).toEqual([
        "",
        "bundles/a",
      ]),
    );
    expect(select.value).toBe("");
  });

  it("asks for the bundle before anything is written", async () => {
    const { calls } = box();
    await screen.findByLabelText("Destination bundle");
    fill("Heading of the first section", "Reise");
    fill("Text", "Mit dem Zug.");
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(
      await screen.findByText("First choose which bundle the note is for."),
    ).toBeTruthy();
    expect(calls.some((c) => c.name === "create_section")).toBe(false);
  });

  it("creates the note for the chosen bundle and opens it", async () => {
    const { calls, created, toasts } = box();
    const select = await screen.findByLabelText("Destination bundle");
    await waitFor(() =>
      expect((select as HTMLSelectElement).options.length).toBe(2),
    );
    fireEvent.change(select, { target: { value: "bundles/a" } });
    expect(
      screen.getByText(/Readable by projekt-a\. Waits in this bundle's inbox/),
    ).toBeTruthy();
    fill("Title of the note", "Reise zum Kunden");
    fill("Heading of the first section", "Anreise");
    fill("Text", "Mit dem Zug.");
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(calls.find((c) => c.name === "create_section")!.args).toEqual({
      file: "reise-zum-kunden.md",
      target_bundle: "bundles/a",
      note_title: "Reise zum Kunden",
      title: "Anreise",
      body: "Mit dem Zug.",
      classification: "internal",
    });
    expect(created[0]).toEqual(["bundles/a/inbox/reise.md", "sec-000001"]);
    expect(toasts[0]).toMatch(/bundles\/a\/inbox\/reise\.md/);
  });

  it("says the server's refusal in the window", async () => {
    box({ refuse: true });
    const select = await screen.findByLabelText("Destination bundle");
    await waitFor(() =>
      expect((select as HTMLSelectElement).options.length).toBe(2),
    );
    fireEvent.change(select, { target: { value: "bundles/a" } });
    fill("Heading of the first section", "Anreise");
    fill("Text", "Mit dem Zug.");
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /is not a bundle and lies in none/,
    );
  });

  it("makes a file name from the title", () => {
    // Umlauts as ae, oe, ue since 2026-11-30 (ADR 0063); before, the dots
    // were dropped: `grosse-gewicht-ubersicht.md`.
    expect(fileNameFor("Grösse & Gewicht: Übersicht")).toBe(
      "groesse-gewicht-uebersicht.md",
    );
    expect(fileNameFor("Café crème")).toBe("cafe-creme.md");
    expect(fileNameFor("Straße")).toBe("strasse.md");
    expect(fileNameFor("!!!")).toBe("notiz.md");
  });
});

describe("the import still offers the general inbox", () => {
  it("lists it first, with who reads it", async () => {
    const made = fakeAdapter(() => ({
      structuredContent: { bundles: BUNDLES },
    }));
    render(
      <BundlePicker
        adapter={made.adapter}
        value="inbox"
        onChange={() => undefined}
        allowGeneral
      />,
    );
    const select = (await screen.findByLabelText(
      "Destination bundle",
    )) as HTMLSelectElement;
    await waitFor(() =>
      expect([...select.options].map((o) => o.value)).toEqual([
        "inbox",
        "bundles/a",
      ]),
    );
    expect(
      await screen.findByText(/Only a few read it: verwaltung/),
    ).toBeTruthy();
  });
});
