import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NoteView } from "../src/lib/adapter.js";
import { targetSearchOver } from "../src/lib/edges.js";
import { demoteHeadings, findHeadings, placementOf } from "../src/lib/headings.js";
import { CreateSection } from "../src/panels/CreateSection.js";
import { MarkdownField } from "../src/panels/MarkdownField.js";
import { NotePanel } from "../src/panels/NotePanel.js";
import { RelationsPanel } from "../src/panels/RelationsPanel.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * A fake adapter records every tool call, proving that each mutation is an MCP
 * tool call the agent could make too.
 */

const note: NoteView = {
  file: "auth.md",
  frontmatter: { title: "Auth", type: "guideline" },
  sections: [
    {
      id: "sec-a01f22",
      title: "Overview",
      depth: 2,
      body: "The auth service issues short-lived tokens.",
      state: {
        id: "sec-a01f22",
        type: "guideline",
        classification: "internal",
        validity: "current",
        tier: "binding",
        curation: "human_only",
      },
      derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
    },
  ],
};

describe("heading detection in a body", () => {
  it("finds ATX and setext headings but ignores fenced code", () => {
    const body = "Intro.\n\n## Test 3\n\n```\n# not a heading\n```\n\nUnderlined\n---\n";
    expect(findHeadings(body).map((h) => h.title)).toEqual(["Test 3", "Underlined"]);
  });

  it("demotes headings to bold text, keeping the words", () => {
    expect(demoteHeadings("Intro.\n\n### Test 3\n\nBody.\n")).toBe("Intro.\n\n**Test 3**\n\nBody.\n");
    expect(demoteHeadings("Title\n===\n\nBody.\n")).toBe("**Title**\n\nBody.\n");
  });

  it("places a deeper heading as a child and an equal one as a sibling", () => {
    expect(placementOf(3, 2)).toBe("child");
    expect(placementOf(2, 2)).toBe("sibling");
    expect(placementOf(1, 2)).toBe("sibling");
  });
});

describe("a heading in the body is a question, not a silent save", () => {
  const body = "Intro text.\n\n### Test 3\n\nthis is the content of test 2\n";

  function renderField(handler: Parameters<typeof fakeAdapter>[0]): ReturnType<typeof fakeAdapter> {
    const made = fakeAdapter(handler);
    render(
      <MarkdownField
        adapter={made.adapter}
        file="auth.md"
        sectionId="sec-a01f22"
        initialBody="Intro text."
        level={2}
        confirmed={false}
        readBody={() => body}
        onSaved={() => {}}
        onError={() => {}}
      />,
    );
    return made;
  }

  it("holds the save back and shows where the new note would land", async () => {
    const { calls } = renderField(() => ({
      structuredContent: { commit: "abc" },
    }));
    fireEvent.click(screen.getByText("Save section"));

    await screen.findByText(/contains a heading/i);
    expect(screen.getByText("Test 3")).toBeTruthy();
    expect(screen.getByText(/child of this note/)).toBeTruthy();
    // Nothing was written while the question is open.
    expect(calls).toHaveLength(0);
  });

  it("promotes through promote_heading — never write_section", async () => {
    const { calls } = renderField(() => ({
      structuredContent: { commit: "abc", promoted: [] },
    }));
    fireEvent.click(screen.getByText("Save section"));
    await screen.findByText(/contains a heading/i);
    fireEvent.click(screen.getByText("Create as new section"));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.name).toBe("promote_heading");
    expect(calls[0]!.args).toMatchObject({
      file: "auth.md",
      section_id: "sec-a01f22",
      body,
    });
  });

  it("demotes to bold text only when the human picks that, and then saves", async () => {
    const { calls } = renderField(() => ({
      structuredContent: { commit: "abc" },
    }));
    fireEvent.click(screen.getByText("Save section"));
    await screen.findByText(/contains a heading/i);
    fireEvent.click(screen.getByText("Keep as bold text"));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.name).toBe("write_section");
    expect(calls[0]!.args.body).toBe("Intro text.\n\n**Test 3**\n\nthis is the content of test 2\n");
  });

  it("cancelling writes nothing at all", async () => {
    const { calls } = renderField(() => ({ structuredContent: {} }));
    fireEvent.click(screen.getByText("Save section"));
    await screen.findByText(/contains a heading/i);
    fireEvent.click(screen.getByText("Cancel and edit"));

    await waitFor(() => expect(screen.queryByText(/contains a heading/i)).toBeNull());
    expect(calls).toHaveLength(0);
  });
});

describe("saving and vouching are two acts, with two buttons", () => {
  function renderField(confirmed: boolean, body = "Plain text with no heading."): ReturnType<typeof fakeAdapter> {
    const made = fakeAdapter(() => ({
      structuredContent: {
        commit: "abc",
        derived: {
          trust: "confirmed",
          okf: "human-reviewed",
          hash: "sha256:0",
        },
      },
    }));
    render(
      <MarkdownField
        adapter={made.adapter}
        file="auth.md"
        sectionId="sec-a01f22"
        initialBody="Old."
        level={2}
        confirmed={confirmed}
        readBody={() => body}
        onSaved={() => {}}
        onError={() => {}}
      />,
    );
    return made;
  }

  it("offers the second button only while the note is unconfirmed", () => {
    renderField(false);
    expect(screen.getByText("Save + confirm")).toBeTruthy();
    cleanup();
    renderField(true);
    expect(screen.queryByText("Save + confirm")).toBeNull();
  });

  it("a plain save never confirms", async () => {
    const { calls } = renderField(false);
    fireEvent.click(screen.getByText("Save section"));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.args.confirm).toBeUndefined();
  });

  it("the second button saves and confirms in one call", async () => {
    const { calls } = renderField(false);
    fireEvent.click(screen.getByText("Save + confirm"));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.name).toBe("write_section");
    expect(calls[0]!.args.confirm).toBe(true);
  });

  it("a heading still stops both buttons", async () => {
    const { calls } = renderField(false, "Intro.\n\n## New\n\nBody.\n");
    fireEvent.click(screen.getByText("Save + confirm"));
    await screen.findByText(/contains a heading/i);
    expect(calls).toHaveLength(0);
  });
});

describe("a machine rewrite keeps the version it replaced", () => {
  it("shows the previous text collapsed above the editor", () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    const withProposal: NoteView = {
      ...note,
      sections: [
        {
          ...note.sections[0]!,
          // The server reads it from git via `state.previous` and sends it
          // with the section (it was `state.previous_body` before
          // taflux-okf/1).
          state: { ...note.sections[0]!.state, previous: "0".repeat(40) },
          previous_body: "The auth service issues short-lived tokens.",
        },
      ],
    };
    // Only the section in work shows the replaced text (collapsed).
    render(
      <NotePanel
        adapter={adapter}
        note={withProposal}
        activeSectionId="sec-a01f22"
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );
    expect(screen.getByText(/An agent rewrote this text/)).toBeTruthy();
    expect(screen.getByText("The auth service issues short-lived tokens.")).toBeTruthy();
  });
});

describe("the relations panel reads the header and edits through MCP", () => {
  // The server computes the inward
  // mention from the index, a typed edge carries `state`, and edges owned by
  // other sections come back as `incoming`.
  const relations = [
    {
      rel: "parent",
      target: "auth.md#sec-000000",
      file: "auth.md",
      section_id: "sec-000000",
      origin: "structure" as const,
      title: "Introduction",
      dangling: false,
    },
    {
      rel: "mentioned_by",
      target: "ops.md#sec-999999",
      file: "ops.md",
      section_id: "sec-999999",
      origin: "incoming" as const,
      incoming: true,
      title: "Runbook",
      dangling: false,
    },
    {
      rel: "see_also",
      target: "taflux://bnd_a1b2c3/sec-888888",
      file: "ops.md",
      section_id: "sec-888888",
      origin: "stored" as const,
      state: "proposed" as const,
      // An agent's proposal says why (the edge note).
      note: "Beide nennen dieselben Schlüssel.",
      title: "Key rotation",
      dangling: false,
    },
    {
      rel: "depends_on",
      target: "ops.md#sec-777777",
      file: "ops.md",
      section_id: "sec-777777",
      origin: "incoming" as const,
      incoming: true,
      state: "confirmed" as const,
      title: "Deploy",
      dangling: false,
    },
  ];

  function renderPanel(): ReturnType<typeof fakeAdapter> {
    const made = fakeAdapter((name) =>
      name === "list_relations"
        ? {
            structuredContent: {
              file: "auth.md",
              section_id: "sec-a01f22",
              relations,
              pending: [relations[2]],
            },
          }
        : name === "list_vocabulary"
          ? {
              structuredContent: {
                terms: [{ kind: "relation", term: "see_also", synonyms: [] }],
              },
            }
          : { structuredContent: { hits: [] } },
    );
    // The block starts collapsed; `initiallyOpen` renders it expanded.
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={note}
        activeSectionId="sec-a01f22"
        onJump={() => {}}
        onMutated={() => {}}
        onError={() => {}}
        initiallyOpen
      />,
    );
    return made;
  }

  it("groups structure, inward mentions and curated edges, and flags what is pending", async () => {
    renderPanel();
    await screen.findByText("Curated edges");
    // The structure is computed from where the sections stand: behind a
    // click, so the edges people set come first (ADR 0087).
    expect(screen.queryByText("Structure")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Show structure \(\d+\)$/ }));
    expect(screen.getByText("Structure")).toBeTruthy();
    expect(screen.getByText("Inward mentions")).toBeTruthy();
    expect(screen.getByText("Curated edges")).toBeTruthy();
    expect(screen.getByText("1 pending")).toBeTruthy();
    expect(screen.getByText(/new see_also/)).toBeTruthy();
    // The reason stands under the proposal and under the edge itself.
    expect(screen.getAllByText("Beide nennen dieselben Schlüssel.")).toHaveLength(2);
  });

  it("offers Remove only on edges this end owns", async () => {
    renderPanel();
    await screen.findByText("Curated edges");
    // parent is derived, mentioned_by and depends_on start at another
    // section (incoming): only see_also is ours.
    expect(screen.getByText("Deploy")).toBeTruthy();
    expect(screen.getAllByText("Remove")).toHaveLength(1);
  });

  it("offers «Confirm edge» on a proposed edge this end owns, and confirms it through settle_relation (C4)", async () => {
    // docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-cb5d03b: confirmed only
    // by someone who reads both ends and may confirm here. The confirmed
    // incoming «Deploy» gets no button, nor does anything this end does
    // not own. Through settle_relation
    // (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-88b88e0), not
    // set_relation, which needs maintainer.
    const { calls } = renderPanel();
    await screen.findByText("Curated edges");
    expect(screen.getAllByText("Confirm edge")).toHaveLength(1);
    fireEvent.click(screen.getByText("Confirm edge"));
    await waitFor(() => expect(calls.some((c) => c.name === "settle_relation")).toBe(true));
    expect(calls.find((c) => c.name === "settle_relation")!.args).toEqual({
      file: "auth.md",
      section_id: "sec-a01f22",
      rel: "see_also",
      target: "taflux://bnd_a1b2c3/sec-888888",
      decision: "confirm",
    });
    expect(calls.some((c) => c.name === "set_relation")).toBe(false);
  });

  it("removes an edge through delete_relation", async () => {
    const { calls } = renderPanel();
    await screen.findByText("Curated edges");
    fireEvent.click(screen.getByText("Remove"));

    await waitFor(() => expect(calls.some((c) => c.name === "delete_relation")).toBe(true));
    expect(calls.find((c) => c.name === "delete_relation")!.args).toMatchObject({
      file: "auth.md",
      section_id: "sec-a01f22",
      rel: "see_also",
      target: "taflux://bnd_a1b2c3/sec-888888",
    });
  });

  it("orders the groups: curated, inward mentions, mentions, similar, structure", async () => {
    renderPanel();
    await screen.findByText("Curated edges");
    fireEvent.click(screen.getByRole("button", { name: /^Show structure/ }));
    const heads = [...document.querySelectorAll(".relbody .eyebrow")].map((e) => e.textContent);
    const order = ["Curated edges", "Inward mentions", "Similar (index)", "Structure"];
    expect(heads.filter((h) => order.includes(h ?? ""))).toEqual(order);
  });

  it("removes an incoming edge at the section that holds it, after asking", async () => {
    const { calls } = renderPanel();
    await screen.findByText("Curated edges");
    fireEvent.click(screen.getByRole("button", { name: "Remove…" }));
    // Nothing is written before the answer.
    expect(calls.some((c) => c.name === "delete_relation")).toBe(false);
    const ask = screen.getByText(/belongs to “Deploy”/).closest(".rel-ask")!;
    fireEvent.click(within(ask as HTMLElement).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(calls.some((c) => c.name === "delete_relation")).toBe(true));
    expect(calls.find((c) => c.name === "delete_relation")!.args).toEqual({
      file: "ops.md",
      section_id: "sec-777777",
      rel: "depends_on",
      target: "auth.md#sec-a01f22",
    });
  });

  it("asking can be cancelled; nothing is written", async () => {
    const { calls } = renderPanel();
    await screen.findByText("Curated edges");
    fireEvent.click(screen.getByRole("button", { name: "Remove…" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.querySelector(".rel-ask")).toBeNull();
    expect(calls.some((c) => c.name === "delete_relation")).toBe(false);
  });

  // No edge reopens a section (ADR 0048), and a confirmed edge is only marked for removal
  // unless the person may confirm at its owner. Both sides in one test: the
  // promise of a removal where it happens, the waiting wish where it does
  // not (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-421d5af).
  it("says whether an incoming edge goes at once or waits as a removal wish", async () => {
    const incoming = (id: string, title: string, state: "confirmed" | "proposed") => ({
      rel: "depends_on",
      target: `ops.md#${id}`,
      file: "ops.md",
      section_id: id,
      origin: "incoming" as const,
      incoming: true,
      state,
      title,
      dangling: false,
    });
    const show = async (mayConfirm: boolean): Promise<void> => {
      const made = fakeAdapter((name) =>
        name === "list_relations"
          ? {
              structuredContent: {
                file: "auth.md",
                section_id: "sec-a01f22",
                relations: [
                  incoming("sec-777777", "Deploy", "confirmed"),
                  incoming("sec-666666", "Rollback", "proposed"),
                ],
                pending: [],
              },
            }
          : name === "list_bundles"
            ? {
                structuredContent: {
                  bundles: [{ path: "", may_change: true, may_confirm: mayConfirm }],
                  signed_in: true,
                },
              }
            : { structuredContent: { hits: [] } },
      );
      render(
        <RelationsPanel
          adapter={made.adapter}
          note={note}
          activeSectionId="sec-a01f22"
          onJump={() => {}}
          onMutated={() => {}}
          onError={() => {}}
          initiallyOpen
        />,
      );
      await screen.findByText("Curated edges");
      // The rights arrive after the edges; the wording follows them. Until
      // they are here the question says «waits» (fail-closed), so the case
      // without confirmer must not be read before they arrived.
      await waitFor(() => expect(made.calls.some((c) => c.name === "list_bundles")).toBe(true));
      await new Promise((r) => setTimeout(r, 0));
    };
    /** Opens the question for the edge with this title and returns its words. */
    const askAbout = (title: string): void => {
      const row = screen.getByText(title).closest(".relrow-wrap") as HTMLElement;
      fireEvent.click(within(row).getByRole("button", { name: "Remove…" }));
    };
    const question = (): string => document.querySelector(".rel-ask > span")?.textContent ?? "";

    // Without confirmer there: the confirmed edge waits, the proposal goes.
    await show(false);
    askAbout("Deploy");
    await waitFor(() =>
      expect(question()).toBe(
        "The edge belongs to “Deploy”. A request to remove it is stored there; " +
          "it is removed once someone who may confirm there agrees.",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    askAbout("Rollback");
    expect(question()).toBe("The edge belongs to “Rollback” and is removed there.");
    cleanup();

    // With confirmer there: the confirmed edge goes at once too.
    await show(true);
    askAbout("Deploy");
    await waitFor(() => expect(question()).toBe("The edge belongs to “Deploy” and is removed there."));
  });

  // Typing the address is the way when the host passes no sections to pick
  // from (the harness, MCP Apps); the type comes from the vocabulary.
  it("adds an edge through set_relation, the target typed when there is no list", async () => {
    const { calls } = renderPanel();
    await screen.findByText("Curated edges");
    fireEvent.click(screen.getByText("+ Add relation"));
    await screen.findByLabelText("Kind of edge");
    fireEvent.change(screen.getByPlaceholderText(/Target/), {
      target: { value: "ops.md#sec-777777" },
    });
    fireEvent.click(screen.getByText("Add relation"));

    await waitFor(() => expect(calls.some((c) => c.name === "set_relation")).toBe(true));
    const args = calls.find((c) => c.name === "set_relation")!.args;
    expect(args).toMatchObject({
      rel: "see_also",
      target: "ops.md#sec-777777",
    });
    // No note typed: none sent.
    expect(args.note).toBeUndefined();
  });
});

describe("a person sets an edge: type from the vocabulary, target by title, a note", () => {
  const terms = [
    {
      kind: "relation",
      term: "betrifft",
      description: "Ändert sich dieser Abschnitt, gehört jener angesehen.",
      synonyms: [],
    },
    {
      kind: "relation",
      term: "widerspricht",
      description: "Beide sagen zur selben Frage Verschiedenes.",
      synonyms: ["contradicts"],
    },
    { kind: "type", term: "guideline", synonyms: [] },
  ];
  const targets = [
    {
      file: "bundles/internal/reisen-intern.md",
      id: "sec-c13b0a",
      title: "Bahn erste Klasse",
      noteTitle: "Reisen intern",
      folder: "internal",
    },
    {
      file: "bundles/foundation/reisen.md",
      id: "sec-85877d",
      title: "Lange Strecken",
      noteTitle: "Reisen",
      folder: "foundation",
    },
    {
      file: "bundles/alpha/kundenprojekt.md",
      id: "sec-f11487",
      title: "Anreise",
      noteTitle: "Kundenprojekt Alpha",
      folder: "alpha",
    },
  ];
  const self: NoteView = {
    ...note,
    file: "bundles/internal/reisen-intern.md",
    sections: [{ ...note.sections[0]!, id: "sec-c13b0a" }],
  };

  function renderWith(
    relations: unknown[] = [],
    over: Partial<NoteView["sections"][number]["derived"]> = {},
  ): ReturnType<typeof fakeAdapter> {
    const made = fakeAdapter((name) => {
      if (name === "list_vocabulary") return { structuredContent: { terms } };
      // The form does not ask list_bundles (ADR 0017).
      if (name === "list_relations") return { structuredContent: { relations, pending: [] } };
      return { structuredContent: { hits: [], commit: "abc" } };
    });
    const withTrust: NoteView = {
      ...self,
      sections: [
        {
          ...self.sections[0]!,
          derived: { ...self.sections[0]!.derived, ...over },
        },
      ],
    };
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={withTrust}
        activeSectionId="sec-c13b0a"
        targets={targetSearchOver(targets)}
        onJump={() => {}}
        onMutated={() => {}}
        onError={() => {}}
        initiallyOpen
      />,
    );
    return made;
  }

  // This vocabulary gives no type the roles contradiction or exception:
  // even with «widerspricht» chosen, there is nothing to resolve into.
  it("does not offer «resolve as an exception» where the vocabulary marks no contradiction and exception type", async () => {
    renderWith();
    fireEvent.click(await screen.findByText("+ Add relation"));
    fireEvent.change(await screen.findByLabelText("Kind of edge"), {
      target: { value: "widerspricht" },
    });
    expect(screen.queryByLabelText("Resolve as an exception right away")).toBeNull();
  });

  it("offers only the curated relation terms, and says what the chosen one means", async () => {
    renderWith();
    fireEvent.click(await screen.findByText("+ Add relation"));
    const select = (await screen.findByLabelText("Kind of edge")) as HTMLSelectElement;
    await waitFor(() => expect([...select.options].map((o) => o.value)).toEqual(["betrifft", "widerspricht"]));
    expect(screen.getByText("Ändert sich dieser Abschnitt, gehört jener angesehen.")).toBeTruthy();
    fireEvent.change(select, { target: { value: "widerspricht" } });
    expect(screen.getByText("Beide sagen zur selben Frage Verschiedenes.")).toBeTruthy();
  });

  // An edge may point into any bundle the person may read (ADR 0017), so
  // «Anreise» in alpha is offered.
  it("finds the target by title, leaves out itself, offers other bundles too, and sends the note", async () => {
    const { calls } = renderWith();
    fireEvent.click(await screen.findByText("+ Add relation"));
    const select = (await screen.findByLabelText("Kind of edge")) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBe(2));
    fireEvent.change(select, { target: { value: "widerspricht" } });

    const find = screen.getByPlaceholderText(/Find a section/);
    // «Anreise» lies in alpha, another bundle: offered.
    fireEvent.change(find, { target: { value: "anreise" } });
    await screen.findByRole("option", { name: /Anreise/ });
    // The section itself is not offered.
    fireEvent.change(find, { target: { value: "bahn erste" } });
    await screen.findByText(/No matching section/);

    fireEvent.change(find, { target: { value: "lange" } });
    fireEvent.click(await screen.findByRole("option", { name: /Lange Strecken/ }));
    expect(screen.getByText("Change")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/Why do the two/), {
      target: { value: "Intern gilt ab drei Stunden die erste Klasse." },
    });
    expect(screen.getByText("45 of 200 characters")).toBeTruthy();
    fireEvent.click(screen.getByText("Add relation"));

    await waitFor(() => expect(calls.some((c) => c.name === "set_relation")).toBe(true));
    expect(calls.find((c) => c.name === "set_relation")!.args).toEqual({
      file: "bundles/internal/reisen-intern.md",
      section_id: "sec-c13b0a",
      rel: "widerspricht",
      target: "bundles/foundation/reisen.md#sec-85877d",
      note: "Intern gilt ab drei Stunden die erste Klasse.",
    });
  });

  it("an edge that exists already is a hint, not an error", async () => {
    const errors: string[] = [];
    const infos: string[] = [];
    const made = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? { structuredContent: { terms } }
        : name === "set_relation"
          ? { structuredContent: { exists: true, commit: "" } }
          : { structuredContent: { relations: [], pending: [], hits: [] } },
    );
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={self}
        activeSectionId="sec-c13b0a"
        onJump={() => {}}
        onMutated={() => {}}
        onError={(m) => errors.push(m)}
        onInfo={(m) => infos.push(m)}
        initiallyOpen
      />,
    );
    fireEvent.click(await screen.findByText("+ Add relation"));
    await screen.findByLabelText("Kind of edge");
    fireEvent.change(screen.getByPlaceholderText(/Target/), {
      target: { value: "bundles/foundation/reisen.md#sec-85877d" },
    });
    fireEvent.click(screen.getByText("Add relation"));
    await waitFor(() => expect(infos).toEqual(["This edge exists already; nothing changed."]));
    expect(errors).toEqual([]);
  });

  it("asks for a target before writing anything", async () => {
    const errors: string[] = [];
    const made = fakeAdapter((name) =>
      name === "list_vocabulary"
        ? { structuredContent: { terms } }
        : { structuredContent: { relations: [], pending: [], hits: [] } },
    );
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={self}
        activeSectionId="sec-c13b0a"
        targets={targetSearchOver(targets)}
        onJump={() => {}}
        onMutated={() => {}}
        onError={(m) => errors.push(m)}
        initiallyOpen
      />,
    );
    fireEvent.click(await screen.findByText("+ Add relation"));
    await screen.findByLabelText("Kind of edge");
    fireEvent.click(screen.getByText("Add relation"));
    await waitFor(() => expect(errors).toHaveLength(1));
    expect(errors[0]).toMatch(/Pick a section/);
    expect(made.calls.some((c) => c.name === "set_relation")).toBe(false);
  });

  const contradiction = {
    rel: "widerspricht",
    target: "taflux://bnd_f0a001/sec-85877d",
    file: "bundles/foundation/reisen.md",
    section_id: "sec-85877d",
    origin: "stored" as const,
    state: "confirmed" as const,
    note: "Klärung mit der Geschäftsleitung offen.",
    title: "Lange Strecken",
    trust: "unconfirmed" as const,
    dangling: false,
  };

  it("shows the note under the edge and counts a contradiction by the vocabulary", async () => {
    renderWith([
      contradiction,
      {
        rel: "betrifft",
        target: "bundles/alpha/kundenprojekt.md#sec-d36779",
        file: "bundles/alpha/kundenprojekt.md",
        section_id: "sec-d36779",
        origin: "incoming" as const,
        incoming: true,
        state: "confirmed" as const,
        note: "Ansatz im Kundenvertrag vereinbart.",
        title: "Tagespauschale",
        dangling: false,
      },
    ]);
    await screen.findByText("Klärung mit der Geschäftsleitung offen.");
    // The far end's own edge shows its note too, but cannot be edited here.
    expect(screen.getByText("Ansatz im Kundenvertrag vereinbart.")).toBeTruthy();
    expect(screen.getAllByText("Remark…")).toHaveLength(1);
    // `widerspricht` has the synonym `contradicts`: it counts as one.
    await screen.findByText(/1 contradiction/);
  });

  it("saves a changed remark without asking when neither end is confirmed", async () => {
    const { calls } = renderWith([contradiction]);
    fireEvent.click(await screen.findByText("Remark…"));
    const input = screen.getByDisplayValue("Klärung mit der Geschäftsleitung offen.");
    fireEvent.change(input, { target: { value: "Geklärt: gilt intern." } });
    fireEvent.click(screen.getByText("Save remark"));
    await waitFor(() => expect(calls.some((c) => c.name === "set_relation_note")).toBe(true));
    expect(screen.queryByText(/reviewed again/)).toBeNull();
    expect(calls.find((c) => c.name === "set_relation_note")!.args).toEqual({
      file: "bundles/internal/reisen-intern.md",
      section_id: "sec-c13b0a",
      rel: "widerspricht",
      target: "taflux://bnd_f0a001/sec-85877d",
      note: "Geklärt: gilt intern.",
      reopen: false,
    });
  });

  it("asks whether both need a new review when one end is confirmed; «No» is the first answer", async () => {
    const { calls } = renderWith([contradiction], { trust: "confirmed" });
    fireEvent.click(await screen.findByText("Remark…"));
    fireEvent.change(screen.getByDisplayValue("Klärung mit der Geschäftsleitung offen."), {
      target: { value: "Geklärt." },
    });
    fireEvent.click(screen.getByText("Save remark"));
    await screen.findByText(/reviewed again because of the changed remark/);
    // Nothing written while the question is open.
    expect(calls.some((c) => c.name === "set_relation_note")).toBe(false);
    const answers = screen
      .getAllByRole("button")
      .map((b) => b.textContent)
      .filter((x) => x === "No, just save" || x === "Yes, send both for review");
    expect(answers).toEqual(["No, just save", "Yes, send both for review"]);
    fireEvent.click(screen.getByText("No, just save"));
    await waitFor(() => expect(calls.some((c) => c.name === "set_relation_note")).toBe(true));
    expect(calls.find((c) => c.name === "set_relation_note")!.args.reopen).toBe(false);
  });

  it("«Yes» sends both back for review; emptying the note removes it", async () => {
    const { calls } = renderWith([{ ...contradiction, trust: "confirmed" }]);
    fireEvent.click(await screen.findByText("Remark…"));
    fireEvent.change(screen.getByDisplayValue("Klärung mit der Geschäftsleitung offen."), { target: { value: "" } });
    fireEvent.click(screen.getByText("Save remark"));
    fireEvent.click(await screen.findByText("Yes, send both for review"));
    await waitFor(() => expect(calls.some((c) => c.name === "set_relation_note")).toBe(true));
    expect(calls.find((c) => c.name === "set_relation_note")!.args).toMatchObject({ note: null, reopen: true });
  });

  it("an unchanged remark writes nothing", async () => {
    const { calls } = renderWith([contradiction], { trust: "confirmed" });
    fireEvent.click(await screen.findByText("Remark…"));
    fireEvent.click(screen.getByText("Save remark"));
    await waitFor(() => expect(screen.queryByText("Save remark")).toBeNull());
    expect(calls.some((c) => c.name === "set_relation_note")).toBe(false);
  });
});

describe("a contradiction is resolved where it is shown (docs/entwurf/vorrang.md)", () => {
  const terms = [
    {
      kind: "relation",
      term: "widerspricht",
      synonyms: [],
      role: "contradiction",
    },
    { kind: "relation", term: "ausnahme_von", synonyms: [], role: "exception" },
  ];
  const self: NoteView = {
    ...note,
    file: "bundles/internal/reisen-intern.md",
    sections: [{ ...note.sections[0]!, id: "sec-c13b0a", title: "Bahn erste Klasse" }],
  };
  const contradiction = {
    rel: "widerspricht",
    role: "contradiction" as const,
    target: "taflux://bnd_f0a001/sec-85877d",
    file: "bundles/foundation/reisen.md",
    section_id: "sec-85877d",
    origin: "stored" as const,
    state: "confirmed" as const,
    note: "Klärung offen.",
    title: "Lange Strecken",
    dangling: false,
    // The server's answer (ADR 0017): no winner suggested,
    // every outcome allowed.
    resolve: {
      suggestion: { winner: null, hint: "unordered" as const },
      exception_this_wins: true,
      exception_other_wins: true,
      supersede_this_wins: true,
      supersede_other_wins: true,
    },
  };

  function renderWith(relations: unknown[], vocabulary: unknown[] = terms): ReturnType<typeof fakeAdapter> {
    const made = fakeAdapter((name) => {
      if (name === "list_vocabulary") return { structuredContent: { terms: vocabulary } };
      if (name === "list_relations") return { structuredContent: { relations, pending: [] } };
      return { structuredContent: { hits: [], commit: "abc" } };
    });
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={self}
        activeSectionId="sec-c13b0a"
        onJump={() => {}}
        onMutated={() => {}}
        onError={() => {}}
        initiallyOpen
      />,
    );
    return made;
  }

  // The server suggests no winner (ADR 0017): nothing is preselected, the person decides.
  it("preselects nothing, says there is no order, and offers every outcome", async () => {
    renderWith([contradiction]);
    fireEvent.click(await screen.findByText("Resolve…"));
    expect(screen.getByText(/have no order between them/)).toBeTruthy();
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    // Six: exception (two ways), supersede (two ways), «both hold, each for
    // itself» (ADR 0036) and «the edge was wrong».
    expect(radios.length).toBe(6);
    for (const r of radios) {
      expect(r.checked).toBe(false);
      expect(r.disabled).toBe(false);
    }
    expect((screen.getByRole("button", { name: "Resolve" }) as HTMLButtonElement).disabled).toBe(true);
  });

  // A dead guard, kept tested (docs/arbeitsweise.md#tfx-277dd97): the
  // server allows every
  // outcome, but an answer that refuses one still disables
  // it, so a server that brings a rule back is not overridden by the editor.
  it("still disables an outcome the server says is not possible", async () => {
    renderWith([
      {
        ...contradiction,
        resolve: { ...contradiction.resolve, exception_other_wins: false },
      },
    ]);
    fireEvent.click(await screen.findByText("Resolve…"));
    expect(
      (screen.getByLabelText(/«Lange Strecken» is an exception to «Bahn erste Klasse»/) as HTMLInputElement).disabled,
    ).toBe(true);
  });

  it("does not offer the exception type when adding an edge (ADR 0018)", async () => {
    renderWith([]);
    fireEvent.click(await screen.findByText("+ Add relation"));
    const select = (await screen.findByLabelText("Kind of edge")) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBe(1));
    expect([...select.options].map((o) => o.value)).toEqual(["widerspricht"]);
  });

  // The server refuses it when set directly (`parallel_by_resolving`). First
  // in the list, as the server sorts the terms: it must not be preselected.
  it("does not offer «both hold» when adding an edge either (ADR 0036)", async () => {
    renderWith([], [{ kind: "relation", term: "anders_geregelt_in", synonyms: [], role: "parallel" }, ...terms]);
    fireEvent.click(await screen.findByText("+ Add relation"));
    const select = (await screen.findByLabelText("Kind of edge")) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("widerspricht"));
    expect([...select.options].map((o) => o.value)).toEqual(["widerspricht"]);
  });

  // «Resolve as an exception right away»: still a
  // contradiction first, then resolved, two calls (ADR 0018).
  it("with «widerspricht», offers to resolve as an exception right away, and sends both calls in order", async () => {
    const { calls } = renderWith([]);
    fireEvent.click(await screen.findByText("+ Add relation"));
    const box = (await screen.findByLabelText("Resolve as an exception right away")) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    fireEvent.click(screen.getByLabelText("The chosen section is the exception and takes precedence where it applies"));
    fireEvent.change(screen.getByLabelText("Target"), {
      target: { value: "bundles/foundation/reisen.md#sec-85877d" },
    });
    fireEvent.change(screen.getByLabelText("Remark (optional)"), {
      target: { value: "Entscheid GL" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add relation" }));
    await waitFor(() => expect(calls.map((c) => c.name)).toContain("resolve_contradiction"));
    const set = calls.find((c) => c.name === "set_relation")!;
    const resolve = calls.find((c) => c.name === "resolve_contradiction")!;
    expect(calls.indexOf(set)).toBeLessThan(calls.indexOf(resolve));
    expect(set.args).toMatchObject({ rel: "widerspricht" });
    expect(resolve.args).toEqual({
      file: self.file,
      section_id: "sec-c13b0a",
      other: "bundles/foundation/reisen.md#sec-85877d",
      outcome: "exception",
      winner: "other",
      note: "Entscheid GL",
    });
  });

  it("without the checkbox, only the contradiction is set", async () => {
    const { calls } = renderWith([]);
    fireEvent.click(await screen.findByText("+ Add relation"));
    fireEvent.change(await screen.findByLabelText("Target"), {
      target: { value: "bundles/foundation/reisen.md#sec-85877d" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add relation" }));
    await waitFor(() => expect(calls.map((c) => c.name)).toContain("set_relation"));
    expect(calls.map((c) => c.name)).not.toContain("resolve_contradiction");
  });

  it("when resolving is refused, says the contradiction is set and where to finish", async () => {
    const errors: string[] = [];
    const made = fakeAdapter((name) => {
      if (name === "list_vocabulary") return { structuredContent: { terms } };
      if (name === "list_relations") return { structuredContent: { relations: [], pending: [] } };
      if (name === "resolve_contradiction") return { isError: true, text: "refused" };
      return { structuredContent: { commit: "abc" } };
    });
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={self}
        activeSectionId="sec-c13b0a"
        onJump={() => {}}
        onMutated={() => {}}
        onError={(m) => errors.push(m)}
        initiallyOpen
      />,
    );
    fireEvent.click(await screen.findByText("+ Add relation"));
    fireEvent.click(await screen.findByLabelText("Resolve as an exception right away"));
    fireEvent.change(screen.getByLabelText("Target"), {
      target: { value: "bundles/foundation/reisen.md#sec-85877d" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add relation" }));
    await waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).toMatch(/^The contradiction is set, but resolving it was rejected/);
    expect(errors[0]).toContain("“Resolve…”");
  });

  it("says how many edges of which type were left out, and nothing about them (ADR 0017)", async () => {
    const made = fakeAdapter((name) => {
      if (name === "list_vocabulary") return { structuredContent: { terms } };
      if (name === "list_relations")
        return {
          structuredContent: {
            relations: [],
            pending: [],
            not_readable: [
              { rel: "verfeinert", count: 1 },
              { rel: "widerspricht", count: 2 },
            ],
          },
        };
      return { structuredContent: { hits: [], commit: "abc" } };
    });
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={self}
        activeSectionId="sec-c13b0a"
        onJump={() => {}}
        onMutated={() => {}}
        onError={() => {}}
        initiallyOpen
      />,
    );
    expect(
      await screen.findByText("3 more edges (verfeinert, widerspricht) lead into bundles you may not read."),
    ).toBeTruthy();
  });

  // ADR 0036: a contradiction among the edges left out
  // may block confirming, and the person cannot see it here. Both halves:
  // with a contradiction type among them the panel says who can resolve
  // it; with none it says nothing of the kind.
  it("says who can resolve a contradiction among the edges left out, and only then", async () => {
    const panel = async (notReadable: { rel: string; count: number }[]) => {
      const made = fakeAdapter((name) => {
        if (name === "list_vocabulary") return { structuredContent: { terms } };
        if (name === "list_relations")
          return { structuredContent: { relations: [], pending: [], not_readable: notReadable } };
        return { structuredContent: { hits: [], commit: "abc" } };
      });
      return render(
        <RelationsPanel
          adapter={made.adapter}
          note={self}
          activeSectionId="sec-c13b0a"
          onJump={() => {}}
          onMutated={() => {}}
          onError={() => {}}
          initiallyOpen
        />,
      );
    };
    const hint =
      "At least one of them is a contradiction. While it is open, this section cannot be confirmed. Someone who may read both sections can resolve it.";
    const first = await panel([{ rel: "widerspricht", count: 1 }]);
    expect(await screen.findByText(hint)).toBeTruthy();
    first.unmount();
    await panel([{ rel: "verfeinert", count: 1 }]);
    expect(await screen.findByText("1 more edge (verfeinert) leads into a bundle you may not read.")).toBeTruthy();
    expect(screen.queryByText(hint)).toBeNull();
  });

  it("sends the decision through resolve_contradiction, with the note", async () => {
    const { calls } = renderWith([contradiction]);
    fireEvent.click(await screen.findByText("Resolve…"));
    fireEvent.click(screen.getByLabelText(/«Bahn erste Klasse» is an exception to «Lange Strecken»/));
    fireEvent.change(screen.getByPlaceholderText(/management decision/), {
      target: { value: "Entscheid GL vom 12.11.2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(calls.some((c) => c.name === "resolve_contradiction")).toBe(true));
    expect(calls.find((c) => c.name === "resolve_contradiction")!.args).toEqual({
      file: "bundles/internal/reisen-intern.md",
      section_id: "sec-c13b0a",
      other: "bundles/foundation/reisen.md#sec-85877d",
      outcome: "exception",
      winner: "this",
      note: "Entscheid GL vom 12.11.2026",
    });
  });

  // ADR 0036: both hold, each where it is meant to.
  it("«both hold» sends the outcome parallel, without a winner", async () => {
    const { calls } = renderWith([contradiction]);
    fireEvent.click(await screen.findByText("Resolve…"));
    fireEvent.click(screen.getByLabelText(/^Both hold, each in its own area/));
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(calls.some((c) => c.name === "resolve_contradiction")).toBe(true));
    expect(calls.find((c) => c.name === "resolve_contradiction")!.args).toEqual({
      file: "bundles/internal/reisen-intern.md",
      section_id: "sec-c13b0a",
      other: "bundles/foundation/reisen.md#sec-85877d",
      outcome: "parallel",
    });
  });

  // ADR 0036: both rules hold only in their own bundle. Both halves: it is
  // neither counted nor marked, the panel says why, and it can still be
  // resolved (as «both hold», or dropped).
  it("a contradiction that is none: not counted, says why, still resolvable", async () => {
    renderWith([{ ...contradiction, role: "contradiction", in_force: false }]);
    expect(
      await screen.findByText("Does not count as a contradiction: both rules hold only in their own bundle."),
    ).toBeTruthy();
    expect(document.querySelector(".relhead .rc")).toBeNull();
    expect(screen.getByText("Resolve…")).toBeTruthy();
  });

  // ADR 0049: at a shared rule, contradicted by a local rule
  // of another bundle. Both halves: not counted here, the panel says why,
  // and it can still be resolved from here; one that blocks is counted.
  it("a contradiction that blocks only the other side: not counted, says why, still resolvable", async () => {
    renderWith([{ ...contradiction, role: "contradiction", blocks: false }]);
    expect(
      await screen.findByText(
        "Blocks nothing here: this rule holds beyond its bundle, the other only in its own. There the question is open.",
      ),
    ).toBeTruthy();
    expect(document.querySelector(".relhead .rc")).toBeNull();
    expect(screen.getByText("Resolve…")).toBeTruthy();
    cleanup();
    renderWith([{ ...contradiction, role: "contradiction" }]);
    await screen.findByText("Resolve…");
    expect(document.querySelector(".relhead .rc")).not.toBeNull();
  });

  it("is offered at the far end too, and «the edge was wrong» sends no winner", async () => {
    const { calls } = renderWith([{ ...contradiction, origin: "incoming" as const, incoming: true }]);
    fireEvent.click(await screen.findByText("Resolve…"));
    // A note is offered while an outcome that keeps one is chosen …
    const notes = () => document.querySelectorAll(".rel-resolve textarea, .rel-resolve input:not([type=radio])");
    const before = notes().length;
    expect(before).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText(/the edge was wrong/));
    // … and not for «the edge was wrong»: nothing would keep it.
    expect(notes()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(calls.some((c) => c.name === "resolve_contradiction")).toBe(true));
    const args = calls.find((c) => c.name === "resolve_contradiction")!.args;
    expect(args.outcome).toBe("drop");
    expect(args.winner).toBeUndefined();
    expect(args.note).toBeUndefined();
  });

  it("shows who wins on a decided exception, at both ends", async () => {
    renderWith([
      {
        ...contradiction,
        rel: "ausnahme_von",
        role: "exception" as const,
        resolve: undefined,
        note: "Entscheid GL.",
      },
      {
        rel: "ausnahme_von",
        role: "exception" as const,
        reverse: "gilt mit Ausnahme von",
        target: "bundles/alpha/kundenprojekt.md#sec-f11487",
        file: "bundles/alpha/kundenprojekt.md",
        section_id: "sec-f11487",
        origin: "incoming" as const,
        incoming: true,
        state: "confirmed" as const,
        title: "Anreise",
        dangling: false,
      },
    ]);
    // The winner is named, and an incoming edge is marked as belonging to
    // the other section, by the vocabulary's name for that end (ADR 0044):
    // labelled «ausnahme von» like the outgoing one it would read as «this
    // is an exception to Anreise», backwards.
    await screen.findByText("«Bahn erste Klasse» applies where it is meant to");
    expect(screen.getByText("«Anreise» applies where it is meant to")).toBeTruthy();
    expect(screen.getByText("ausnahme von")).toBeTruthy();
    expect(screen.getByText("gilt mit Ausnahme von")).toBeTruthy();
    expect(screen.queryByText("Resolve…")).toBeNull();
  });
});

describe("collapsed, the related block does not ask the index (concept A5)", () => {
  it("asks similar_sections only once the block is opened, never search_knowledge", async () => {
    // No call while collapsed, but opening still loads the neighbours.
    // Through similar_sections, without reranker (ADR 0075);
    // search_knowledge is the agents' search.
    const made = fakeAdapter((name) =>
      name === "list_relations"
        ? { structuredContent: { relations: [], pending: [] } }
        : {
            structuredContent: {
              hits: [
                {
                  file: "ops.md",
                  section_id: "sec-777777",
                  title: "Token lifetime",
                  depth: 2,
                  summary: "",
                  score: 0.9,
                  state: {
                    validity: "current",
                    curation: "human_only",
                  },
                  derived: {
                    trust: "confirmed",
                    okf: "human-reviewed",
                    hash: "sha256:0",
                  },
                },
              ],
            },
          },
    );
    render(
      <RelationsPanel
        adapter={made.adapter}
        note={note}
        activeSectionId="sec-a01f22"
        onJump={() => {}}
        onMutated={() => {}}
        onError={() => {}}
      />,
    );
    await waitFor(() => expect(made.calls.some((c) => c.name === "list_relations")).toBe(true));
    expect(made.calls.some((c) => c.name === "similar_sections")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /Related/ }));
    await screen.findByText("Token lifetime");
    const asked = made.calls.filter((c) => c.name === "similar_sections");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.args.except).toEqual({ file: note.file, section_id: "sec-a01f22" });
    expect(made.calls.some((c) => c.name === "search_knowledge")).toBe(false);
  });
});

describe("the neighbours follow the stored text of the section", () => {
  afterEach(() => cleanup());

  it("asks again when the saved text changed, not when the note only reloaded", async () => {
    // Both sides in one test: a reload gives every section a new object,
    // and asking again for each would cost a search per reload; a saved
    // text that is not asked again leaves neighbours of the old text.
    const made = fakeAdapter((name) =>
      name === "list_relations"
        ? { structuredContent: { relations: [], pending: [] } }
        : { structuredContent: { hits: [] } },
    );
    const panel = (view: NoteView): JSX.Element => (
      <RelationsPanel
        adapter={made.adapter}
        note={view}
        activeSectionId="sec-a01f22"
        onJump={() => {}}
        onMutated={() => {}}
        onError={() => {}}
      />
    );
    const asked = (): Record<string, unknown>[] =>
      made.calls.filter((c) => c.name === "similar_sections").map((c) => c.args);
    const { rerender } = render(panel(note));
    fireEvent.click(screen.getByRole("button", { name: /Related/ }));
    await waitFor(() => expect(asked()).toHaveLength(1));

    // Reloaded: new objects, the same text.
    rerender(panel(structuredClone(note)));
    await waitFor(() => expect(made.calls.filter((c) => c.name === "list_relations").length).toBeGreaterThan(0));
    expect(asked()).toHaveLength(1);

    // Saved with another text.
    const edited = structuredClone(note);
    edited.sections[0]!.body = "Tokens now live for one hour.";
    rerender(panel(edited));
    await waitFor(() => expect(asked()).toHaveLength(2));
    expect(String(asked()[1]!.query)).toContain("Tokens now live for one hour.");
  });
});

describe("one Confirm button, and it shows what it confirms", () => {
  afterEach(() => cleanup());

  it("lists the pending edges before confirming, then sets trust in one call", async () => {
    const { adapter, calls } = fakeAdapter((name) =>
      name === "list_relations"
        ? {
            structuredContent: {
              pending: [
                {
                  rel: "see_also",
                  target: "ops.md#sec-888888",
                  file: "ops.md",
                  section_id: "sec-888888",
                  origin: "agent",
                  change: "added",
                  title: "Key rotation",
                  dangling: false,
                },
              ],
              relations: [],
            },
          }
        : { structuredContent: { commit: "abc123" } },
    );

    // The pending edges are shown above the confirm button, which stays
    // disabled until they are loaded.
    render(
      <NotePanel
        adapter={adapter}
        note={{ ...note, sections: note.sections.map((s) => ({ ...s, seen_hash: `seen ${s.id}` })) }}
        activeSectionId="sec-a01f22"
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );

    const button = screen.getByText("Confirm") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await waitFor(() => expect(button.disabled).toBe(false));
    // The edge without a role is listed and goes with the section
    // (ADR 0048, point 3), without buttons of its own (ADR 0087).
    expect(screen.getByText("Edges that need a decision")).toBeTruthy();
    expect(screen.getByText("confirmed with the section")).toBeTruthy();
    expect(screen.getAllByText(/Key rotation/).length).toBeGreaterThan(0);
    expect(calls.some((c) => c.name === "confirm_section")).toBe(false);

    fireEvent.click(screen.getByText("Confirm"));
    await waitFor(() => expect(calls.some((c) => c.name === "confirm_section")).toBe(true));
    // `confirm_section` with the text and the level on
    // screen (entwurf E8) and nothing else: the `verified` entry, its time
    // and hash, and `classification_confirmed_at` are the server's to write.
    const args = calls.find((c) => c.name === "confirm_section")!.args;
    expect(args).toEqual({
      file: "auth.md",
      section_id: "sec-a01f22",
      seen_hash: "seen sec-a01f22",
      seen_classification: "internal",
    });
  });

  it("changed meanwhile: says so, loads the note again and does not call it confirmed", async () => {
    const { adapter } = fakeAdapter((name) =>
      name === "confirm_section"
        ? { isError: true, structuredContent: { error: { reason: "confirm_not_as_seen", message: "changed" } } }
        : { structuredContent: { pending: [], relations: [] } },
    );
    const [onMutated, onConfirmed, onToast] = [vi.fn(), vi.fn(), vi.fn()];
    render(
      <NotePanel
        adapter={adapter}
        note={note}
        activeSectionId="sec-a01f22"
        onSectionFocus={() => {}}
        onMutated={onMutated}
        onConfirmed={onConfirmed}
        onToast={onToast}
      />,
    );
    const button = screen.getByText("Confirm") as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(onMutated).toHaveBeenCalledTimes(1));
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/Nothing was confirmed/), true);
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it("has no Split button any more: splitting is what promoting a heading does", () => {
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <NotePanel
        adapter={adapter}
        note={note}
        activeSectionId={null}
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );
    expect(screen.queryByText("Split section")).toBeNull();
  });
});

/**
 * The dialog takes its text from the Markdown editor in a second step, and
 * Milkdown does not run in jsdom, so these two cases render the dialog
 * directly with its `readBody` seam. They assert: an unknown type writes nothing, shows the near misses, and the
 * second call carries the person's answer.
 */
function renderCreate(adapter: Parameters<typeof CreateSection>[0]["adapter"]) {
  render(
    <CreateSection
      adapter={adapter}
      file="a.md"
      placement="sibling"
      onClose={() => {}}
      onCreated={() => {}}
      onToast={() => {}}
      readBody={() => "Text."}
    />,
  );
}

function fillAndCreate(title: string, type: string): void {
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: title },
  });
  fireEvent.change(screen.getByLabelText("Type"), {
    target: { value: type },
  });
  fireEvent.click(screen.getByText("Continue to text"));
  fireEvent.click(screen.getByText("Create section"));
}

describe("an unknown type asks before it is invented", () => {
  it("shows the near misses and offers all three answers", async () => {
    const { adapter, calls } = fakeAdapter((name, args) => {
      if (name !== "create_section") return { structuredContent: {} };
      if (!args.type_decision) {
        return {
          isError: true,
          structuredContent: {
            error: { code: "write_rule_violation", message: "not curated" },
            vocabulary_proposal: {
              kind: "type",
              written: "guidelines",
              near_misses: [{ term: "guideline", score: 0.84, method: "string" }],
              question: "?",
              known_terms: ["guideline", "principle"],
            },
          },
        };
      }
      return { structuredContent: { section_id: "sec-ffffff", commit: "abc" } };
    });

    renderCreate(adapter);
    fillAndCreate("Rotation", "guidelines");

    await screen.findByText(/is not in the vocabulary/);
    expect(screen.getByText("guideline")).toBeTruthy();
    expect(screen.getByText(/84% · string/)).toBeTruthy();

    fireEvent.click(screen.getByText("Synonym of this"));
    await waitFor(() => expect(calls.filter((c) => c.name === "create_section").length).toBe(2));
    const creates = calls.filter((c) => c.name === "create_section");
    expect(creates[1]!.args.type_decision).toEqual({
      kind: "synonym_of",
      term: "guideline",
    });
  });

  it("can still add a genuinely new term", async () => {
    const { adapter, calls } = fakeAdapter((name, args) => {
      if (name === "create_section" && !args.type_decision) {
        return {
          isError: true,
          structuredContent: {
            error: { message: "not curated" },
            vocabulary_proposal: {
              kind: "type",
              written: "runbook",
              near_misses: [],
              question: "?",
              known_terms: ["guideline"],
            },
          },
        };
      }
      return { structuredContent: { section_id: "sec-ffffff", commit: "abc" } };
    });

    renderCreate(adapter);
    fillAndCreate("Rotation runbook", "runbook");

    await screen.findByText(/Nothing curated looks like it/);
    // English names the kind in brackets like German does.
    fireEvent.click(screen.getByText(/Add .*runbook.* as a new term \(type\)/));
    await waitFor(() => expect(calls.filter((c) => c.name === "create_section").length).toBe(2));
    expect(calls.filter((c) => c.name === "create_section")[1]!.args.type_decision).toEqual({ kind: "create_new" });
  });
});

describe("a section the note does not hold is said, not silently dropped", () => {
  it("names the id when the requested section is missing from the note", () => {
    // The file changed after the list was loaded: say so instead of showing
    // nothing in work.
    const { adapter } = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <NotePanel
        adapter={adapter}
        note={note}
        activeSectionId="sec-gone00"
        onSectionFocus={() => {}}
        onMutated={() => {}}
        onToast={() => {}}
      />,
    );
    expect(screen.getByRole("note").textContent).toContain("sec-gone00");
    // And the note itself is still readable.
    expect(screen.getByText("Overview")).toBeTruthy();
  });
});
