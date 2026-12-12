import { describe, it, expect } from "vitest";
import {
  compactVerified,
  compactNoteVerified,
  NEWEST_HUMAN_KEPT,
  type VerifiedEntry,
} from "../src/index.js";
import { sec } from "./helpers.js";

// The rule of ADR 0082, without the gate. The gate's side is tested in
// gate.test.ts («verified keeps exactly the entries the fixed rule selects»).
const e = (by: string, at: string, hash = "sha256:a"): VerifiedEntry => ({
  by,
  at: `${at}T10:00:00Z`,
  hash,
});
const show = (list: readonly VerifiedEntry[]) =>
  list.map((v) => `${v.by} ${v.at.slice(0, 10)}`);

describe("the confirmation list keeps only what the fixed rule selects (ADR 0082)", () => {
  it("the example of the ADR: newest of each person, newest five, oldest, newest process entry", () => {
    const list = [
      e("human:reto", "2021-03-01"),
      e("human:anna", "2022-05-10"),
      e("human:reto", "2023-01-15"),
      e("human:beat", "2023-06-20"),
      e("human:reto", "2024-01-22"),
      e("human:carla", "2024-09-02"),
      e("human:reto", "2025-01-20"),
      e("process:nightly", "2025-02-01"),
      e("process:nightly", "2025-08-01"),
      e("human:anna", "2026-12-12"),
    ];
    expect(NEWEST_HUMAN_KEPT).toBe(5);
    expect(show(compactVerified(list))).toEqual([
      "human:reto 2021-03-01",
      "human:beat 2023-06-20",
      "human:reto 2024-01-22",
      "human:carla 2024-09-02",
      "human:reto 2025-01-20",
      "process:nightly 2025-08-01",
      "human:anna 2026-12-12",
    ]);
  });

  it("no time limit: a person's only entry stays however old, and the result does not change when applied again", () => {
    const list = [
      e("human:old", "2001-01-01"),
      e("human:first", "2000-01-01"),
      ...[1, 2, 3, 4, 5, 6].map((d) => e("human:many", `2026-01-0${d}`)),
    ];
    const once = compactVerified(list);
    expect(show(once)).toEqual([
      "human:old 2001-01-01",
      "human:first 2000-01-01",
      "human:many 2026-01-02",
      "human:many 2026-01-03",
      "human:many 2026-01-04",
      "human:many 2026-01-05",
      "human:many 2026-01-06",
    ]);
    // The gate recomputes the rule on the written list later; a second
    // pass that dropped more would make every later write refuse the file.
    expect(compactVerified(once)).toEqual(once);
  });

  it("order: by instant, not by position; at equal instants the later position is newer", () => {
    const list = [
      e("process:a", "2026-05-01"),
      e("process:b", "2026-01-01"),
      e("process:c", "2026-05-01"),
    ];
    expect(show(compactVerified(list))).toEqual(["process:c 2026-05-01"]);
  });

  it("an entry by neither human: nor process: stays, so the gate names it", () => {
    const list = [e("agent:x", "2026-01-01"), e("process:p", "2026-01-02")];
    expect(compactVerified(list)).toEqual(list);
  });

  it("every section of a note is compacted; a note with nothing to drop is returned as it is", () => {
    const long = [1, 2, 3, 4, 5, 6, 7].map((d) => e("human:eva", `2026-01-0${d}`));
    const note = {
      sections: [
        sec({ id: "sec-aaaaaa", verified: long }),
        sec({ id: "sec-bbbbbb", verified: long.slice(0, 2) }),
      ],
    };
    const out = compactNoteVerified(note);
    expect(show(out.sections[0]!.verified!)).toEqual(
      show([long[0]!, ...long.slice(2)]),
    );
    expect(out.sections[1]).toBe(note.sections[1]);
    const short = { sections: [note.sections[1]!] };
    expect(compactNoteVerified(short)).toBe(short);
  });
});
