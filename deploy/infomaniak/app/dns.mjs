// Changes one address record at Infomaniak and waits until the name servers
// give the new answer. Only for a private demo (ADR 0122): the token it needs
// can change every domain of the account.
//
//   node dns.mjs check <name>
//   node dns.mjs set <name> A|AAAA <address>
//   node dns.mjs remove <name> A|AAAA
//
// The token comes in DNS_TOKEN and is never printed. Only Node, no packages.
import { execFile } from "node:child_process";
import { isIPv4, isIPv6 } from "node:net";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
/** Seconds a resolver may remember an answer: the wait after a change. */
const TTL = 60;

/** The calls to the API, for one token. */
function client(token, base = "https://api.infomaniak.com", fetchFn = fetch) {
  return async (method, path, body) => {
    const answer = await fetchFn(`${base}/2/zones/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
    });
    const json = await answer.json().catch(() => ({}));
    if (answer.ok && json.result === "success") return json.data;
    const error = new Error(
      `DNS ${method}: HTTP ${answer.status} ${json.error?.code ?? ""} ${json.error?.description ?? ""}`,
    );
    error.status = answer.status;
    throw error;
  };
}

/** The zone at Infomaniak that contains the name, e.g. example.com for app.prod.example.com. */
export async function zoneOf(call, name) {
  for (let zone = name; zone.includes("."); zone = zone.slice(zone.indexOf(".") + 1)) {
    const exists = await call("GET", `${zone}/exists`).catch((error) => {
      if (error.status === 401 || error.status === 403) throw error;
      return false;
    });
    if (exists === true) return zone;
  }
  throw new Error(`This token knows no zone for ${name}.`);
}

/** The records of exactly this name and type. Never those of another name. */
export function matching(records, zone, name, type) {
  const source = name === zone ? "." : name.slice(0, -zone.length - 1);
  return records.filter((r) => r.type === type && [source, name, `${name}.`].includes(r.source));
}

/** Brings the one record to `address`, or removes it if `address` is undefined. */
export async function change(call, name, type, address) {
  const zone = await zoneOf(call, name);
  const found = matching(await call("GET", `${zone}/records`), zone, name, type);
  // Several addresses for one name is something this script did not make.
  if (found.length > 1) throw new Error(`${name} has ${found.length} records of type ${type}. Nothing changed.`);
  const [record] = found;
  const before = record?.target;
  if (address === undefined) {
    if (record) await call("DELETE", `${zone}/records/${record.id}`);
  } else if (!record) {
    const source = name === zone ? "." : name.slice(0, -zone.length - 1);
    await call("POST", `${zone}/records`, { type, source, target: address, ttl: TTL });
  } else if (record.target !== address || Number(record.ttl) !== TTL) {
    await call("PUT", `${zone}/records/${record.id}`, { type, target: address, ttl: TTL });
  }
  return { zone, before };
}

async function dig(...args) {
  try {
    const { stdout } = await run("dig", ["+short", "+time=3", "+tries=1", ...args]);
    return stdout.trim().split("\n").filter(Boolean);
  } catch {
    return ["no answer"];
  }
}

/** IPv6 addresses can be written in several ways. */
const same = (a, b) =>
  a === b || (isIPv6(a) && isIPv6(b) && new URL(`http://[${a}]`).host === new URL(`http://[${b}]`).host);

async function untilVisible(zone, name, type, address, every, limitSeconds = 300) {
  const servers = await dig("NS", zone);
  const start = Date.now();
  for (;;) {
    const answers = await Promise.all(servers.map((s) => dig("+norecurse", `@${s}`, name, type)));
    if (answers.every((a) => (address === undefined ? a.length === 0 : a.length === 1 && same(a[0], address)))) return;
    if (Date.now() - start > limitSeconds * 1000) {
      throw new Error(`The name servers of ${zone} do not give the new answer for ${name} (${type}) yet.`);
    }
    await new Promise((resolve) => setTimeout(resolve, every));
  }
}

async function main([command, name, type, address]) {
  const token = process.env.DNS_TOKEN;
  delete process.env.DNS_TOKEN; // dig does not get it
  if (!token) throw new Error("DNS_TOKEN is missing.");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name ?? "")) throw new Error("The name is missing or wrong.");
  const call = client(token, process.env.TAFLUX_DNS_API);
  if (command === "check") {
    const zone = await zoneOf(call, name);
    await call("GET", `${zone}/records`);
    return;
  }
  const valid = { A: isIPv4, AAAA: isIPv6 }[type];
  if (!valid || (command === "set" ? !valid(address ?? "") : command !== "remove"))
    throw new Error("See the head of dns.mjs.");
  const wanted = command === "set" ? address : undefined;
  const { zone, before } = await change(call, name, type, wanted);
  console.log(`   ${name} ${type}: ${before ?? "none"} -> ${wanted ?? "none"}`);
  await untilVisible(zone, name, type, wanted, Number(process.env.TAFLUX_POLL_SECONDS ?? 5) * 1000);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  });
}
