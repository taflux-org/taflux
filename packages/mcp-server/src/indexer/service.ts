import { timingSafeEqual } from "node:crypto";
import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";

import type { QueryHit } from "@taflux/knowledge-store";

import { TafluxBundleUnknown, type Indexer } from "./indexer.js";
import { DEFAULT_CHECK_CYCLE_DAYS, startRollingCheck } from "./rolling-check.js";

/** `{ bundle_id }` of a request body: a bundle id or `''`; else undefined. */
function bundleIdOf(body: unknown): string | undefined {
  const id = (body as Record<string, unknown> | undefined)?.["bundle_id"];
  return typeof id === "string" && (id === "" || /^bnd_[0-9a-f]+$/.test(id)) ? id : undefined;
}

/**
 * The index service's interface, reachable only in the internal network
 * (Compose network `taflux`, no published port):
 *
 *   POST /changed     a writer committed; read in 2 s (collected)
 *   POST /reindex     «neu einlesen»: everything again; vectors only where
 *                     the model input changed (vector cache); with
 *                     { bundle_id } one bundle (ADR 0064)
 *   POST /reembed     «Vektoren neu berechnen»: forget the cached vectors of
 *                     the current model, then read everything; with
 *                     { bundle_id } only that bundle's (ADR 0064)
 *   POST /check       «Konsistenz prüfen»: starts a round over every bundle
 *                     now and answers at once (ADR 0064)
 *   POST /check-bundle { bundle_id } the check of one bundle; numbers only
 *   GET  /checks      when each bundle was last checked, with numbers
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
  /**
   * Wait after a /changed before reading. Default 0: the pass starts at
   * once, and commits announced while it runs are read by one more pass
   * after it (ADR 0077).
   */
  debounceMs?: number;
  /** Own check for commits past taflux; 0 switches it off (tests). */
  pollMs?: number;
  /**
   * When the nightly comparison runs (Absicherung 2), "HH:MM" in the
   * container's time zone; "off" switches it off (tests). Default 03:30,
   * half an hour after the daily review cycle (03:00).
   */
  reconcileAt?: string;
  /**
   * The rolling check (ADR 0064): one round over every bundle takes this
   * many days, the bundles spread evenly over it; 0 switches it off
   * (tests). Default 7.
   */
  checkCycleDays?: number;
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
  const debounceMs = opts.debounceMs ?? 0;
  // Every 10 s (docs/entwurf/cloud-endpunkt-und-verzeichnis.md
  // §6, question 8): a check is one question to git for the newest commit
  // (measured 0.00 s at 250 000 files) and one marker read per database.
  // Commits that announce nothing — a commit in a terminal, `git pull`, the
  // inbox repository of a cloud endpoint, which may not call inward
  // (§2.12) — then reach the databases within about 10 s.
  const pollMs = opts.pollMs ?? POLL_EVERY_MS;
  const expected = Buffer.from(opts.token, "utf8");

  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<unknown> = Promise.resolve();
  // One pass for an announced commit, started at once (ADR 0077): the
  // editor waits for it after its own write (`fresh`). Commits announced
  // while a pass runs are read by one more pass after it, not one each, so
  // a burst of writes costs two passes, not as many as it has commits.
  let running = false;
  let again = false;
  const runPass = (): void => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    pending = indexer
      .sync()
      .catch((err) => log(`pass failed: ${String(err)}`))
      .finally(() => {
        running = false;
        if (again) {
          again = false;
          runPass();
        }
      });
  };
  const schedule = (delay: number): void => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (delay <= 0) {
      runPass();
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      runPass();
    }, delay);
  };
  // Absicherung 2, once a night (docs/entwurf/cloud-endpunkt-und-verzeichnis.md
  // §2.11). A timer for the next occurrence, then again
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
        // No monthly consistency check over every note (ADR 0064): the
        // rolling check below checks every bundle once per cycle.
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

  // The rolling check (ADR 0064, rolling-check.ts).
  const cycleDays = opts.checkCycleDays ?? DEFAULT_CHECK_CYCLE_DAYS;
  const rolling = startRollingCheck(indexer, { cycleDays, log });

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

  app.post("/reindex", async (req, res) => {
    try {
      const id = bundleIdOf(req.body);
      const report = await indexer.sync(id === undefined ? { full: true } : { bundles: [id] });
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: String((err as Error).message ?? err) });
    }
  });

  // «Konsistenz prüfen»: a round over every bundle now (ADR 0064). A check
  // over every note at once before answering would take more than an hour
  // at 1 000 bundles.
  app.post("/check", async (_req, res) => {
    try {
      const bundles = await rolling.startRound();
      res.status(202).json({ started: cycleDays > 0, bundles });
    } catch (err) {
      res.status(500).json({ error: String((err as Error).message ?? err) });
    }
  });

  app.post("/check-bundle", async (req, res) => {
    const id = bundleIdOf(req.body);
    if (id === undefined) {
      res.status(400).json({ error: "bundle_id required" });
      return;
    }
    try {
      res.json(await indexer.checkBundle(id));
    } catch (err) {
      res.status(err instanceof TafluxBundleUnknown ? 404 : 500).json({ error: String((err as Error).message ?? err) });
    }
  });

  app.get("/checks", async (_req, res) => {
    try {
      res.json({ checks: await indexer.bundleChecks() });
    } catch (err) {
      res.status(500).json({ error: String((err as Error).message ?? err) });
    }
  });

  app.post("/reembed", async (req, res) => {
    try {
      res.json(await indexer.reembed(bundleIdOf(req.body)));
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
      rolling.stop();
      if (nightly) clearTimeout(nightly);
      if (timer) clearTimeout(timer);
      if (poll) clearInterval(poll);
    },
    idle: async () => {
      while (timer || running) {
        await new Promise((r) => setTimeout(r, 20));
        await pending;
      }
      await pending;
    },
  };
}
