import type { Adapter } from "../src/lib/adapter.js";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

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

/**
 * userEvent as these tests use it: no timer between two keys
 * (`delay: null`). With the default, user-event waits for a 0 ms timer after
 * each key. Under React 19 in jsdom the next key then can come before the
 * effect in which Ark UI's combobox writes its text into the field (Zag.js,
 * `syncInputValue`), and that effect writes the older text over it:
 * "guideline" became "gieie". Chromium keeps every key, also without a
 * pause and on a slowed CPU (Ark UI 5.40.3, Zag.js 1.49.2); the lost keys
 * are this timer in jsdom, not what a person sees.
 */
export function setupUser(
  options: Parameters<typeof userEvent.setup>[0] = {},
): ReturnType<typeof userEvent.setup> {
  return userEvent.setup({ delay: null, ...options });
}

/**
 * The page's alerts without the live regions of Ark UI's combobox. Zag.js
 * (`@zag-js/live-region` 1.49) puts an empty `<span role="alert"
 * data-live-announcer>` into the page as soon as a combobox is mounted, so
 * that a screen reader hears its announcements; 1.43 made it only for an
 * announcement. A test that looks for the one alert of a box would find two.
 */
export function ownAlerts(): HTMLElement[] {
  return screen
    .queryAllByRole("alert")
    .filter((el) => !el.hasAttribute("data-live-announcer"));
}
