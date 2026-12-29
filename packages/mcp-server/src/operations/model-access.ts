import { BlockList, isIP } from "node:net";
import {
  type FileSystemPort,
  mostClosedSpace,
  parseTrustSpaces,
  spaceAllowsExternalEmbedder,
  TRUST_SPACES_PATH,
} from "@taflux/knowledge-store";

/**
 * Where a model may stand (ADR 0120): in the own network, or at a provider
 * with a consent in the knowledge base.
 */
export type ModelLocation = "local" | "external";

const OWN_ADDRESSES = new BlockList();
OWN_ADDRESSES.addSubnet("127.0.0.0", 8, "ipv4");
OWN_ADDRESSES.addSubnet("10.0.0.0", 8, "ipv4");
OWN_ADDRESSES.addSubnet("172.16.0.0", 12, "ipv4");
OWN_ADDRESSES.addSubnet("192.168.0.0", 16, "ipv4");
OWN_ADDRESSES.addAddress("::1", "ipv6");
OWN_ADDRESSES.addSubnet("fc00::", 7, "ipv6");

/** Endings no public name server answers: this computer, the local network, private networks. */
const OWN_ENDINGS = [".localhost", ".local", ".internal"];

/**
 * Whether an address stands in the own network, judged by how it is written.
 * The name is not looked up: the answer could be another one a moment later.
 * Everything unknown counts as the internet.
 */
export function isOwnNetwork(address: string): boolean {
  let host: string;
  try {
    // Also turns other spellings of an IP address into the usual one.
    host = new URL(address).hostname;
  } catch {
    return false;
  }
  const bare = host.replace(/^\[|\]$/g, "");
  const version = isIP(bare);
  if (version !== 0) return OWN_ADDRESSES.check(bare, version === 4 ? "ipv4" : "ipv6");
  // Without a dot: a container, or the name of a computer in the network.
  return host !== "" && (!host.includes(".") || OWN_ENDINGS.some((e) => host.endsWith(e)));
}

/**
 * Refuses a «local» model whose address leads to the internet. Before, a
 * wrong entry sent every text out, and nobody noticed.
 */
export function assertLocalAddress(setting: string, address: string, instead: string): void {
  if (isOwnNetwork(address)) return;
  throw new Error(
    `${setting} leads out of the own network, but the model is declared as local. ` +
      "Local are this computer, names without a dot, names ending in .localhost, .local or .internal, " +
      `and private IP addresses. For a model at a provider: ${instead} (ADR 0120). Refusing to start.`,
  );
}

/** TAFLUX_EMBED_LOCATION; missing means local. */
export function embedLocation(env: NodeJS.ProcessEnv = process.env): ModelLocation {
  const v = env.TAFLUX_EMBED_LOCATION?.trim() ?? "";
  if (v === "" || v === "local") return "local";
  if (v === "external") return "external";
  throw new Error(`Unknown TAFLUX_EMBED_LOCATION "${v}" — use "local" (default) or "external"`);
}

/**
 * Why no text may go to an embedding model at a provider, or null when it
 * may. The most closed trust space decides, also for an endpoint of another
 * one: the model is the same everywhere, and the index service sends it every
 * section. Fail closed: a missing or unreadable file, a database that does
 * not answer, another spelling and a filtering space all refuse.
 */
export async function externalEmbedderRefusal(fs: Pick<FileSystemPort, "readFile">): Promise<string | null> {
  const instead = `Set \`embedder: external\` at the trust space that admits secret in ${TRUST_SPACES_PATH} (ADR 0120).`;
  let text: string | null;
  try {
    text = await fs.readFile(TRUST_SPACES_PATH);
  } catch {
    return `The embedding model runs at a provider, and the consent for it cannot be read. Nothing was sent. ${instead}`;
  }
  if (spaceAllowsExternalEmbedder(mostClosedSpace(parseTrustSpaces(text)))) return null;
  return `The embedding model runs at a provider, and the knowledge base does not allow that. Nothing was sent. ${instead}`;
}

/** For the start of a process that has the knowledge base. */
export async function assertEmbedderAllowed(
  fs: Pick<FileSystemPort, "readFile">,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (embedLocation(env) === "local") return;
  const refusal = await externalEmbedderRefusal(fs);
  if (refusal) throw new Error(`${refusal} Refusing to start.`);
}
