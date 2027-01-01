import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Adapter, ToolResult } from "../src/lib/adapter.js";
import { useOpenNote } from "../src/lib/use-open-note.js";

/**
 * A note the server cannot open yet is not a note that is gone (ADR 0129):
 * the editor says so, asks again by itself, and shows it once it is there.
 */

const refused = (reason: string): ToolResult => ({
  isError: true,
  content: [],
  structuredContent: { error: { code: reason, reason, message: reason } },
});
const note: ToolResult = {
  content: [],
  structuredContent: { file: "a/b.md", title: "B", frontmatter: {}, sections: [], edges: {}, mentions: {} },
};

let answers: ToolResult[];
let asked: number;
const adapter: Adapter = {
  callTool: async () => {
    asked += 1;
    return answers.shift() ?? note;
  },
};
const open = () => renderHook(() => useOpenNote(adapter, SEL, 0, ""));
const SEL = { file: "", id: "sec-aa0001" };

beforeEach(() => {
  asked = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a note the server cannot open yet", () => {
  it("is «unavailable», asked for again after 5 s, and shown when it is there", async () => {
    answers = [refused("directory_unavailable"), refused("directory_unavailable"), note];
    const { result } = open();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.status).toBe("unavailable");
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(asked).toBe(2);
    expect(result.current.status).toBe("unavailable");
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.status).toBe("ok");
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(asked).toBe(3);
  });

  it("the other side: a note that does not exist is «missing», and not asked for again", async () => {
    answers = [refused("section_not_found")];
    const { result } = open();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(result.current.status).toBe("missing");
    expect(asked).toBe(1);
  });

  it("does not ask any more once the page is left", async () => {
    answers = [refused("directory_unavailable")];
    const { unmount } = open();
    await act(() => vi.advanceTimersByTimeAsync(0));
    unmount();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked).toBe(1);
  });
});
