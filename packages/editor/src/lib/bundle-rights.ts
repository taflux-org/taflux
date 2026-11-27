import { useEffect, useState } from "react";
import type { Adapter } from "./adapter.js";

/**
 * What the signed-in person may do in a bundle (ADR 0014): `may_change`
 * and `may_confirm` from `list_bundles`, with the groups that hold the
 * roles, so a hint can say whom to ask.
 *
 * What the person may not do is not offered (decided 2026-11-18): actions
 * that change are hidden without the role maintainer, «Confirm» is greyed
 * out without the role confirmer. The server checks every call again.
 *
 * Read once per adapter and kept: roles change only through
 * `set_bundle_roles`, and the roles view forgets the copy after saving.
 * Unknown (an older server, a list that failed) counts as allowed — then
 * the server's refusal is what the person sees.
 */

interface RightsRow {
  path: string;
  may_change?: boolean;
  may_confirm?: boolean;
  maintainers?: string[];
  confirmers?: string[];
  readable?: boolean;
  general_inbox?: boolean;
  four_eyes?: boolean;
}

interface Listing {
  rows: RightsRow[];
  /** `signed_in` of list_bundles; absent from an older server: true. */
  signedIn: boolean;
  /** `admin` of list_bundles; absent from an older server: true. */
  admin: boolean;
}

const cache = new WeakMap<Adapter, Promise<Listing | null>>();

function load(adapter: Adapter): Promise<Listing | null> {
  let p = cache.get(adapter);
  if (!p) {
    p = (async () => {
      try {
        const res = await adapter.callTool("list_bundles", {});
        if (res.isError) return null;
        const rows = res.structuredContent?.["bundles"];
        if (!Array.isArray(rows)) return null;
        return {
          rows: (rows as RightsRow[]).filter((r) => typeof r.path === "string"),
          signedIn: res.structuredContent?.["signed_in"] !== false,
          admin: res.structuredContent?.["admin"] !== false,
        };
      } catch {
        return null;
      }
    })();
    cache.set(adapter, p);
  }
  return p;
}

/** After roles changed: read them anew on the next use. */
export function forgetBundleRights(adapter: Adapter): void {
  cache.delete(adapter);
}

export interface Rights {
  mayChange: boolean;
  mayConfirm: boolean;
  /** Someone is signed in; without, nobody confirms. */
  signedIn: boolean;
  /** Groups with the role maintainer there; empty when unknown. */
  maintainers: string[];
  /** Groups with the role confirmer there (resolved); empty when unknown. */
  confirmers: string[];
  /**
   * The four-eyes principle holds there (ADR 0019): «Save and confirm» in
   * one step is not offered. Unknown: false — the server refuses anyway.
   */
  fourEyes: boolean;
  /** The bundle's path, to name it in a hint; absent when unknown. */
  bundle?: string;
  /** The file lies in the general inbox (`general_inbox` of list_bundles). */
  generalInbox?: boolean;
}

export const ALLOWED: Rights = {
  mayChange: true,
  mayConfirm: true,
  signedIn: true,
  maintainers: [],
  confirmers: [],
  fourEyes: false,
};

/** The rights in the bundle a file lies in: the longest bundle path above it. */
export function rightsOf(
  file: string,
  rows: readonly RightsRow[],
  signedIn = true,
): Rights {
  let best: RightsRow | undefined;
  for (const r of rows) {
    const inside = r.path === "" || file.startsWith(`${r.path}/`);
    if (inside && (!best || r.path.length > best.path.length)) best = r;
  }
  if (!best) return { ...ALLOWED, signedIn };
  return {
    mayChange: best.may_change !== false,
    mayConfirm: best.may_confirm !== false,
    signedIn,
    maintainers: best.maintainers ?? [],
    confirmers: best.confirmers ?? [],
    fourEyes: best.four_eyes === true,
    bundle: best.path,
    ...(best.general_inbox === true ? { generalInbox: true } : {}),
  };
}

/**
 * The rights in any file's bundle, once the list of bundles is here; null
 * before. For hints that concern two bundles, as a contradiction between
 * two sections (resolving needs both roles in both, roles.ts).
 */
export function useRightsLookup(
  adapter: Adapter,
): ((file: string) => Rights) | null {
  const [lookup, setLookup] = useState<((file: string) => Rights) | null>(
    null,
  );
  useEffect(() => {
    let cancelled = false;
    void load(adapter).then((l) => {
      if (!cancelled)
        setLookup(() =>
          l ? (file: string) => rightsOf(file, l.rows, l.signedIn) : () => ALLOWED,
        );
    });
    return () => {
      cancelled = true;
    };
  }, [adapter]);
  return lookup;
}

export function useBundleRights(adapter: Adapter, file: string): Rights {
  const [rights, setRights] = useState<Rights>(ALLOWED);
  useEffect(() => {
    let cancelled = false;
    void load(adapter).then((l) => {
      if (!cancelled)
        setRights(l ? rightsOf(file, l.rows, l.signedIn) : ALLOWED);
    });
    return () => {
      cancelled = true;
    };
  }, [adapter, file]);
  return rights;
}

/**
 * The person may change in at least one bundle a new note may name (role
 * maintainer; readable, not the general inbox; as BundlePicker offers):
 * «New note» is offered. Unknown: yes.
 */
export function useMayChangeAnywhere(adapter: Adapter): boolean {
  const [may, setMay] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void load(adapter).then((l) => {
      if (!cancelled && l)
        setMay(
          l.rows.length === 0 ||
            l.rows.some(
              (r) =>
                r.may_change !== false &&
                r.readable !== false &&
                !r.general_inbox,
            ),
        );
    });
    return () => {
      cancelled = true;
    };
  }, [adapter]);
  return may;
}

/**
 * The person is an admin of the repository (ADR 0014). In the settings the
 * tools that need it are greyed out for everyone else (decided
 * 2026-11-18); the server refuses them anyway. `undefined` while it is
 * being asked; unknown (an older server, a list that failed): yes.
 */
export function useIsAdmin(adapter: Adapter): boolean | undefined {
  const [admin, setAdmin] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void load(adapter).then((l) => {
      if (!cancelled) setAdmin(l ? l.admin : true);
    });
    return () => {
      cancelled = true;
    };
  }, [adapter]);
  return admin;
}
