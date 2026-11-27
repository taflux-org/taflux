import { createServer } from "node:net";

import { describe, it, expect } from "vitest";

import { makeBundle } from "./helpers.js";
import { startHttpServer } from "../src/http.js";

/**
 * Before 2026-11-17 the server printed «listening on :8848» before the
 * port was open; a taken port then crashed after that message. Now the
 * start waits for the port and names a taken one.
 */
describe("opening the port", () => {
  it("resolves once open; a taken port is named, with how to find who has it", async () => {
    const bundle = await makeBundle();
    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(0, () => r()));
    const addr = blocker.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    try {
      await expect(
        startHttpServer({
          bundleRoot: bundle.root,
          author: { name: "t", email: "t@taflux.test" },
          actor: "human",
          singlePerson: { id: "tester", name: "Tester", groups: [] },
          port,
        }),
      ).rejects.toThrow(new RegExp(`port ${port} is already in use.*lsof`));
      await new Promise<void>((r) => blocker.close(() => r()));
      const started = await startHttpServer({
        bundleRoot: bundle.root,
        author: { name: "t", email: "t@taflux.test" },
        actor: "human",
        singlePerson: { id: "tester", name: "Tester", groups: [] },
        port,
      });
      started.close();
    } finally {
      await bundle.cleanup();
    }
  });
});
