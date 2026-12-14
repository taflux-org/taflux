import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { BundleTree } from "../src/panels/BundleTree.js";
import { VocabularyPanel } from "../src/panels/VocabularyPanel.js";
import { MergeView, buildBlocks } from "../src/panels/MergeView.js";
import { NotePanel } from "../src/panels/NotePanel.js";
import { BundleActions } from "../src/panels/BundleActions.js";
import { MoveNote } from "../src/panels/MoveNote.js";
import { AxesPanel } from "../src/panels/AxesPanel.js";
import { RESET_CONFIRMATION } from "@taflux/knowledge-store";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/** Clicks «Confirm» once it is enabled, i.e. once the pending edges are loaded. */
async function clickConfirm(): Promise<void> {
  const button = (await waitFor(() =>
    screen.getByText("Confirm"),
  )) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

const TREE = {
  bundles: [
    {
      path: "",
      bundle_id: "bnd_000001",
      readers: ["everyone"],
      readers_declared: true,
      includes: [],
      notes: 1,
      notes_in_subtree: 3,
      depth: 0,
    },
    {
      path: "internal/guidelines",
      bundle_id: "bnd_7f3a91",
      readers: ["everyone"],
      readers_declared: false,
      includes: [],
      notes: 2,
      notes_in_subtree: 2,
      depth: 2,
    },
  ],
  plain_folders: ["internal", "styleguides"],
  groups: ["everyone"],
};

// What list_inbox answers.
const INBOX = {
  inbox: [
    {
      file: "inbox/retention.md",
      title: "Retention",
      proposed_location: "internal/guidelines",
    },
    { file: "inbox/stray.md", title: "Stray thought" },
  ],
};

function treeAdapter(overrides: Record<string, unknown> = {}) {
  return fakeAdapter((name) => {
    if (name === "list_bundles") return { structuredContent: TREE };
    if (name === "get_edge_suggestion_policy" && overrides["policy"])
      return { structuredContent: { configured: true } };
    if (name === "list_inbox") return { structuredContent: INBOX };
    if (name === "file_note")
      return (
        (overrides["file_note"] as never) ?? {
          structuredContent: { to: "internal/guidelines/retention.md" },
        }
      );
    if (name === "create_bundle")
      return { structuredContent: { path: "x", bundle_id: "bnd_aaaaaa" } };
    return { structuredContent: {} };
  });
}

describe("the bundle tree tells bundlePaths from ordinary folders", () => {
  it("shows both, distinguishably, with note counts and reader circles", async () => {
    const { adapter } = treeAdapter();
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    // A tree: the top rows first, each row only with its own name
    // (docs/entwurf/ordner-verwalten.md#tfx-5745077); below a closed row
    // nothing.
    await waitFor(() => screen.getByText("(bundle root)"));
    expect(screen.getByText("internal")).toBeTruthy();
    expect(screen.queryByText("guidelines")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open “internal”" }));
    expect(screen.getByText("guidelines")).toBeTruthy();

    // A bundle carries its readers and its own note count.
    expect(screen.getAllByText("everyone").length).toBeGreaterThan(0);
    // An inherited circle says so, so nobody reads it as a local decision.
    expect(screen.getByText(/everyone \(inherited\)/)).toBeTruthy();

    // Ordinary folders are marked as navigation only.
    expect(screen.getByText("styleguides")).toBeTruthy();
    expect(screen.getByText(/Navigation only/)).toBeTruthy();
  });

  it("the filter finds a folder below closed ones and shows the rows above it", async () => {
    const { adapter } = treeAdapter();
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    await waitFor(() => screen.getByText("(bundle root)"));
    fireEvent.change(screen.getByLabelText("Filter folders"), { target: { value: "guide" } });
    // «guidelines» below the closed «internal», and «styleguides»; the
    // matched part is marked; the root, which does not match, is gone.
    const marks = screen.getAllByText("guide", { selector: "mark" });
    expect(marks.map((m) => m.parentElement!.textContent)).toEqual(["guidelines", "styleguides"]);
    expect(screen.getByText("internal")).toBeTruthy();
    expect(screen.queryByText("(bundle root)")).toBeNull();
  });

  it("surfaces a tree-shape warning from the response on screen", async () => {
    // todo point 3: a warning from list_bundles must reach the screen.
    const { adapter } = fakeAdapter((name) => {
      if (name === "list_bundles")
        return {
          structuredContent: {
            ...TREE,
            warnings: [
              "the repository root carries a manifest: move it into a folder of its own",
            ],
          },
        };
      if (name === "list_inbox") return { structuredContent: INBOX };
      return { structuredContent: {} };
    });
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    await waitFor(() =>
      screen.getByText(/the repository root carries a manifest/),
    );
    expect(screen.getByText(/1 tree-shape warning/)).toBeTruthy();
  });

  it("says the tree was checked and clean when there are no warnings", async () => {
    // "no warnings" and "never checked" must not look identical: the operator
    // repairing a tree by hand needs to see the list is empty, not absent.
    const { adapter } = treeAdapter(); // `TREE` has no `warnings` key ⇒ clean
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    await waitFor(() => screen.getByText(/Tree shape checked — no problems/));
  });

  it("the dialog for a new bundle asks about readers, not about manifests", async () => {
    const { adapter } = treeAdapter();
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "+ New bundle" }));

    // It asks who reads and who changes, what a curator can answer.
    expect(screen.getByLabelText("Reader groups")).toBeTruthy();
    expect(screen.getByLabelText("maintainers – may change")).toBeTruthy();
    // The machinery is never the question put to a curator.
    expect(screen.queryByText(/manifest/i)).toBeNull();
    expect(screen.queryByText(/\.taflux\.yaml/)).toBeNull();
  });

  // A folder exists in git only with a file in it
  // (docs/entwurf/ordner-verwalten.md#tfx-d21e197): a subfolder comes about
  // by moving notes into it or with a first note, never on its own.
  it("a subfolder comes about only with a note: «Create» stays off until there is one, and nothing is written before", async () => {
    // A maintainer of «guidelines»: the one who may create a subfolder.
    const { adapter, calls } = fakeAdapter((name) =>
      name === "list_bundles"
        ? {
            structuredContent: {
              ...TREE,
              bundles: [TREE.bundles[0], { ...TREE.bundles[1]!, may_change: true }],
            },
          }
        : { structuredContent: {} },
    );
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open “internal”" }));
    fireEvent.click(screen.getByRole("button", { name: "Actions for “guidelines”" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "New subfolder…" }));
    fireEvent.change(screen.getByLabelText("Folder name"), { target: { value: "notes" } });
    // By moving: no note chosen, no preview.
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(true);
    // With a first note: not without its title and text.
    fireEvent.click(screen.getByLabelText("Create a first note in it"));
    const create = screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Title of the note"), { target: { value: "Erste" } });
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("First text"), { target: { value: "Text." } });
    expect(create.disabled).toBe(false);
    const writes = ["create_section", "file_note", "move_notes", "create_bundle"];
    expect(calls.some((c) => writes.includes(c.name))).toBe(false);
  });

  it("the menu shows what the person may do there: the maintainer the folders, the admin the bundle", async () => {
    const entries = async (tree: Record<string, unknown>): Promise<string[]> => {
      const { adapter } = fakeAdapter((name) =>
        name === "list_bundles" ? { structuredContent: tree } : { structuredContent: {} },
      );
      render(
        <BundleTree
          adapter={adapter}
          onOpen={() => {}}
          onMutated={() => {}}
          onToast={() => {}}
          reloadKey={0}
        />,
      );
      fireEvent.click(await screen.findByRole("button", { name: "Open “internal”" }));
      fireEvent.click(screen.getByRole("button", { name: "Actions for “guidelines”" }));
      await screen.findAllByRole("menuitem");
      const names = screen.getAllByRole("menuitem").map((m) => m.textContent ?? "");
      cleanup();
      return names;
    };
    const guidelines = TREE.bundles[1]!;
    // A maintainer who is no admin: folders and notes, not the bundle.
    const maintainer = await entries({
      ...TREE,
      admin: false,
      bundles: [TREE.bundles[0], { ...guidelines, may_change: true }],
    });
    expect(maintainer).toEqual(["New subfolder…", "Select all notes"]);
    // An admin who may not change the notes: the bundle, not its folders.
    const admin = await entries({
      ...TREE,
      admin: true,
      bundles: [TREE.bundles[0], { ...guidelines, may_change: false }],
    });
    expect(admin).toEqual(["Rename…", "Delete", "Check…"]);
  });

  it("creating a bundle goes through create_bundle with its readers", async () => {
    const { adapter, calls } = treeAdapter();
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "+ New bundle" }));
    fireEvent.change(screen.getByLabelText("Folder name"), {
      target: { value: "legal" },
    });
    fireEvent.change(screen.getByLabelText("Reader groups"), {
      target: { value: "curators, legal" },
    });
    // A bundle needs groups that may change it (ADR 0014); without them
    // «Create» stays off (the server refuses such a bundle).
    expect((screen.getByText("Create") as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.change(screen.getByLabelText("maintainers – may change"), {
      target: { value: "legal" },
    });
    fireEvent.click(screen.getByText("Create"));

    await waitFor(() =>
      expect(calls.some((c) => c.name === "create_bundle")).toBe(true),
    );
    const call = calls.find((c) => c.name === "create_bundle")!;
    expect(call.args["path"]).toBe("legal");
    expect(call.args["readers"]).toEqual(["curators", "legal"]);
    expect(call.args["maintainers"]).toEqual(["legal"]);
    // Without a policy of edge suggestions the switch is not shown and
    // nothing is sent for it (ADR 0087).
    expect(screen.queryByLabelText("Edge suggestions by a language model")).toBeNull();
    expect(call.args).not.toHaveProperty("edge_suggestions");
  });

  it("with a policy: the switch is on by default; off, the bundle is created excluded in the same call (ADR 0087)", async () => {
    for (const off of [false, true]) {
      const { adapter, calls } = treeAdapter({ policy: true });
      render(
        <BundleTree
          adapter={adapter}
          onOpen={() => {}}
          onMutated={() => {}}
          onToast={() => {}}
          reloadKey={0}
        />,
      );
      fireEvent.click(await screen.findByRole("button", { name: "+ New bundle" }));
      fireEvent.change(screen.getByLabelText("Folder name"), { target: { value: "legal" } });
      fireEvent.change(screen.getByLabelText("maintainers – may change"), { target: { value: "legal" } });
      const box = (await screen.findByLabelText("Edge suggestions by a language model")) as HTMLInputElement;
      expect(box.checked).toBe(true);
      if (off) fireEvent.click(box);
      fireEvent.click(screen.getByText("Create"));
      await waitFor(() => expect(calls.some((c) => c.name === "create_bundle")).toBe(true));
      const call = calls.find((c) => c.name === "create_bundle")!;
      if (off) expect(call.args["edge_suggestions"]).toBe(false);
      else expect(call.args).not.toHaveProperty("edge_suggestions");
      cleanup();
    }
  });
});

describe("an empty tree offers the one act that can start it", () => {
  const EMPTY = { bundles: [], plain_folders: ["inbox"], groups: ["everyone"] };

  function emptyAdapter() {
    return fakeAdapter((name) => {
      if (name === "list_bundles") return { structuredContent: EMPTY };
      if (name === "list_inbox") return { structuredContent: { inbox: [] } };
      if (name === "create_bundle")
        return {
          structuredContent: { bundle_id: "bnd_7f3a91", commit: "abc" },
        };
      return { structuredContent: {} };
    });
  }

  it("does not leave the user in a dead end", async () => {
    // The bar with «+ New bundle» belongs to a tree with bundles.
    const { adapter, calls } = emptyAdapter();
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    // An empty tree needs a way to create the first bundle.
    await waitFor(() => screen.getByText("Create the first bundle"));
    expect(screen.getByText(/No bundles yet/)).toBeTruthy();

    fireEvent.click(screen.getByText("Create the first bundle"));
    await waitFor(() => screen.getByLabelText("Folder name"));

    fireEvent.change(screen.getByLabelText("Folder name"), {
      target: { value: "bundles/acme" },
    });
    fireEvent.change(screen.getByLabelText("maintainers – may change"), {
      target: { value: "acme" },
    });
    fireEvent.click(screen.getByText("Create"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "create_bundle")).toBe(true),
    );
  });

  it("says nothing about bundlePaths — that was a rename artefact", async () => {
    const { adapter } = emptyAdapter();
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    await waitFor(() => screen.getByText(/No bundles yet/));
    expect(screen.queryByText(/bundlePaths/)).toBeNull();
  });
});

describe("the inbox is not in «Settings → Bundles»", () => {
  // The inbox shows its fill level and hands filing to the window on the
  // start page (inbox-hint.test.tsx, inbox-filing.test.tsx). Here it took
  // room from the folders and was a second way to the same window
  // (docs/entwurf/ordner-verwalten.md#tfx-3321786): neither its list nor
  // the folders of the inboxes are here.
  it("asks for no inbox, shows none, and no folder of an inbox", async () => {
    const { adapter, calls } = fakeAdapter((name) =>
      name === "list_bundles"
        ? { structuredContent: { ...TREE, plain_folders: [...TREE.plain_folders, "internal/guidelines/inbox"] } }
        : name === "list_inbox"
          ? { structuredContent: INBOX }
          : { structuredContent: {} },
    );
    render(
      <BundleTree
        adapter={adapter}
        onOpen={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
        reloadKey={0}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open “internal”" }));
    fireEvent.click(screen.getByRole("button", { name: "Open “guidelines”" }));
    expect(calls.some((c) => c.name === "list_inbox")).toBe(false);
    expect(screen.queryByText("Retention")).toBeNull();
    expect(screen.queryByText("inbox")).toBeNull();
    expect(screen.queryByText("Inbox")).toBeNull();
  });
});

const VOCAB = {
  terms: [
    {
      kind: "type",
      term: "guideline",
      synonyms: ["richtlinie"],
      default_tier: "recommended",
      default_review_interval: "3M",
      curation_cap: "human_on_doubt",
      usage: 4,
    },
    { kind: "type", term: "principle", synonyms: [], usage: 0 },
    { kind: "relation", term: "see_also", synonyms: [], usage: 7 },
  ],
};

describe("vocabulary management", () => {
  it("lists terms with the counts, synonyms and per-type defaults", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: VOCAB }));
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    await waitFor(() => screen.getByText("guideline"));
    expect(screen.getByText("4")).toBeTruthy();
    // Each synonym is now its own element with a remove control beside it.
    expect(screen.getByLabelText("Remove the synonym richtlinie")).toBeTruthy();
    // The per-type defaults were in the data but never in the interface.
    expect(screen.getByText(/default bindingness recommended/)).toBeTruthy();
    expect(screen.getByText(/review every 3M/)).toBeTruthy();
  });

  it("shows tags and relations too, not only types", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: VOCAB }));
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    await waitFor(() => screen.getByText("guideline"));
    // The switcher's label follows the interface language ("Relations" /
    // "Relationen"); the value it sends stays `relation`.
    fireEvent.click(screen.getByText("Relations"));
    expect(screen.getByText("see_also")).toBeTruthy();
  });

  it("a relation with a role offers no «merge» and no «remove», and says why; one without a role keeps both (ADR 0086)", async () => {
    const withRole = {
      terms: [
        { kind: "relation", term: "see_also", synonyms: [], usage: 7 },
        { kind: "relation", term: "widerspricht", synonyms: [], role: "contradiction", usage: 0 },
      ],
    };
    const { adapter } = fakeAdapter(() => ({ structuredContent: withRole }));
    render(<VocabularyPanel adapter={adapter} initialKind="relation" onToast={() => {}} onMutated={() => {}} />);
    await waitFor(() => screen.getByText("widerspricht"));
    expect(screen.getAllByText(/can be renamed, but not removed or merged/)).toHaveLength(1);
    // Two terms, but merge and remove only once: at «see_also».
    expect(screen.getAllByText("merge into…")).toHaveLength(1);
    expect(screen.getAllByText("remove")).toHaveLength(1);
    expect(screen.getAllByText("rename…")).toHaveLength(2);
  });

  it("previews a merge before writing anything, then commits it", async () => {
    const { adapter, calls } = fakeAdapter((name, args) => {
      if (name === "list_vocabulary") return { structuredContent: VOCAB };
      if (name === "merge_vocabulary_terms") {
        return {
          structuredContent: {
            preview: args["confirm"] !== true,
            sites: [
              {
                file: "internal/guidelines/a.md",
                section_id: "sec-1",
                where: "section_type",
              },
              { file: "internal/guidelines/b.md", where: "file_type" },
            ],
          },
        };
      }
      return { structuredContent: {} };
    });
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    await waitFor(() => screen.getByText("guideline"));
    fireEvent.click(screen.getAllByText("merge into…")[0]!);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Merge into"), "principle");
    fireEvent.click(screen.getByText("Show what changes"));

    // The preview is not politeness: a merge rewrites many notes at once.
    await waitFor(() => screen.getByText(/2 sites will be rewritten/));
    const first = calls.find((c) => c.name === "merge_vocabulary_terms")!;
    expect(first.args["confirm"]).toBe(false);

    fireEvent.click(screen.getByText("Merge 2 sites"));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.name === "merge_vocabulary_terms").length,
      ).toBe(2),
    );
    expect(
      calls.filter((c) => c.name === "merge_vocabulary_terms")[1]!.args[
        "confirm"
      ],
    ).toBe(true);
  });

  it("a term still in use is not removed; the sites are shown instead", async () => {
    const { adapter } = fakeAdapter((name) => {
      if (name === "list_vocabulary") return { structuredContent: VOCAB };
      if (name === "remove_vocabulary_term") {
        return {
          structuredContent: {
            sites: [{ file: "internal/guidelines/a.md", where: "file_type" }],
          },
        };
      }
      return { structuredContent: {} };
    });
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    await waitFor(() => screen.getByText("guideline"));
    fireEvent.click(screen.getAllByText("remove")[0]!);
    await waitFor(() => screen.getByText(/is still used in 1 place/));
    expect(screen.getByText(/Nothing was removed/)).toBeTruthy();
  });
});

describe("the three-way merge", () => {
  const ORIGINAL = "Timeout is 30 seconds.\n\nRetries are capped at three.";
  const PROPOSAL = "Timeout is 77 seconds.\n\nRetries are capped at three.";

  it("splits on paragraphs and marks the ones both sides agree on", () => {
    const blocks = buildBlocks(ORIGINAL, PROPOSAL);
    const shared = blocks.filter((b) => b.unchanged).map((b) => b.text);
    expect(shared).toEqual([
      "Retries are capped at three.",
      "Retries are capped at three.",
    ]);
    expect(blocks.filter((b) => !b.unchanged)).toHaveLength(2);
  });

  it("starts from the proposal, so every click is a step away from no-change", () => {
    render(
      <MergeView
        previousBody={ORIGINAL}
        proposedBody={PROPOSAL}
        onResolve={() => {}}
        onCancel={() => {}}
      />,
    );
    const result = screen.getByLabelText("Merged text") as HTMLTextAreaElement;
    expect(result.value).toBe(PROPOSAL);
  });

  it("adopts a paragraph from either side and saves only the result", async () => {
    let saved: string | null = null;
    render(
      <MergeView
        previousBody={ORIGINAL}
        proposedBody={PROPOSAL}
        onResolve={(b) => {
          saved = b;
        }}
        onCancel={() => {}}
      />,
    );
    const result = screen.getByLabelText("Merged text") as HTMLTextAreaElement;
    fireEvent.change(result, { target: { value: "" } });
    // The interesting case is neither "all mine" nor "all theirs".
    fireEvent.click(screen.getAllByText("take")[0]!); // original's first
    fireEvent.click(screen.getAllByText("take")[3]!); // proposal's second

    fireEvent.click(screen.getByText("Save result"));
    await waitFor(() => expect(saved).not.toBeNull());
    expect(saved).toBe(
      "Timeout is 30 seconds.\n\nRetries are capped at three.",
    );
  });
});

describe("confirming is the signed-in person's (ADR 0014)", () => {
  const NOTE = {
    file: "bundles/retail/retention.md",
    frontmatter: { title: "Retention" },
    sections: [
      {
        id: "sec-aaa111",
        title: "Retention",
        depth: 1,
        body: "Kept ten years.",
        state: {
          validity: "current",
          curation: "human_only",
        },
        derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
      },
    ],
  };

  // The server takes the signed-in person, and the editor greys out «Confirm» where the
  // person lacks the role confirmer.
  function rolesAdapter(mayConfirm: boolean | undefined) {
    return fakeAdapter((name) => {
      if (name === "list_relations")
        return { structuredContent: { pending: [] } };
      if (name === "list_bundles")
        return {
          structuredContent: {
            bundles: [
              {
                path: "bundles/retail",
                bundle_id: "bnd_000002",
                readers: ["everyone"],
                ...(mayConfirm === undefined
                  ? {}
                  : { may_confirm: mayConfirm, may_change: true }),
              },
            ],
          },
        };
      if (name === "confirm_section")
        return { structuredContent: { derived: { trust: "confirmed" } } };
      return { structuredContent: {} };
    });
  }

  function renderNote(adapter: ReturnType<typeof rolesAdapter>["adapter"]) {
    render(
      <NotePanel
        adapter={adapter}
        note={NOTE as never}
        activeSectionId="sec-aaa111"
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );
  }

  it("with the role confirmer, one click confirms", async () => {
    const { adapter, calls } = rolesAdapter(true);
    renderNote(adapter);
    await clickConfirm();
    await waitFor(() =>
      expect(calls.filter((c) => c.name === "confirm_section").length).toBe(1),
    );
    expect(calls.some((c) => c.name === "set_operator")).toBe(false);
  });

  it("without the role confirmer, «Confirm» is greyed out and says why", async () => {
    const { adapter, calls } = rolesAdapter(false);
    renderNote(adapter);
    const button = (await waitFor(() =>
      screen.getByText("Confirm"),
    )) as HTMLButtonElement;
    await waitFor(() =>
      expect(button.title).toBe(
        "You may not confirm here: that needs the confirmer role in this bundle.",
      ),
    );
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(calls.some((c) => c.name === "confirm_section")).toBe(false);
  });

  it("an older server that says nothing about roles leaves «Confirm» on", async () => {
    const { adapter } = rolesAdapter(undefined);
    renderNote(adapter);
    await clickConfirm();
  });
});

describe("the reset dialog says why it is locked", () => {
  it("uses exactly the phrase the server checks against", () => {
    // The editor keeps a copy to avoid bundling node:crypto; keep both equal.
    expect(RESET_CONFIRMATION).toBe("DELETE ALL KNOWLEDGE");
  });

  it("does not put the required phrase in the placeholder", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <BundleActions
        adapter={adapter}
        onChanged={() => {}}
        onToast={() => {}}
      />,
    );
    fireEvent.click(screen.getByText(/Reset/i));
    const field = screen.getByLabelText(
      "Confirmation phrase",
    ) as HTMLInputElement;

    // A placeholder showing the phrase would look like a filled field.
    expect(field.value).toBe("");
    expect(field.placeholder).not.toBe("DELETE ALL KNOWLEDGE");
    expect(screen.getByText(/The field is empty/)).toBeTruthy();
  });

  it("names what is still wrong while the phrase is incomplete", async () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <BundleActions
        adapter={adapter}
        onChanged={() => {}}
        onToast={() => {}}
      />,
    );
    fireEvent.click(screen.getByText(/Reset/i));
    fireEvent.change(screen.getByLabelText("Confirmation phrase"), {
      target: { value: "DELETE ALL KNOWLE" },
    });
    expect(screen.getByText(/not the phrase yet/)).toBeTruthy();
    expect(
      (screen.getByText("Delete everything") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("unlocks on the exact phrase and sends it verbatim", async () => {
    const { adapter, calls } = fakeAdapter(() => ({
      structuredContent: { deleted: ["a.md"] },
    }));
    render(
      <BundleActions
        adapter={adapter}
        onChanged={() => {}}
        onToast={() => {}}
      />,
    );
    fireEvent.click(screen.getByText(/Reset/i));
    fireEvent.change(screen.getByLabelText("Confirmation phrase"), {
      target: { value: "DELETE ALL KNOWLEDGE" },
    });
    const button = screen.getByText("Delete everything") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(screen.queryByText(/The field is empty/)).toBeNull();

    fireEvent.click(button);
    await waitFor(() =>
      expect(calls.some((c) => c.name === "reset_knowledge")).toBe(true),
    );
    // Exactly what the server checks against — no trimming, no normalising.
    expect(
      calls.find((c) => c.name === "reset_knowledge")!.args["confirm"],
    ).toBe("DELETE ALL KNOWLEDGE");
  });
});

describe("moving a note is not an inbox privilege", () => {
  const TREE = {
    bundles: [{ path: "", bundle_id: "bnd_1", readers: ["everyone"] }],
    plain_folders: ["inbox"],
  };

  function moveAdapter(fileNote: unknown) {
    return fakeAdapter((name) => {
      if (name === "list_bundles") return { structuredContent: TREE };
      if (name === "file_note") return fileNote as never;
      return { structuredContent: {} };
    });
  }

  it("offers a destination for a note that is already filed", async () => {
    const { adapter, calls } = moveAdapter({
      structuredContent: { to: "steuern/finanzamt.md" },
    });
    render(
      <MoveNote
        adapter={adapter}
        file="finanzamt.md"
        onMoved={() => {}}
        onToast={() => {}}
      />,
    );
    fireEvent.click(screen.getByText("Move…"));
    await waitFor(() => screen.getByLabelText("Destination folder"));

    // Free text, not a picker: an ordinary folder does not exist until a note
    // is filed into it, so a list could never offer the first one.
    await userEvent
      .setup()
      .type(await screen.findByLabelText("Destination folder"), "steuern");
    fireEvent.click(screen.getByText("Move"));

    await waitFor(() =>
      expect(calls.some((c) => c.name === "file_note")).toBe(true),
    );
    expect(calls.find((c) => c.name === "file_note")!.args).toEqual({
      from: "finanzamt.md",
      to: "steuern",
    });
  });

  it("sends the note as it was when the box opened; changed meanwhile: nothing moves, the note reloads", async () => {
    // ADR 0019: the target is chosen from the content seen. Both halves:
    // the base goes out, and a refusal reloads instead of moving.
    let stale = 0;
    const messages: string[] = [];
    const { adapter, calls } = moveAdapter({
      isError: true,
      structuredContent: {
        error: {
          code: "note_changed",
          message: "changed",
          reason: "note_changed",
          params: { file: "finanzamt.md" },
        },
      },
    });
    const moved: string[] = [];
    render(
      <MoveNote
        adapter={adapter}
        file="finanzamt.md"
        noteFingerprint="sha256:seen"
        onStale={() => (stale += 1)}
        onMoved={(to) => moved.push(to)}
        onToast={(m, isErr) => {
          if (isErr) messages.push(m);
        }}
      />,
    );
    fireEvent.click(screen.getByText("Move…"));
    await userEvent
      .setup()
      .type(await screen.findByLabelText("Destination folder"), "steuern");
    fireEvent.click(screen.getByText("Move"));
    await waitFor(() => expect(stale).toBe(1));
    expect(calls.find((c) => c.name === "file_note")!.args).toEqual({
      from: "finanzamt.md",
      to: "steuern",
      base_fingerprint: "sha256:seen",
    });
    expect(moved).toEqual([]);
    expect(messages[0]).toMatch(/Someone else changed finanzamt.md/);
    // Not asked to supersede: the refusal was not about references.
    expect(calls.some((c) => c.name === "supersede_note")).toBe(false);
  });

  it("shows the refusal whole, because it names what to do instead", async () => {
    const messages: string[] = [];
    const { adapter } = moveAdapter({
      isError: true,
      text:
        "is referenced by 2 edge(s) … Create the section in the target and set " +
        "this one to superseded pointing at it.",
    });
    render(
      <MoveNote
        adapter={adapter}
        file="finanzamt.md"
        onMoved={() => {}}
        onToast={(m, isErr) => {
          if (isErr) messages.push(m);
        }}
      />,
    );
    fireEvent.click(screen.getByText("Move…"));
    await userEvent
      .setup()
      .type(await screen.findByLabelText("Destination folder"), "steuern");
    fireEvent.click(screen.getByText("Move"));
    await waitFor(() => expect(messages.length).toBe(1));
    expect(messages[0]).toMatch(/superseded/);
  });

  it("refuses a move to where the note already is", async () => {
    const messages: string[] = [];
    const { adapter, calls } = moveAdapter({ structuredContent: {} });
    render(
      <MoveNote
        adapter={adapter}
        file="steuern/finanzamt.md"
        onMoved={() => {}}
        onToast={(m, isErr) => {
          if (isErr) messages.push(m);
        }}
      />,
    );
    fireEvent.click(screen.getByText("Move…"));
    await userEvent
      .setup()
      .type(await screen.findByLabelText("Destination folder"), "steuern");
    fireEvent.click(screen.getByText("Move"));
    await waitFor(() => expect(messages.length).toBe(1));
    expect(calls.some((c) => c.name === "file_note")).toBe(false);
  });
});

describe("the two edits a note actually needs", () => {
  const SECTION = {
    id: "sec-aaa111",
    title: "Zusammenfassung",
    depth: 2,
    body: "Text.",
    state: {
      id: "sec-aaa111",
      type: "unknown_type",
      validity: "current",
      curation: "human_only",
      classification: "internal",
    },
    derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
  };
  const NOTE = {
    file: "steuern/finanzamt.md",
    frontmatter: {},
    sections: [SECTION],
  };

  function notePanel(handler: Parameters<typeof fakeAdapter>[0]) {
    const made = fakeAdapter(handler);
    render(
      <NotePanel
        adapter={made.adapter}
        note={NOTE as never}
        // Axes and actions only appear on the section in work.
        activeSectionId="sec-aaa111"
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );
    return made;
  }

  it("shows a Set button as soon as the Kind differs, and commits on Enter", async () => {
    // The free-text type field needs a visible commit, unlike the selects.
    const { calls } = notePanel((name) =>
      name === "list_vocabulary"
        ? {
            structuredContent: { terms: [{ kind: "type", term: "guideline" }] },
          }
        : { structuredContent: { state: {} } },
    );
    const field = (await waitFor(() =>
      screen.getByLabelText("Kind"),
    )) as HTMLInputElement;
    // Wait for the curated list, so this exercises the already-curated path.
    await waitFor(() =>
      expect(calls.some((c) => c.name === "list_vocabulary")).toBe(true),
    );

    // Nothing to save yet, so no button.
    expect(screen.queryByText("Set")).toBeNull();

    // The Kind field is a combobox that reacts to real typing, not to a bare
    // change event, hence user-event.
    const user = userEvent.setup();
    await user.clear(field);
    await user.type(field, "guideline");
    expect(screen.getByText("Set")).toBeTruthy();

    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(calls.some((c) => c.name === "set_section_state")).toBe(true),
    );
  });

  it("lets the placeholder type be corrected, with the curated ones suggested", async () => {
    const { calls } = notePanel((name) => {
      if (name === "list_vocabulary")
        return {
          structuredContent: {
            terms: [
              { kind: "type", term: "guideline" },
              { kind: "tag", term: "steuern" },
            ],
          },
        };
      return { structuredContent: { state: {} } };
    });

    // `unknown_type` is a placeholder and must be correctable.
    const field = (await waitFor(() =>
      screen.getByLabelText("Kind"),
    )) as HTMLInputElement;
    expect(field.value).toBe("unknown_type");

    const user = userEvent.setup();
    await user.clear(field);
    await user.type(field, "guideline");
    // Visible commit: a button appears the moment the value differs.
    await user.click(screen.getByText("Set"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "set_section_state")).toBe(true),
    );
    expect(
      (
        calls.find((c) => c.name === "set_section_state")!.args["patch"] as {
          type: string;
        }
      ).type,
    ).toBe("guideline");
  });

  it("asks before deleting a section, then calls delete_section", async () => {
    const { calls } = notePanel(() => ({ structuredContent: {} }));
    // Deleting now sits behind «…» with the other rare and destructive acts.
    fireEvent.click(await waitFor(() => screen.getByLabelText("More actions")));
    fireEvent.click(await screen.findByText("Delete section"));
    // Two clicks, because a section is content and the button sits next to
    // ordinary edits.
    expect(screen.getByText("Delete this section?")).toBeTruthy();
    fireEvent.click(screen.getByText("Yes, delete"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "delete_section")).toBe(true),
    );
  });

  it("shows the refusal when something still points at the section", async () => {
    const messages: string[] = [];
    const made = fakeAdapter((name) =>
      name === "delete_section"
        ? {
            isError: true,
            text: "refused: 2 incoming reference(s) from sec-bbb222",
          }
        : { structuredContent: {} },
    );
    render(
      <NotePanel
        adapter={made.adapter}
        note={NOTE as never}
        activeSectionId="sec-aaa111"
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={(m, isErr) => {
          if (isErr) messages.push(m);
        }}
      />,
    );
    fireEvent.click(await waitFor(() => screen.getByLabelText("More actions")));
    fireEvent.click(await screen.findByText("Delete section"));
    fireEvent.click(screen.getByText("Yes, delete"));
    await waitFor(() => expect(messages.length).toBe(1));
    expect(messages[0]).toMatch(/incoming reference/);
  });
});

describe("a person asks for a fresh review", () => {
  const section = (trust: "confirmed" | "unconfirmed") => ({
    id: "sec-aaa111",
    title: "Zusammenfassung",
    depth: 2,
    body: "Text.",
    state: {
      id: "sec-aaa111",
      type: "guideline",
      validity: "current",
      curation: "human_only",
      classification: "internal",
    },
    derived: {
      trust,
      okf: trust === "confirmed" ? "human-reviewed" : "unverified",
      hash: "sha256:0",
    },
  });
  function panel(trust: "confirmed" | "unconfirmed") {
    const mutated: number[] = [];
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <NotePanel
        adapter={made.adapter}
        note={
          { file: "a.md", frontmatter: {}, sections: [section(trust)] } as never
        }
        activeSectionId="sec-aaa111"
        onSectionFocus={() => {}}
        onMutated={() => mutated.push(1)}
        onToast={() => {}}
      />,
    );
    return { ...made, mutated };
  }

  it("sits in the «⋯» menu of a confirmed section and calls request_review", async () => {
    const { calls, mutated } = panel("confirmed");
    // Not a button of its own: rare, and it takes the section out of the
    // cloud index until someone confirms it again.
    expect(
      screen.queryByRole("button", { name: "Ask for a fresh review" }),
    ).toBeNull();
    fireEvent.click(await waitFor(() => screen.getByLabelText("More actions")));
    fireEvent.click(await screen.findByText("Ask for a fresh review"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "request_review")).toBe(true),
    );
    expect(calls.find((c) => c.name === "request_review")!.args).toEqual({
      file: "a.md",
      section_id: "sec-aaa111",
    });
    await waitFor(() => expect(mutated.length).toBe(1));
  });

  it("is not offered for a section that is already waiting for a review", async () => {
    panel("unconfirmed");
    fireEvent.click(await waitFor(() => screen.getByLabelText("More actions")));
    await screen.findByText("Delete section");
    expect(screen.queryByText("Ask for a fresh review")).toBeNull();
  });
});

describe("an empty vocabulary is not a closed door", () => {
  const SECTION = {
    id: "sec-aaa111",
    title: "Zusammenfassung",
    depth: 2,
    body: "Text.",
    state: {
      id: "sec-aaa111",
      type: "unknown_type",
      validity: "current",
      curation: "human_only",
      classification: "internal",
    },
    derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
  };

  it("offers to curate the term instead of only refusing it", async () => {
    // A fresh bundle has no curated types, so an uncurated type must be curatable here.
    const { adapter, calls } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <AxesPanel
        adapter={adapter}
        file="a.md"
        state={SECTION.state as never}
        derived={SECTION.derived as never}
        siblingIds={[]}
        knownTypes={[]}
        onChanged={() => {}}
        onError={() => {}}
      />,
    );
    const field = screen.getByLabelText("Kind") as HTMLInputElement;
    const user = userEvent.setup();
    await user.clear(field);
    await user.type(field, "guideline");

    // The commit is visible, not hidden behind losing focus.
    await user.click(screen.getByText("Set"));
    await waitFor(() => screen.getByText(/Curate "guideline" and use it/));
    expect(calls.some((c) => c.name === "set_section_state")).toBe(false);

    fireEvent.click(screen.getByText(/Curate "guideline" and use it/));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "add_vocabulary_term")).toBe(true),
    );
    // Curated first, because the commit gate checks the vocabulary.
    expect(calls.map((c) => c.name)).toEqual([
      "add_vocabulary_term",
      "set_section_state",
    ]);
  });

  it("applies a curated type straight away", async () => {
    const { adapter, calls } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <AxesPanel
        adapter={adapter}
        file="a.md"
        state={SECTION.state as never}
        derived={SECTION.derived as never}
        siblingIds={[]}
        knownTypes={["guideline"]}
        onChanged={() => {}}
        onError={() => {}}
      />,
    );
    const user = userEvent.setup();
    const field = screen.getByLabelText("Kind");
    await user.clear(field);
    await user.type(field, "guideline");
    await user.click(screen.getByText("Set"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "set_section_state")).toBe(true),
    );
    expect(calls.some((c) => c.name === "add_vocabulary_term")).toBe(false);
  });

  it("the vocabulary panel can seed an empty vocabulary", async () => {
    const { adapter, calls } = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? { structuredContent: { terms: [] } }
        : { structuredContent: {} },
    );
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    await waitFor(() => screen.getByText(/No Types curated yet/));
    fireEvent.click(screen.getByText("+ new Type"));
    fireEvent.change(screen.getByLabelText("New term"), {
      target: { value: "guideline" },
    });
    fireEvent.click(screen.getByText("Add Type"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "add_vocabulary_term")).toBe(true),
    );
  });

  it("a new relation needs its name from the other end (ADR 0044)", async () => {
    const { adapter, calls } = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? { structuredContent: { terms: [] } }
        : { structuredContent: {} },
    );
    render(
      <VocabularyPanel
        adapter={adapter}
        initialKind="relation"
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    await waitFor(() => screen.getByText(/new Relation/));
    fireEvent.click(screen.getByText(/new Relation/));
    fireEvent.change(screen.getByLabelText("New term"), {
      target: { value: "ersetzt" },
    });
    const add = screen.getByText("Add Relation") as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reverse name"), {
      target: { value: "abgelöst durch" },
    });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    await waitFor(() =>
      expect(
        calls.find((c) => c.name === "add_vocabulary_term")?.args,
      ).toMatchObject({ kind: "relation", term: "ersetzt", reverse: "abgelöst durch" }),
    );
  });
});

describe("a named usage site is a way to get there", () => {
  const VOCAB_ONE = {
    terms: [{ kind: "type", term: "xxx", synonyms: [], usage: 1 }],
  };

  it("jumps to the note and the section that still uses the term", async () => {
    const opened: { file: string; section?: string }[] = [];
    const { adapter } = fakeAdapter((name) => {
      if (name === "list_vocabulary") return { structuredContent: VOCAB_ONE };
      if (name === "remove_vocabulary_term") {
        return {
          structuredContent: {
            sites: [
              {
                file: "steuern/research/finanzamt.md",
                section_id: "sec-d1a95a",
                where: "section_type",
              },
            ],
          },
        };
      }
      return { structuredContent: {} };
    });
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
        onOpenNote={(file, section) => opened.push({ file, section })}
      />,
    );
    await waitFor(() => screen.getByText("xxx"));
    fireEvent.click(screen.getByText("remove"));

    // Naming the site and then leaving the reader to find it is half an answer.
    const site = await waitFor(() => screen.getByTitle("Open this note"));
    fireEvent.click(site);
    expect(opened).toEqual([
      { file: "steuern/research/finanzamt.md", section: "sec-d1a95a" },
    ]);
  });

  it("degrades to plain text when no handler is given", async () => {
    const { adapter } = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? { structuredContent: VOCAB_ONE }
        : {
            structuredContent: {
              sites: [{ file: "a.md", where: "file_type" }],
            },
          },
    );
    render(
      <VocabularyPanel
        adapter={adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    await waitFor(() => screen.getByText("xxx"));
    fireEvent.click(screen.getByText("remove"));
    await waitFor(() => screen.getByText(/a\.md/));
    expect(screen.queryByTitle("Open this note")).toBeNull();
  });
});

describe("a synonym can be acted on, renamed, described", () => {
  const TERMS = {
    terms: [
      {
        kind: "type",
        term: "guideline",
        synonyms: ["xxx", "guideline1"],
        usage: 1,
      },
    ],
  };

  function panel(handler: Parameters<typeof fakeAdapter>[0]) {
    const made = fakeAdapter(handler);
    render(
      <VocabularyPanel
        adapter={made.adapter}
        onToast={() => {}}
        onMutated={() => {}}
      />,
    );
    return made;
  }

  it("removes a single synonym, which had no control at all before", async () => {
    // A synonym left over from a merge must be removable on its own.
    const { calls } = panel((name) =>
      name === "list_vocabulary"
        ? { structuredContent: TERMS }
        : { structuredContent: {} },
    );
    const drop = await waitFor(() =>
      screen.getByLabelText("Remove the synonym guideline1"),
    );
    fireEvent.click(drop);
    await waitFor(() =>
      expect(calls.some((c) => c.name === "remove_vocabulary_term")).toBe(true),
    );
    expect(
      calls.find((c) => c.name === "remove_vocabulary_term")!.args,
    ).toEqual({
      kind: "type",
      term: "guideline1",
    });
  });

  it("renames with a preview, and the old name does not survive", async () => {
    const { calls } = panel((name, args) => {
      if (name === "list_vocabulary") return { structuredContent: TERMS };
      if (name === "rename_vocabulary_term") {
        return {
          structuredContent: {
            preview: args["confirm"] !== true,
            sites: [
              { file: "a.md", section_id: "sec-1", where: "section_type" },
            ],
          },
        };
      }
      return { structuredContent: {} };
    });
    fireEvent.click(await waitFor(() => screen.getByText("rename…")));
    fireEvent.change(screen.getByLabelText("New name"), {
      target: { value: "richtlinie" },
    });
    fireEvent.click(screen.getByText("Show what changes"));
    // The singular is its own form.
    await waitFor(() => screen.getByText(/1 site will be rewritten/));

    fireEvent.click(screen.getByText("Rename 1 site"));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.name === "rename_vocabulary_term").length,
      ).toBe(2),
    );
  });

  it("lets a description be corrected, not only given once", async () => {
    const { calls } = panel((name) =>
      name === "list_vocabulary"
        ? { structuredContent: TERMS }
        : { structuredContent: {} },
    );
    fireEvent.click(await waitFor(() => screen.getByText("describe…")));
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Eine Regel, der Menschen folgen." },
    });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(calls.some((c) => c.name === "describe_vocabulary_term")).toBe(
        true,
      ),
    );
  });
});
