import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, it, expect } from "vitest";

import { loadPeople } from "../src/auth/dev-login.js";

/**
 * The Keycloak realm for trying things out (compose.auth.yaml) holds the
 * same persons and groups as the Dev-Login list (docker/dev/personen.yaml).
 * Otherwise a person would see one thing with Dev-Login and another with
 * Keycloak, and nobody would notice. Change both together.
 */

const root = (p: string): string =>
  fileURLToPath(new URL(`../../../${p}`, import.meta.url));

interface RealmUser {
  id?: string;
  username: string;
  firstName: string;
  lastName: string;
  groups: string[];
}

describe("the Keycloak realm matches the list of persons", () => {
  it("same persons, same names, same groups (without Keycloak's slash)", async () => {
    const people = await loadPeople(root("docker/dev/personen.yaml"));
    const realm = JSON.parse(
      await readFile(root("docker/auth/keycloak/taflux-realm.json"), "utf8"),
    ) as { users: RealmUser[]; groups: { name: string }[] };
    expect(
      realm.users.map((u) => ({
        id: u.username,
        name: `${u.firstName} ${u.lastName}`,
        groups: u.groups.map((g) => g.replace(/^\//, "")),
      })),
    ).toEqual(
      people.map((p) => ({ id: p.id, name: p.name, groups: p.groups })),
    );
    expect(realm.groups.map((g) => g.name).sort()).toEqual(
      [...new Set(people.flatMap((p) => p.groups))].sort(),
    );
  });

  // Keycloak signs a person in with her user id as `sub`, and taflux takes
  // `sub` as the person. The demo is written with the ids of the list
  // (`human:thomas.wyss`); with an id of Keycloak's choosing, the author of
  // a section and the person signed in would be two different persons, and
  // four eyes would not hold (docs/entwurf/demo-ausbau.md#tfx-ae346ec).
  it("each person's Keycloak id is her id in the list", async () => {
    const realm = JSON.parse(
      await readFile(root("docker/auth/keycloak/taflux-realm.json"), "utf8"),
    ) as { users: RealmUser[] };
    expect(realm.users.map((u) => u.id)).toEqual(realm.users.map((u) => u.username));
  });
});
