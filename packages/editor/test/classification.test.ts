import { describe, it, expect } from "vitest";
import * as store from "@taflux/knowledge-store";

import { CLASSIFICATION_ORDER } from "../src/lib/classification.js";

/**
 * The editor keeps a copy of the classification scale (lib/classification.ts).
 * A level missing in the copy could not be chosen in the editor; a level in
 * another order would be shown in another order than the server ranks it.
 */
describe("the classification scale in the editor", () => {
  it("is the same list, in the same order, as in knowledge-store", () => {
    expect([...CLASSIFICATION_ORDER]).toEqual([...store.CLASSIFICATION_ORDER]);
  });
});
