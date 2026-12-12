/**
 * The language model the suggestion process asks (ADR 0085): any server
 * with an OpenAI-compatible chat interface (llama-server, Ollama, vLLM),
 * reached through the model bridge. Only variant A is built: a model in
 * the own network. `TAFLUX_LLM=external` refuses the start; what an
 * outside model would need is in docs/further_dev/kantenvorschlaege-llm-ausserhalb.md.
 */

export interface LlmSettings {
  /** The full address of the chat interface, e.g. …/v1/chat/completions. */
  url: string;
  model: string;
  apiKey?: string;
}

/** TAFLUX_LLM (must be "local"), TAFLUX_LLM_URL, TAFLUX_LLM_MODEL, TAFLUX_LLM_API_KEY. */
export function llmSettingsFromEnv(env: NodeJS.ProcessEnv = process.env): LlmSettings {
  const kind = env["TAFLUX_LLM"]?.trim() ?? "";
  if (kind === "external") {
    throw new Error(
      "TAFLUX_LLM=external is not built: an outside model needs a way out of the " +
        "internal network (docs/further_dev/kantenvorschlaege-llm-ausserhalb.md). Refusing to start.",
    );
  }
  if (kind !== "local") {
    throw new Error(
      `TAFLUX_LLM must be "local" (a model reached through the model bridge), not "${kind}". Refusing to start.`,
    );
  }
  const url = env["TAFLUX_LLM_URL"]?.trim();
  if (!url) throw new Error("TAFLUX_LLM_URL is not set. Refusing to start.");
  const model = env["TAFLUX_LLM_MODEL"]?.trim();
  if (!model) throw new Error("TAFLUX_LLM_MODEL is not set. Refusing to start.");
  const apiKey = env["TAFLUX_LLM_API_KEY"]?.trim();
  return { url, model, ...(apiKey ? { apiKey } : {}) };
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
    if (this.settings.apiKey) headers["authorization"] = `Bearer ${this.settings.apiKey}`;
    const res = await fetch(this.settings.url, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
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
