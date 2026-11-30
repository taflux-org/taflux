import { useEffect, useState } from "react";
import type { Adapter } from "./adapter.js";
import { useIsAdmin } from "./bundle-rights.js";

/**
 * The open operational notices (ADR 0065) for the number beside the gear
 * and beside «Betriebsmeldungen» in the settings: admins only, asked once
 * per adapter and again after «erledigt» (`refreshOpenOperationalNotices`). Nobody
 * else asks: the server would refuse, and the number is about operation.
 */

interface Store {
  open: number | undefined;
  subs: Set<(n: number | undefined) => void>;
  loading?: Promise<void>;
}

const stores = new WeakMap<Adapter, Store>();

function storeOf(adapter: Adapter): Store {
  let s = stores.get(adapter);
  if (!s) {
    s = { open: undefined, subs: new Set() };
    stores.set(adapter, s);
  }
  return s;
}

/** Asks the server again and tells every user of the number. */
export function refreshOpenOperationalNotices(adapter: Adapter): Promise<void> {
  const s = storeOf(adapter);
  s.loading = (async () => {
    try {
      const res = await adapter.callTool("list_operational_notices", {});
      s.open = res.isError ? undefined : Number(res.structuredContent?.["open"] ?? 0);
    } catch {
      s.open = undefined;
    }
    for (const f of s.subs) f(s.open);
  })();
  return s.loading;
}

/** The number of open notices; undefined for others than admins and while asked. */
export function useOpenOperationalNotices(adapter: Adapter): number | undefined {
  const admin = useIsAdmin(adapter);
  const [open, setOpen] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (admin !== true) return;
    const s = storeOf(adapter);
    s.subs.add(setOpen);
    if (s.loading === undefined) void refreshOpenOperationalNotices(adapter);
    else setOpen(s.open);
    return () => {
      s.subs.delete(setOpen);
    };
  }, [adapter, admin]);
  return admin === true ? open : undefined;
}
