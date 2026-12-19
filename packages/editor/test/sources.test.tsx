import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  citingSections,
  mintSourceId,
  noteSources,
  referencesIn,
  withPlaceholderDefinitions,
} from "../src/lib/footnotes.js";
import { NoteSources, SectionSources, SourceEditor } from "../src/panels/Sources.js";
import { fakeAdapter } from "./helpers.js";

/**
 * Sources and footnotes in the editor (ADR 0100; docs/graveyard/entwurf/fussnoten-je-abschnitt.md,
 * section «Editor»). The editor itself runs in the browser tests
 * (e2e/footnotes.e2e.ts); here the parts around it.
 */

afterEach(cleanup);

const VKF = { id: "vkf", title: "VKF Richtlinie", resource: "https://vkf.example/r.pdf" };
const DOC = { id: "doc", resource: "Nur im Dokument", importedWith: "src-1" };

describe("footnotes in the editor's library", () => {
  it("reads the note's sources from the header, imported_with included", () => {
    expect(
      noteSources({
        sources: [
          { id: "vkf", title: "VKF Richtlinie", resource: "https://vkf.example/r.pdf" },
          { id: "doc", resource: "Nur im Dokument", "x-taflux-source": { imported_with: "src-1" } },
          { title: "ohne id" },
        ],
      }),
    ).toEqual([VKF, DOC]);
  });

  it("finds references and gives each a placeholder definition, so GFM reads them as references", () => {
    expect(referencesIn("A[^vkf] B[^doc] C[^vkf]")).toEqual(["vkf", "doc"]);
    expect(withPlaceholderDefinitions("A[^vkf]")).toBe("A[^vkf]\n\n[^vkf]: -\n");
    expect(withPlaceholderDefinitions("Ohne")).toBe("Ohne");
  });

  it("mints a free id from a title, ignoring case", () => {
    expect(mintSourceId("SIA 118: Allgemeine Bedingungen", [])).toBe("sia-118-allgemeine-bedingungen");
    expect(mintSourceId("Müller", ["MUELLER", "muller"])).toBe("muller-2");
    expect(mintSourceId("!!!", [])).toBe("quelle");
  });

  it("counts the sections that cite a source", () => {
    expect(
      citingSections(
        [
          { id: "a", body: "x[^vkf]" },
          { id: "b", body: "y" },
        ],
        "vkf",
      ),
    ).toEqual(["a"]);
  });
});

describe("the sources of a section", () => {
  function list(lineIds: string[], body: string) {
    const toasts: string[] = [];
    const changed: number[] = [];
    const made = fakeAdapter(() => ({ structuredContent: { commit: "abc" } }));
    render(
      <SectionSources
        adapter={made.adapter}
        file="n.md"
        sectionId="sec-a1"
        lineIds={lineIds}
        body={body}
        sources={[VKF, DOC]}
        sections={[{ id: "sec-a1", body }]}
        dirty={false}
        onChanged={() => changed.push(1)}
        onToast={(m) => toasts.push(m)}
      />,
    );
    return { ...made, toasts, changed };
  }

  it("marks cited and origin; only an origin can be removed, with remove_source", async () => {
    const { calls, changed } = list(["vkf", "doc"], "Text.[^vkf]");
    expect(screen.getByText("cited")).toBeTruthy();
    expect(screen.getByText("origin")).toBeTruthy();
    const remove = screen.getAllByRole("button", { name: "Remove" });
    expect(remove).toHaveLength(1);
    fireEvent.click(remove[0]!);
    await waitFor(() => expect(changed).toHaveLength(1));
    expect(calls.find((c) => c.name === "remove_source")!.args).toEqual({
      file: "n.md",
      source_id: "doc",
      section_id: "sec-a1",
    });
  });

  it("shows nothing for a section without sources", () => {
    const { container } = render(
      <SectionSources
        adapter={fakeAdapter(() => ({ structuredContent: {} })).adapter}
        file="n.md"
        sectionId="sec-a1"
        lineIds={[]}
        body="Text."
        sources={[VKF]}
        sections={[]}
        dirty={false}
        onChanged={() => {}}
        onToast={() => {}}
      />,
    );
    expect(container.textContent).toBe("");
  });
});

describe("changing a source", () => {
  it("says how many sections lose their confirmation, and sends set_source with the fingerprint", async () => {
    const done: number[] = [];
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <SourceEditor
        adapter={made.adapter}
        file="n.md"
        source={VKF}
        sections={[
          { id: "a", body: "x[^vkf]" },
          { id: "b", body: "y[^vkf]" },
        ]}
        fingerprint="sha256:f"
        onDone={() => done.push(1)}
        onClose={() => {}}
        onError={() => {}}
      />,
    );
    expect(screen.getByRole("note").textContent).toContain("2 sections cite this source");
    fireEvent.change(screen.getByLabelText("URL or description"), { target: { value: "https://vkf.example/neu.pdf" } });
    fireEvent.click(screen.getByRole("button", { name: "Save source" }));
    await waitFor(() => expect(done).toHaveLength(1));
    expect(made.calls.find((c) => c.name === "set_source")!.args).toEqual({
      file: "n.md",
      source_id: "vkf",
      title: "VKF Richtlinie",
      resource: "https://vkf.example/neu.pdf",
      base_fingerprint: "sha256:f",
    });
  });
});

describe("sources no section names", () => {
  it("lists those of the imported document and asks before removing one", async () => {
    const changed: number[] = [];
    const made = fakeAdapter(() => ({ structuredContent: {} }));
    render(
      <NoteSources
        adapter={made.adapter}
        file="n.md"
        sources={[VKF, DOC]}
        sections={[{ id: "a", body: "x[^vkf]", lineIds: ["vkf"] }]}
        mayChange
        onChanged={() => changed.push(1)}
        onToast={() => {}}
      />,
    );
    expect(screen.getByText("1 source of the imported document")).toBeTruthy();
    expect(screen.queryByText(/VKF Richtlinie/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(made.calls).toHaveLength(0);
    expect(screen.getByText(/came with the imported document/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]!);
    await waitFor(() => expect(changed).toHaveLength(1));
    expect(made.calls.find((c) => c.name === "remove_source")!.args).toEqual({ file: "n.md", source_id: "doc" });
  });
});
