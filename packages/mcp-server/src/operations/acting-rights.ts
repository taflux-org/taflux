import type { Actor, FileSystemPort, Person } from "@taflux/knowledge-store";

import { currentAttribution } from "../attribution.js";
import { readerView } from "../reader-circle.js";

/**
 * What the person of this call may do with a file that a tool reaches
 * WITHOUT naming it as an input: a file that refers to a moved note, a file
 * whose proposals a confirmation settles
 * (docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-06efa36, Grundsätze 1–3,
 * decided 2026-11-26).
 *
 * The checks at the tool boundary (`authorize`, roles.ts) see only the
 * inputs. Before this, such side files were read and written without any
 * check: a move rewrote links in bundles the mover could not read, and a
 * refusal named them.
 *
 * Without sign-in there are no roles (ADR 0014, point 7): then changing and
 * confirming follow reading. A file in no bundle, or a tree without
 * bundles, has no reader circle and no roles (reader-circle.ts).
 */
export interface ActingRights {
  /** The signed-in person, if any. */
  person: Person | undefined;
  mayRead(file: string): boolean;
  /** May read it and holds `maintainer` in its bundle. */
  mayChange(file: string): boolean;
  /** May read it and holds `confirmer` in its bundle. */
  mayConfirm(file: string): boolean;
}

export async function actingRights(
  fs: FileSystemPort,
  actor: Actor,
): Promise<ActingRights> {
  const person = currentAttribution()?.person;
  const view = await readerView(fs, person ?? actor);
  const holds = (file: string, role: "maintainer" | "confirmer"): boolean => {
    if (!view.mayReadFile(file)) return false;
    if (!person) return true;
    const bundle = view.map.bundleOf(file);
    if (!bundle) return true;
    return view.map.personHasRole(bundle.path, role, person);
  };
  return {
    person,
    mayRead: (file) => view.mayReadFile(file),
    mayChange: (file) => holds(file, "maintainer"),
    mayConfirm: (file) => holds(file, "confirmer"),
  };
}

/**
 * Splits places (`path#sec-…`) into those the person may read, to be named,
 * and the number of the others, to be counted (Grundsatz 1; as ADR 0017 and
 * ADR 0036). A place whose file cannot be read is never named.
 */
export function splitByReadable(
  places: readonly string[],
  mayRead: (file: string) => boolean,
): { named: string[]; hidden: number } {
  const named: string[] = [];
  let hidden = 0;
  for (const p of places) {
    const file = p.includes("#") ? p.slice(0, p.indexOf("#")) : p;
    if (mayRead(file)) named.push(p);
    else hidden++;
  }
  return { named, hidden };
}
