import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildTree, movesInto, movesUnder, reversed, visibleRows } from "../src/lib/folder-tree.js";
import { BundleTree } from "../src/panels/BundleTree.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «Settings → Bundles» as a folder manager (docs/graveyard/entwurf/ordner-verwalten.md,
 * ADR 0088): the tree, and moving notes within a bundle with a preview
 * before and «Undo» after.
 */

afterEach(cleanup);

const B = [
  { path: "wissen", bundle_id: "bnd_000001", notes: 3, notes_in_subtree: 3 },
  { path: "leer", bundle_id: "bnd_000002", notes: 0, notes_in_subtree: 0 },
];

describe("the tree without the interface", () => {
  it("leaves out the folders of an inbox; a container holds its bundles", () => {
    const nodes = buildTree(
      [...B, { path: "projekte/alpha", bundle_id: "bnd_000003", notes: 1, notes_in_subtree: 1 }],
      ["wissen/a", "wissen/a/b", "wissen/inbox", "projekte"],
    );
    expect(nodes.has("wissen/inbox")).toBe(false);
    expect(nodes.get("wissen/a/b")!.parent).toBe("wissen/a");
    expect(nodes.get("projekte")!.kind).toBe("container");
    expect(nodes.get("projekte/alpha")!.parent).toBe("projekte");
  });

  it("hides empty bundles when asked, and opens what a filter finds", () => {
    const nodes = buildTree(B, ["wissen/a", "wissen/a/tief"]);
    const paths = (o: Parameters<typeof visibleRows>[1]) => visibleRows(nodes, o).map((n) => n.path);
    expect(paths({ open: new Set(), filter: "", showEmpty: true })).toEqual(["leer", "wissen"]);
    expect(paths({ open: new Set(), filter: "", showEmpty: false })).toEqual(["wissen"]);
    expect(paths({ open: new Set(), filter: "tief", showEmpty: true })).toEqual([
      "wissen",
      "wissen/a",
      "wissen/a/tief",
    ]);
  });

  it("works out the moves: into a folder, under another name with subfolders kept, and back", () => {
    expect(movesInto(["wissen/x.md"], "wissen/neu")).toEqual([{ from: "wissen/x.md", to: "wissen/neu/x.md" }]);
    const rename = movesUnder(["wissen/a/x.md", "wissen/a/b/y.md", "wissen/ab/z.md"], "wissen/a", "wissen/c");
    // «wissen/ab» is not under «wissen/a».
    expect(rename).toEqual([
      { from: "wissen/a/x.md", to: "wissen/c/x.md" },
      { from: "wissen/a/b/y.md", to: "wissen/c/b/y.md" },
    ]);
    expect(reversed(rename)[0]).toEqual({ from: "wissen/c/x.md", to: "wissen/a/x.md" });
  });
});

describe("moving notes in the tree", () => {
  function tree() {
    const made = fakeAdapter((name, args) => {
      if (name === "list_bundles") {
        return {
          structuredContent: {
            admin: false,
            bundles: [{ ...B[0], readers: ["everyone"], readers_declared: true, depth: 1, may_change: true }],
            plain_folders: ["wissen/a"],
          },
        };
      }
      if (name === "list_notes") {
        return {
          structuredContent: {
            notes: [
              { file: "wissen/eins.md", title: "Eins" },
              { file: "wissen/a/zwei.md", title: "Zwei" },
            ],
          },
        };
      }
      if (name === "move_notes") {
        const moves = args.moves as { from: string; to: string }[];
        return {
          structuredContent: {
            dry_run: args.dry_run === true,
            moved: moves.map((m) => ({ ...m, fingerprint: `fp:${m.to}` })),
            rewritten: ["wissen/a/zwei.md"],
            reopened: [],
            emptied: [],
            problems: [],
          },
        };
      }
      return { structuredContent: {} };
    });
    render(
      <BundleTree adapter={made.adapter} onOpen={() => {}} onMutated={() => {}} onToast={() => {}} reloadKey={0} />,
    );
    return made;
  }
  const moveCalls = (calls: { name: string; args: Record<string, unknown> }[]) =>
    calls.filter((c) => c.name === "move_notes");

  it("tick, choose a new folder, preview, move; then «Undo» moves back with the fingerprints", async () => {
    const { calls } = tree();
    fireEvent.click(await screen.findByRole("button", { name: "Open “wissen”" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select “Eins”" }));
    const bar = screen.getByRole("region", { name: "Selected notes" });
    expect(bar.textContent).toContain("1 note selected");
    fireEvent.click(within(bar).getByRole("button", { name: "Move to…" }));
    fireEvent.click(screen.getByRole("radio", { name: "wissen" }));
    fireEvent.change(screen.getByLabelText("New folder inside the chosen one (optional)"), {
      target: { value: "neu" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    // The preview first: nothing is moved before «Move».
    const preview = await screen.findByTestId("move-preview");
    await waitFor(() => expect(preview.textContent).toContain("1 note moves to “wissen/neu”."));
    expect(preview.textContent).toContain("In 1 other note, links get the new address.");
    expect(moveCalls(calls).map((c) => c.args.dry_run)).toEqual([true]);
    fireEvent.click(within(preview).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(2));
    expect(moveCalls(calls)[1]!.args).toEqual({ moves: [{ from: "wissen/eins.md", to: "wissen/neu/eins.md" }] });

    // The way back, bound to the notes as they were left.
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(moveCalls(calls)).toHaveLength(3));
    expect(moveCalls(calls)[2]!.args).toEqual({
      moves: [{ from: "wissen/neu/eins.md", to: "wissen/eins.md", base_fingerprint: "fp:wissen/neu/eins.md" }],
      dry_run: true,
    });
  });

  it("a refusal in the preview keeps «Move» off and says why", async () => {
    const made = fakeAdapter((name) => {
      if (name === "list_bundles") {
        return {
          structuredContent: {
            admin: false,
            bundles: [{ ...B[0], readers: ["everyone"], readers_declared: true, depth: 1, may_change: true }],
            plain_folders: [],
          },
        };
      }
      if (name === "list_notes") return { structuredContent: { notes: [{ file: "wissen/eins.md", title: "Eins" }] } };
      if (name === "move_notes") {
        return {
          structuredContent: {
            dry_run: true,
            moved: [],
            rewritten: [],
            reopened: [],
            emptied: [],
            problems: [
              {
                from: "wissen/eins.md",
                to: "wissen/neu/eins.md",
                reason: "file_target_exists",
                params: { file: "wissen/neu/eins.md" },
                message: "exists",
              },
            ],
          },
        };
      }
      return { structuredContent: {} };
    });
    render(
      <BundleTree adapter={made.adapter} onOpen={() => {}} onMutated={() => {}} onToast={() => {}} reloadKey={0} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open “wissen”" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select “Eins”" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to…" }));
    fireEvent.click(screen.getByRole("radio", { name: "wissen" }));
    fireEvent.change(screen.getByLabelText("New folder inside the chosen one (optional)"), {
      target: { value: "neu" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const preview = await screen.findByTestId("move-preview");
    await waitFor(() => expect(preview.textContent).toContain('"wissen/neu/eins.md" already exists'));
    expect((within(preview).getByRole("button", { name: "Move" }) as HTMLButtonElement).disabled).toBe(true);
    expect(made.calls.filter((c) => c.name === "move_notes").every((c) => c.args.dry_run === true)).toBe(true);
  });
});
