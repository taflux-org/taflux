import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import * as store from "@taflux/knowledge-store";

import * as names from "../src/lib/names.js";
import { NewNote } from "../src/panels/NewNote.js";
import { MoveNote } from "../src/panels/MoveNote.js";
import { BundleActions } from "../src/panels/BundleActions.js";
import { fakeAdapter, setupUser } from "./helpers.js";

/**
 * The rule for new names (ADR 0063) in the editor: the same rule as on the
 * server, checked before anything is sent, with the allowed name in the
 * message. The editor keeps a copy of the functions (lib/names.ts); the
 * first test keeps it equal to knowledge-store.
 */

afterEach(cleanup);

const SAMPLES = [
  "",
  "a",
  "notiz",
  "chat_summary-2026-08-19",
  "_views",
  "-dash",
  "dash-",
  "under_",
  "Gross",
  "über uns",
  "Grösse & Gewicht: Übersicht",
  "ÄÖÜ äöü",
  "Café crème",
  "Straße",
  "äbc",
  "!!!",
  "a--b__c",
  "x".repeat(60),
  "x".repeat(61),
  `${"x".repeat(59)}_yy`,
  "..",
  ".",
  "a b",
  "日本",
];

describe("the editor's copy of the rule", () => {
  it("agrees with knowledge-store on every sample", () => {
    expect(names.NAME_MAX).toBe(store.NAME_MAX);
    for (const s of SAMPLES) {
      for (const v of [s, `${s}.md`, `${s}.MD`]) {
        expect(names.isAllowedName(v), v).toBe(store.isAllowedName(v));
        expect(names.isAllowedFileName(v), v).toBe(store.isAllowedFileName(v));
        expect(names.suggestName(v), v).toBe(store.suggestName(v));
        expect(names.suggestFileName(v), v).toBe(store.suggestFileName(v));
      }
    }
  });

  it("allows a-z, 0-9, - and _ between letters or digits, and suggests from anything", () => {
    expect(names.isAllowedName("chat_summary-2026")).toBe(true);
    expect(names.isAllowedName("_views")).toBe(false);
    expect(names.isAllowedName("Gross")).toBe(false);
    expect(names.isAllowedName("x".repeat(60))).toBe(true);
    expect(names.isAllowedName("x".repeat(61))).toBe(false);
    expect(names.isAllowedFileName("a.md")).toBe(true);
    expect(names.isAllowedFileName("a.MD")).toBe(false);
    expect(names.suggestName("Übersicht")).toBe("uebersicht");
    expect(names.suggestName("_views")).toBe("views");
    expect(names.suggestFileName("Chat Summary.md")).toBe("chat-summary.md");
    for (const s of SAMPLES) {
      expect(names.isAllowedName(names.suggestName(s)), s).toBe(true);
    }
  });

  it("finds the first new folder outside the rule; listed folders pass as spelled", () => {
    const known = ["projekte", "projekte/Alt Ordner"];
    expect(names.newFolderNameProblem("projekte/Alt Ordner", known)).toBeNull();
    expect(names.newFolderNameProblem("projekte/neu_2026", known)).toBeNull();
    expect(names.newFolderNameProblem("projekte/ALT ORDNER", known)).toEqual({
      name: "ALT ORDNER",
      suggestion: "alt-ordner",
    });
    expect(names.newFolderNameProblem("Neue Ablage/x", known)).toEqual({
      name: "Neue Ablage",
      suggestion: "neue-ablage",
    });
  });
});

describe("the windows check the rule before they send", () => {
  it("«Neue Notiz» takes the free name the server names when its name is taken in the inbox", async () => {
    const taken = {
      isError: true,
      text: "taken",
      structuredContent: {
        error: {
          reason: "inbox_name_taken",
          params: { file: "a/inbox/reise.md", suggestion: "reise-2.md" },
        },
      },
    };
    let n = 0;
    const created: string[] = [];
    const { adapter, calls } = fakeAdapter((name) => {
      if (name === "list_bundles") {
        return {
          structuredContent: {
            bundles: [
              {
                path: "a",
                bundle_id: "bnd_000001",
                readable: true,
                general_inbox: false,
                readers: ["everyone"],
              },
            ],
          },
        };
      }
      if (name === "create_section") {
        n++;
        return n === 1
          ? taken
          : {
              structuredContent: {
                file: "a/inbox/reise-2.md",
                section_id: "sec-000001",
              },
            };
      }
      return { structuredContent: {} };
    });
    render(
      <NewNote
        adapter={adapter}
        open
        onClose={() => undefined}
        onCreated={(f) => created.push(f)}
        onToast={() => undefined}
      />,
    );
    const select = await screen.findByLabelText("Destination bundle");
    await waitFor(() =>
      expect((select as HTMLSelectElement).options.length).toBe(2),
    );
    fireEvent.change(select, { target: { value: "a" } });
    fireEvent.change(screen.getByLabelText("Title of the note"), {
      target: { value: "Reise" },
    });
    fireEvent.change(screen.getByLabelText("Heading of the first section"), {
      target: { value: "Anreise" },
    });
    fireEvent.change(screen.getByLabelText("Text"), {
      target: { value: "Zug." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(created).toEqual(["a/inbox/reise-2.md"]));
    const files = calls
      .filter((c) => c.name === "create_section")
      .map((c) => c.args["file"]);
    // Once with its own name, once with the free one; not more.
    expect(files).toEqual(["reise.md", "reise-2.md"]);
  });

  it("the import refuses a name outside the rule without asking the server, and sends one inside it", async () => {
    const toasts: string[] = [];
    const { adapter, calls } = fakeAdapter(() => ({
      structuredContent: { sections: [{}] },
    }));
    render(
      <BundleActions
        adapter={adapter}
        onChanged={() => {}}
        onToast={(m) => toasts.push(m)}
      />,
    );
    fireEvent.click(screen.getByText("Import"));
    const file = new File(["# A\n\nText.\n"], "a.md", { type: "text/markdown" });
    Object.defineProperty(file, "text", { value: async () => "# A\n\nText.\n" });
    fireEvent.change(screen.getByLabelText("Markdown file"), {
      target: { files: [file] },
    });
    const path = (await waitFor(() =>
      screen.getByPlaceholderText(/File name/),
    )) as HTMLInputElement;
    await waitFor(() => expect(path.value).not.toBe(""));
    fireEvent.change(path, { target: { value: "internal/Über uns.md" } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(toasts.length).toBe(1));
    expect(toasts[0]).toMatch(/“Über uns\.md” is not allowed.*“ueber-uns\.md”/);
    expect(calls.some((c) => c.name === "import_note")).toBe(false);

    fireEvent.change(path, { target: { value: "internal/ueber_uns.md" } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "import_note")).toBe(true),
    );
  });

  it("«Move…» refuses a new folder outside the rule and moves into a listed one as it is", async () => {
    const toasts: string[] = [];
    const { adapter, calls } = fakeAdapter((name) => {
      if (name === "list_bundles") {
        return {
          structuredContent: {
            bundles: [{ path: "", bundle_id: "bnd_1", readers: ["everyone"] }],
            plain_folders: ["Alt Ordner"],
          },
        };
      }
      if (name === "file_note") {
        return { structuredContent: { to: "Alt Ordner/finanzamt.md" } };
      }
      return { structuredContent: {} };
    });
    render(
      <MoveNote
        adapter={adapter}
        file="finanzamt.md"
        onMoved={() => {}}
        onToast={(m) => toasts.push(m)}
      />,
    );
    fireEvent.click(screen.getByText("Move…"));
    const field = await screen.findByLabelText("Destination folder");
    await waitFor(() =>
      expect(calls.some((c) => c.name === "list_bundles")).toBe(true),
    );
    const user = setupUser();
    await user.type(field, "Neue Ablage");
    // user.click, not fireEvent.click: fireEvent fires before React has
    // taken the typed text into its state, and the click then runs `move`
    // with the empty destination («The note is already there.»). Seen in
    // full runs with every package testing at once.
    await user.click(screen.getByText("Move"));
    await waitFor(() => expect(toasts.length).toBe(1));
    expect(toasts[0]).toMatch(/“Neue Ablage” is not allowed.*“neue-ablage”/);
    expect(calls.some((c) => c.name === "file_note")).toBe(false);

    await user.clear(field);
    await user.type(field, "Alt Ordner");
    await user.click(screen.getByText("Move"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "file_note")).toBe(true),
    );
    expect(calls.find((c) => c.name === "file_note")!.args["to"]).toBe(
      "Alt Ordner",
    );
  });
});
