import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { authorize, type PolicyInput } from "../src/index.js";

/**
 * The decision point as a table (ADR 0021, docs/entwurf/authorize.md):
 * every case is a data file under `policy-cases/`, input → expected
 * decision, readable without TypeScript, and meant to run unchanged against
 * a Rego version should taflux ever use OPA.
 *
 * Each rule appears with both sides: the case it refuses and the case next
 * to it that it lets through.
 */
const dir = join(import.meta.dirname, "policy-cases");

interface Case {
  name: string;
  input: PolicyInput;
  expect: { allow: boolean; reason?: string; params?: Record<string, string> };
}

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const cases = JSON.parse(readFileSync(join(dir, file), "utf8")) as Case[];
  describe(file, () => {
    it("has cases", () => expect(cases.length).toBeGreaterThan(0));
    for (const c of cases) {
      it(c.name, () => {
        const d = authorize(c.input);
        expect(d.allow).toBe(c.expect.allow);
        if (!d.allow) {
          expect(d.reason).toBe(c.expect.reason);
          if (c.expect.params) expect(d.params).toEqual(c.expect.params);
        }
      });
    }
  });
}

it("an unknown kind of action is refused (deny by default)", () => {
  const d = authorize({ action: { kind: "delete_all" } } as unknown as PolicyInput);
  expect(d).toMatchObject({ allow: false, reason: "policy_unknown_action" });
});
