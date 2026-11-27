import type { Adapter } from "../src/lib/adapter.js";

export interface RecordedCall {
  name: string;
  args: Record<string, unknown>;
}

export interface FakeResult {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  /** Text of the first content block. */
  text?: string;
}

/** An adapter that records every tool call and answers via `handler`. */
export function fakeAdapter(
  handler: (name: string, args: Record<string, unknown>) => FakeResult,
): { adapter: Adapter; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const adapter: Adapter = {
    callTool: async (name, args) => {
      calls.push({ name, args });
      const result = handler(name, args);
      return {
        content: [{ type: "text", text: result.text ?? "" }],
        ...(result.isError !== undefined ? { isError: result.isError } : {}),
        ...(result.structuredContent
          ? { structuredContent: result.structuredContent }
          : {}),
      };
    },
  };
  return { adapter, calls };
}

/**
 * The main search field. It is an ARIA combobox (phase 4), so it is found by
 * that role; other comboboxes on the page (selects, the Kind field) are told
 * apart by their place in `.sbox`.
 */
export function searchBox(): HTMLInputElement {
  const box = document.querySelector<HTMLInputElement>(
    '.sbox input[role="combobox"]',
  );
  if (!box) throw new Error("search field not found");
  return box;
}
