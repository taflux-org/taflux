import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import userEvent from "@testing-library/user-event";
import { App } from "../src/App.js";
import { BundleTree } from "../src/panels/BundleTree.js";
import { I18nProvider } from "../src/lib/i18n.js";
import type { Adapter } from "../src/lib/adapter.js";
import { searchBox } from "./helpers.js";

/**
 * The real server, in process: this test is the editor against the actual
 * tools, not against a fake adapter. Imported by path with a narrow type of
 * its own, because the editor's typecheck (rootDir = this package) must not
 * pull in the server's sources; the server package typechecks itself.
 */
interface ServerModule {
  buildServer: (opts: {
    bundleRoot: string;
    author: { name: string; email: string };
    actor: "human" | "agent";
    currentPerson?: () => DemoPerson;
    profile?: string;
    clientId?: string;
  }) => {
    connect: (t: InMemoryTransport) => Promise<void>;
    close: () => Promise<void>;
  };
}
const SERVER_MODULE = "../../mcp-server/src/server.js";
/** The demo generator, by path for the same reason. */
interface DemoModule {
  generateDemo: (root: string, scenario: unknown) => Promise<unknown>;
}
interface FixtureModule {
  KGI_SCENARIO: unknown;
  KGI_GROUPS: readonly string[];
}
const DEMO_MODULE = "../../mcp-server/src/demo/generate.js";
/**
 * Since 2026-11-20 every server gets its index from an index service; in
 * tests one per repository, in the test process, on a fresh PostgreSQL
 * database (TAFLUX_TEST_PG_URL, TEST.md). Until then the server built its
 * own SQLite index in memory.
 */
interface HarnessModule {
  installTestIndexHarness: () => { closeAll: () => Promise<void> };
}
const HARNESS_MODULE = "../../mcp-server/src/indexer/test-harness.js";
interface PgTestingModule {
  prepareTestTemplate: () => Promise<void>;
}
const PG_TESTING_MODULE = "../../retrieval/src/testing.js";
const FIXTURE_MODULE = "../../mcp-server/src/demo/fixture-ingenieurbuero.js";

interface DemoPerson {
  id: string;
  name: string;
  groups: string[];
}

/**
 * The editor against the real server, end to end, on the demo
 * «Ingenieurbüro» (`taflux demo init`; until 2026-11-18 the older demo
 * `docs/example-repo`). Started from the request of 2026-11-08:
 * "Quarantäne funktioniert heute nicht — Demo + E2E oder zumindest
 * Integrationstest".
 *
 * The demo tree is generated once for this file; every test works on a
 * copy. The editor talks to a real MCP server (human channel) over an
 * in-memory transport, signed in as a person in every group of the demo
 * (ADR 0014: confirming needs a signed-in person, and without sign-in only
 * the bundles `everyone` reads are seen). What is checked afterwards is
 * the file on disk.
 *
 * The demo holds no blind-written note: before each test a write-only
 * endpoint (a portal) writes one into the general inbox.
 */

const TITLE = "Hinweis aus dem Kundenportal";
/** Set in beforeEach: where the portal's note landed. */
let FILE = "";

let demoTree = "";
let person: DemoPerson;
let harness: { closeAll: () => Promise<void> } | undefined;

afterAll(async () => {
  await harness?.closeAll();
});

beforeAll(async () => {
  // Offline, for every server of this file (since 2026-11-20). The index
  // service of a repository takes the embedder of the first server built
  // for it — here the blind writer of `beforeEach`. Until then each server
  // built its own index only when it searched, so setting the variable in
  // the one test that searched was enough.
  process.env["TAFLUX_EMBEDDER"] = "hashing";
  const { prepareTestTemplate } = (await import(
    /* @vite-ignore */ PG_TESTING_MODULE
  )) as PgTestingModule;
  await prepareTestTemplate();
  const { installTestIndexHarness } = (await import(
    /* @vite-ignore */ HARNESS_MODULE
  )) as HarnessModule;
  harness = installTestIndexHarness();
  const { generateDemo } = (await import(
    /* @vite-ignore */ DEMO_MODULE
  )) as DemoModule;
  const { KGI_SCENARIO, KGI_GROUPS } = (await import(
    /* @vite-ignore */ FIXTURE_MODULE
  )) as FixtureModule;
  const dir = mkdtempSync(join(tmpdir(), "taflux-demo-kgi-"));
  await generateDemo(join(dir, "repo"), KGI_SCENARIO);
  demoTree = join(dir, "repo");
  person = { id: "demo", name: "Demo", groups: [...KGI_GROUPS] };
}, 120_000);

let root: string;
let closeServer: (() => Promise<void>) | undefined;
let adapter: Adapter | undefined;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "taflux-demo-q-"));
  cpSync(demoTree, root, {
    recursive: true,
    filter: (src) => !src.startsWith(join(demoTree, ".git")),
  });
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { env, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git(
    "-c",
    "user.name=demo",
    "-c",
    "user.email=demo@example.test",
    "commit",
    "-qm",
    "demo",
  );
  FILE = await blindWrite();
}, 60_000);

afterEach(async () => {
  cleanup();
  window.history.replaceState(null, "", "/");
  await closeServer?.();
  // Retries: a git or index write started by the last action can still be
  // finishing when the test ends (ENOTEMPTY seen 2026-11-09).
  rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
});

/** The portal's note: blind-written, without a bundle; returns its file. */
async function blindWrite(): Promise<string> {
  const { buildServer } = (await import(
    /* @vite-ignore */ SERVER_MODULE
  )) as ServerModule;
  const server = buildServer({
    bundleRoot: root,
    author: { name: "portal", email: "portal@example.test" },
    actor: "agent",
    profile: "write-only",
    clientId: "demo-blindwriter",
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "portal", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const res = await client.callTool({
      name: "create_section",
      arguments: {
        note_title: TITLE,
        file: "hinweis.md",
        title: TITLE,
        body:
          "Die Bauherrschaft fragt, ob wir die Tiefgarage von Projekt A " +
          "ohne Rauchversuch abnehmen können.",
        type: "guideline",
        classification: "internal",
      },
    });
    const file = (res.structuredContent as { file?: string } | undefined)?.file;
    if (res.isError || !file) {
      throw new Error(`blind write failed: ${JSON.stringify(res)}`);
    }
    return file;
  } finally {
    await client.close();
    await server.close();
  }
}

async function humanAdapter(): Promise<Adapter> {
  const { buildServer } = (await import(
    /* @vite-ignore */ SERVER_MODULE
  )) as ServerModule;
  const server = buildServer({
    bundleRoot: root,
    author: { name: "demo", email: "demo@example.test" },
    actor: "human",
    currentPerson: () => person,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "editor-it", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  // Calls the app still has in flight when a test ends (a list loading in
  // the background) are waited for before closing: closing under them
  // rejected them unhandled («Connection closed», seen 2026-11-09).
  // A call started after that (the unmounted app finishing a loop) gets an
  // error result instead of reaching a closed connection.
  const inFlight = new Set<Promise<unknown>>();
  let closed = false;
  closeServer = async () => {
    closed = true;
    while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
    await client.close();
    await server.close();
  };
  adapter = {
    callTool: async (name, args) => {
      if (closed) return { isError: true, content: [] } as never;
      const call = client.callTool({ name, arguments: args });
      inFlight.add(call);
      try {
        return (await call) as never;
      } finally {
        inFlight.delete(call);
      }
    },
  };
  return adapter;
}

/**
 * Opens the one literal hit the search panel shows for the text typed.
 * Enter only searches since 2026-11-24, and the list ranked by meaning
 * holds more than the literal hits
 * (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-341cf45).
 */
async function openOnlyPanelHit(): Promise<void> {
  const only = await waitFor(
    () => {
      const hits = document.querySelectorAll<HTMLElement>("[data-hit]");
      expect(hits).toHaveLength(1);
      return hits[0]!;
    },
    { timeout: 10_000 },
  );
  fireEvent.click(only);
}

/** From the start page into the quarantine list, and onto the demo note. */
async function openQuarantined(): Promise<void> {
  render(<App adapter={await humanAdapter()} initialLocale="de-CH" />);
  fireEvent.click(
    await screen.findByRole(
      "button",
      { name: /^Quarantäne/ },
      { timeout: 15_000 },
    ),
  );
  fireEvent.keyDown(searchBox(), { key: "Enter" });
  fireEvent.click(
    await screen.findByText(TITLE, { selector: "h4" }, { timeout: 10_000 }),
  );
  // The blind-written text is shown before any action.
  await screen.findByText(/ohne Rauchversuch/);
}

const header = () => readFileSync(join(root, FILE), "utf8");

describe("the demo's quarantined note, in the editor against the real server", () => {
  it("is found in the quarantine list, and «Freigeben» frees it — unconfirmed", async () => {
    expect(header()).toMatch(/quarantine: \{ by: demo-blindwriter/);
    await openQuarantined();

    fireEvent.click(screen.getByRole("button", { name: "Freigeben" }));
    await waitFor(() => expect(header()).not.toContain("quarantine:"), {
      timeout: 10_000,
    });
    // Freeing is not vouching: no confirmation was written.
    expect(header()).not.toMatch(/verified:/);
    // One commit says what happened (the file is written before it).
    await waitFor(() =>
      expect(
        execFileSync("git", ["-C", root, "log", "-1", "--format=%s"], {
          encoding: "utf8",
        }),
      ).toContain("free_section"),
    );
    // Out of the quarantine list, and into the review queue as never read.
    const q = await adapter!.callTool("list_quarantine", {});
    expect((q.structuredContent!["items"] as unknown[]).length).toBe(0);
    const rq = await adapter!.callTool("list_review_queue", {});
    const items = rq.structuredContent!["items"] as {
      file: string;
      trust: string;
    }[];
    expect(items.find((i) => i.file === FILE)?.trust).toBe("unconfirmed");
  }, 30_000);

  it("«Freigeben und bestätigen» frees it and records the human confirmation", async () => {
    await openQuarantined();

    fireEvent.click(
      screen.getByRole("button", { name: "Freigeben und bestätigen" }),
    );
    await waitFor(() => expect(header()).not.toContain("quarantine:"), {
      timeout: 10_000,
    });
    // Attributed to the signed-in person, anchored to this text.
    expect(header()).toMatch(
      /verified: \[\{ by: human:demo, at: \S+, hash: "sha256:[0-9a-f]{64}" \}\]/,
    );
  }, 30_000);
});

describe("the demo's open contradiction, in the review list against the real server", () => {
  // Found by the user on 2026-11-09: the review list showed «Nie geprüft»
  // for both sides of the demo's contradiction, because list_vocabulary did not pass the relation
  // `role` on, so the editor never learned that `widerspricht` means a
  // contradiction. The editor tests used a fake adapter that did.
  it("puts both sides first, under «Widerspruch klären»", async () => {
    render(<App adapter={await humanAdapter()} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Zur Prüfung/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    const marked = await screen.findAllByText(
      "Widerspruch klären",
      {},
      { timeout: 10_000 },
    );
    expect(marked).toHaveLength(2);
    // The list is grouped by note and the notes ordered by their most urgent
    // row: the two notes that hold the sides come first.
    const groups = [...document.querySelectorAll(".grpwrap")].slice(0, 2);
    const first = groups.flatMap((g) =>
      [...g.querySelectorAll(".rrow")]
        .filter((r) => r.textContent?.includes("Widerspruch klären"))
        .map((r) => r.querySelector("h4")?.textContent),
    );
    expect(first.sort()).toEqual([
      "Fluchtweglänge im 2. UG",
      "Länge der Fluchtwege",
    ]);
  }, 30_000);
});

describe("the quarantined note, reached from «Alle Notizen» instead of the quarantine list", () => {
  // Found by the user on 2026-11-09: searched in all notes, the blind-written
  // section showed as «offen · aktuell», opened as an ordinary section with
  // the Markdown editor and «Bestätigen», and nothing said «Quarantäne».
  it("is marked in the search, and decided on in the note as in the quarantine list", async () => {
    render(<App adapter={await humanAdapter()} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Alle Notizen/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.change(searchBox(), { target: { value: "Kundenportal" } });
    await screen.findByText(
      /Quarantäne · in keinem Index/,
      {},
      { timeout: 10_000 },
    );
    await openOnlyPanelHit();

    // The note page: the banner, the text as plain text, the three exits.
    await screen.findByText(
      /Blind geschrieben von demo-blindwriter/,
      {},
      {
        timeout: 10_000,
      },
    );
    expect(screen.getByTestId("quarantine-body").textContent).toContain(
      "ohne Rauchversuch",
    );
    expect(screen.getByRole("button", { name: "Freigeben" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Freigeben und bestätigen" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bestätigen" })).toBeNull();
    // «Wohin?»: freeing moves nothing.
    expect(screen.getByText(/bleibt in inbox/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Freigeben" }));
    await waitFor(() => expect(header()).not.toContain("quarantine:"), {
      timeout: 10_000,
    });
    // The file is written before the commit: wait for it, or the clean-up
    // removes the repository while git still writes (ENOTEMPTY, 2026-11-09).
    await waitFor(
      () =>
        expect(
          execFileSync("git", ["-C", root, "log", "-1", "--format=%s"], {
            encoding: "utf8",
          }),
        ).toContain("free_section"),
      { timeout: 10_000 },
    );
  }, 30_000);
});

describe("file defaults («Vorgaben…»), in the editor against the real server", () => {
  // Reported by the user on 2026-11-09: «Vorgaben werden nicht gespeichert,
  // oder beim Aufklappen nicht korrekt geladen».
  // The demo sets no file defaults: project A's «Stand» gets an owner
  // first, through the tool the window saves with.
  const INTERN = "projekte/projekt-a/stand.md";

  async function openIntern(): Promise<void> {
    const a = await humanAdapter();
    const set = await a.callTool("set_file_defaults", {
      file: INTERN,
      defaults: { owner: "bauleitung" },
    });
    expect(set.isError).toBeFalsy();
    render(<App adapter={a} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Alle Notizen/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.change(searchBox(), { target: { value: "80 Plätzen" } });
    await openOnlyPanelHit();
    await waitFor(() => expect(window.location.hash).toContain("sec-62ede7"), {
      timeout: 10_000,
    });
    await screen.findByRole("button", { name: "Datei…" }, { timeout: 10_000 });
  }
  const field = (label: string) =>
    screen.getByLabelText(label) as HTMLInputElement;
  // A modal window since 2026-11-13: it is there one render after the click.
  const opened = async (): Promise<void> => {
    fireEvent.click(await screen.findByRole("button", { name: "Datei…" }));
    await screen.findByLabelText("Zuständig");
  };

  it("shows what the file holds when opened", async () => {
    await openIntern();
    await opened();
    expect(field("Zuständig").value).toBe("bauleitung");
    expect(field("Prüfintervall").value).toBe("");
  }, 30_000);

  it("saves into the header, and shows the stored values when opened again", async () => {
    await openIntern();
    await opened();
    fireEvent.change(field("Zuständig"), { target: { value: "team-reisen" } });
    fireEvent.change(field("Prüfintervall"), { target: { value: "6m" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    const file = () => readFileSync(join(root, INTERN), "utf8");
    await waitFor(
      () =>
        expect(file()).toContain(
          "defaults: { owner: team-reisen, review_interval: 6M }",
        ),
      { timeout: 10_000 },
    );
    // Opened again, the window shows what the file now holds. (Until
    // 2026-11-13 a summary beside the button showed it, and the test waited
    // for that; the summary is gone, so the window is asked until the
    // reload has brought the new values.)
    // The window closes when the server answers, and the file is on disk
    // before that: the server reads the commit into its index and directory
    // first (in-process). Waited for like the file, not one second.
    await waitFor(() => expect(screen.queryByLabelText("Zuständig")).toBeNull(), {
      timeout: 10_000,
    });
    await waitFor(
      async () => {
        if (!screen.queryByLabelText("Zuständig")) await opened();
        const ok =
          field("Zuständig").value === "team-reisen" &&
          field("Prüfintervall").value === "6M";
        if (!ok)
          fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
        expect(ok).toBe(true);
      },
      { timeout: 10_000 },
    );
    expect(field("Prüfintervall").value).toBe("6M");
  }, 30_000);
});

describe("edges while reading and removing an incoming one, against the real server", () => {
  // «Länge der Fluchtwege» (brandschutz): project B contradicts it (in the
  // demo), and project A decides an exception to it (set here).
  const LANGE = "sec-99d274";

  async function openLangeStrecken(): Promise<void> {
    // Incoming edges come from the index (the far end stores nothing): build
    // it, offline.
    process.env["TAFLUX_EMBEDDER"] = "hashing";
    const a = await humanAdapter();
    // Until 2026-11-18 set directly as `ausnahme_von`. An exception arises
    // only from resolving a contradiction now (ADR 0018).
    const open = await a.callTool("set_relation", {
      file: "projekte/projekt-a/stand.md",
      section_id: "sec-62ede7",
      rel: "widerspricht",
      target: `brandschutz/fluchtwege.md#${LANGE}`,
    });
    expect(open.isError, JSON.stringify(open)).toBeFalsy();
    const ex = await a.callTool("resolve_contradiction", {
      file: "projekte/projekt-a/stand.md",
      section_id: "sec-62ede7",
      other: `brandschutz/fluchtwege.md#${LANGE}`,
      outcome: "exception",
      winner: "this",
      note: "Garage mit Sprinkler",
    });
    expect(ex.isError, JSON.stringify(ex)).toBeFalsy();
    const built = await a.callTool("rebuild_index", {});
    expect(built.isError).toBeFalsy();
    render(<App adapter={a} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Alle Notizen/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.change(searchBox(), {
      target: { value: "Länge der Fluchtwege" },
    });
    await openOnlyPanelHit();
    await waitFor(() => expect(window.location.hash).toContain(LANGE), {
      timeout: 10_000,
    });
    // Since Schritt 10 (Stufe 4) the note comes from the server after the
    // address changed (`note_context`); until then it was in hand already.
    await waitFor(() => expect(document.querySelector(`#sec-card-${LANGE}`)).not.toBeNull(), {
      timeout: 10_000,
    });
  }

  it("the reading view names both incoming edges under the title (2026-11-09)", async () => {
    await openLangeStrecken();
    const card = document.querySelector<HTMLElement>(`#sec-card-${LANGE}`)!;
    await waitFor(() => {
      const line = card.querySelector(".edgeline")!;
      // ADR 0044: each end by its vocabulary name, the other section's title
      // in quotes. Was «← widerspricht Fluchtweglänge …» and «← ausnahme von
      // Stand», briefly «← hat Ausnahme Stand» — none of it understood
      // (user, 2026-11-25).
      expect(line.textContent).toContain(
        "widerspricht «Fluchtweglänge im 2. UG»",
      );
      expect(line.textContent).toContain("gilt mit Ausnahme von «Stand»");
      expect(line.textContent).not.toContain("←");
    });
    // «Details ▸» names them the same way: it read «← ausnahme von» there
    // while the line above was right (user, 2026-11-25).
    const here = (sel: string) =>
      document.querySelectorAll<HTMLElement>(`#sec-card-${LANGE} ${sel}`);
    // The page settles which sections are open review blocks after the
    // note's context arrives; a click before that is undone. Click until
    // «Details» stays open.
    await waitFor(() => {
      const toggle = here(".dtoggle")[0]!;
      if (toggle.getAttribute("aria-expanded") !== "true") {
        fireEvent.click(toggle);
      }
      expect(here(".rcontext").length).toBe(1);
    });
    await waitFor(() => {
      const labels = [...here(".rcontext .relrow .k")].map((k) =>
        (k.textContent ?? "").trim(),
      );
      const said = JSON.stringify(labels);
      expect(labels, said).toContain("widerspricht");
      expect(labels, said).toContain("gilt mit Ausnahme von");
      expect(labels.some((k) => k.includes("←")), said).toBe(false);
    });
  }, 30_000);

  it("removes an incoming edge at its owner, after asking", async () => {
    await openLangeStrecken();
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>(`#sec-card-${LANGE}`)!,
      ).getByRole("button", { name: "Diesen Abschnitt in Arbeit nehmen" }),
    );
    // In work the section is drawn anew: look it up again.
    await waitFor(() =>
      expect(document.querySelector(`#sec-card-${LANGE}.focus`)).not.toBeNull(),
    );
    const card = document.querySelector<HTMLElement>(`#sec-card-${LANGE}`)!;
    fireEvent.click(
      await within(card).findByRole("button", { name: /Zusammenhang/ }),
    );
    const rowOf = (): HTMLElement | undefined =>
      [
        ...document.querySelectorAll<HTMLElement>(
          `#sec-card-${LANGE} .relrow-wrap`,
        ),
      ].find((w) => w.textContent?.includes("Fluchtweglänge im 2. UG"));
    await waitFor(() => expect(rowOf()).toBeDefined(), { timeout: 10_000 });
    const row = rowOf()!;
    fireEvent.click(within(row).getByRole("button", { name: "Entfernen…" }));
    await within(card).findByText(/gehört zu «Fluchtweglänge im 2. UG»/);
    fireEvent.click(
      within(document.querySelector(".rel-ask") as HTMLElement).getByRole(
        "button",
        { name: "Entfernen" },
      ),
    );
    const intern = () =>
      readFileSync(join(root, "projekte/projekt-b/fluchtwege.md"), "utf8");
    await waitFor(() => expect(intern()).not.toContain("widerspricht"), {
      timeout: 10_000,
    });
  }, 30_000);
});

describe("reviewing while reading, against the real server (2026-11-11)", () => {
  // «Brandabschnitte planen» (brandschutz) was never confirmed: it waits
  // for a person's review. (Until 2026-11-18 a section of the older demo
  // only renewed by a process.)
  const WERTE = "brandschutz/brandabschnitte.md";
  const SORGFALT = "sec-86ae85";

  it("one click in the review block confirms; the header holds the person's `verified` entry", async () => {
    render(<App adapter={await humanAdapter()} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Alle Notizen/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.change(searchBox(), {
      target: { value: "Brandabschnitte planen" },
    });
    await openOnlyPanelHit();
    await waitFor(() => expect(window.location.hash).toContain(SORGFALT), {
      timeout: 10_000,
    });
    const card = (): HTMLElement =>
      document.querySelector<HTMLElement>(`#sec-card-${SORGFALT}`)!;
    // Open as a review block, read, not in work.
    await waitFor(() => expect(card().className).toContain("rblock"), {
      timeout: 10_000,
    });
    expect(document.querySelector(".nsec.focus")).toBeNull();
    const before = readFileSync(join(root, WERTE), "utf8");
    expect(before).not.toMatch(/sec-86ae85[^\n]*by: human:demo/);
    const confirm = within(card()).getByRole("button", { name: "Bestätigen" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false), {
      timeout: 10_000,
    });
    fireEvent.click(confirm);
    // The level seen is stamped with it (`classification_confirmed_at`).
    await waitFor(
      () =>
        expect(readFileSync(join(root, WERTE), "utf8")).toMatch(
          /id: sec-86ae85, [^\n]*classification_confirmed_at: \S+[^\n]*verified: \[[^\n]*\{ by: human:demo, at: \S+, hash: "sha256:[0-9a-f]{64}" \}\]/,
        ),
      { timeout: 10_000 },
    );
    // The file is on disk before the server answers: it reads the commit
    // into its index and directory first (in-process index service). Under
    // load (the full run, 2026-11-21) that took longer than the one second
    // this waited by default, so the mark came after the test had looked.
    // The mark stays four seconds once shown.
    await waitFor(
      () =>
        expect(card().querySelector(".rdone")?.textContent).toBe("bestätigt ✓"),
      { timeout: 10_000 },
    );
  }, 30_000);
});

// Until 2026-11-18: «superseding instead of moving». «Fluchtweglänge»
// (normen) into `grundlagen` was refused as a move — brandschutz pointed at
// it and did not include grundlagen — and superseding retired the old note
// without pointer. Inclusions are retired (ADR 0017): both bundles are read
// by everyone, so the move goes through. Superseding is offered only where
// readers could not follow (below), and «Ablösen und bestätigen» is tested
// there.
describe("a move between two bundles everyone reads, against the real server (ADR 0017)", () => {
  const REISEN = "normen/fluchtwege-norm.md";
  const MOVED = "grundlagen/fluchtwege-norm.md";
  const GRUNDSATZ = "sec-95814e";

  it("goes through; brandschutz's reference follows", async () => {
    render(<App adapter={await humanAdapter()} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Alle Notizen/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.change(searchBox(), {
      target: { value: "nächsten sicheren Ausgang" },
    });
    await openOnlyPanelHit();
    await waitFor(() => expect(window.location.hash).toContain(GRUNDSATZ), {
      timeout: 10_000,
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Verschieben…" }),
    );
    await userEvent
      .setup()
      .type(await screen.findByLabelText("Zielordner"), "grundlagen");
    fireEvent.click(screen.getByRole("button", { name: "Verschieben" }));
    await waitFor(() => expect(existsSync(join(root, MOVED))).toBe(true), {
      timeout: 15_000,
    });
    // The server writes the moved note first and the notes pointing at it
    // after (operations/inbox.ts); until 2026-11-21 this read came right
    // after the moved note appeared and could be too early (seen in the
    // full run, once the move read only the one referring note).
    await waitFor(
      () =>
        expect(
          readFileSync(join(root, "brandschutz/fluchtwege.md"), "utf8"),
        ).toContain(`bnd_1c0001:${GRUNDSATZ}`),
      { timeout: 15_000 },
    );
    expect(existsSync(join(root, REISEN))).toBe(false);
    expect(screen.queryByRole("group", { name: "Stattdessen ablösen" })).toBeNull();
  }, 40_000);
});

describe("superseding into a narrower reader circle, in the demo (2026-11-11)", () => {
  // «Entrauchung von Einstellhallen» (brandschutz) into `personal`, which
  // only the management reads: project D's exception points at it and not
  // all of D's readers may read `personal`, so the move is refused; everyone
  // reads brandschutz, so superseding leaves a placeholder.
  const EINSATZ = "brandschutz/entrauchung.md";

  it("offers the placeholder, and after «Ablösen» nothing of the text stays in brandschutz", async () => {
    render(<App adapter={await humanAdapter()} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Alle Notizen/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.change(searchBox(), {
      target: { value: "Zuluftöffnungen" },
    });
    await openOnlyPanelHit();
    await screen.findByRole(
      "button",
      { name: "Verschieben…" },
      { timeout: 10_000 },
    );
    fireEvent.click(screen.getByRole("button", { name: "Verschieben…" }));
    await userEvent
      .setup()
      .type(await screen.findByLabelText("Zielordner"), "personal");
    fireEvent.click(screen.getByRole("button", { name: "Verschieben" }));
    const box = await screen.findByRole(
      "group",
      { name: "Stattdessen ablösen" },
      { timeout: 10_000 },
    );
    await within(box).findByText(/Platzhalter ohne Inhalt/);
    expect(box.textContent).toContain("Im git-Verlauf bleibt der alte Text");
    // The reason since 2026-11-18 (ADR 0017): not «its bundle does not
    // include the destination», but that the readers could not follow.
    // Since 2026-11-26 (ADR 0046) the text also names the second cause, a
    // file the person may not change; the readers' cause stays in it.
    expect(box.textContent).toContain("Ihre Leser dürfen nicht alle");
    fireEvent.click(within(box).getByRole("button", { name: "Ablösen" }));
    // Waits for both files (2026-11-22). The server writes the new note
    // first and the old one after it, then commits both (finalizeWrite,
    // supersede-note.ts). Until then the test waited for the new file only
    // and read the old one at once: under load (the full run, the editor's
    // and the server's tests side by side) it read the old file between the
    // two writes, still with the text, and failed. The statement is the
    // same: after «Ablösen» the new note exists and the old one keeps only
    // the placeholder.
    await waitFor(
      () => {
        expect(existsSync(join(root, "personal/entrauchung.md"))).toBe(true);
        expect(readFileSync(join(root, EINSATZ), "utf8")).toContain(
          "In geschützten Bereich verlegt",
        );
      },
      { timeout: 15_000 },
    );
    const old = readFileSync(join(root, EINSATZ), "utf8");
    expect(old).toContain("In geschützten Bereich verlegt");
    expect(old).not.toContain("Zuluftöffnungen");
  }, 40_000);

  // Moved here on 2026-11-18 from «superseding instead of moving», whose
  // case (a refused move between two bundles everyone reads) no longer
  // exists (ADR 0017). The statement stays: the person confirms each copy
  // through the regular path, and the page follows.
  it("«Ablösen und bestätigen»: the copy confirmed by the person; the page follows", async () => {
    render(<App adapter={await humanAdapter()} initialLocale="de-CH" />);
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: /^Alle Notizen/ },
        { timeout: 15_000 },
      ),
    );
    fireEvent.change(searchBox(), {
      target: { value: "Zuluftöffnungen" },
    });
    await openOnlyPanelHit();
    await screen.findByRole(
      "button",
      { name: "Verschieben…" },
      { timeout: 10_000 },
    );
    fireEvent.click(screen.getByRole("button", { name: "Verschieben…" }));
    await userEvent
      .setup()
      .type(await screen.findByLabelText("Zielordner"), "personal");
    fireEvent.click(screen.getByRole("button", { name: "Verschieben" }));
    const box = await screen.findByRole(
      "group",
      { name: "Stattdessen ablösen" },
      { timeout: 10_000 },
    );
    fireEvent.click(
      await within(box).findByRole("button", {
        name: "Ablösen und bestätigen",
      }),
    );
    const COPY = "personal/entrauchung.md";
    await waitFor(() => expect(existsSync(join(root, COPY))).toBe(true), {
      timeout: 15_000,
    });
    await waitFor(
      () =>
        expect(readFileSync(join(root, COPY), "utf8")).toMatch(
          /by: human:demo/,
        ),
      { timeout: 15_000 },
    );
    await waitFor(
      () =>
        expect(document.querySelector(".note-file")?.textContent).toContain(
          COPY,
        ),
      { timeout: 15_000 },
    );
  }, 40_000);
});

describe("creating a bundle in the settings, against the real server (2026-11-18)", () => {
  // Found while writing the demo guides: since ADR 0014 the server requires
  // `maintainers`, the dialog did not send them, and every «Create» was
  // refused. The editor tests used a fake adapter that did not care.
  it("the new bundle has the readers and maintainers typed in", async () => {
    const toasts: string[] = [];
    const adapter = await humanAdapter();
    render(
      <I18nProvider locale="de-CH">
        <BundleTree
          adapter={adapter}
          activeFile={null}
          onOpen={() => {}}
          onFileInbox={() => {}}
          onMutated={() => {}}
          onToast={(m) => toasts.push(m)}
          reloadKey={0}
        />
      </I18nProvider>,
    );
    // At the top level: «+ Ordner» beside a bundle makes a folder inside
    // it, where a bundle is refused (bundles do not nest).
    const add = await screen.findByRole(
      "button",
      { name: "+ Neues Bundle oder Ordner (oberste Ebene)" },
      { timeout: 10_000 },
    );
    await waitFor(() => expect(add).toHaveProperty("disabled", false));
    fireEvent.click(add);
    fireEvent.change(screen.getByLabelText("Ordnername"), {
      target: { value: "wissen-neu" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Bundle" }));
    fireEvent.change(screen.getByLabelText("Lesergruppen"), {
      target: { value: "administration" },
    });
    fireEvent.change(screen.getByLabelText("maintainers – dürfen ändern"), {
      target: { value: "administration" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    const manifest = (): string => {
      const all = execFileSync("git", ["-C", root, "ls-files"], {
        encoding: "utf8",
      });
      const path = all.split("\n").find((p) => p === "wissen-neu/.taflux.yaml");
      return path ? readFileSync(join(root, path), "utf8") : "";
    };
    await waitFor(() => expect(manifest()).toContain("maintainers:"), {
      timeout: 10_000,
    });
    expect(manifest()).toMatch(/readers:\n {2}- administration/);
    expect(manifest()).toMatch(/maintainers:\n {2}- administration/);
  }, 30_000);
});
