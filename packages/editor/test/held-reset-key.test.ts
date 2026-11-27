import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import { useHeldResetKey } from "../src/lib/editor/heldResetKey.js";

/**
 * Unsaved text is not replaced by a reload.
 *
 * What held before: the editor was rebuilt whenever the stored body changed.
 * Any write to the same file re-serializes it, which in a hand-written file
 * also normalizes the text of other sections (`* x` → `- x`); a section with
 * unsaved text lost it on a rebuild nobody asked for.
 *
 * The hook is tested on its own: Milkdown does not run in jsdom, so a section
 * never becomes dirty by typing there. `MarkdownField` passes its result to
 * the editor as `resetKey` (checked by typecheck, not here).
 */

type Props = { identity: string; body: string; dirty: boolean };

function setup(initial: Props) {
  return renderHook(
    (p: Props) => useHeldResetKey(p.identity, p.body, p.dirty),
    {
      initialProps: initial,
    },
  );
}

describe("the editor's reset key", () => {
  it("follows the stored text while nothing is unsaved", () => {
    const h = setup({ identity: "a.md#sec-1", body: "* x", dirty: false });
    const first = h.result.current;
    h.rerender({ identity: "a.md#sec-1", body: "- x", dirty: false });
    // Both halves: it moved, and it moved to the new text.
    expect(h.result.current).not.toBe(first);
    expect(h.result.current).toBe("a.md#sec-1#- x");
  });

  it("holds still while the text is unsaved, whatever the reload brings", () => {
    const h = setup({ identity: "a.md#sec-1", body: "* x", dirty: false });
    const held = h.result.current;
    h.rerender({ identity: "a.md#sec-1", body: "* x", dirty: true });
    h.rerender({ identity: "a.md#sec-1", body: "- x", dirty: true });
    expect(h.result.current).toBe(held);
  });

  it("catches up once the text is saved or discarded", () => {
    const h = setup({ identity: "a.md#sec-1", body: "* x", dirty: true });
    h.rerender({ identity: "a.md#sec-1", body: "- x", dirty: true });
    h.rerender({ identity: "a.md#sec-1", body: "- x", dirty: false });
    expect(h.result.current).toBe("a.md#sec-1#- x");
  });

  it("never holds across sections: another section always rebuilds", () => {
    const h = setup({ identity: "a.md#sec-1", body: "eins", dirty: false });
    h.rerender({ identity: "a.md#sec-1", body: "eins", dirty: true });
    h.rerender({ identity: "a.md#sec-2", body: "zwei", dirty: true });
    expect(h.result.current).toBe("a.md#sec-2#zwei");
  });

  it("a section id that extends another is another section", () => {
    const h = setup({ identity: "a.md#sec-1", body: "eins", dirty: false });
    h.rerender({ identity: "a.md#sec-1", body: "eins", dirty: true });
    h.rerender({ identity: "a.md#sec-12", body: "zwölf", dirty: true });
    expect(h.result.current).toBe("a.md#sec-12#zwölf");
  });
});
