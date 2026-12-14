import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { SettingsModal } from "../src/panels/SettingsModal.js";
import { fakeAdapter } from "./helpers.js";

afterEach(() => cleanup());

/**
 * «Accountability» in the settings: what is recorded
 * about persons. Shows the current values, sends only after a change, and
 * the retention field is off while nothing is recorded.
 */
describe("the accountability settings", () => {
  function open() {
    let current = {
      git_author: "pseudonym",
      audit_person: "never",
      audit_person_retention_months: 12,
    };
    const toasts: string[] = [];
    const fake = fakeAdapter((name, args) => {
      if (name === "set_accountability") {
        current = { ...current, ...(args as typeof current) };
        return { structuredContent: { ...current, commit: "abc" } };
      }
      if (name === "get_accountability") return { structuredContent: current };
      return { structuredContent: {} };
    });
    render(
      <SettingsModal
        adapter={fake.adapter}
        initial="accountability"
        close={() => {}}
        locale="en-US"
        onFileInbox={() => {}}
        setLocale={() => {}}
        showCanonical={false}
        setShowCanonical={() => {}}
        onToast={(m) => toasts.push(m)}
        onChanged={() => {}}
        onOpenNote={() => {}}
        reloadKey={0}
      />,
    );
    return { calls: fake.calls, toasts };
  }

  it("shows the defaults; retention is off while nothing is recorded; nothing to save before a change", async () => {
    open();
    const git = (await screen.findByLabelText(
      "Who stands as author in git",
    )) as HTMLSelectElement;
    expect(git.value).toBe("pseudonym");
    expect(
      (screen.getByLabelText("Person in the log") as HTMLSelectElement).value,
    ).toBe("never");
    expect(
      (screen.getByLabelText("Kept for how many months") as HTMLInputElement).disabled,
    ).toBe(true);
    // Saved through the bar of the dialog, which appears with a change.
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("changes are sent together and confirmed", async () => {
    const { calls, toasts } = open();
    const audit = (await screen.findByLabelText(
      "Person in the log",
    )) as HTMLSelectElement;
    fireEvent.change(audit, { target: { value: "changes" } });
    const keep = screen.getByLabelText("Kept for how many months") as HTMLInputElement;
    expect(keep.disabled).toBe(false);
    fireEvent.change(keep, { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(toasts).toEqual(["Saved. Applies from now on."]),
    );
    expect(calls.filter((c) => c.name === "set_accountability")).toEqual([
      {
        name: "set_accountability",
        args: {
          git_author: "pseudonym",
          audit_person: "changes",
          audit_person_retention_months: 6,
        },
      },
    ]);
  });
});
