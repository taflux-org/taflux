import { describe, expect, it } from "vitest";
import { withoutRepeats } from "../src/answer-data.js";
import { readConfig } from "../src/server.js";

/**
 * At the endpoints for agents, the data of an answer leaves out what its text
 * says (ADR 0136): some agent apps give the model both.
 */
const ADDRESS = { file: "a.md", section_id: "sec-aa0001", title: "A", url: "http://e/#/note/sec-aa0001" };
const TEXTS = { body: "TEXT", excerpt: { from: "whole", text: "TEXT" }, state: {}, depth: 2, length: 4, score: 0.1 };
const DECIDES = { checksum: "0123456789ab", precedence: [{ other: "b.md#sec-bb0001" }], precedence_not_here: {} };

describe("the data of an answer to an agent", () => {
  it("keeps the address, what decides and what is missing, and no text", () => {
    const rest = { left_out: [ADDRESS], words_nowhere: ["x"], omissions_checked: true };
    const of = { rel: "prev", of: { title: "A" } };
    expect(
      withoutRepeats("search_knowledge", {
        hits: [{ ...ADDRESS, ...TEXTS, ...DECIDES }],
        neighbours: [{ ...ADDRESS, ...TEXTS, ...of }],
        ...rest,
      }),
    ).toEqual({ hits: [{ ...ADDRESS, ...DECIDES }], neighbours: [{ ...ADDRESS, ...of }], ...rest });
    expect(
      withoutRepeats("read_sections", { sections: [{ ...ADDRESS, ...TEXTS, edges: [{}], truncated: true }], ...rest }),
    ).toEqual({ sections: [{ ...ADDRESS, truncated: true }], ...rest });
  });

  it("leaves the other tools alone", () => {
    const data = { hits: [{ body: "TEXT" }] };
    expect(withoutRepeats("list_notes", data)).toBe(data);
  });

  it("applies to every agent unless `full` is set, and never to the editor", () => {
    const env = {
      TAFLUX_BUNDLE_ROOT: "/b",
      TAFLUX_GIT_AUTHOR_NAME: "t",
      TAFLUX_GIT_AUTHOR_EMAIL: "t@t",
      TAFLUX_SINGLE_PERSON_ID: "laura",
      TAFLUX_SINGLE_PERSON_NAME: "Laura",
      TAFLUX_SINGLE_PERSON_GROUPS: "admin",
    };
    expect(readConfig({ ...env, TAFLUX_ACTOR: "agent" }).shortData).toBe(true);
    expect(readConfig(env).shortData).toBe(true);
    expect(readConfig({ ...env, TAFLUX_ANSWER_DATA: "full" }).shortData).toBeUndefined();
    expect(() => readConfig({ ...env, TAFLUX_ANSWER_DATA: "all" })).toThrow(/TAFLUX_ANSWER_DATA/);
    expect(readConfig({ ...env, TAFLUX_ACTOR: "human" }).shortData).toBeUndefined();
  });
});
