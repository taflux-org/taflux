import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SectionDerived, SectionState } from "../src/lib/adapter.js";
import { type TargetCandidate, targetSearchOver } from "../src/lib/edges.js";
import { AxesPanel } from "../src/panels/AxesPanel.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * Setting a section to superseded by hand: the person names the section that
 * applies now, and chooses whether the new section says what it replaces.
 */

const state: SectionState = {
  id: "sec-old001",
  classification: "internal",
  validity: "current",
  tier: "recommended",
  curation: "human_only",
};
const derived: SectionDerived = { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" };
const FILE = "brand/laenge.md";
const SIBLINGS = [
  { id: "sec-purpose", title: "Purpose" },
  { id: "sec-new026", title: "Length 2026" },
];
const ELSEWHERE: TargetCandidate[] = [
  { file: "norm/weg.md", id: "sec-norm01", title: "Escape route", noteTitle: "Norm", folder: "norm" },
];
const SUPERSEDES = { kind: "relation", term: "ersetzt", role: "supersedes", synonyms: [], reverse: "abgelöst durch" };

function open(opts: { mayChangeNorm?: boolean; mayConfirm?: boolean; terms?: unknown[]; refuse?: string } = {}) {
  const { adapter, calls } = fakeAdapter((name, args) => {
    if (name === opts.refuse) return { isError: true, structuredContent: { error: { message: "refused" } } };
    switch (name) {
      case "list_vocabulary":
        return { structuredContent: { terms: opts.terms ?? [SUPERSEDES] } };
      case "list_bundles":
        return {
          structuredContent: {
            signed_in: true,
            bundles: [
              { path: "brand", bundle_id: "bnd_aaaaaa", may_change: true, may_confirm: opts.mayConfirm ?? true },
              {
                path: "norm",
                bundle_id: "bnd_bbbbbb",
                may_change: opts.mayChangeNorm ?? true,
                may_confirm: opts.mayConfirm ?? true,
              },
            ],
          },
        };
      case "set_section_state":
        return { structuredContent: { state: { ...state, ...(args.patch as object) } } };
      case "set_relation":
        return { structuredContent: { rel: args.rel, target: "taflux://bnd_aaaaaa/sec-old001" } };
      default:
        return { structuredContent: {} };
    }
  });
  const on = { changed: vi.fn(), error: vi.fn(), notice: vi.fn() };
  render(
    <AxesPanel
      adapter={adapter}
      file={FILE}
      state={state}
      derived={derived}
      title="Length 2019"
      siblingIds={[{ id: state.id, title: "Length 2019" }, ...SIBLINGS]}
      searchTargets={targetSearchOver(ELSEWHERE)}
      onChanged={on.changed}
      onError={on.error}
      onNotice={on.notice}
    />,
  );
  fireEvent.change(screen.getByLabelText("Validity"), { target: { value: "superseded" } });
  const writes = () => calls.filter((c) => !c.name.startsWith("list_"));
  return { writes, on };
}

const radio = (name: RegExp): HTMLInputElement => screen.getByRole("radio", { name }) as HTMLInputElement;
const supersede = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Supersede" }));
};
async function pickElsewhere(): Promise<void> {
  fireEvent.change(await screen.findByLabelText("In another note"), { target: { value: "escape" } });
  fireEvent.click(await screen.findByText("Escape route"));
}

describe("choosing «superseded»", () => {
  it("writes nothing, picks nothing, and does not offer the section itself", async () => {
    const { writes } = open();
    await screen.findByText("Which section applies now?");
    expect(screen.getByText("Purpose")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Length 2019" })).toBeNull();
    expect((screen.getByRole("button", { name: "Supersede" }) as HTMLButtonElement).disabled).toBe(true);
    expect(writes()).toEqual([]);
  });

  it("Cancel leaves the validity as it is", async () => {
    const { writes, on } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Which section applies now?")).toBeNull());
    expect((screen.getByLabelText("Validity") as HTMLSelectElement).value).toBe("current");
    expect(writes()).toEqual([]);
    expect(on.changed).not.toHaveBeenCalled();
  });

  it("stores the chosen section, not the first one", async () => {
    const { writes, on } = open();
    fireEvent.click(await screen.findByText("Length 2026"));
    fireEvent.click(radio(/^Without edge/));
    supersede();
    await waitFor(() => expect(on.changed).toHaveBeenCalledTimes(1));
    expect(writes().map((c) => c.name)).toEqual(["set_section_state"]);
    expect(writes()[0]!.args.patch).toEqual({
      validity: "superseded",
      superseded_by: "sec-new026",
      retention: "history",
    });
  });
});

describe("the edge at the new section", () => {
  it("with the maintainer role there it is the default: state first, then the edge, then its confirmation", async () => {
    const { writes, on } = open();
    await pickElsewhere();
    await waitFor(() => expect(radio(/^With edge/).checked).toBe(true));
    supersede();
    await waitFor(() => expect(on.changed).toHaveBeenCalledTimes(1));
    expect(writes().map((c) => c.name)).toEqual(["set_section_state", "set_relation", "settle_relation"]);
    expect((writes()[0]!.args.patch as SectionState).superseded_by).toBe("taflux://bnd_bbbbbb/sec-norm01");
    expect(writes()[1]!.args).toEqual({
      file: "norm/weg.md",
      section_id: "sec-norm01",
      rel: "ersetzt",
      target: `${FILE}#sec-old001`,
    });
    expect(writes()[2]!.args).toMatchObject({ file: "norm/weg.md", decision: "confirm" });
  });

  it("without the role there the choice is greyed out and says why; superseding still works", async () => {
    const { writes, on } = open({ mayChangeNorm: false });
    await pickElsewhere();
    await waitFor(() => expect(radio(/^With edge/).closest("label")?.title).toMatch(/maintainer role.*“norm”/));
    expect(radio(/^With edge/).disabled).toBe(true);
    expect(radio(/^Without edge/).checked).toBe(true);
    supersede();
    await waitFor(() => expect(on.changed).toHaveBeenCalledTimes(1));
    expect(writes().map((c) => c.name)).toEqual(["set_section_state"]);
  });

  it("without a kind of edge for it in the vocabulary it is greyed out too", async () => {
    open({ terms: [] });
    fireEvent.click(await screen.findByText("Length 2026"));
    await waitFor(() => expect(radio(/^With edge/).closest("label")?.title).toMatch(/vocabulary/));
    expect(radio(/^With edge/).disabled).toBe(true);
  });

  it("without the confirmer role the edge stays a proposal", async () => {
    const { writes, on } = open({ mayConfirm: false });
    await pickElsewhere();
    await waitFor(() => expect(radio(/^With edge/).checked).toBe(true));
    supersede();
    await waitFor(() => expect(on.changed).toHaveBeenCalledTimes(1));
    expect(writes().map((c) => c.name)).toEqual(["set_section_state", "set_relation"]);
  });

  it("a refused state sets no edge and keeps the window open", async () => {
    const { writes, on } = open({ refuse: "set_section_state" });
    await pickElsewhere();
    await waitFor(() => expect(radio(/^With edge/).checked).toBe(true));
    supersede();
    await waitFor(() => expect(on.error).toHaveBeenCalledTimes(1));
    expect(writes().map((c) => c.name)).toEqual(["set_section_state"]);
    expect(screen.getByText("Which section applies now?")).toBeTruthy();
    expect(on.changed).not.toHaveBeenCalled();
  });

  it("a refused edge is said, and that the section is superseded", async () => {
    const { on } = open({ refuse: "set_relation" });
    await pickElsewhere();
    await waitFor(() => expect(radio(/^With edge/).checked).toBe(true));
    supersede();
    await waitFor(() => expect(on.changed).toHaveBeenCalledTimes(1));
    expect(on.error).toHaveBeenCalledWith(expect.stringMatching(/^Superseded, but the edge was not set/));
  });
});
