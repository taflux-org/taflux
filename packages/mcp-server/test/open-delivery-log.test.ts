import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Encrypter, generateX25519Identity, identityToRecipient } from "age-encryption";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DeliveryEntry, FileDeliveryLog } from "../src/delivery-log.js";

/**
 * scripts/open-delivery-log.sh, which opens the encrypted log outside
 * taflux (ADR 0113), on files the server wrote. `age` is a small stand-in
 * that decrypts with the package age-encryption, so the test also runs on a
 * computer without the program and is never skipped.
 */

const SCRIPT = join(import.meta.dirname, "..", "..", "..", "scripts", "open-delivery-log.sh");
let home: string;
let logs: string;
let keyFile: string;
let recipient: string;

beforeEach(async () => {
  // A space in the path: a USB stick may well have one.
  home = join(mkdtempSync(join(tmpdir(), "taflux-open-")), "a key");
  logs = join(home, "log");
  mkdirSync(join(home, "bin"), { recursive: true });
  mkdirSync(logs);
  const identity = await generateX25519Identity();
  recipient = await identityToRecipient(identity);
  keyFile = join(home, "key.txt");
  writeFileSync(keyFile, `# created: today\n${identity}\n`);
  const age = pathToFileURL(createRequire(import.meta.url).resolve("age-encryption")).href;
  writeFileSync(
    join(home, "bin", "age.mjs"),
    `import { readFileSync } from "node:fs"; import { Decrypter } from ${JSON.stringify(age)};
     const [, , d, i, file] = process.argv; if (d !== "-d" || i !== "-i") process.exit(9);
     const dec = new Decrypter();
     dec.addIdentity(readFileSync(file, "utf8").split("\\n").find((l) => l.startsWith("AGE-")));
     process.stdout.write(await dec.decrypt(readFileSync(0)));`,
  );
  writeFileSync(join(home, "bin", "age"), `#!/bin/bash\nexec "${process.execPath}" "$(dirname "$0")/age.mjs" "$@"\n`);
  chmodSync(join(home, "bin", "age"), 0o755);
});
afterEach(() => rmSync(join(home, ".."), { recursive: true, force: true }));

const open = (...args: string[]) => {
  const r = spawnSync("/bin/bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: { PATH: `${join(home, "bin")}:/usr/bin:/bin` },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const entry = (at: string): DeliveryEntry => ({
  at,
  endpoint: "local",
  person: "mmuster",
  text: ["sec-1111"],
  title: [],
});

async function record(...times: string[]): Promise<void> {
  const log = new FileDeliveryLog({ dir: logs, keys: [recipient], days: 90 }, { note: () => undefined });
  for (const t of times) await log.append(entry(t));
}

describe("scripts/open-delivery-log.sh", () => {
  it("prints every line of every day, oldest first, and leaves other files alone", async () => {
    const times = ["2026-05-02T09:00:00.000Z", "2026-05-01T09:00:00.000Z", "2026-05-01T10:00:00.000Z"];
    await record(...times);
    writeFileSync(join(logs, "readme"), "x");
    const r = open(keyFile, logs);
    expect(r).toMatchObject({ code: 0, err: "" });
    expect(
      r.out
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as DeliveryEntry),
    ).toEqual([times[1], times[2], times[0]].map((t) => entry(t as string)));
    expect(open(keyFile, join(logs, "2026-05-02.log")).out.trim().split("\n")).toHaveLength(1);
  });

  it("names a line it cannot open, opens the others, and ends with 1", async () => {
    await record("2026-05-01T09:00:00.000Z");
    const file = join(logs, "2026-05-01.log");
    const foreign = new Encrypter();
    foreign.addRecipient(await identityToRecipient(await generateX25519Identity()));
    const other = Buffer.from(await foreign.encrypt("{}")).toString("base64");
    // Cut off, for another key, and the last one without a line break.
    writeFileSync(file, `${readFileSync(file, "utf8")}YWdlLWVuY3J5\n${other}${readFileSync(file, "utf8").trimEnd()}`);
    const r = open(keyFile, logs);
    expect(r.code).toBe(1);
    expect(r.out.trim().split("\n")).toHaveLength(2);
    expect(r.err).toMatch(/line 3\n.*line 4\n2 line\(s\)/s);
  });

  it("refuses without a key, without a file, and with nothing to open", () => {
    expect(open()).toMatchObject({ code: 2 });
    expect(open(join(home, "no-key"), logs)).toMatchObject({ code: 2, out: "" });
    expect(open(keyFile, join(home, "nowhere")).err).toMatch(/Not found/);
    expect(open(keyFile, logs).err).toMatch(/No day file/);
  });
});
