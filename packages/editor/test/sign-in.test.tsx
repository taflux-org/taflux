import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App.js";
import type { Adapter } from "../src/lib/adapter.js";
import { makeI18n } from "../src/lib/i18n.js";
import { beforeStart, readSignIn, signOut } from "../src/lib/sign-in.js";
import { DevLogin } from "../src/panels/DevLogin.js";
import { IdpLogin } from "../src/panels/IdpLogin.js";
import { withFindSections } from "./support/reference-lists.js";

/**
 * Sign-in in the editor (ADR 0011; docs/graveyard/entwurf/anmeldung.md, Block 3).
 *
 * Before: the editor started straight into the app; who used it, the server
 * only knew as the actor `human`. Now it asks `/auth/me` first. Without
 * sign-in it starts as before; with Dev-Login and nobody signed in it shows
 * the list of persons; signed in, the account settings name the person and
 * offer «Sign out». Signing in and out clears the navigation records of the
 * tab (nav-store.ts, a promise from milestone 4d).
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

type Handler = (url: string, init?: RequestInit) => Response;

function stubFetch(handler: Handler): {
  calls: { url: string; method: string }[];
} {
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET" });
    return handler(url, init);
  });
  return { calls };
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const ANNA = { id: "anna", name: "Anna A", groups: ["projekt-a"] };

const adapter: Adapter = {
  callTool: async () => ({ content: [], structuredContent: {} }),
};

describe("readSignIn: what the backend says at start", () => {
  it.each([
    ["no route (older backend)", () => json(404, {}), { mode: "none" }],
    ["no sign-in", () => json(200, { mode: "none" }), { mode: "none" }],
    ["sign-in on, nobody", () => json(401, { mode: "dev" }), { mode: "dev" }],
    ["sign-in on, Anna", () => json(200, { mode: "dev", person: ANNA }), { mode: "dev", person: ANNA }],
    // Block 5: the same with an identity provider.
    ["IdP, nobody", () => json(401, { mode: "oidc" }), { mode: "oidc" }],
    ["IdP, Anna", () => json(200, { mode: "oidc", person: ANNA }), { mode: "oidc", person: ANNA }],
    // Single-person mode (ADR 0016): always signed in.
    ["single person", () => json(200, { mode: "single", person: ANNA }), { mode: "single", person: ANNA }],
    ["unknown mode", () => json(200, { mode: "saml" }), { mode: "none" }],
  ])("%s", async (_label, answer, expected) => {
    stubFetch(answer);
    expect(await readSignIn()).toEqual(expected);
  });

  it("a backend that cannot be reached is no sign-in, as before", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    expect(await readSignIn()).toEqual({ mode: "none" });
  });
});

describe("the Dev-Login page", () => {
  it("lists the persons; a click signs in and clears the navigation records", async () => {
    window.sessionStorage.setItem("taflux.nav.x", '{"listScroll":40}');
    window.sessionStorage.setItem("other", "kept");
    const { calls } = stubFetch((url) =>
      url.endsWith("/auth/dev/people")
        ? json(200, {
            people: [ANNA, { id: "bert", name: "Bert B", groups: [] }],
          })
        : json(200, { mode: "dev", person: ANNA }),
    );
    const onSignedIn = vi.fn();
    const { t } = makeI18n("en-US");
    render(<DevLogin t={t} onSignedIn={onSignedIn} />);
    expect(screen.getByText(/Never use this in production/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Anna A/ }));
    await waitFor(() => expect(onSignedIn).toHaveBeenCalled());
    expect(calls).toContainEqual({ url: "/auth/dev/login", method: "POST" });
    // What the previous person looked for is gone; anything else stays.
    expect(window.sessionStorage.getItem("taflux.nav.x")).toBeNull();
    expect(window.sessionStorage.getItem("other")).toBe("kept");
  });

  it("says so when the list cannot be read", async () => {
    stubFetch(() => json(503, {}));
    const { t } = makeI18n("de-CH");
    render(<DevLogin t={t} onSignedIn={() => undefined} />);
    expect(await screen.findByText(/Die Liste der Personen ist nicht lesbar/)).toBeTruthy();
  });
});

describe("signed in: the account settings", () => {
  it("name the person and her groups, and offer «Sign out»", async () => {
    stubFetch(() => json(200, { mode: "dev" }));
    render(<App adapter={withFindSections(adapter)} person={ANNA} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: "Account: Anna A" }));
    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(dialog.textContent).toContain("Signed in as");
    expect(dialog.textContent).toContain("Anna A · groups: projekt-a");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("in single-person mode: the person, why, and no «Sign out»", async () => {
    stubFetch(() => json(200, { mode: "single", person: ANNA }));
    await readSignIn();
    render(<App adapter={withFindSections(adapter)} person={ANNA} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: "Account: Anna A" }));
    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(dialog.textContent).toContain("Anna A · groups: projekt-a");
    expect(dialog.textContent).toContain("TAFLUX_SINGLE_PERSON_*");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("without sign-in, the account settings stay as they were", async () => {
    render(<App adapter={withFindSections(adapter)} initialLocale="en-US" />);
    fireEvent.click(await screen.findByRole("button", { name: "Account" }));
    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(dialog.textContent).not.toContain("Signed in as");
  });

  it("signing out asks the backend and clears the navigation records", async () => {
    window.sessionStorage.setItem("taflux.nav.y", '{"listScroll":10}');
    stubFetch(() => json(200, { mode: "dev", person: ANNA }));
    await readSignIn();
    const { calls } = stubFetch(() => json(200, { mode: "dev" }));
    expect(await signOut()).toBe("/");
    expect(calls).toEqual([{ url: "/auth/logout", method: "POST" }]);
    expect(window.sessionStorage.getItem("taflux.nav.y")).toBeNull();
  });
});

describe("the sign-in page with an identity provider (Block 5)", () => {
  it("one button: asks the backend for the IdP's address and goes there", async () => {
    window.sessionStorage.setItem("taflux.nav.z", '{"listScroll":5}');
    const sent: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body ?? "null")) });
      return json(200, {
        url: "https://idp.test/authorize?x=1",
        redirect: true,
      });
    });
    const go = vi.fn();
    render(<IdpLogin t={makeI18n("en-US").t} go={go} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://idp.test/authorize?x=1"));
    expect(sent).toEqual([
      {
        url: "/auth/sign-in/social",
        body: { provider: "idp", callbackURL: "/" },
      },
    ]);
    expect(window.sessionStorage.getItem("taflux.nav.z")).toBeNull();
  });

  it("says so when sign-in cannot start, and the button works again", async () => {
    stubFetch(() => json(500, {}));
    const go = vi.fn();
    render(<IdpLogin t={makeI18n("de-CH").t} go={go} />);
    const button = screen.getByRole("button", { name: "Anmelden" });
    fireEvent.click(button);
    expect(await screen.findByText(/Die Anmeldung konnte nicht beginnen/)).toBeTruthy();
    expect(go).not.toHaveBeenCalled();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("signing out through the IdP goes on to the IdP's sign-out page", async () => {
    stubFetch(() => json(200, { mode: "oidc", person: ANNA }));
    await readSignIn();
    const { calls } = stubFetch(() => json(200, { url: "https://idp.test/logout?id_token_hint=x" }));
    expect(await signOut()).toBe("https://idp.test/logout?id_token_hint=x");
    expect(calls).toEqual([{ url: "/auth/end-session", method: "POST" }]);
  });

  it("an IdP without sign-out page, or a strange answer: back to the editor", async () => {
    stubFetch(() => json(200, { mode: "oidc", person: ANNA }));
    await readSignIn();
    stubFetch(() => json(200, { url: null }));
    expect(await signOut()).toBe("/");
    stubFetch(() => json(200, { url: "javascript:alert(1)" }));
    expect(await signOut()).toBe("/");
  });
});

describe("a link to a section, opened without being signed in (ADR 0135)", () => {
  const IDP = "http://idp.test/authorize";
  const NOBODY = { mode: "oidc" } as const;
  const SIGNED_IN = { mode: "oidc", person: ANNA } as const;
  const open = (hash: string): void => window.history.replaceState(null, "", `/${hash}`);

  it("goes straight to the identity provider, and to the section afterwards, once", async () => {
    stubFetch(() => json(200, { url: IDP }));
    open("#/note/sec-543a");
    expect(await beforeStart(NOBODY)).toBe(IDP);
    // The identity provider sends the browser back to the bare address.
    open("");
    expect(await beforeStart(SIGNED_IN)).toBeUndefined();
    expect(window.location.hash).toBe("#/note/sec-543a");
    open("");
    await beforeStart(SIGNED_IN);
    expect(window.location.hash).toBe("");
  });

  it("tries it only once when signing in fails, then shows the button at the same address", async () => {
    const { calls } = stubFetch(() => json(200, { url: IDP }));
    open("#/note/sec-543a");
    expect(await beforeStart(NOBODY)).toBe(IDP);
    open("");
    expect(await beforeStart(NOBODY)).toBeUndefined();
    expect(window.location.hash).toBe("#/note/sec-543a");
    expect(calls).toHaveLength(1);
    // Once it worked, the next link goes straight there again.
    await beforeStart(SIGNED_IN);
    expect(await beforeStart(NOBODY)).toBe(IDP);
  });

  it("does not happen without a section in the address, as after signing out", async () => {
    const { calls } = stubFetch(() => json(200, { url: IDP }));
    for (const hash of ["", "#/", "#/list/all", "#/note/<script>"]) {
      open(hash);
      expect(await beforeStart(NOBODY)).toBeUndefined();
    }
    open("#/note/sec-543a");
    expect(await beforeStart({ mode: "dev" })).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it("shows the button when the editor backend does not answer", async () => {
    stubFetch(() => json(500, {}));
    open("#/note/sec-543a");
    expect(await beforeStart(NOBODY)).toBeUndefined();
  });
});
