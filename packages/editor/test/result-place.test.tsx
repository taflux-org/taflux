import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { overviewRows } from "../src/lib/folder-tree.js";
import { folderParts, ResultPlace } from "../src/shell/ResultPlace.js";

afterEach(cleanup);

const folders = overviewRows([{ folder: "bundles/wissen/schutz/strahlen", notes: 3 }], ["bundles/wissen"]);

function place(folder: string | undefined, count: number | undefined = 17) {
  const onFolder = vi.fn();
  const onChoose = vi.fn();
  const { container } = render(
    <ResultPlace
      count={count}
      folder={folder}
      folders={folders}
      place={(p) => p}
      onFolder={onFolder}
      onChoose={onChoose}
    />,
  );
  return { onFolder, onChoose, container };
}

describe("the place above the list (ADR 0103)", () => {
  it("names the way to the folder; a part searches there, × searches everywhere", () => {
    const { onFolder, container } = place("bundles/wissen/schutz/strahlen");
    expect(container.textContent).toBe("17 matchesinwissenschutzstrahlen");
    const way = within(screen.getByRole("navigation", { name: "Search in" }));
    // The folder one is in is no button: it would change nothing.
    expect(way.getAllByRole("button").map((b) => b.textContent)).toEqual(["wissen", "schutz"]);
    expect(way.getByText("strahlen").getAttribute("aria-current")).toBe("location");
    fireEvent.click(way.getByRole("button", { name: "schutz" }));
    expect(onFolder).toHaveBeenLastCalledWith("bundles/wissen/schutz");
    fireEvent.click(screen.getByRole("button", { name: "Search everywhere" }));
    expect(onFolder).toHaveBeenLastCalledWith("");
  });

  it("without a folder it says «everywhere», which opens the choice", () => {
    const { onChoose, onFolder } = place("");
    fireEvent.click(screen.getByRole("button", { name: "everywhere" }));
    expect(onChoose).toHaveBeenCalledOnce();
    expect(onFolder).not.toHaveBeenCalled();
  });

  it("says only the count where no place is to be said, and nothing without both", () => {
    expect(place(undefined).container.textContent).toBe("17 matches");
    cleanup();
    const view = render(
      <ResultPlace
        count={undefined}
        folder={undefined}
        folders={folders}
        place={(p) => p}
        onFolder={() => {}}
        onChoose={() => {}}
      />,
    );
    expect(view.container.textContent).toBe("");
  });

  it("names the own area «My area», never by the id its folder carries (ADR 0078)", () => {
    const named = (p: string): string => p.replace(/^bereiche\/x1/, "My area");
    expect(folderParts("@mine", folders, named, "My area").map((p) => p.name)).toEqual(["My area"]);
    expect(folderParts("bereiche/x1/plan", folders, named, "My area").map((p) => p.name)).toEqual([
      "bereiche",
      "My area",
      "plan",
    ]);
  });
});
