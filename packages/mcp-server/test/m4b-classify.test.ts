import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { Server } from "node:http";

import { makeBundle, KUENDIGUNG_MD, type Bundle } from "./helpers.js";
import { createHttpApp } from "../src/http.js";

/**
 * `classify` as an HTTP endpoint (Milestone 4b, point 3): Git-free and
 * fail-closed.
 */

const NOTE = "internal/guidelines/kuendigung.md";

// Shared with the delivery and space tests (helpers.ts).
const MD = KUENDIGUNG_MD;

const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
---

## Trust spaces
`;

let bundle: Bundle;
let httpServer: Server;
let base: string;

interface ClassifyOut {
  classification: string;
  space: string;
  fail_closed: boolean;
}

async function listen(trustSpace?: string): Promise<void> {
  const app = createHttpApp({
    bundleRoot: bundle.root,
    author: { name: "t", email: "t@taflux.test" },
    actor: "agent",
    // Since ADR 0051 no endpoint runs without a known person.
    singlePerson: { id: "tester", name: "Tester", groups: [] },
    ...(trustSpace ? { trustSpace } : {}),
  });
  // Only 127.0.0.1, the address the requests go to. Listening on every
  // address, macOS can hand out a port another program holds on 127.0.0.1;
  // the request then reached that program (an HTTP/2 answer, seen
  // 2026-11-26 in `pnpm test:leak`).
  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, "127.0.0.1", () => {
      const addr = httpServer.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      base = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
}

async function classify(body: unknown, raw?: string): Promise<ClassifyOut> {
  const res = await fetch(`${base}/classify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
  return (await res.json()) as ClassifyOut;
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write(NOTE, MD);
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
});
afterEach(async () => {
  if (httpServer) await new Promise<void>((r) => httpServer.close(() => r()));
  await bundle.cleanup();
});

describe("POST /classify", () => {
  it("names the space a request belongs in", async () => {
    await listen("local");
    const secret = await classify({
      text: "Sondervereinbarung Kündigungsfrist zwölf Monaten",
    });
    expect(secret.classification).toBe("secret");
    expect(secret.space).toBe("local");
    expect(secret.fail_closed).toBe(false);

    // A request on a different topic altogether. Both sections of the note
    // above share the word "Kündigungsfrist", so a request about one of them
    // genuinely touches the other — that is level 1 being imprecise in the
    // safe direction, not a bug.
    const ordinary = await classify({
      text: "auth service client timeout tokens",
    });
    expect(ordinary.classification).toBe("internal");
    expect(ordinary.space).toBe("cloud");
  });

  it("answers about section ids too", async () => {
    await listen("local");
    expect((await classify({ section_ids: ["sec-c10001"] })).space).toBe(
      "cloud",
    );
    expect((await classify({ section_ids: ["sec-c10002"] })).space).toBe(
      "local",
    );
    expect(
      (await classify({ section_ids: ["sec-c10001", "sec-c10002"] })).space,
    ).toBe("local");
  });

  // Until 2026-11-20 the cloud endpoint answered too, by asking the index
  // service. It may no longer call into the closed area (Entscheid 24), and
  // its own index has already omitted the secret sections: it cannot see
  // what it is being asked about and would answer `public` with total
  // confidence. So it answers the most closed space, every time; a gate
  // asks the local endpoint.
  it("answers the most closed space at the endpoint of a filtering space", async () => {
    await listen("cloud");
    for (const body of [
      { section_ids: ["sec-c10002"] },
      { section_ids: ["sec-c10001"] },
      { text: "auth service client timeout tokens" },
    ]) {
      const out = await classify(body);
      expect(out.space).toBe("local");
      expect(out.classification).toBe("secret");
      expect(out.fail_closed).toBe(true);
    }
  });

  it("returns a level and a space name — never an id, count or title", async () => {
    await listen("local");
    const res = await fetch(`${base}/classify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Sondervereinbarung zwölf Monaten" }),
    });
    const body = await res.text();
    expect(Object.keys(JSON.parse(body) as object).sort()).toEqual([
      "classification",
      "fail_closed",
      "space",
    ]);
    expect(body).not.toContain("sec-c10002");
    expect(body).not.toContain("zwölf");
  });
});

describe("classify is fail-closed", () => {
  it("falls to the most closed space on an unreadable or empty request", async () => {
    await listen("cloud");
    for (const [body, raw] of [
      [{}, undefined],
      [{ text: "" }, undefined],
      [{ section_ids: [] }, undefined],
      [{ text: 42 }, undefined],
      [null, "null"],
      [null, "[1,2,3]"],
      [null, "{ not json"],
      [null, ""],
    ] as [unknown, string | undefined][]) {
      const out = await classify(body, raw);
      expect(out.space).toBe("local");
      expect(out.classification).toBe("secret");
      expect(out.fail_closed).toBe(true);
    }
  });

  it("falls closed on a section id the index has never seen", async () => {
    await listen("cloud");
    const out = await classify({ section_ids: ["sec-zzzzzz"] });
    expect(out.space).toBe("local");
    expect(out.fail_closed).toBe(true);
  });

  it("never routes to the open space by accident", async () => {
    // The property that matters, stated once: across every malformed shape we
    // can think of, `cloud` is not an answer.
    await listen("cloud");
    const shapes: unknown[] = [
      {},
      { text: null },
      { text: {} },
      { section_ids: "sec-c10001" },
      { section_ids: [null, 7] },
      { TEXT: "Kündigungsfrist" },
    ];
    for (const s of shapes) {
      expect((await classify(s)).space).toBe("local");
    }
  });
});

describe("classify touches no Git", () => {
  it("answers without invoking git once", async () => {
    // Proves git is never invoked, not just that the answer is right: a
    // stand-in git records every call to a file, which must not exist
    // afterwards.
    const bin = `${bundle.root}/.fakebin`;
    const witness = `${bundle.root}/.git-was-called`;
    const { mkdir, writeFile, chmod, access } =
      await import("node:fs/promises");
    await mkdir(bin, { recursive: true });
    await writeFile(
      `${bin}/git`,
      `#!/bin/sh\necho "$@" >> "${witness}"\nexit 97\n`,
    );
    await chmod(`${bin}/git`, 0o755);

    // The index service reads git to fill the databases (since 2026-11-20
    // in the test process too); that happens before the first request,
    // as in the deployment, where it runs in its own container. The claim
    // is about the request: answering it invokes no git.
    await listen("local");
    await classify({ text: "warm-up" });

    const savedPath = process.env["PATH"];
    process.env["PATH"] = bin;
    try {
      const out = await classify({ text: "Sondervereinbarung zwölf Monaten" });
      expect(out.classification).toBe("secret");
      expect(out.space).toBe("local");
      expect(out.fail_closed).toBe(false);

      let called: string | undefined;
      try {
        const { readFile } = await import("node:fs/promises");
        called = await readFile(witness, "utf8");
      } catch {
        called = undefined;
      }
      void access;
      expect(called).toBeUndefined();
    } finally {
      process.env["PATH"] = savedPath;
    }
  });
});

describe("classify without a policy document", () => {
  it("answers with the single default space", async () => {
    const plain = await makeBundle();
    try {
      await plain.write(NOTE, MD);
      await plain.git(["add", "-A"]);
      await plain.git(["commit", "-q", "-m", "seed"]);
      bundle = plain;
      await listen(undefined);
      const out = await classify({ text: "Sondervereinbarung zwölf Monaten" });
      expect(out.space).toBe("default");
      expect(out.classification).toBe("secret");
    } finally {
      // `bundle` was reassigned, so afterEach cleans this one up.
    }
  });
});
