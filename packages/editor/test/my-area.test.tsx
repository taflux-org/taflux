import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { areaDisplay } from "../src/lib/area-display.js";
import { rightsOf } from "../src/lib/bundle-rights.js";
import { I18nProvider, makeI18n } from "../src/lib/i18n.js";
import { applyQuery, MY_AREA, normalizeValue, parseQuery } from "../src/lib/query.js";
import { parseRoute } from "../src/lib/route.js";
import { BundlePicker } from "../src/panels/BundlePicker.js";
import { BundleTable } from "../src/panels/BundleTable.js";
import { UnusedAreas } from "../src/panels/MyArea.js";
import { NewNote } from "../src/panels/NewNote.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «My area» in the editor (ADR 0078, ADR 0124): «New note» offers it among
 * the bundles and says who else can read it before it is made, the
 * person deletes it herself, and the admins' list of areas without a
 * sign-in only shows them.
 */

afterEach(cleanup);

describe("«My area» in «New note» (ADR 0124)", () => {
  const listing = (withArea: boolean, signedIn = true) => ({
    structuredContent: {
      signed_in: signedIn,
      bundles: [
        { path: "team", bundle_id: "bnd_t", readers: ["team"], readable: true, may_change: true },
        ...(withArea
          ? [
              {
                path: "bereiche/anna",
                bundle_id: "bnd_a",
                readers: ["person:anna"],
                readable: true,
                may_change: true,
                my_area: true,
              },
            ]
          : []),
      ],
    },
  });

  /** «New note», with an area as `made` says; `create_my_area` makes one. */
  function newNote(opts: { exists?: boolean; signedIn?: boolean; area?: Reply; note?: Reply } = {}) {
    let made = opts.exists === true;
    const created: string[] = [];
    const toasts: string[] = [];
    const fake = fakeAdapter((name) => {
      if (name === "create_my_area") {
        made = true;
        return opts.area ?? { structuredContent: { path: "bereiche/anna", bundle_id: "bnd_a", commit: "c" } };
      }
      if (name === "create_section") {
        return opts.note ?? { structuredContent: { file: "bereiche/anna/idee.md", section_id: "sec-000001" } };
      }
      return listing(made, opts.signedIn !== false);
    });
    render(
      <NewNote
        adapter={fake.adapter}
        open
        onClose={() => undefined}
        onCreated={(file) => created.push(file)}
        onToast={(m) => toasts.push(m)}
      />,
    );
    return { ...fake, created, toasts };
  }
  type Reply = { isError?: boolean; structuredContent?: Record<string, unknown> };
  const picker = async (): Promise<HTMLSelectElement> => {
    const select = (await screen.findByLabelText("Destination bundle")) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBeGreaterThan(1));
    return select;
  };
  const READ_BY = "Only you see it in taflux. Whoever looks after taflux technically can still read it.";
  const labels = (s: HTMLSelectElement): (string | null)[] => [...s.options].map((o) => o.textContent);
  const write = (): void => {
    fireEvent.change(screen.getByLabelText("Heading of the first section"), { target: { value: "Idee" } });
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "Nur für mich." } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
  };

  it("stands first in the list before it exists, and nothing beside another bundle offers it", async () => {
    newNote();
    const select = await picker();
    expect(labels(select)).toEqual(["— choose a bundle —", "My area – only for you", "team"]);
    fireEvent.change(select, { target: { value: "team" } });
    // An offer below the chosen bundle read as «my area in this bundle».
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Create", "Cancel"]);
  });

  it("choosing it says who can read there and writes nothing; the note makes it", async () => {
    const { calls, created, toasts } = newNote();
    fireEvent.change(await picker(), { target: { value: MY_AREA } });
    // Said without git: whoever writes here need not know what a repository is.
    expect(screen.getByText(READ_BY)).toBeTruthy();
    expect(screen.queryByText(/inbox until someone files it/)).toBeNull();
    // Without a heading nothing is made, not even an empty area.
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await screen.findByRole("alert");
    expect(calls.some((c) => c.name === "create_my_area")).toBe(false);
    write();
    await waitFor(() => expect(created).toEqual(["bereiche/anna/idee.md"]));
    const names = calls.map((c) => c.name).filter((n) => n.startsWith("create_"));
    expect(names).toEqual(["create_my_area", "create_section"]);
    expect(calls.find((c) => c.name === "create_section")!.args.target_bundle).toBe("bereiche/anna");
    expect(toasts).toEqual(["Created in «My area»."]);
  });

  it("a refused note leaves the new area chosen; the next try does not make it again", async () => {
    const { calls } = newNote({
      note: { isError: true, structuredContent: { error: { reason: "target_unknown", params: { target: "x" } } } },
    });
    const select = await picker();
    fireEvent.change(select, { target: { value: MY_AREA } });
    write();
    await screen.findByRole("alert");
    await waitFor(() => expect(select.value).toBe("bereiche/anna"));
    expect(labels(select)).toEqual(["— choose a bundle —", "My area – only for you", "team"]);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(calls.filter((c) => c.name === "create_section")).toHaveLength(2));
    expect(calls.filter((c) => c.name === "create_my_area")).toHaveLength(1);
  });

  it("an area made meanwhile in another window is used", async () => {
    const { calls, created } = newNote({
      area: {
        isError: true,
        structuredContent: { error: { reason: "area_exists", params: { path: "bereiche/anna" } } },
      },
    });
    fireEvent.change(await picker(), { target: { value: MY_AREA } });
    write();
    await waitFor(() => expect(created).toHaveLength(1));
    expect(calls.find((c) => c.name === "create_section")!.args.target_bundle).toBe("bereiche/anna");
  });

  it("shows the server's refusal in the person's words, and writes no note", async () => {
    const { calls } = newNote({
      area: {
        isError: true,
        structuredContent: { error: { reason: "area_folder_taken", params: { path: "bereiche/anna" } } },
      },
    });
    fireEvent.change(await picker(), { target: { value: MY_AREA } });
    write();
    expect((await screen.findByRole("alert")).textContent).toContain("cannot become your area");
    expect(calls.some((c) => c.name === "create_section")).toBe(false);
  });

  it("an existing one is offered once and says the same; without sign-in there is none", async () => {
    newNote({ exists: true });
    const select = await picker();
    expect([...select.options].map((o) => o.value)).toEqual(["", "bereiche/anna", "team"]);
    fireEvent.change(select, { target: { value: "bereiche/anna" } });
    expect(screen.getByText(READ_BY)).toBeTruthy();
    cleanup();
    newNote({ signedIn: false });
    expect(labels(await picker())).toEqual(["— choose a bundle —", "team"]);
  });

  it("who reads another bundle is said in the person's language", async () => {
    const fake = fakeAdapter(() => ({
      structuredContent: {
        signed_in: true,
        bundles: [{ path: "alle", bundle_id: "bnd_e", readers: ["everyone"], readable: true, may_change: true }],
      },
    }));
    render(
      <I18nProvider locale="de-CH">
        <BundlePicker adapter={fake.adapter} value="alle" onChange={() => undefined} />
      </I18nProvider>,
    );
    expect(await screen.findByText(/^Lesbar für alle\./)).toBeTruthy();
  });
});

describe("deleting the own area under «Bundles and roles» (ADR 0124)", () => {
  function table(opts: { admin: boolean; notes: number; refuseOnce?: Record<string, unknown> }) {
    let gone = false;
    let refuse = opts.refuseOnce;
    const fake = fakeAdapter((name) => {
      if (name === "delete_my_area") {
        if (refuse) {
          const error = refuse;
          refuse = undefined;
          return { isError: true, structuredContent: { error } };
        }
        gone = true;
        return { structuredContent: { path: "bereiche/anna" } };
      }
      if (name !== "list_bundles") return { structuredContent: {} };
      return {
        structuredContent: {
          signed_in: true,
          admin: opts.admin,
          bundles: [
            { path: "team", bundle_id: "bnd_t", readers: ["team"], readable: true, notes_in_subtree: 3 },
            ...(gone
              ? []
              : [
                  {
                    path: "bereiche/anna",
                    bundle_id: "bnd_a",
                    readers: ["person:anna"],
                    readable: true,
                    my_area: true,
                    notes_in_subtree: opts.notes,
                  },
                ]),
          ],
        },
      };
    });
    render(<BundleTable adapter={fake.adapter} onMutated={() => {}} onToast={() => {}} reloadKey={0} />);
    return fake;
  }
  const openMenu = async (): Promise<HTMLElement[]> => {
    fireEvent.click(await screen.findByRole("button", { name: "Actions for “My area”" }));
    return screen.findAllByRole("menuitem");
  };

  it("a person who is no admin has a menu at her area only, and deletes it with its notes", async () => {
    const { calls } = table({ admin: false, notes: 2 });
    const items = await openMenu();
    expect(items.map((i) => i.textContent)).toEqual(["Delete"]);
    expect(screen.getAllByRole("button", { name: /^Actions for/ })).toHaveLength(1);
    fireEvent.click(items[0]!);
    expect(await screen.findByText(/2 notes are deleted with it/)).toBeTruthy();
    expect(screen.getByText(/Older versions keep them/)).toBeTruthy();
    expect(calls.some((c) => c.name === "delete_my_area")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull());
    expect(calls.find((c) => c.name === "delete_my_area")!.args).toEqual({ notes: 2 });
    expect(calls.some((c) => c.name === "delete_bundle")).toBe(false);
  });

  it("an admin's own area offers no renaming, which the server always refuses", async () => {
    table({ admin: true, notes: 2 });
    const items = await openMenu();
    expect(items.map((i) => i.textContent)).toEqual(["Roles…", "Check…", "Delete"]);
    expect((items[2] as HTMLButtonElement).disabled).toBe(false);
  });

  it("another number of notes by now: says so and asks again with the new one", async () => {
    const { calls } = table({ admin: false, notes: 0, refuseOnce: { reason: "area_changed", params: { count: 1 } } });
    fireEvent.click((await openMenu())[0]!);
    expect(await screen.findByText("It holds no notes.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alert")).textContent).toContain("now holds 1 note.");
    expect(screen.getByText(/1 note is deleted with it/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(calls.filter((c) => c.name === "delete_my_area")).toHaveLength(2));
    expect(calls.filter((c) => c.name === "delete_my_area").map((c) => c.args)).toEqual([{ notes: 0 }, { notes: 1 }]);
  });
});

describe("UnusedAreas", () => {
  it("lists the areas over the period with the last sign-in", async () => {
    const made = fakeAdapter(() => ({
      structuredContent: {
        threshold_days: 365,
        known: true,
        total: 3,
        areas: [
          {
            path: "bereiche/ben",
            person_id: "ben",
            last_sign_in: "2025-10-01T08:00:00.000Z",
            days: 436,
          },
        ],
      },
    }));
    render(<UnusedAreas adapter={made.adapter} />);
    expect(await screen.findByText("bereiche/ben")).toBeTruthy();
    expect(screen.getByText(/436 days ago/)).toBeTruthy();
    expect(screen.queryByText(/No identity provider/)).toBeNull();
  });

  it("says when sign-ins are not known", async () => {
    const made = fakeAdapter(() => ({
      structuredContent: { threshold_days: 365, known: false, total: 0, areas: [] },
    }));
    render(<UnusedAreas adapter={made.adapter} />);
    expect(await screen.findByText(/No identity provider/)).toBeTruthy();
  });
});

describe("the own area is never shown by its id", () => {
  const area = { path: "bereiche/baoopv1azg", entry: "person:BAoOpV1azg" };
  const show = areaDisplay(area, "My area", "only you", "one person");

  it("names the area, its files and its readers in words", () => {
    expect(show.place("bereiche/baoopv1azg")).toBe("My area");
    expect(show.place("bereiche/baoopv1azg/inbox/test.md")).toBe("My area/inbox/test.md");
    expect(show.place("bereiche/baoopv1azgX/x.md")).toBe("bereiche/baoopv1azgX/x.md");
    expect(show.readers(["person:BAoOpV1azg"])).toBe("only you");
    expect(show.readers(["person:other", "team"])).toBe("one person, team");
  });

  it("the search field writes @privat, @mine, @prive or @privato, all read as one value", () => {
    for (const v of ["@privat", "@mine", "@prive", "@privato", "@PRIVAT"]) {
      expect(normalizeValue("folder", v)).toBe(MY_AREA);
    }
    expect(normalizeValue("folder", "privat")).toBe("privat");
    expect(makeI18n("de-CH").valueLabel("folder", MY_AREA)).toBe("@privat");
    expect(makeI18n("en-US").valueLabel("folder", MY_AREA)).toBe("@mine");
  });

  it("@mine filters to the own area, and to nothing without one", () => {
    const rows = [{ folder: "bereiche/baoopv1azg" }, { folder: "team" }] as unknown as Parameters<typeof applyQuery>[0];
    const parsed = parseQuery("folder:@mine");
    expect(applyQuery(rows, parsed, "all", "bereiche/baoopv1azg")).toHaveLength(1);
    expect(applyQuery(rows, parsed, "all")).toHaveLength(0);
  });

  it("«My area» is a view a link may name", () => {
    expect(parseRoute("#/list/mine")).toEqual({ page: "list", ctx: "mine" });
  });
});

describe("nothing in the own area asks for a confirmation", () => {
  it("a file in the own area is marked as such, one elsewhere not", () => {
    const rows = [
      { path: "bereiche/anna", my_area: true, may_change: true, may_confirm: true },
      { path: "team", may_change: true, may_confirm: true },
    ];
    expect(rightsOf("bereiche/anna/x.md", rows).ownArea).toBe(true);
    expect(rightsOf("team/x.md", rows).ownArea).toBeUndefined();
  });
});
