import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  wordRanges,
} from "../src/lib/folder-tree.js";
import { BundleTable } from "../src/panels/BundleTable.js";
import { fakeAdapter } from "./helpers.js";

/**
 * The folder tree's model and its search rule, and «Settings → Bundles» on
 * it. Moving notes and changing folders: explorer.test.tsx (ADR 0101).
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

describe("umlauts and accents in the search for names (ADR 0101)", () => {
  // Names are written without umlauts (ADR 0063); nobody should have to
  // know that to find them.
  it("«Lüftung» finds lueftungstechnik, and «lueftung» a title with Lüftung", () => {
    expect(matchFolderPath("fachwissen/lueftungstechnik", "Lüftung")).toEqual({
      ranges: [[11, 19]],
      atNameStart: true,
    });
    expect(matchFolderPath("fachwissen/lueftungstechnik", "lu\u0308ftung")).not.toBeNull();
    // The mark covers the text's own characters, not the folded ones.
    expect(wordRanges("Die Lüftung", "lueftung")).toEqual([[4, 11]]);
    expect(wordRanges("Café Grösse", "cafe groesse")).toEqual([
      [0, 4],
      [5, 11],
    ]);
  });

  it("a part of an umlaut marks the whole letter; an asterisk typed by habit says nothing", () => {
    expect(wordRanges("Lüge", "lu")).toEqual([[0, 2]]);
    expect(matchFolderPath("bauphysik", "*physik*")).not.toBeNull();
    expect(matchFolderPath("bauphysik", "*")).toEqual({ ranges: [], atNameStart: false });
  });

  it("puts bundles first where asked, each group ranked as before", () => {
    const { hits } = rankFolderPaths(
      ["alpha/bau", "bau", "x/bauten"],
      "bau",
      (p) => p,
      25,
      (p) => p === "x/bauten",
    );
    expect(hits.map((h) => h.item)).toEqual(["x/bauten", "alpha/bau", "bau"]);
  });
});

describe("the bundles in the settings count as every folder tree does (docs/graveyard/entwurf/ordnerbaum.md#tfx-5d6dabb)", () => {
  function settings(admin = false) {
    const made = fakeAdapter((name) => {
      if (name === "list_bundles") {
        return {
          structuredContent: {
            admin,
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
              {
                path: "projekte/alpha",
                bundle_id: "bnd_000002",
                readers: ["team-alpha"],
                readers_declared: true,
                depth: 2,
                may_change: true,
                notes_in_subtree: 0,
              },
            ],
            plain_folders: ["wissen/a", "wissen/inbox", "projekte"],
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
    render(<BundleTable adapter={made.adapter} onMutated={() => {}} onToast={() => {}} reloadKey={0} />);
    return made;
  }

  it("counts the readable notes in a folder and below it, the inbox left out, as the search panel does", async () => {
    settings();
    const row = (await screen.findByText("wissen")).closest("tr") as HTMLElement;
    // 1 in «wissen» and 2 in «wissen/a»; the 2 in the inbox are not counted.
    await waitFor(() => expect(row.querySelector(".bt-count")?.textContent).toBe("3"));
  });

  it("shows bundles, not the folders and notes inside: those are the explorer's (ADR 0101)", async () => {
    const { calls } = settings();
    expect(await screen.findByText("projekte/alpha")).toBeTruthy();
    expect(screen.queryByText("wissen/a")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /^Select/ })).toBeNull();
    expect(calls.some((c) => c.name === "list_notes")).toBe(false);
  });

  it("empty bundles can be left out", async () => {
    settings();
    await screen.findByText("projekte/alpha");
    await waitFor(() => expect(screen.getByText("wissen").closest("tr")!.textContent).toContain("3"));
    fireEvent.click(screen.getByLabelText("Show empty bundles"));
    await waitFor(() => expect(screen.queryByText("projekte/alpha")).toBeNull());
    expect(screen.getByText("wissen")).toBeTruthy();
  });
});
