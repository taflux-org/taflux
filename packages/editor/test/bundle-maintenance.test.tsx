import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { makeI18n } from "../src/lib/i18n.js";
import { checkLine } from "../src/panels/BundleMaintenance.js";
import { BundleTree } from "../src/panels/BundleTree.js";
import { fakeAdapter } from "./helpers.js";

/**
 * «Prüfen…» in the menu of a bundle (ADR 0064): the last result of the
 * rolling check and the three things an admin does for one bundle. Admins
 * only: the entry is not shown to anyone else (not greyed out).
 */

afterEach(cleanup);

const CHECK = { checked_at: "2026-11-28T10:00:00.000Z", differing: 2, repaired: 1, doubled: 0 };

function tree(admin: boolean) {
  const toasts: string[] = [];
  const made = fakeAdapter((name) => {
    if (name === "list_bundles") {
      return {
        structuredContent: {
          admin,
          bundles: [
            {
              path: "projekte/alpha",
              bundle_id: "bnd_0a0a0a",
              readers: ["everyone"],
              readers_declared: true,
              notes: 3,
              depth: 1,
              readable: true,
              ...(admin ? { check: CHECK } : {}),
            },
          ],
          plain_folders: [],
        },
      };
    }
    if (name === "list_inbox") return { structuredContent: { inbox: [] } };
    if (name === "recompute_vectors")
      return { structuredContent: { path: "projekte/alpha", forgotten: 3, computed: 3 } };
    return { structuredContent: {} };
  });
  render(
    <BundleTree
      adapter={made.adapter}
      onOpen={() => {}}
      onMutated={() => {}}
      onToast={(m) => toasts.push(m)}
      reloadKey={0}
    />,
  );
  return { ...made, toasts };
}

describe("checking one bundle in the tree", () => {
  it("shows an admin the last check and runs check, read again and vectors for that bundle", async () => {
    const { calls, toasts } = tree(true);
    fireEvent.click(await screen.findByRole("button", { name: "Open “projekte”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Actions for “alpha”" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Check…" }));
    expect(screen.getByTestId("bundle-check").textContent).toMatch(
      /^Last checked .+: 2 notes differed from git · 1 of them read again in the directory$/,
    );
    const lists = () => calls.filter((c) => c.name === "list_bundles").length;
    const before = lists();
    fireEvent.click(screen.getByText("Check now"));
    await waitFor(() => expect(lists()).toBeGreaterThan(before));
    expect(calls.find((c) => c.name === "check_bundle")!.args).toEqual({ bundle: "projekte/alpha" });

    fireEvent.click(screen.getByText("Read again"));
    await waitFor(() => expect(calls.some((c) => c.name === "rebuild_index")).toBe(true));
    expect(calls.find((c) => c.name === "rebuild_index")!.args).toEqual({ bundle: "projekte/alpha" });

    fireEvent.click(screen.getByText("Compute vectors anew"));
    await waitFor(() => expect(toasts).toContain("«projekte/alpha»: 3 vectors computed anew."));
    expect(calls.find((c) => c.name === "recompute_vectors")!.args).toEqual({ bundle: "projekte/alpha" });
  });

  it("shows no «Check…» to someone who is no admin", async () => {
    const { calls } = tree(false);
    fireEvent.click(await screen.findByRole("button", { name: "Open “projekte”" }));
    await waitFor(() => expect(calls.filter((c) => c.name === "list_bundles").length).toBeGreaterThan(1));
    // No role here and no admin: the row has no menu at all.
    expect(await screen.findByText("alpha")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Actions for “alpha”" })).toBeNull();
    expect(screen.queryByText("Check…")).toBeNull();
  });

  it("says «never» and «all matches» in their own words", () => {
    const { t, formatDate } = makeI18n("en-US");
    expect(checkLine(undefined, t, formatDate)).toBe("Not checked yet.");
    expect(checkLine({ ...CHECK, differing: 0, repaired: 0 }, t, formatDate)).toMatch(
      /^Last checked .+: everything matches git\.$/,
    );
    expect(checkLine({ ...CHECK, differing: 1, repaired: 0, doubled: 1 }, t, formatDate)).toMatch(
      /: 1 note differed from git · 1 section id twice in a note$/,
    );
  });
});
