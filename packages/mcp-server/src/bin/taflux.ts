#!/usr/bin/env node
import { main as exportMain } from "./export-okf.js";
import { main as demoMain } from "./demo.js";
import { loadPeople, signDevToken } from "../auth/dev-login.js";

/**
 * `taflux`: one entry point for the repository tools.
 *
 *   taflux export --bundle <path> --space <space> --out <dir> [--plain]
 *   taflux demo init [<dir>] [--force]
 *   taflux demo init --from <git-url> [<dir>]
 *   taflux dev-token <person-id>
 *
 * `taflux-export` and `taflux-expire-quarantine` remain as their own binaries;
 * `taflux-migrate` is gone with the sidecar (there is nothing to migrate,
 * ADR 0068, point 13).
 */
export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd === "export") return exportMain(rest);
  if (cmd === "demo") return demoMain(rest);
  if (cmd === "dev-token") return devTokenMain(rest);
  process.stderr.write(
    `taflux — repository tools\n\n` +
      `  taflux export --bundle <path> --space <space> --out <dir> [--plain]\n` +
      `  taflux demo init [<dir>] [--force]\n` +
      `  taflux demo init --from <git-url> [<dir>]\n` +
      `  taflux dev-token <person-id>\n`,
  );
  return cmd === "-h" || cmd === "--help" ? 0 : 2;
}

/**
 * `taflux dev-token <id>`: prints a Dev-Login token for an agent app
 * (`Authorization: Bearer <token>`). Needs the same TAFLUX_DEV_SECRET and
 * TAFLUX_DEV_PEOPLE as the endpoints; refuses an id that is not on the list,
 * so a typo does not produce a token that is refused later.
 */
async function devTokenMain(args: string[]): Promise<number> {
  const id = args[0];
  const secret = process.env["TAFLUX_DEV_SECRET"] ?? "";
  const peopleFile = process.env["TAFLUX_DEV_PEOPLE"] ?? "";
  if (!id || secret.length < 32 || peopleFile === "") {
    process.stderr.write(
      "taflux dev-token <person-id>\n" +
        "needs TAFLUX_DEV_SECRET (at least 32 characters) and " +
        "TAFLUX_DEV_PEOPLE (the list of persons).\n",
    );
    return 2;
  }
  const people = await loadPeople(peopleFile);
  if (!people.some((p) => p.id === id)) {
    process.stderr.write(`no person "${id}" in ${peopleFile}\n`);
    return 1;
  }
  process.stdout.write(`${signDevToken(secret, id)}\n`);
  return 0;
}

const invoked = process.argv[1] ?? "";
if (/(^|\/)taflux(\.js)?$/.test(invoked)) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
