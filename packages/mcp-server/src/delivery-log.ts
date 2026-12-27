import { constants, realpathSync, statSync } from "node:fs";
import { access, appendFile, readdir, rm } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { Encrypter } from "age-encryption";

import type { OperationalNoticeRecorder } from "./operational-notices.js";

/**
 * The encrypted log of the sections an agent received (ADR 0113).
 *
 * WHO writes: the agent endpoint of the most closed trust space, one line per
 * answer that contains a section. WHAT: `DeliveryEntry`, never the query and
 * no title, text or path. WHERE: one file per day in a folder of its own,
 * each line one encrypted message (`age`, base64), so every line opens by
 * itself. WHO reads: nobody here. taflux knows the public key only.
 *
 * Deleted after `days`, also when nothing is recorded any more.
 */

export const DELIVERY_LOG_DAYS_DEFAULT = 90;
const DAYS_MAX = 3650;
const PRUNE_CHECK_EVERY_MS = 60 * 60_000;
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.log$/;

/** One line, before it is encrypted. */
export interface DeliveryEntry {
  at: string;
  /** The trust space of the endpoint. */
  endpoint: string;
  /** The program that asked. */
  client?: string;
  /** Who says so: `idp` in the person's token, or the program itself, which is no proof. */
  client_by?: "idp" | "self";
  /** The person the agent acts for, by her id from the sign-in. */
  person?: string;
  /** Sections whose text or summary was in the answer. */
  text: string[];
  /** Sections of which only the title was. */
  title: string[];
}

export interface DeliveryLogPort {
  append(entry: DeliveryEntry): Promise<void>;
}

export interface DeliveryLogSettings {
  dir: string;
  /** Public keys; empty: nothing is recorded, old files are still deleted. */
  keys: string[];
  days: number;
}

/**
 * Reads TAFLUX_DELIVERY_LOG_*. Throws on anything half or wrong, so the
 * endpoint does not start: an operator must not believe it records.
 * No message repeats a key: somebody may have entered the private one.
 */
export function readDeliveryLogSettings(env: NodeJS.ProcessEnv): DeliveryLogSettings | undefined {
  const get = (k: string): string => (env[k] ?? "").trim();
  const dir = get("TAFLUX_DELIVERY_LOG_DIR");
  const keys = get("TAFLUX_DELIVERY_LOG_KEYS")
    .split(/[\s,]+/)
    .filter((k) => k !== "");
  if (dir === "") {
    if (keys.length === 0) return undefined;
    throw new Error("TAFLUX_DELIVERY_LOG_KEYS needs TAFLUX_DELIVERY_LOG_DIR. Refusing to start.");
  }
  if (!isAbsolute(dir)) {
    throw new Error(`TAFLUX_DELIVERY_LOG_DIR must be an absolute path, not "${dir}". Refusing to start.`);
  }
  for (const [i, key] of keys.entries()) {
    if (/^AGE-(SECRET-KEY|PLUGIN)/i.test(key)) {
      throw new Error(
        `TAFLUX_DELIVERY_LOG_KEYS holds a private key (number ${i + 1}). taflux must not know it: make a new ` +
          "pair, and enter only the public key (age1…). Refusing to start.",
      );
    }
    try {
      new Encrypter().addRecipient(key);
    } catch {
      throw new Error(
        `TAFLUX_DELIVERY_LOG_KEYS: number ${i + 1} is no public key of age (age1…, from age-keygen). ` +
          "Refusing to start.",
      );
    }
  }
  const raw = get("TAFLUX_DELIVERY_LOG_DAYS");
  const days = raw === "" ? DELIVERY_LOG_DAYS_DEFAULT : Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > DAYS_MAX) {
    throw new Error(`TAFLUX_DELIVERY_LOG_DAYS must be a whole number 1–${DAYS_MAX}, not "${raw}". Refusing to start.`);
  }
  return { dir, keys, days };
}

/**
 * The folder exists and lies outside the knowledge base, links resolved: the
 * normal backup takes the whole knowledge base, and would keep the log
 * longer than its period.
 */
export async function assertDeliveryLogFolder(dir: string, bundleRoot: string): Promise<void> {
  let real: string;
  try {
    real = realpathSync(dir);
    if (!statSync(real).isDirectory()) throw new Error("not a folder");
    await access(real, constants.W_OK | constants.X_OK);
  } catch {
    throw new Error(`TAFLUX_DELIVERY_LOG_DIR "${dir}" is no folder taflux can write to. Refusing to start.`);
  }
  const rel = relative(realpathSync(bundleRoot), real);
  if (rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))) {
    throw new Error(
      `TAFLUX_DELIVERY_LOG_DIR "${dir}" lies in the knowledge base: its backup would keep the log beyond the ` +
        "period. Refusing to start.",
    );
  }
}

/** The first day that is still kept. */
export function deliveryLogCutoff(now: number, days: number): string {
  return new Date(now - days * 24 * 60 * 60_000).toISOString().slice(0, 10);
}

export class FileDeliveryLog implements DeliveryLogPort {
  private readonly encrypter = new Encrypter();
  /**
   * The next line starts on a new one: a write that was cut off (full disk,
   * crash) must not take the line after it along. An empty line is harmless.
   */
  private breakFirst = true;
  private failing = false;
  private pruned = "";
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly settings: DeliveryLogSettings,
    private readonly notices: Pick<OperationalNoticeRecorder, "note">,
    private readonly now: () => number = Date.now,
    private readonly report: (line: string) => void = (l) => console.error(l),
  ) {
    for (const key of settings.keys) this.encrypter.addRecipient(key);
  }

  /** Whether anything is recorded; without a key only old files are deleted. */
  get records(): boolean {
    return this.settings.keys.length > 0;
  }

  /** Deletes what is too old now, and from then on once a day. */
  async start(): Promise<void> {
    await this.prune();
    this.timer ??= setInterval(() => void this.prune(), PRUNE_CHECK_EVERY_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Never throws: the answer goes out in any case, and the admins get a notice. */
  async append(entry: DeliveryEntry): Promise<void> {
    if (!this.records) return;
    try {
      const line = Buffer.from(await this.encrypter.encrypt(JSON.stringify(entry))).toString("base64");
      const lead = this.breakFirst ? "\n" : "";
      this.breakFirst = true;
      // One O_APPEND write per line, as in the audit log (audit.ts).
      await appendFile(join(this.settings.dir, `${entry.at.slice(0, 10)}.log`), `${lead}${line}\n`, { mode: 0o600 });
      this.breakFirst = false;
      if (this.failing) this.report("taflux: the encrypted log records again");
      this.failing = false;
    } catch (err) {
      const code = codeOf(err);
      this.notices.note("ops_delivery_log_failed", { code });
      // Once per outage, not once per answer.
      if (!this.failing) this.report(`taflux: the encrypted log cannot be written (${code}); answers still go out`);
      this.failing = true;
    }
  }

  /** At most once a day; a day that failed is tried again within the hour. */
  async prune(): Promise<void> {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (this.pruned === today) return;
    const cutoff = deliveryLogCutoff(this.now(), this.settings.days);
    try {
      for (const name of await readdir(this.settings.dir)) {
        if (DAY_FILE.test(name) && name.slice(0, 10) < cutoff) {
          await rm(join(this.settings.dir, name), { force: true });
        }
      }
      this.pruned = today;
    } catch (err) {
      const code = codeOf(err);
      this.notices.note("ops_delivery_log_kept", { code });
      this.report(`taflux: old files of the encrypted log cannot be deleted (${code})`);
    }
  }
}

function codeOf(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" ? code : "error";
}
