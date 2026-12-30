/**
 * The identifiers of the demo's persons at an identity provider
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-ae346ec). taflux takes the provider's
 * `sub` as the identifier of a signed-in person; Rauthy chooses it at
 * random when it creates the person. A demo built with `human:thomas.wyss`
 * as author would then belong to someone else than the Thomas Wyss who
 * signs in, and every rule that asks who wrote a section (four eyes)
 * would compare two different persons.
 *
 * `taflux demo init --ids <file>` reads one line per person,
 * `<person of the demo>: <identifier>`, as written by
 * `docker/auth/rauthy/fill-demo.mjs --ids <file>`, and builds the demo with
 * those identifiers. Without the file the demo keeps the names of
 * `docker/dev/personen.yaml`, which is what Dev-Login signs in with.
 */
import { parse as parseYaml } from "yaml";

import type { Scenario } from "./scenario.js";

export class PersonIdsError extends Error {}

/**
 * All persons or none: a file that names only some would build a demo in
 * which some persons match the sign-in and others silently do not.
 *
 * `known`: persons of other sizes of the demo. The file may name them too,
 * because the identity provider may be filled for all sizes.
 */
export function readPersonIds(
  text: string,
  people: Scenario["people"],
  known: Scenario["people"] = people,
): Record<string, string> {
  const raw = (parseYaml(text) ?? {}) as Record<string, unknown>;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new PersonIdsError("the file is a list of «person: identifier» lines");
  }
  const out: Record<string, string> = {};
  const seen = new Map<string, string>();
  for (const [person, value] of Object.entries(raw)) {
    if (!people[person] && !known[person]) {
      throw new PersonIdsError(`"${person}" is no person of the demo`);
    }
    const id = typeof value === "string" ? value.trim() : "";
    // The identifier ends up in `human:<id>` in every header; a colon or a
    // space there would read as a different field.
    if (!/^[A-Za-z0-9._@-]+$/.test(id)) {
      throw new PersonIdsError(`"${person}": "${String(value)}" is no identifier`);
    }
    const other = seen.get(id);
    if (other) {
      throw new PersonIdsError(`"${person}" and "${other}" have the same identifier`);
    }
    seen.set(id, person);
    if (people[person]) out[person] = id;
  }
  const missing = Object.keys(people).filter((p) => !(p in out));
  if (missing.length) {
    throw new PersonIdsError(`no identifier for ${missing.join(", ")}`);
  }
  return out;
}
