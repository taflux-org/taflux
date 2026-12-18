import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { JSX } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { NoteView } from "../src/lib/adapter.js";
import { ALLOWED, type Rights } from "../src/lib/bundle-rights.js";
import { targetSearchOver } from "../src/lib/edges.js";
import { RequestException } from "../src/panels/ExceptionForms.js";
import { ExceptionRequests } from "../src/panels/ExceptionRequests.js";
import { LapsedExceptions } from "../src/panels/LapsedExceptions.js";
import { RelationsPanel } from "../src/panels/RelationsPanel.js";
import { type FakeResult, fakeAdapter } from "./helpers.js";

/**
 * Exceptions across bundles in the editor (ADR 0047; E3b,
 * docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheide 2,
 * 3, 5, 10 to 14 and 16 to 19): asking under «Zusammenhang», the status at
 * the edge, and the two windows of the start page.
 */

afterEach(cleanup);

const OWN = "projekte/projekt-b";
const RULES = "brandschutz";

const terms = [
  { kind: "relation", term: "widerspricht", synonyms: [], role: "contradiction" },
  { kind: "relation", term: "ausnahme_von", synonyms: [], role: "exception" },
];

function noteWith(classification?: "internal" | "secret"): NoteView {
  return {
    file: `${OWN}/ausnahme.md`,
    frontmatter: { title: "Ausnahmen", type: "guideline" },
    sections: [
      {
        id: "sec-5a0001",
        title: "Ausnahme S",
        depth: 2,
        body: "Im 2. UG genügen 0,9 m.",
        state: {
          id: "sec-5a0001",
          type: "guideline",
          ...(classification ? { classification } : {}),
          validity: "current",
          tier: "binding",
          curation: "human_only",
        },
        derived: { trust: "unconfirmed", okf: "unverified", hash: "sha256:0" },
      },
    ],
  };
}

const targets = targetSearchOver([
  { file: `${RULES}/regel-t.md`, id: "sec-7a0001", title: "Regel T", noteTitle: "Fluchtwege", folder: RULES },
  { file: `${OWN}/regel-u.md`, id: "sec-7a0002", title: "Regel U", noteTitle: "Projektregeln", folder: OWN },
]);

const bundles = (signedIn = true): FakeResult => ({
  structuredContent: {
    bundles: [
      { path: OWN, may_change: true, may_confirm: true, confirmers: ["projekt-b"], readable: true },
      {
        path: RULES,
        may_change: false,
        may_confirm: false,
        confirmers: ["sicherheit", "geschaeftsleitung"],
        readable: true,
      },
    ],
    signed_in: signedIn,
  },
});

function panel(
  opts: { relations?: unknown[]; classification?: "internal" | "secret" | null; signedIn?: boolean } = {},
) {
  const made = fakeAdapter((name) => {
    if (name === "list_vocabulary") return { structuredContent: { terms } };
    if (name === "list_bundles") return bundles(opts.signedIn ?? true);
    if (name === "list_relations") return { structuredContent: { relations: opts.relations ?? [], pending: [] } };
    return { structuredContent: { hits: [], commit: "abc", status: "requested" } };
  });
  const errors: string[] = [];
  render(
    <RelationsPanel
      adapter={made.adapter}
      note={noteWith(opts.classification === null ? undefined : (opts.classification ?? "internal"))}
      activeSectionId="sec-5a0001"
      onJump={() => {}}
      onMutated={() => {}}
      onError={(m) => errors.push(m)}
      targets={targets}
      initiallyOpen
    />,
  );
  return { ...made, errors };
}

const exceptionEdge = (exception?: { status: string; rejected_note?: string }) => ({
  rel: "ausnahme_von",
  role: "exception",
  target: "taflux://bnd_1c0004/sec-7a0001",
  file: `${RULES}/regel-t.md`,
  section_id: "sec-7a0001",
  origin: "stored",
  state: "confirmed",
  note: "Sonderbewilligung",
  title: "Regel T",
  dangling: false,
  ...(exception ? { exception } : {}),
});

describe("«Request an exception…» under «Zusammenhang» (Entscheide 5, 12 to 14)", () => {
  it("offers only rules in other bundles, says who will see the text, and needs a reason", async () => {
    const { calls } = panel();
    fireEvent.click(await screen.findByRole("button", { name: "Request an exception…" }));
    // The window opens a moment after the click (ActionModal, Ark dialog).
    fireEvent.change(await screen.findByPlaceholderText("Find the rule: title or document"), {
      target: { value: "Regel" },
    });
    const options = await screen.findAllByRole("option");
    // Regel U lies in this section's own bundle: within a bundle the way
    // is resolving a contradiction (ADR 0018).
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining("Regel T")]);
    fireEvent.click(options[0]!);
    const who = screen.getByTestId("exception-who-sees");
    expect(who.textContent).toContain("«brandschutz»");
    expect(who.textContent).toContain("sicherheit, geschaeftsleitung");
    const send = screen.getByRole("button", { name: "Send the request" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("Why is the exception to apply here?"), {
      target: { value: "Sonderbewilligung Feuerpolizei" },
    });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(calls.some((c) => c.name === "request_exception")).toBe(true));
    expect(calls.find((c) => c.name === "request_exception")!.args).toEqual({
      file: `${OWN}/ausnahme.md`,
      section_id: "sec-5a0001",
      target: `${RULES}/regel-t.md#sec-7a0001`,
      note: "Sonderbewilligung Feuerpolizei",
    });
  });

  it("gives a hint instead of the button for a section without a level, or a secret one (fail-closed)", async () => {
    for (const classification of [null, "secret"] as const) {
      panel({ classification });
      expect(await screen.findByTestId("exception-secret-hint")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Request an exception…" })).toBeNull();
      cleanup();
    }
  });

  it("greys the button out without a person, and says how to get one", async () => {
    panel({ signedIn: false });
    const button = (await screen.findByRole("button", { name: "Request an exception…" })) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(screen.getByText(/single-person mode \(TAFLUX_SINGLE_PERSON_\*\)/)).toBeTruthy();
  });
});

describe("the rules offered follow the own bundle once it is known", () => {
  it("leaves out the own bundle's rules when `ownBundle` arrives after the form opened", async () => {
    // `rightsOf` stays the same function, so only `ownBundle` changes.
    // Both sides: the rule in the own bundle goes, the rule in the other
    // bundle stays offered.
    const rightsOf = (file: string): Rights => ({
      ...ALLOWED,
      bundle: file.startsWith(`${OWN}/`) ? OWN : RULES,
    });
    const form = (ownBundle: string | undefined): JSX.Element => (
      <RequestException
        adapter={fakeAdapter(() => ({ structuredContent: {} })).adapter}
        file={`${OWN}/ausnahme.md`}
        sectionId="sec-5a0001"
        ownBundle={ownBundle}
        targets={targets}
        rightsOf={rightsOf}
        onDone={() => {}}
        onCancel={() => {}}
        onError={() => {}}
      />
    );
    const offered = (): (string | null)[] => screen.queryAllByRole("option").map((o) => o.textContent);
    const { rerender } = render(form(undefined));
    fireEvent.change(screen.getByPlaceholderText("Find the rule: title or document"), {
      target: { value: "Regel" },
    });
    // Not known yet: nothing tells the own bundle's rules apart.
    await waitFor(() => expect(offered()).toHaveLength(2));

    rerender(form(OWN));
    await waitFor(() => expect(offered()).toHaveLength(1));
    expect(offered()).toEqual([expect.stringContaining("Regel T")]);
  });
});

describe("the status of an exception at its edge (Entscheide 10, 14 and 19)", () => {
  it("requested: the rule applies, nobody wins yet, and removing withdraws the request", async () => {
    panel({ relations: [exceptionEdge({ status: "requested" })] });
    const status = await screen.findByTestId("exception-status");
    expect(status.textContent).toContain("Requested – the rule applies until the exception is approved.");
    expect(screen.queryByText(/applies where it is meant to/)).toBeNull();
    expect(screen.getByRole("button", { name: "Withdraw the request" })).toBeTruthy();
  });

  it("approved: it says so, and who wins", async () => {
    panel({ relations: [exceptionEdge({ status: "approved" })] });
    expect((await screen.findByTestId("exception-status")).textContent).toContain("Approved");
    expect(screen.getByText(/applies where it is meant to/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
  });

  it("rejected: the reason and what to do; lapsed: that it waits for a new approval", async () => {
    panel({ relations: [exceptionEdge({ status: "rejected", rejected_note: "0,8 m reicht nicht" })] });
    const rejected = await screen.findByTestId("exception-status");
    expect(rejected.textContent).toContain("Rejected – the rule applies.");
    expect(rejected.textContent).toContain("Reason: 0,8 m reicht nicht");
    expect(rejected.textContent).toContain("withdraw the request and ask again");
    cleanup();
    panel({ relations: [exceptionEdge({ status: "lapsed" })] });
    const lapsed = await screen.findByTestId("exception-status");
    expect(lapsed.textContent).toContain("Lapsed");
    expect(lapsed.textContent).toContain("Waits for a new approval in the rule’s bundle.");
    expect(screen.queryByText(/applies where it is meant to/)).toBeNull();
  });

  it("an exception without a request (from before ADR 0047) is shown as before", async () => {
    panel({ relations: [exceptionEdge()] });
    expect(await screen.findByText(/applies where it is meant to/)).toBeTruthy();
    expect(screen.queryByTestId("exception-status")).toBeNull();
  });
});

const REQUEST = {
  exception: "taflux://bnd_1c00b1/sec-5a0001",
  target: "taflux://bnd_1c0004/sec-7a0001",
  status: "requested",
  title: "Ausnahme S",
  text: "Im 2. UG genügen 0,9 m.",
  classification: "internal",
  bundle: OWN,
  requested_by: "human:sandra.huber",
  requested_at: "2026-11-27T09:00:00Z",
  note: "Sonderbewilligung",
  s_hash: "sha256:s",
  t_hash: "sha256:t",
  target_file: `${RULES}/regel-t.md`,
  target_section_id: "sec-7a0001",
  target_title: "Regel T",
  target_text: "Fluchtwege sind 1,2 m breit.",
};

function requestsBox(items: unknown[], refuse = false) {
  const decided: number[] = [];
  const made = fakeAdapter((name) => {
    if (name === "list_exception_requests") return { structuredContent: { items, waiting: 1 } };
    if (name === "decide_exception") {
      if (refuse) {
        return {
          isError: true,
          structuredContent: { error: { reason: "exception_request_changed", params: {} } },
          text: "changed",
        };
      }
      return { structuredContent: { status: "approved" } };
    }
    return { structuredContent: {} };
  });
  render(<ExceptionRequests adapter={made.adapter} open onClose={() => {}} onDecided={() => decided.push(1)} />);
  return { ...made, decided };
}

const requestRows = () => screen.getAllByTestId("exception-request");

describe("the window «Exceptions to approve» (Entscheide 2, 17 and 18)", () => {
  it("shows both sections with their texts, who asked and why", async () => {
    requestsBox([REQUEST]);
    await waitFor(() => expect(requestRows()).toHaveLength(1));
    const row = requestRows()[0]!;
    for (const s of [
      "Ausnahme S",
      "Im 2. UG genügen 0,9 m.",
      "Regel T",
      "Fluchtwege sind 1,2 m breit.",
      "sandra.huber",
      "Sonderbewilligung",
      "«projekte/projekt-b»",
    ]) {
      expect(row.textContent).toContain(s);
    }
  });

  it("approves for the texts shown", async () => {
    const { calls, decided } = requestsBox([REQUEST]);
    await waitFor(() => expect(requestRows()).toHaveLength(1));
    fireEvent.click(within(requestRows()[0]!).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(decided).toHaveLength(1));
    expect(calls.find((c) => c.name === "decide_exception")!.args).toEqual({
      exception: REQUEST.exception,
      target: REQUEST.target,
      decision: "approve",
      seen_s: "sha256:s",
      seen_t: "sha256:t",
    });
  });

  it("rejects only with a reason", async () => {
    const { calls } = requestsBox([REQUEST]);
    await waitFor(() => expect(requestRows()).toHaveLength(1));
    fireEvent.click(within(requestRows()[0]!).getByRole("button", { name: "Reject…" }));
    const submit = screen.getByRole("button", { name: "Reject" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("What is missing for the exception to apply?"), {
      target: { value: "0,8 m reicht nicht" },
    });
    fireEvent.click(submit);
    await waitFor(() => expect(calls.some((c) => c.name === "decide_exception")).toBe(true));
    expect(calls.find((c) => c.name === "decide_exception")!.args).toMatchObject({
      decision: "reject",
      note: "0,8 m reicht nicht",
    });
  });

  it("offers by state: approved only «Reject…», rejected «Approve after all»", async () => {
    requestsBox([
      { ...REQUEST, status: "approved" },
      {
        ...REQUEST,
        exception: "taflux://bnd_1c00b1/sec-5a0002",
        status: "rejected",
        rejected: { by: "human:thomas.wyss", at: "2026-11-27T10:00:00Z", note: "zu schmal" },
      },
    ]);
    await waitFor(() => expect(requestRows()).toHaveLength(2));
    const [approved, rejected] = requestRows();
    expect(within(approved!).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(approved!).getByRole("button", { name: "Reject…" })).toBeTruthy();
    expect(within(rejected!).getByRole("button", { name: "Approve after all" })).toBeTruthy();
    expect(within(rejected!).queryByRole("button", { name: "Reject…" })).toBeNull();
    expect(rejected!.textContent).toContain("Rejected: zu schmal");
  });

  it("when a text changed meanwhile: says so and reads the list again", async () => {
    const { calls, decided } = requestsBox([REQUEST], true);
    await waitFor(() => expect(requestRows()).toHaveLength(1));
    fireEvent.click(within(requestRows()[0]!).getByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(calls.filter((c) => c.name === "list_exception_requests")).toHaveLength(2);
    expect(decided).toHaveLength(0);
  });
});

describe("the window «Exceptions that no longer apply» (Entscheide 3, 11 and 19)", () => {
  it("names each with its status, the reason of a rejection and what to do, and opens the section", async () => {
    const opened: string[] = [];
    const made = fakeAdapter((name) =>
      name === "list_lapsed_exceptions"
        ? {
            structuredContent: {
              items: [
                {
                  file: `${OWN}/ausnahme.md`,
                  section_id: "sec-5a0001",
                  title: "Ausnahme S",
                  bundle: OWN,
                  rel: "ausnahme_von",
                  target: "taflux://bnd_1c0004/sec-7a0001",
                  status: "lapsed",
                  target_title: "Regel T",
                },
                {
                  file: `${OWN}/ausnahme.md`,
                  section_id: "sec-5a0002",
                  title: "Ausnahme S2",
                  bundle: OWN,
                  rel: "ausnahme_von",
                  target: "taflux://bnd_1c0004/sec-7a0009",
                  status: "rejected",
                  rejected_note: "zu schmal",
                },
              ],
              total: 2,
              offset: 0,
            },
          }
        : { structuredContent: {} },
    );
    render(
      <LapsedExceptions adapter={made.adapter} open onClose={() => {}} onOpen={(f, id) => opened.push(`${f}#${id}`)} />,
    );
    const rows = await screen.findAllByTestId("lapsed-exception");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Regel T");
    expect(rows[0]!.textContent).toContain("Waits for a new approval");
    // The rule the person may not read: its address, not a title.
    expect(rows[1]!.textContent).toContain("taflux://bnd_1c0004/sec-7a0009");
    expect(rows[1]!.textContent).toContain("Reason: zu schmal");
    expect(rows[1]!.textContent).toContain("withdraw the request and ask again");
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Open" }));
    expect(opened).toEqual([`${OWN}/ausnahme.md#sec-5a0001`]);
    expect(made.calls.find((c) => c.name === "list_lapsed_exceptions")!.args).toEqual({ limit: 50, offset: 0 });
  });
});
