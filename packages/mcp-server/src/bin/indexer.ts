#!/usr/bin/env node
import { resolve } from "node:path";

import { SystemGit } from "../git-adapter.js";
import { FileAuditLog } from "../audit.js";
import { buildEmbedder, configuredVectorTuning } from "../operations.js";
import { Indexer, type IndexerSpaceConfig } from "../indexer/indexer.js";
import { createIndexerService } from "../indexer/service.js";
import { checkCycleDaysFromEnv } from "../indexer/rolling-check.js";
import { CountAnswerer } from "../indexer/deferred-counts.js";
import { InboxRemover, removerTargetsFromEnv } from "../inbox/remover.js";

/**
 * `taflux-indexer`: the index service (entwurf §7a). Runs once per
 * repository, in the most closed area, next to the bundle.
 *
 * Environment:
 *   TAFLUX_BUNDLE_ROOT         the repository (read through git, committed state)
 *   TAFLUX_INDEXER_SPACES      space names, most closed first: closed,cloud
 *   TAFLUX_PG_URL_<NAME>       one writing connection per space, name in
 *                              capitals (TAFLUX_PG_URL_CLOSED, …_CLOUD)
 *   TAFLUX_INDEXER_TOKEN       shared with the endpoints
 *   TAFLUX_INDEXER_PORT        default 8850
 *   TAFLUX_COUNT_REQUESTS_<NAME> the request log of a filtering space's
 *                              endpoint (Entscheid 24), e.g.
 *                              /bundle/.taflux/audit/count-requests.jsonl
 *   TAFLUX_INBOX_REMOVE_<NAME> the endpoint of a filtering space that removes
 *                              files taken over from its inbox (Schritt 8),
 *                              e.g. http://taflux-cloud:8848/inbox/remove,
 *                              with TAFLUX_INBOX_TOKEN_<NAME>
 *   TAFLUX_INDEXER_RECONCILE_AT nightly comparison of the filtering spaces'
 *                              databases with git (Absicherung 2), HH:MM,
 *                              default 03:30; "off" switches it off
 *   TAFLUX_INDEXER_HOST        default 127.0.0.1; in Compose the fixed
 *                              address in the inside network (taflux)
 *   TAFLUX_EMBEDDER …          as for every endpoint (same model, or the
 *                              endpoints' read check refuses the database)
 *
 * On start it brings every database up to HEAD, then waits for
 * announcements and checks on its own every 10 seconds (until 2026-11-20:
 * every five minutes).
 */

function required(key: string): string {
  const v = process.env[key]?.trim();
  if (!v) throw new Error(`taflux-indexer needs ${key}`);
  return v;
}

export function spacesFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): IndexerSpaceConfig[] {
  const names = (env["TAFLUX_INDEXER_SPACES"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) {
    throw new Error(
      "taflux-indexer needs TAFLUX_INDEXER_SPACES (space names, most closed first)",
    );
  }
  return names.map((name) => {
    const key = `TAFLUX_PG_URL_${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
    const url = env[key]?.trim();
    if (!url) throw new Error(`taflux-indexer: space "${name}" needs ${key}`);
    return { name, url };
  });
}

/**
 * `TAFLUX_COUNT_REQUESTS_<NAME>`: where the endpoint of a filtering space
 * writes its count requests (Entscheid 24), readable from here, e.g.
 * /bundle/.taflux/audit/count-requests.jsonl. A space without it gets no
 * counts: its endpoint waits 2 s and reports «not checked».
 */
function countSourcesFromEnv(
  indexer: Indexer,
  env: NodeJS.ProcessEnv = process.env,
) {
  const out = [];
  for (const { name } of spacesFromEnv(env)) {
    const key = `TAFLUX_COUNT_REQUESTS_${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
    const file = env[key]?.trim();
    if (file) {
      out.push({ space: name, requestFile: file, index: indexer.spaceIndex(name) });
    }
  }
  return out;
}

export async function main(): Promise<void> {
  const root = resolve(required("TAFLUX_BUNDLE_ROOT"));
  const token = required("TAFLUX_INDEXER_TOKEN");
  const port = Number(process.env["TAFLUX_INDEXER_PORT"] ?? "8850");
  const host = process.env["TAFLUX_INDEXER_HOST"] ?? "127.0.0.1";
  const tuning = configuredVectorTuning();
  const indexer = new Indexer({
    git: new SystemGit(root),
    embedder: buildEmbedder(),
    spaces: spacesFromEnv(),
    audit: new FileAuditLog(root),
    ...tuning,
  });
  const reconcileAt = process.env["TAFLUX_INDEXER_RECONCILE_AT"]?.trim();
  // The rolling check (ADR 0064): days per round over every bundle; 0 off.
  const checkCycleDays = checkCycleDaysFromEnv();
  const service = createIndexerService({
    indexer,
    token,
    ...(reconcileAt ? { reconcileAt } : {}),
    checkCycleDays,
  });
  // The first pass before listening: an endpoint that asks earlier would
  // only learn that the index is not ready.
  await indexer.sync().catch((err) => {
    console.error(`[taflux-indexer] first pass failed: ${String(err)}`);
  });
  // The count requests of the filtering spaces (Entscheid 24): read from
  // inside, answered with numbers into each space's database.
  const counts = countSourcesFromEnv(indexer);
  if (counts.length) {
    new CountAnswerer(indexer, counts, (l) =>
      console.error(`[taflux-indexer] ${l}`),
    ).start();
  }
  // Files the editor backend took over from an inbox repository: the
  // endpoint of that space is asked to remove them (Schritt 8).
  const removers = removerTargetsFromEnv(process.env);
  if (removers.length) {
    new InboxRemover(root, removers, (l) =>
      console.error(`[taflux-indexer] ${l}`),
    ).start();
  }
  service.app.listen(port, host, () => {
    console.error(`[taflux-indexer] listening on ${host}:${port}`);
  });
}

const invoked = process.argv[1] ?? "";
if (invoked.includes("taflux-indexer") || invoked.endsWith("indexer.js")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack : String(err));
    process.exit(1);
  });
}
