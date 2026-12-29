import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { searchBox } from "./helpers.js";
import { withFindSections } from "./support/reference-lists.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

/**
 * A note as the roles see it (ADR 0014): what the
 * person may not do is not offered. Without the role maintainer the note is
 * a reading page — no section in work, no pen, no «Edit», no «New section»,
 * «Move…», «File settings…», «New note» — and «Confirm» is greyed out without the
 * role confirmer. The hint above the sections says what is the person's to
 * do, and who does the rest.
 */

const FILE = "brandschutz/entrauchung.md";
const DONE = "sec-a00001";
const WAIT = "sec-a00002";

function world(rights: { may_change: boolean; may_confirm: boolean; signed_in?: boolean }, proposal = false) {
  const sections = [
    {
      id: DONE,
      title: "Entrauchung",
      depth: 1,
      body: "Einleitung.",
      state: { id: DONE, validity: "current", curation: "human_only" },
      derived: { trust: "confirmed", okf: "human-reviewed", hash: "sha256:0" },
    },
    {
      id: WAIT,
      title: "Prüfung",
      depth: 2,
      body: "Mit Rauchversuch.",
      state: {
        id: WAIT,
        validity: "current",
        curation: "human_only",
        classification: "internal",
        ...(proposal ? { proposed_changes: [{ key: "tier", to: "binding", at: "2026-12-01T00:00:00Z" }] } : {}),
      },
      derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
    },
  ];
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const adapter: Adapter = {
    callTool: async (name, args) => {
      calls.push({ name, args });
      const ok = (structuredContent: Record<string, unknown>) => ({
        content: [],
        structuredContent,
      });
      switch (name) {
        case "list_bundles":
          return ok({
            bundles: [
              {
                path: "brandschutz",
                bundle_id: "bnd_000004",
                readers: ["everyone"],
                readers_declared: true,
                includes: [],
                notes: 1,
                notes_in_subtree: 1,
                depth: 1,
                readable: true,
                maintainers: ["sicherheit"],
                confirmers: ["sicherheit", "geschaeftsleitung"],
                confirmers_declared: true,
                ...rights,
              },
            ],
            groups: [],
            warnings: [],
            findings: [],
            admin: false,
            signed_in: rights.signed_in ?? true,
          });
        case "list_notes":
          return ok({ notes: [{ file: FILE, title: "Entrauchung" }] });
        case "read_note":
          return ok({
            file: FILE,
            frontmatter: { title: "Entrauchung" },
            sections,
          } as never);
        case "list_review_queue":
          return ok({
            items: [
              {
                file: FILE,
                section_id: WAIT,
                title: "Prüfung",
                validity: "current",
                trust: "unconfirmed",
                reason: "never",
                reason_code: "never",
              },
            ],
            withheld_imports: 0,
            inbox: [],
          });
        case "list_quarantine":
          return ok({ items: [] });
        case "list_relations":
          return ok({ relations: [], pending: [] });
        case "list_vocabulary":
          return ok({ terms: [] });
        default:
          return ok({});
      }
    },
  };
  return { adapter, calls };
}

/** Opens the note from «All notes» at the waiting section, as a hit does. */
async function openNote(adapter: Adapter): Promise<void> {
  render(<App adapter={withFindSections(adapter)} initialLocale="de-CH" />);
  await screen.findByTestId("inbox-line");
  fireEvent.click(screen.getByRole("button", { name: /^Alle Notizen/ }));
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  fireEvent.click(await screen.findByText("Prüfung", { selector: "h4" }));
  await screen.findByText("Entrauchung", { selector: "h1" });
}

const card = (id: string) => document.querySelector<HTMLElement>(`#sec-card-${id}`)!;
const hint = () => document.querySelector(".nwait")?.textContent ?? "";

describe("a reader without roles gets a reading page", () => {
  it("nothing that changes, no «Confirm», and the hint names who does it", async () => {
    const w = world({ may_change: false, may_confirm: false });
    await openNote(w.adapter);
    await waitFor(() =>
      expect(hint()).toContain(
        "Du kannst hier nur lesen. Bestätigen dürfen: sicherheit, geschaeftsleitung; ändern: sicherheit.",
      ),
    );
    // Opened at the section, as a hit does: read, not in work.
    expect(card(WAIT).classList.contains("resting")).toBe(true);
    expect(document.querySelector(".nsec.focus")).toBeNull();
    expect(screen.queryByRole("button", { name: "Bearbeiten" })).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "Diesen Abschnitt in Arbeit nehmen",
      }),
    ).toBeNull();
    expect(screen.queryByText("+ Neuer Abschnitt")).toBeNull();
    expect(screen.queryByRole("button", { name: "Verschieben…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Titel und Vorgaben der Datei…" })).toBeNull();
    expect(screen.queryByText("Ganzer Zusammenhang…")).toBeNull();
    expect(within(card(WAIT)).queryByRole("button", { name: "Bestätigen" })).toBeNull();
    // Nothing to settle: closed, with its label (ADR 0125).
    await waitFor(() => expect(card(WAIT).classList.contains("rblock")).toBe(false));
    expect(card(WAIT).querySelector(".rdetails")).toBeNull();
    expect(card(WAIT).querySelector(".rtag")!.textContent).toBe("Nie geprüft");
    // «Details» still opens it, without an empty row for buttons.
    fireEvent.click(within(card(WAIT)).getByRole("button", { name: /^Details/ }));
    expect(card(WAIT).querySelector(".rdetails")).not.toBeNull();
    expect(card(WAIT).querySelector(".rb-act")).toBeNull();
    // A click in the text is reading: no «Edit» floats up.
    fireEvent.click(within(card(WAIT)).getByText("Mit Rauchversuch."));
    expect(document.querySelector(".float-edit")).toBeNull();
    // Nothing was written.
    expect(w.calls.filter((c) => ["write_section", "confirm_section", "create_section"].includes(c.name))).toEqual([]);
  });

  it("in a review run too her entry stays closed, until she opens it", async () => {
    const w = world({ may_change: false, may_confirm: false });
    render(<App adapter={withFindSections(w.adapter)} initialLocale="de-CH" />);
    await screen.findByTestId("inbox-line");
    fireEvent.click(screen.getByRole("button", { name: /^Zur Prüfung/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    fireEvent.click(await screen.findByText("Prüfung", { selector: "h4" }));
    await waitFor(() => expect(hint()).toContain("Du kannst hier nur lesen."));
    await waitFor(() => expect(card(WAIT).querySelector(".rdetails")).toBeNull());
    fireEvent.click(within(card(WAIT)).getByRole("button", { name: /^Details/ }));
    expect(card(WAIT).querySelector(".rdetails")).not.toBeNull();
  });

  it("the start page offers no «New note» to someone who may change nowhere", async () => {
    const w = world({ may_change: false, may_confirm: false });
    render(<App adapter={withFindSections(w.adapter)} initialLocale="de-CH" />);
    await screen.findByTestId("inbox-line");
    await waitFor(() => expect(screen.queryByTestId("new-note-line")).toBeNull());
  });
});

describe("a confirmer who may not change", () => {
  it("confirms from the reading page; «Edit» is not offered", async () => {
    const w = world({ may_change: false, may_confirm: true });
    await openNote(w.adapter);
    await waitFor(() => expect(hint()).toContain("Lesen, dann «Bestätigen». Ändern dürfen hier: sicherheit."));
    expect(within(card(WAIT)).queryByRole("button", { name: "Bearbeiten" })).toBeNull();
    // What she confirms is on screen: button and details go together.
    expect(card(WAIT).querySelector('.rdetails .rmeta [data-axis="classification"]')).not.toBeNull();
    const confirm = within(card(WAIT)).getByRole("button", {
      name: "Bestätigen",
    });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    fireEvent.click(confirm);
    await waitFor(() => expect(w.calls.some((c) => c.name === "confirm_section")).toBe(true));
  });
});

describe("a maintainer who may not confirm", () => {
  it("works on the section; there is no «Confirm»; the hint names who confirms", async () => {
    const w = world({ may_change: true, may_confirm: false });
    await openNote(w.adapter);
    await waitFor(() =>
      expect(hint()).toContain(
        "Zum Korrigieren auf den Stift neben dem Titel klicken. Bestätigen dürfen hier: sicherheit, geschaeftsleitung.",
      ),
    );
    expect(screen.getByText("+ Neuer Abschnitt")).toBeTruthy();
    expect(within(card(WAIT)).queryByRole("button", { name: "Bestätigen" })).toBeNull();
    expect(within(card(WAIT)).queryByRole("button", { name: "Bearbeiten" })).toBeNull();
    expect(card(WAIT).querySelector(".rdetails")).toBeNull();
    // The pen takes it into work, as before.
    fireEvent.click(
      within(card(WAIT)).getByRole("button", {
        name: "Diesen Abschnitt in Arbeit nehmen",
      }),
    );
    await waitFor(() => expect(document.querySelector(`#sec-card-${WAIT}.focus`)).not.toBeNull());
    expect(within(card(WAIT)).queryByRole("button", { name: "Bestätigen" })).toBeNull();
  });

  it("a section with an agent's proposal stands open for her, with «Edit»", async () => {
    const w = world({ may_change: true, may_confirm: false }, true);
    await openNote(w.adapter);
    await waitFor(() => expect(hint()).toContain("Bestätigen dürfen hier: sicherheit"));
    expect(card(WAIT).querySelector(".rdetails .proposed-changes")).not.toBeNull();
    expect(within(card(WAIT)).getByRole("button", { name: "Bearbeiten" })).toBeTruthy();
    expect(within(card(WAIT)).queryByRole("button", { name: "Bestätigen" })).toBeNull();
  });

  it("without sign-in the hint says confirming needs one", async () => {
    const w = world({ may_change: true, may_confirm: false, signed_in: false });
    await openNote(w.adapter);
    await waitFor(() =>
      expect(hint()).toContain(
        "Zum Korrigieren auf den Stift neben dem Titel klicken. Bestätigen geht nur angemeldet.",
      ),
    );
  });
});

describe("someone with both roles", () => {
  it("gets the hint as before, and «Edit»", async () => {
    const w = world({ may_change: true, may_confirm: true });
    render(<App adapter={withFindSections(w.adapter)} initialLocale="de-CH" />);
    await screen.findByTestId("inbox-line");
    await waitFor(() => expect(screen.queryByTestId("new-note-line")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^Alle Notizen/ }));
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    // Opened at the note's top (its first section): the waiting one rests.
    fireEvent.click(await screen.findByText("Entrauchung", { selector: "h4" }));
    await waitFor(() => expect(hint()).toContain("Lesen, dann «Bestätigen»; zum Korrigieren «Bearbeiten»."));
    expect(within(card(WAIT)).getByRole("button", { name: "Bearbeiten" })).toBeTruthy();
  });
});
