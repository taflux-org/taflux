import { timingSafeEqual } from "node:crypto";
import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";

import type { QueryHit } from "@taflux/knowledge-store";

import type { Indexer } from "./indexer.js";

/**
 * The index service's interface, reachable only in the internal network
 * (Compose network `taflux`, no published port). Decided 2026-11-16:
 *
 *   POST /changed     a writer committed; read in 2 s (collected)
 *   POST /reindex     «neu einlesen»: everything again; vectors only where
 *                     the model input changed (vector cache)
 *   POST /reembed     «Vektoren neu berechnen»: forget the cached vectors of
 *                     the current model, then read everything
 *   POST /check       «Konsistenz prüfen»: numbers only, repairs nothing;
 *                     also once a month (the 1st, at the nightly time)
 *   POST /withheld    { space, query, limit?, delivery_id } → a count
 *   POST /precedence  { space, hits, terms, delivery_id } → a count
 *   POST /classify    { text?, section_ids? } → level and space
 *   GET  /status      marker per space
 *
 * Every call needs the shared token (`TAFLUX_INDEXER_TOKEN`, header
 * `Authorization: Bearer …`). The network already keeps strangers out; the
 * token keeps a container that only should search from triggering full
 * passes or asking classify questions on behalf of another space.
 *
 * Answers carry numbers and levels only — never text, never section ids.
 */

/** How often the service checks git for commits on its own. */
export const POLL_EVERY_MS = 10_000;

export interface ServiceOptions {
  indexer: Indexer;
  token: string;
  /** Wait after a /changed before reading, to collect several commits. */
  debounceMs?: number;
  /** Own check for commits past taflux; 0 switches it off (tests). */
  pollMs?: number;
  /**
   * When the nightly comparison runs (Absicherung 2), "HH:MM" in the
   * container's time zone; "off" switches it off (tests). Default 03:30,
   * half an hour after the daily review cycle (03:00).
   */
  reconcileAt?: string;
  log?: (line: string) => void;
}

export interface RunningService {
  app: express.Express;
  /** Stops the timers (the HTTP server is the caller's). */
  stop: () => void;
  /** Resolves when no pass is pending or running (tests). */
  idle: () => Promise<void>;
}

export function createIndexerService(opts: ServiceOptions): RunningService {
  const { indexer } = opts;
  const log =
    opts.log ?? ((l: string) => console.error(`[taflux-indexer] ${l}`));
  const debounceMs = opts.debounceMs ?? 2_000;
  // Every 10 s (decided 2026-11-20, docs/entwurf/cloud-endpunkt-und-verzeichnis.md
  // §6, question 8): a check is one question to git for the newest commit
  // (measured 0.00 s at 250 000 files) and one marker read per database.
  // Commits that announce nothing — a commit in a terminal, `git pull`, the
  // inbox repository of a cloud endpoint, which may not call inward
  // (§2.12) — then reach the databases within about 10 s. Until 2026-11-20:
  // every 5 minutes.
  const pollMs = opts.pollMs ?? POLL_EVERY_MS;
  const expected = Buffer.from(opts.token, "utf8");

  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<unknown> = Promise.resolve();
  const schedule = (delay: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      pending = indexer
        .sync()
        .catch((err) => log(`pass failed: ${String(err)}`));
    }, delay);
  };
  // Absicherung 2, once a night (docs/entwurf/cloud-endpunkt-und-verzeichnis.md
  // §2.11, built 2026-11-20). A timer for the next occurrence, then again
  // every day; the timers do not keep the process alive.
  let nightly: NodeJS.Timeout | undefined;
  const at = /^(\d{1,2}):(\d{2})$/.exec(opts.reconcileAt ?? "03:30");
  if (opts.reconcileAt !== "off" && at) {
    const scheduleNight = (): void => {
      const now = new Date();
      const next = new Date(now);
      next.setHours(Number(at[1]), Number(at[2]), 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      nightly = setTimeout(() => {
        // Once a month, the consistency check too (decided 2026-11-21).
        if (new Date().getDate() === 1) {
          indexer
            .checkConsistency()
            .then((r) =>
              log(
                `monthly consistency check: ${r.spaces
                  .map((x) => `${x.space} ${x.differing_notes} note(s) differ`)
                  .join("; ")}; directory ${r.directory?.differing_notes ?? "-"} note(s) differ; ` +
                  `${r.doubled_ids} doubled id(s)`,
              ),
            )
            .catch((err) => log(`monthly consistency check failed: ${String(err)}`));
        }
        indexer
          .reconcile()
          .then((r) =>
            log(
              `nightly comparison: ${r
                .map((x) => `${x.space} ${x.checked} checked, ${x.deleted} deleted`)
                .join("; ") || "no filtering space"}`,
            ),
          )
          .catch((err) => log(`nightly comparison failed: ${String(err)}`))
          .finally(scheduleNight);
      }, next.getTime() - now.getTime());
      nightly.unref();
    };
    scheduleNight();
  } else if (opts.reconcileAt !== "off") {
    log(`reconcileAt "${opts.reconcileAt}" unreadable: use HH:MM or off`);
  }

  // One check at a time: a first pass over a large stock takes minutes,
  // and without this every 10 s another pass would queue behind it.
  let polling = false;
  const poll =
    pollMs > 0
      ? setInterval(() => {
          if (polling) return;
          polling = true;
          pending = indexer
            .sync()
            .catch((err) => log(`pass failed: ${String(err)}`))
            .finally(() => {
              polling = false;
            });
        }, pollMs)
      : undefined;
  poll?.unref();

  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    const header = req.header("authorization") ?? "";
    const given = Buffer.from(header.replace(/^Bearer /, ""), "utf8");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    next();
  });

  app.post("/changed", (_req, res) => {
    schedule(debounceMs);
    res.status(202).json({ scheduled: true });
  });

  app.post("/reindex", async (_req, res) => {
    try {
      const report = await indexer.sync({ full: true });
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: String((err as Error).message ?? err) });
    }
  });

  app.post("/check", async (_req, res) => {
    try {
      res.json(await indexer.checkConsistency());
    } catch (err) {
      res.status(500).json({ error: String((err as Error).message ?? err) });
    }
  });

  app.post("/reembed", async (_req, res) => {
    try {
      res.json(await indexer.reembed());
    } catch (err) {
      res.status(500).json({ error: String((err as Error).message ?? err) });
    }
  });

  app.post("/withheld", async (req, res) => {
    const b = req.body as Record<string, unknown>;
    if (
      typeof b?.["space"] !== "string" ||
      typeof b["query"] !== "string" ||
      typeof b["delivery_id"] !== "string"
    ) {
      res.json({ withheld: 0, checked: false });
      return;
    }
    const limit = typeof b["limit"] === "number" ? b["limit"] : undefined;
    res.json(
      await indexer.withheld(b["space"], b["query"], limit, b["delivery_id"]),
    );
  });

  app.post("/precedence", async (req, res) => {
    const b = req.body as Record<string, unknown>;
    if (
      typeof b?.["space"] !== "string" ||
      !Array.isArray(b["hits"]) ||
      typeof b["delivery_id"] !== "string"
    ) {
      res.json({ withheld: 0, checked: false });
      return;
    }
    const terms = (b["terms"] ?? {}) as {
      contradiction?: string;
      exception?: string;
    };
    res.json(
      await indexer.hiddenPrecedence(
        b["space"],
        b["hits"] as QueryHit[],
        terms,
        b["delivery_id"],
      ),
    );
  });

  app.post("/classify", async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const text = typeof b["text"] === "string" ? b["text"] : undefined;
    const ids = Array.isArray(b["section_ids"])
      ? (b["section_ids"] as unknown[]).filter(
          (v): v is string => typeof v === "string",
        )
      : undefined;
    try {
      res.json(
        await indexer.classify({
          ...(text !== undefined ? { text } : {}),
          ...(ids && ids.length ? { section_ids: ids } : {}),
        }),
      );
    } catch {
      res.status(500).json({ error: "classify failed" });
    }
  });

  app.get("/status", async (_req, res) => {
    try {
      res.json(await indexer.status());
    } catch (err) {
      res.status(500).json({ error: String((err as Error).message ?? err) });
    }
  });

  return {
    app,
    stop: () => {
      if (nightly) clearTimeout(nightly);
      if (timer) clearTimeout(timer);
      if (poll) clearInterval(poll);
    },
    idle: async () => {
      while (timer) await new Promise((r) => setTimeout(r, 20));
      await pending;
    },
  };
}
