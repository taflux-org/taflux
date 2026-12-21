import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildTree,
  FOLDER_HITS_SHOWN,
  matchFolderPath,
  movesInto,
  movesUnder,
  overviewRows,
  rankFolderPaths,
  reversed,
  visibleRows,
} from "../src/lib/folder-tree.js";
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

describe("the folders beside the search (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb)", () => {
  it("counts the notes below a folder, leaves an inbox out and its notes uncounted, and marks the bundles", () => {
    const rows = overviewRows(
      [
        { folder: "fachwissen/arbeitsschutz", notes: 3 },
        { folder: "fachwissen/inbox", notes: 2 },
        { folder: "projekte/holzbau", notes: 1 },
      ],
      ["fachwissen", "projekte/holzbau"],
    );
    // The inbox has its way through the start page: no row, no count.
    expect(rows.map((r) => r.path)).not.toContain("fachwissen/inbox");
    expect(rows).toEqual([
      // A bundle whose notes all lie in subfolders is still a row, marked.
      { path: "fachwissen", depth: 0, count: 3, kind: "bundle" },
      { path: "fachwissen/arbeitsschutz", depth: 1, count: 3, kind: "folder" },
      // A folder outside every bundle: navigation only.
      { path: "projekte", depth: 0, count: 1, kind: "container" },
      { path: "projekte/holzbau", depth: 1, count: 1, kind: "bundle" },
    ]);
  });

  it("offers no folder without a readable note: filtering by it would find nothing", () => {
    const rows = overviewRows([{ folder: "fachwissen", notes: 1 }], ["fachwissen", "leer"]);
    expect(rows.map((r) => r.path)).toEqual(["fachwissen"]);
  });
});

describe("the search rule for folders (docs/graveyard/entwurf/ordnerbaum.md#tfx-6c6ead7)", () => {
  const paths = [
    "fachwissen/arbeitsschutz/baugrubenverbau",
    "fachwissen/bauingenieurwesen",
    "fachwissen/bauingenieurwesen/geotechnik",
    "fachwissen/bauingenieurwesen/wasserbau",
    "normen",
    "projekte/holzbau-brandschutz",
  ];

  it("finds a word anywhere in the whole path, case left aside, and marks every place", () => {
    expect(matchFolderPath("fachwissen/bauingenieurwesen/geotechnik", "BAU")).toEqual({
      ranges: [[11, 14]],
      atNameStart: true,
    });
    expect(matchFolderPath("projekte/holzbau-brandschutz", "bau")).toEqual({ ranges: [[13, 16]], atNameStart: false });
    expect(matchFolderPath("normen", "bau")).toBeNull();
    // Nothing typed: every folder, nothing marked.
    expect(matchFolderPath("normen", "  ")).toEqual({ ranges: [], atNameStart: false });
  });

  it("with several words every one must stand in the path, in any order; one missing word is no hit", () => {
    expect(matchFolderPath("fachwissen/bauingenieurwesen/wasserbau", "wasser bau")).toEqual({
      ranges: [
        [11, 14],
        [29, 38],
      ],
      atNameStart: true,
    });
    expect(matchFolderPath("fachwissen/bauingenieurwesen/geotechnik", "bau wasser")).toBeNull();
  });

  it("puts paths with a word at the start of a folder name first, each group alphabetical", () => {
    const { hits, more } = rankFolderPaths(paths, "bau", (p) => p);
    expect(hits.map((h) => h.item)).toEqual([
      "fachwissen/arbeitsschutz/baugrubenverbau",
      "fachwissen/bauingenieurwesen",
      "fachwissen/bauingenieurwesen/geotechnik",
      "fachwissen/bauingenieurwesen/wasserbau",
      "projekte/holzbau-brandschutz",
    ]);
    expect(more).toBe(0);
  });

  it("shows at most 25 hits and says how many more there are", () => {
    expect(FOLDER_HITS_SHOWN).toBe(25);
    const many = Array.from({ length: 30 }, (_, i) => `ordner/teil-${String(i).padStart(2, "0")}`);
    const { hits, more } = rankFolderPaths(many, "teil", (p) => p);
    expect(hits).toHaveLength(25);
    expect(more).toBe(5);
  });
});

/**
 * Chooses the target of a move in the common picker's tree
 * (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988) and waits until «Preview» may go.
 */
async function chooseTarget(name: string): Promise<void> {
  const tree = await screen.findByRole("tree", { name: "Folders" });
  fireEvent.click(within(tree).getByText(name));
  await waitFor(() =>
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(false),
  );
}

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
    await chooseTarget("wissen");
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
    await chooseTarget("wissen");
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

describe("the bundle tree on the common folder tree (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb)", () => {
  function settingsTree() {
    const opened: string[] = [];
    const made = fakeAdapter((name) => {
      if (name === "list_bundles") {
        return {
          structuredContent: {
            admin: false,
            bundles: [
              {
                path: "wissen",
                bundle_id: "bnd_000001",
                readers: ["everyone"],
                readers_declared: true,
                depth: 1,
                may_change: true,
                notes: 3,
                notes_in_subtree: 5,
              },
            ],
            plain_folders: ["wissen/a", "wissen/inbox"],
          },
        };
      }
      if (name === "directory_overview") {
        return {
          structuredContent: {
            folders: [
              { folder: "wissen", notes: 1 },
              { folder: "wissen/a", notes: 2 },
              { folder: "wissen/inbox", notes: 2 },
            ],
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
      return { structuredContent: {} };
    });
    render(
      <BundleTree
        adapter={made.adapter}
        onOpen={(f) => opened.push(f)}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    return { ...made, opened };
  }

  it("counts the readable notes in a folder and below it, the inbox left out, as the search panel does", async () => {
    settingsTree();
    const row = (await screen.findByText("wissen")).closest(".ftv-row") as HTMLElement;
    // 1 in «wissen» and 2 in «wissen/a»; the 2 in the inbox are not counted.
    await waitFor(() => expect(row.querySelector(".ns-count")?.textContent).toBe("3"));
  });

  it("on a note Space ticks it and Enter opens it; the context-menu key opens a row's «…», which Tab does not reach", async () => {
    const { opened } = settingsTree();
    fireEvent.click(await screen.findByRole("button", { name: "Open “wissen”" }));
    const box = (await screen.findByRole("checkbox", { name: "Select “Eins”" })) as HTMLInputElement;
    const note = box.closest('[data-part="item"]') as HTMLElement;
    fireEvent.keyDown(note, { key: " " });
    await waitFor(() => expect(box.checked).toBe(true));
    expect(screen.getByRole("region", { name: "Selected notes" }).textContent).toContain("1 note selected");
    fireEvent.keyDown(note, { key: "Enter" });
    expect(opened).toEqual(["wissen/eins.md"]);

    const trigger = screen.getByRole("button", { name: "Actions for “wissen”" });
    expect(trigger.getAttribute("tabindex")).toBe("-1");
    const control = screen.getByText("wissen").closest('[data-part="branch-control"]') as HTMLElement;
    fireEvent.keyDown(control, { key: "ContextMenu" });
    expect(await screen.findByRole("menuitem", { name: "New subfolder…" })).toBeTruthy();
  });

  it("the filter looks at the whole path; a hit below another stays closed under it", async () => {
    settingsTree();
    await screen.findByText("wissen");
    fireEvent.change(screen.getByLabelText("Filter folders"), { target: { value: "wissen" } });
    // «wissen/a» holds the word too, but only in «wissen»: the top hit is
    // shown closed, so a word that stands in a whole branch does not open it.
    await waitFor(() => expect(screen.getAllByText("wissen", { selector: "mark" })).toHaveLength(1));
    expect(screen.queryByText("a")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open “wissen”" }));
    expect(await screen.findByText("a")).toBeTruthy();
  });
});
