import {
  type FileSystemPort,
  mostClosedSpace,
  parseTrustSpaces,
  spaceAllowsExternalLlm,
  TRUST_SPACES_PATH,
} from "@taflux/knowledge-store";

import { assertLocalAddress } from "../operations/model-access.js";

/**
 * The language model the suggestion process asks (ADR 0085): any server
 * with an OpenAI-compatible chat interface (llama-server, Ollama, vLLM),
 * reached through a bridge. `TAFLUX_LLM` says where it runs:
 *
 *  - `local`: in the own network;
 *  - `external`: at a provider (ADR 0111). It gets everything the closed
 *    trust space holds, so the space must say `llm: external` in
 *    schema/trust-spaces.md (`externalLlmRefusal`).
 *
 * This is the declaration of whoever runs taflux. A «local» address that
 * leads to the internet is refused (ADR 0120); in Compose the internal network
 * keeps a «local» model local besides.
 */

export type LlmLocation = "local" | "external";

export interface LlmSettings {
  location: LlmLocation;
  /** The full address of the chat interface, e.g. …/v1/chat/completions. */
  url: string;
  model: string;
  apiKey?: string;
}

/** TAFLUX_LLM ("local" or "external"), TAFLUX_LLM_URL, TAFLUX_LLM_MODEL, TAFLUX_LLM_API_KEY. */
export function llmSettingsFromEnv(env: NodeJS.ProcessEnv = process.env): LlmSettings {
  const kind = env.TAFLUX_LLM?.trim() ?? "";
  if (kind !== "local" && kind !== "external") {
    throw new Error(
      `TAFLUX_LLM must be "local" (a model in the own network) or "external" ` +
        `(a model at a provider), not "${kind}". Refusing to start.`,
    );
  }
  const url = env.TAFLUX_LLM_URL?.trim();
  if (!url) throw new Error("TAFLUX_LLM_URL is not set. Refusing to start.");
  if (kind === "local") assertLocalAddress("TAFLUX_LLM_URL", url, "TAFLUX_LLM=external");
  const model = env.TAFLUX_LLM_MODEL?.trim();
  if (!model) throw new Error("TAFLUX_LLM_MODEL is not set. Refusing to start.");
  const apiKey = env.TAFLUX_LLM_API_KEY?.trim();
  return { location: kind, url, model, ...(apiKey ? { apiKey } : {}) };
}

/**
 * Why a model at a provider may not be asked, or null when it may. The most
 * closed trust space decides, since its database is the one the process
 * reads. Fail closed: no file, an unreadable one, another spelling or a
 * filtering space all refuse.
 */
export async function externalLlmRefusal(
  fs: Pick<FileSystemPort, "readFile">,
  location: LlmLocation,
): Promise<string | null> {
  if (location === "local") return null;
  const space = mostClosedSpace(parseTrustSpaces(await fs.readFile(TRUST_SPACES_PATH)));
  if (spaceAllowsExternalLlm(space)) return null;
  return (
    `TAFLUX_LLM=external is not allowed for trust space "${space.name}": the provider would get ` +
    `every section it holds. Set \`llm: external\` for the space that admits secret in ${TRUST_SPACES_PATH}, ` +
    "or use a model in the own network (ADR 0111)."
  );
}

export interface LlmPort {
  /** The model's answer parsed as JSON; throws when it is not JSON. */
  complete(system: string, user: string, schema: Record<string, unknown>): Promise<unknown>;
}

const TIMEOUT_MS = 120_000;

export class OpenAiCompatibleLlm implements LlmPort {
  constructor(private readonly settings: LlmSettings) {}

  async complete(system: string, user: string, schema: Record<string, unknown>): Promise<unknown> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.settings.apiKey) headers.authorization = `Bearer ${this.settings.apiKey}`;
    const res = await fetch(this.settings.url, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // The check of the address (ADR 0120) holds only for this address.
      redirect: "error",
      body: JSON.stringify({
        model: this.settings.model,
        temperature: 0,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "edge_suggestions", strict: true, schema },
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`language model: status ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new Error("language model: no answer text");
    return JSON.parse(content) as unknown;
  }
}
