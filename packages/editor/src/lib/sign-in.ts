import { clearNavRecords } from "./nav-store.js";
import { parseRoute, routeHash } from "./route.js";

/**
 * The editor's side of sign-in (ADR 0011; docs/graveyard/entwurf/anmeldung.md, Blocks 3
 * and 5).
 *
 * WHO reads WHAT, WHEN and WHERE:
 *  - At start, the browser asks the editor backend `/auth/me` once. The
 *    answer says whether sign-in is on (`mode`) and who is signed in.
 *  - With an identity provider (`oidc`) the browser goes there to sign in
 *    and comes back to the editor backend, which sets the session cookie.
 *  - The cookie the backend sets is HttpOnly: no script here reads it. The
 *    browser sends it along with every MCP request by itself.
 *  - Signing in and out clears the navigation records of this tab
 *    (`clearNavRecords`, a promise from milestone 4d): what one person
 *    looked for must not show up for the next one.
 */

export interface SignedInPerson {
  id: string;
  name: string;
  groups: string[];
}

/**
 * `single`: single-person mode (ADR 0016). The person is set in the
 * server's environment; there is no sign-in page and no «Sign out».
 */
export type SignIn = { mode: "none" } | { mode: "dev" | "oidc" | "single"; person?: SignedInPerson };

/** The mode of the last answer, so «Sign out» uses the matching route. */
let currentMode: SignIn["mode"] = "none";

/** The mode of the last answer: the settings offer «Sign out» by it. */
export function signInMode(): SignIn["mode"] {
  return currentMode;
}

/**
 * Asks the backend. Without the route (an older backend, or no sign-in) the
 * editor goes on as before: `none`. A 401 with `mode: dev` means: sign-in is
 * on and nobody is signed in.
 */
export async function readSignIn(base = ""): Promise<SignIn> {
  const answer = await askBackend(base);
  currentMode = answer.mode;
  return answer;
}

async function askBackend(base: string): Promise<SignIn> {
  let res: Response;
  try {
    res = await fetch(`${base}/auth/me`, { credentials: "same-origin" });
  } catch {
    return { mode: "none" };
  }
  if (res.status === 404) return { mode: "none" };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { mode: "none" };
  }
  const b = body as { mode?: unknown; person?: SignedInPerson };
  if (b.mode !== "dev" && b.mode !== "oidc" && b.mode !== "single") {
    return { mode: "none" };
  }
  return res.ok && b.person ? { mode: b.mode, person: b.person } : { mode: b.mode };
}

export async function devPeople(base = ""): Promise<SignedInPerson[]> {
  const res = await fetch(`${base}/auth/dev/people`, {
    credentials: "same-origin",
  });
  if (!res.ok) throw new Error(`people: ${res.status}`);
  return ((await res.json()) as { people: SignedInPerson[] }).people;
}

export async function devSignIn(id: string, base = ""): Promise<void> {
  const res = await fetch(`${base}/auth/dev/login`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error(`sign-in: ${res.status}`);
  clearNavRecords();
}

const RETURN_TO = "taflux.return-to";
const WENT_STRAIGHT = "taflux.went-straight";

/**
 * Keeps the section a link names over the way to the identity provider and
 * back (ADR 0135): the part after `#` does not come back from there. Only a
 * section, checked as in every address: nobody can lead to another page with
 * it. It says nothing but the ID, and what the person may read is decided
 * after she signed in.
 */
function keepLinkedSection(): void {
  const route = parseRoute(window.location.hash);
  try {
    if (route?.page === "note") window.sessionStorage.setItem(RETURN_TO, routeHash(route));
    else window.sessionStorage.removeItem(RETURN_TO);
  } catch {
    // Storage disabled: she lands on the start page.
  }
}

/** Back from signing in, before anything is shown: the address of the kept section, once. */
function returnToLinkedSection(): void {
  try {
    const kept = window.sessionStorage.getItem(RETURN_TO);
    window.sessionStorage.removeItem(RETURN_TO);
    if (kept === null || window.location.hash !== "" || parseRoute(kept)?.page !== "note") return;
    window.history.replaceState(null, "", kept);
  } catch {
    // As above.
  }
}

/**
 * Starts sign-in at the identity provider: the backend answers with the
 * IdP's address (with PKCE and state), and the browser goes there. The
 * navigation records are cleared before leaving.
 */
export async function idpSignIn(base = ""): Promise<string> {
  const res = await fetch(`${base}/auth/sign-in/social`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider: "idp", callbackURL: "/" }),
  });
  if (!res.ok) throw new Error(`sign-in: ${res.status}`);
  const { url } = (await res.json()) as { url?: unknown };
  if (typeof url !== "string" || url === "") throw new Error("sign-in: no url");
  clearNavRecords();
  keepLinkedSection();
  return url;
}

/**
 * Signs out and answers where the browser goes next. Through an IdP that is
 * the IdP's own sign-out page (OIDC RP-Initiated Logout): before, only the
 * session in taflux ended, the IdP sign-in stayed open, and the next «Sign
 * in» went through without a password. The IdP then sends the browser back
 * to the editor. Without an IdP, or if the IdP offers no sign-out: "/".
 */
export async function signOut(base = ""): Promise<string> {
  try {
    const res = await fetch(currentMode === "oidc" ? `${base}/auth/end-session` : `${base}/auth/logout`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (currentMode === "oidc" && res.ok) {
      const { url } = (await res.json()) as { url?: unknown };
      if (typeof url === "string" && /^https?:\/\//.test(url)) return url;
    }
    return "/";
  } finally {
    clearNavRecords();
  }
}

/**
 * With an identity provider, before the editor shows anything (ADR 0135).
 * Whoever opens the link to a section without being signed in goes straight
 * to the identity provider: signed in there, she is at the section without a
 * click. The answer is where the browser goes, or nothing.
 *
 * Only with a link: without one, after signing out, the page with the button
 * shows that she is signed out. And only once until it worked: when signing
 * in fails, the browser would otherwise go back and forth without end.
 */
export async function beforeStart(signIn: SignIn): Promise<string | undefined> {
  if (signIn.mode !== "oidc") return undefined;
  returnToLinkedSection();
  try {
    if (signIn.person) {
      window.sessionStorage.removeItem(WENT_STRAIGHT);
      return undefined;
    }
    if (parseRoute(window.location.hash)?.page !== "note") return undefined;
    if (window.sessionStorage.getItem(WENT_STRAIGHT) !== null) return undefined;
    window.sessionStorage.setItem(WENT_STRAIGHT, "1");
    return await idpSignIn();
  } catch {
    // No storage to count with, or no answer: the button.
    return undefined;
  }
}
