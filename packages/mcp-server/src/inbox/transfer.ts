import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdtemp, open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * The transfers between the cloud endpoint on its own host (in a DMZ) and
 * the inside (ADR 0083). The firewall allows only connections opened from
 * inside, so the inside asks and the endpoint answers:
 *
 *  - the editor backend fetches the new commits of the endpoint's inbox as
 *    a `git bundle` (one file git can fetch from), with a token of its own;
 *  - the index service fetches the endpoint's count requests (lines of its
 *    request log), with the token it already shows to remove files.
 *
 * Both sides of each transfer are here, so that what the endpoint sends and
 * what the inside accepts cannot drift apart.
 */

/**
 * The largest bundle either side handles. Above it the endpoint refuses
 * (413) and the editor backend stops reading, so a flooded inbox cannot
 * fill a disk inside.
 */
export const BUNDLE_MAX_BYTES = 64 * 1024 * 1024;

/** How long a transfer may take before it is given up (tried next round). */
export const BUNDLE_TIMEOUT_MS = 30_000;
export const COUNTS_TIMEOUT_MS = 5_000;

/** A source is fetched over the network when it is an http(s) address. */
export function isRemoteSource(source: string): boolean {
  return /^https?:\/\//i.test(source);
}

/**
 * Fail-closed check of an address the inside fetches from: `https://` to
 * any host; `http://` only to this machine (tests, a proxy on the same
 * host). Plain HTTP across hosts would carry tokens and inbox commits
 * unencrypted (ADR 0083, point 7).
 *
 * `serviceNames` also allows `http://` to a name without a dot: that is how
 * Compose names a service, and the call then stays on this machine. An IPv6
 * address has no dot either, so colons are excluded.
 */
export function assertRemoteSource(source: string, setting: string, opts: { serviceNames?: boolean } = {}): URL {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    throw new Error(`${setting}: "${source}" is not an address. Refusing to start.`);
  }
  if (url.protocol === "https:") return url;
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const service = opts.serviceNames === true && !/[.:]/.test(url.hostname);
  if (url.protocol === "http:" && (loopback || service)) return url;
  const exception = opts.serviceNames ? "to this machine or to a service name without a dot" : "to this machine";
  throw new Error(`${setting}: "${source}" must use https:// (http:// only ${exception}). Refusing to start.`);
}

/** A token of at least 16 characters, or the start is refused. */
export function requireToken(value: string | undefined, setting: string, purpose: string): string {
  const token = value?.trim() ?? "";
  if (token.length < 16) {
    throw new Error(`${purpose} needs ${setting} (at least 16 characters). Refusing to start.`);
  }
  return token;
}

/** Compares a request's bearer token in constant time. */
export function bearerMatcher(token: string): (authorization: string | undefined) => boolean {
  const expected = createHash("sha256").update(token).digest();
  return (authorization) => {
    const given = /^Bearer (.+)$/.exec(authorization ?? "")?.[1] ?? "";
    return timingSafeEqual(createHash("sha256").update(given).digest(), expected);
  };
}

export type InboxBundle =
  { status: 204 } | { status: 413; bytes: number } | { status: 200; file: string; cleanup: () => Promise<void> };

const SHA_RE = /^[0-9a-f]{40,64}$/;

/**
 * The endpoint's half: a bundle of its inbox for a caller that has `have`.
 *
 *  - no commit yet, or `have` is the newest: nothing (204);
 *  - `have` an ancestor of the newest commit: only the newer commits;
 *  - otherwise (no `have`, an unknown one, a rewritten history): the whole
 *    history. The caller checks the bundle with `git bundle verify`, which
 *    fails when the commits a partial bundle builds on are missing there.
 */
export async function inboxBundle(
  inboxDir: string,
  have: string | undefined,
  maxBytes: number = BUNDLE_MAX_BYTES,
): Promise<InboxBundle> {
  const git = (args: string[]) =>
    run("git", ["-C", inboxDir, "-c", "core.hooksPath=/dev/null", ...args], {
      encoding: "utf8",
    });
  const head = await git(["rev-parse", "--verify", "-q", "HEAD^{commit}"])
    .then((r) => r.stdout.trim())
    .catch(() => "");
  if (!head || head === have) return { status: 204 };
  let base: string | undefined;
  if (have !== undefined && SHA_RE.test(have)) {
    const ancestor = await git(["merge-base", "--is-ancestor", have, "HEAD"])
      .then(() => true)
      .catch(() => false);
    if (ancestor) base = have;
  }
  const dir = await mkdtemp(join(tmpdir(), "taflux-bundle-"));
  const cleanup = () => rm(dir, { recursive: true, force: true });
  const file = join(dir, "inbox.bundle");
  try {
    await git(["bundle", "create", file, "HEAD", ...(base ? [`^${base}`] : [])]);
  } catch (err) {
    await cleanup();
    // HEAD moved back onto `have` between the two calls: nothing new.
    if (/empty bundle/i.test(String((err as { stderr?: unknown }).stderr ?? err))) {
      return { status: 204 };
    }
    throw err;
  }
  const bytes = (await stat(file)).size;
  if (bytes > maxBytes) {
    await cleanup();
    return { status: 413, bytes };
  }
  return { status: 200, file, cleanup };
}

/**
 * The editor backend's half of the download: asks for the commits after
 * `have` and writes the bundle to `dest`. "none" when the endpoint has
 * nothing new. Throws on any other answer, on a timeout and above
 * `maxBytes`; the takeover logs it and tries again next round.
 */
export async function downloadInboxBundle(
  url: string,
  token: string,
  have: string | undefined,
  dest: string,
  maxBytes: number = BUNDLE_MAX_BYTES,
): Promise<"none" | "bundle"> {
  const u = new URL(url);
  if (have) u.searchParams.set("have", have);
  const res = await fetch(u, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(BUNDLE_TIMEOUT_MS),
  });
  if (res.status === 204) return "none";
  if (res.status !== 200 || !res.body) {
    throw new Error(`inbox bundle from ${u.origin}: status ${res.status}`);
  }
  const announced = Number(res.headers.get("content-length") ?? "0");
  if (announced > maxBytes) {
    await res.body.cancel();
    throw new Error(`inbox bundle from ${u.origin}: ${announced} bytes, above the limit`);
  }
  const out = await open(dest, "w");
  let bytes = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        throw new Error(`inbox bundle from ${u.origin}: above ${maxBytes} bytes`);
      }
      await out.write(chunk);
    }
  } catch (err) {
    await out.close();
    await rm(dest, { force: true });
    throw err;
  }
  await out.close();
  return "bundle";
}

/**
 * `TAFLUX_COUNT_REQUESTS_<NAME>`: where the endpoint of a filtering space
 * writes its count requests (Entscheid 24). Either a file readable from
 * here (Compose on one host), e.g.
 * /bundle/.taflux/audit/count-requests.jsonl, or the endpoint's
 * `GET /counts/requests` on a host of its own (ADR 0083), then with
 * `TAFLUX_INBOX_TOKEN_<NAME>`. A space without it gets no counts: its
 * endpoint waits 2 s and reports «not checked».
 */
export function countSourceSettings(
  names: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): { space: string; requestFile: string; token?: string }[] {
  const out: { space: string; requestFile: string; token?: string }[] = [];
  for (const name of names) {
    const upper = name.toUpperCase().replace(/[^A-Z0-9]/g, "_");
    const key = `TAFLUX_COUNT_REQUESTS_${upper}`;
    const file = env[key]?.trim();
    if (!file) continue;
    if (!isRemoteSource(file)) {
      out.push({ space: name, requestFile: file });
      continue;
    }
    // Fail-closed: an address without TLS to another host, or without a
    // token, refuses the start instead of sending in the clear or unasked.
    assertRemoteSource(file, key);
    const token = requireToken(
      env[`TAFLUX_INBOX_TOKEN_${upper}`],
      `TAFLUX_INBOX_TOKEN_${upper}`,
      `${key} as an address`,
    );
    out.push({ space: name, requestFile: file, token });
  }
  return out;
}
