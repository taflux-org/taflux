#!/usr/bin/env node
import { resolve } from "node:path";

import { PostgresVecIndex } from "@taflux/retrieval";

import { BundleFileSystem } from "../fs-adapter.js";
import { SystemGit } from "../git-adapter.js";
import { assertEmbedderAllowed, buildEmbedder, configuredVectorTuning } from "../operations.js";
import { externalLlmRefusal, llmSettingsFromEnv, OpenAiCompatibleLlm } from "../suggester/llm.js";
import { FileSuggesterState, FileSuggestionLog } from "../suggester/log.js";
import { Suggester } from "../suggester/run.js";

/**
 * `taflux-suggester` (ADR 0085): suggests typed edges with a language
 * model and writes them to `.taflux/edge-suggestions/`. A process of its
 * own, with as few rights as it can have:
 *
 *   TAFLUX_BUNDLE_ROOT            the repository, read only
 *   TAFLUX_PG_URL                 the closed database, a role that may only read
 *   TAFLUX_EMBEDDER …             the same embedding model as the index service
 *   TAFLUX_LLM=local|external, TAFLUX_LLM_URL, TAFLUX_LLM_MODEL, TAFLUX_LLM_API_KEY
 *                                 the language model; external needs the consent
 *                                 of the closed trust space (ADR 0111)
 *   TAFLUX_SUGGESTER_POLL_SECONDS how often it asks git for new commits (default 30)
 *
 * What it suggests, and for which bundles, is schema/edge-suggestions.md;
 * without that file it suggests nothing.
 */

function required(key: string): string {
  const v = process.env[key]?.trim();
  if (!v) throw new Error(`taflux-suggester needs ${key}. Refusing to start.`);
  return v;
}

export function pollSecondsFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.TAFLUX_SUGGESTER_POLL_SECONDS?.trim();
  if (!raw) return 30;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 5 || n > 3600) {
    throw new Error(
      `TAFLUX_SUGGESTER_POLL_SECONDS must be a whole number from 5 to 3600, not "${raw}". Refusing to start.`,
    );
  }
  return n;
}

export async function main(): Promise<void> {
  const root = resolve(required("TAFLUX_BUNDLE_ROOT"));
  const url = required("TAFLUX_PG_URL");
  const settings = llmSettingsFromEnv();
  const fs = new BundleFileSystem(root);
  const refusal = await externalLlmRefusal(fs, settings.location);
  if (refusal) throw new Error(`${refusal} Refusing to start.`);
  await assertEmbedderAllowed(fs);
  const pollSeconds = pollSecondsFromEnv();
  const suggester = new Suggester({
    fs,
    git: new SystemGit(root),
    index: new PostgresVecIndex({
      embedder: buildEmbedder(process.env, fs),
      url,
      readOnly: true,
      hideEdgesToMissing: true,
      ...configuredVectorTuning(),
    }),
    llm: new OpenAiCompatibleLlm(settings),
    llmLocation: settings.location,
    log: new FileSuggestionLog(root),
    state: new FileSuggesterState(root),
  });
  if (settings.location === "external") {
    console.error("[taflux-suggester] the language model runs at a provider: section texts leave the own network");
  }
  console.error(`[taflux-suggester] asking git every ${pollSeconds} s`);
  // Rounds never overlap: the next is planned when one has ended.
  const loop = async (): Promise<void> => {
    const r = await suggester.round();
    if (r.handled > 0 || r.queued > 0) {
      console.error(
        `[taflux-suggester] queued ${r.queued}, handled ${r.handled}, suggested ${r.suggested}, dropped ${r.dropped}, withdrawn ${r.withdrawn}, failed ${r.failed}`,
      );
    }
    setTimeout(() => void loop(), pollSeconds * 1000);
  };
  await loop();
}

const invoked = process.argv[1] ?? "";
if (invoked.includes("taflux-suggester") || invoked.endsWith("suggester.js")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack : String(err));
    process.exit(1);
  });
}
