import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

import { UnusedAreas } from "../src/panels/MyArea.js";
import { BundlePicker } from "../src/panels/BundlePicker.js";
import { fakeAdapter } from "./helpers.js";
import { applyQuery, MY_AREA, normalizeValue, parseQuery } from "../src/lib/query.js";
import { areaDisplay } from "../src/lib/area-display.js";
import { parseRoute } from "../src/lib/route.js";
import { makeI18n } from "../src/lib/i18n.js";
import { rightsOf } from "../src/lib/bundle-rights.js";

/**
 * «My area» in the editor (ADR 0078): «New note» offers to make it and
 * says that it is not protected before the click, and the admins' list of
 * areas without a sign-in only shows them.
 */

afterEach(cleanup);

describe("«Create my area» in «New note»", () => {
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

  it("offers it without an area, says it is not protected, makes it and picks it", async () => {
    let made = false;
    const fake = fakeAdapter((name) => {
      if (name === "create_my_area") {
        made = true;
        return { structuredContent: { path: "bereiche/anna", bundle_id: "bnd_a", commit: "c" } };
      }
      return listing(made);
    });
    const picked: string[] = [];
    render(
      <BundlePicker adapter={fake.adapter} value="" onChange={(p) => picked.push(p)} offerMyArea />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Create my area…" }));
    expect(screen.getByText(/not protected/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(picked).toEqual(["bereiche/anna"]));
    expect(await screen.findByRole("option", { name: "My area" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create my area…" })).toBeNull();
  });

  it("does not offer it with an area, nor without sign-in", async () => {
    const withArea = fakeAdapter(() => listing(true));
    render(<BundlePicker adapter={withArea.adapter} value="" onChange={() => {}} offerMyArea />);
    await screen.findByRole("option", { name: "My area" });
    expect(screen.queryByRole("button", { name: "Create my area…" })).toBeNull();
    cleanup();
    const anonymous = fakeAdapter(() => listing(false, false));
    render(<BundlePicker adapter={anonymous.adapter} value="" onChange={() => {}} offerMyArea />);
    await screen.findByRole("option", { name: "team" });
    expect(screen.queryByRole("button", { name: "Create my area…" })).toBeNull();
  });

  it("shows the server's refusal in the person's words", async () => {
    const fake = fakeAdapter((name) =>
      name === "create_my_area"
        ? {
            isError: true,
            structuredContent: {
              error: { reason: "area_exists", params: { path: "bereiche/anna" } },
            },
          }
        : listing(false),
    );
    render(<BundlePicker adapter={fake.adapter} value="" onChange={() => {}} offerMyArea />);
    fireEvent.click(await screen.findByRole("button", { name: "Create my area…" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toContain("You already have an area");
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
    const rows = [
      { folder: "bereiche/baoopv1azg" },
      { folder: "team" },
    ] as unknown as Parameters<typeof applyQuery>[0];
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
