import { describe, it, expect, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { DeliveriesPanel } from "../src/panels/DeliveriesPanel.js";
import type { Adapter } from "../src/lib/adapter.js";

afterEach(() => cleanup());

/**
 * §Punkt 8, the deliveries view: what the model channel withholds at L0
 * reaches a human here, without the view re-introducing the total that L0
 * withholds.
 */

function fakeAdapter(result: {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}): {
  adapter: Adapter;
  calls: { name: string; args: Record<string, unknown> }[];
} {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const adapter: Adapter = {
    callTool: async (name, args) => {
      calls.push({ name, args });
      return { content: [{ type: "text", text: "" }], ...result };
    },
  };
  return { adapter, calls };
}

const ROWS = [
  {
    delivery_id: "dlv-000000000001",
    at: "2026-05-01T09:14:00Z",
    space: "cloud",
    profile: "read-write",
    query: "Kündigungsfrist Sonderfall",
    mode: "permissive",
    withheld: 2,
    trust_withheld: 0,
  },
  {
    delivery_id: "dlv-000000000002",
    at: "2026-05-01T09:02:00Z",
    space: "cloud",
    profile: "read-write",
    query: "auth service timeout",
    mode: "strict",
    withheld: 0,
    trust_withheld: 1,
  },
  {
    delivery_id: "dlv-000000000003",
    at: "2026-05-01T08:40:00Z",
    space: "cloud",
    profile: "read-write",
    query: "standup",
    mode: "permissive",
    withheld: 0,
    trust_withheld: 0,
  },
];

describe("the deliveries view reaches the human where L0 does not", () => {
  it("reads the log through the app-only tool", async () => {
    const { adapter, calls } = fakeAdapter({
      structuredContent: { deliveries: ROWS, available: true },
    });
    render(<DeliveriesPanel adapter={adapter} onToast={() => {}} />);
    await waitFor(() => expect(calls).toHaveLength(1));
    // Reads only through the injected adapter; the tool is `visibility: "app"`.
    expect(calls[0]!.name).toBe("list_deliveries");
  });

  it("shows the count that the model was never told", async () => {
    const { adapter } = fakeAdapter({
      structuredContent: { deliveries: ROWS, available: true },
    });
    render(<DeliveriesPanel adapter={adapter} onToast={() => {}} />);
    await screen.findByText("Kündigungsfrist Sonderfall");
    const row = screen.getByText("Kündigungsfrist Sonderfall").closest("tr")!;
    expect(row.textContent).toContain("2");
  });

  it("keeps the two kinds in separate columns, with no total", async () => {
    // A total minus the trust count (obtainable in permissive mode) would
    // reveal the confidentiality count.
    const { adapter } = fakeAdapter({
      structuredContent: { deliveries: ROWS, available: true },
    });
    render(<DeliveriesPanel adapter={adapter} onToast={() => {}} />);
    await screen.findByText("auth service timeout");
    expect(screen.getByText("Confidential")).toBeTruthy();
    expect(screen.getByText("Unconfirmed")).toBeTruthy();
    expect(screen.queryByText("Total")).toBeNull();
    expect(screen.queryByText("Omissions")).toBeNull();
  });

  it("says that the figures are estimates and may be incomplete", async () => {
    const { adapter } = fakeAdapter({
      structuredContent: { deliveries: ROWS, available: true },
    });
    render(<DeliveriesPanel adapter={adapter} onToast={() => {}} />);
    const hint = await screen.findByText(/estimates from a relevance check/);
    expect(hint.textContent).toMatch(/there may be further omissions/);
    // And it says what to do about it, which is the whole purpose of the view.
    expect(hint.textContent).toMatch(/local profile/);
  });

  it("filters to the deliveries that need attention", async () => {
    const { adapter } = fakeAdapter({
      structuredContent: { deliveries: ROWS, available: true },
    });
    render(<DeliveriesPanel adapter={adapter} onToast={() => {}} />);
    await screen.findByText("standup");
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(screen.queryByText("standup")).toBeNull());
    expect(screen.getByText("Kündigungsfrist Sonderfall")).toBeTruthy();
    expect(screen.getByText("auth service timeout")).toBeTruthy();
  });

  it("distinguishes 'no log' from 'nothing was omitted'", async () => {
    // Without a log nothing was checked, so "nothing incomplete" would be false.
    const { adapter } = fakeAdapter({
      structuredContent: { deliveries: [], available: false },
    });
    render(<DeliveriesPanel adapter={adapter} onToast={() => {}} />);
    const msg = await screen.findByText(/No audit log is configured/);
    expect(msg.textContent).toMatch(/not the same as/);
  });

  it("shows an empty window as empty, not as an error", async () => {
    const { adapter } = fakeAdapter({
      structuredContent: { deliveries: [], available: true },
    });
    render(<DeliveriesPanel adapter={adapter} onToast={() => {}} />);
    expect(
      await screen.findByText(/No deliveries in this window/),
    ).toBeTruthy();
  });
});
