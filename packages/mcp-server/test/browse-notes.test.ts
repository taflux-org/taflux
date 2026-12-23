import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Bundle, connectAs, makeBundle, noteText, REPO_MD } from "./helpers.js";

/**
 * `browse_notes` (ADR 0101): the notes of the editor's explorer, in a folder
 * or by name. Each rule with both sides: what must not come out, and that
 * what may come out does.
 */

type Res = { isError?: boolean; structuredContent?: Record<string, unknown> };
interface Browsed {
  notes: { file: string; title: string; own_title: boolean; sections: number; inbox?: true }[];
  total: number;
  below?: { notes: number; sections: number };
}

let bundle: Bundle;
let next = 0;

async function call(actor: "agent" | "human", args: Record<string, unknown>): Promise<Res> {
  const { client, close } = await connectAs(bundle.root, actor);
  try {
    return (await client.callTool({ name: "browse_notes", arguments: args })) as Res;
  } finally {
    await close();
  }
}
async function browse(args: Record<string, unknown>): Promise<Browsed> {
  const res = await call("human", args);
  expect(res.isError, JSON.stringify(res.structuredContent)).not.toBe(true);
  return res.structuredContent as unknown as Browsed;
}
const files = (b: Browsed): string[] => b.notes.map((n) => n.file);

/** A note with this many sections; without a title when it is null. */
function note(title: string | null, headings: string[]): string {
  const ids = headings.map(() => `sec-${(0xb00000 + next++).toString(16)}`);
  const text = noteText({
    title: title ?? "x",
    body: headings.map((h, i) => `## ${h} {#${ids[i]}}\n\nText.`).join("\n\n"),
    sections: ids.map((id) => ({ id })),
  });
  return title === null ? text.replace(/^title: .*\n/m, "") : text;
}

beforeEach(async () => {
  next = 0;
  bundle = await makeBundle();
  await bundle.write("schema/repo.md", REPO_MD);
  await bundle.write("wissen/.taflux.yaml", "bundle_id: bnd_0a0a0a\nreaders:\n  - everyone\n");
  // Read by a group nobody is in, the person asking included.
  await bundle.write("gesperrt/.taflux.yaml", "bundle_id: bnd_0c0c0c\nreaders:\n  - niemand\n");
  await bundle.write("wissen/regeln.md", note("Regeln", ["Eins", "Zwei"]));
  await bundle.write("wissen/lueftungstechnik/baustellenkontrollen.md", note("Rundgang", ["Ablauf"]));
  await bundle.write("wissen/lueftungstechnik/tief/kanal.md", note(null, ["Kontrolle der Kanäle", "Mass"]));
  await bundle.write("wissen/lueftungstechnik/a_b.md", note("Hundert % sicher", ["Eins"]));
  await bundle.write("wissen/inbox/kontrollblatt.md", note("Kontrollblatt", ["Neu"]));
  await bundle.write("gesperrt/kontrollen.md", note("Geheime Kontrollen", ["Geheim"]));
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "notes"]);
});
afterEach(async () => {
  await bundle.cleanup();
});

describe("the notes of a folder", () => {
  it("lists those directly in it, and counts what lies in it and below", async () => {
    const b = await browse({ folder: "wissen/lueftungstechnik" });
    expect(files(b)).toEqual(["wissen/lueftungstechnik/a_b.md", "wissen/lueftungstechnik/baustellenkontrollen.md"]);
    expect(b.total).toBe(2);
    expect(b.below).toEqual({ notes: 3, sections: 4 });
  });

  it("leaves the inbox out of the count, but lists it when asked, marked", async () => {
    expect((await browse({ folder: "wissen" })).below).toEqual({ notes: 4, sections: 6 });
    const inbox = await browse({ folder: "wissen/inbox" });
    expect(inbox.notes).toMatchObject([{ file: "wissen/inbox/kontrollblatt.md", inbox: true }]);
  });

  it("says whether a title is the note's own, and how many sections it has", async () => {
    const [kanal] = (await browse({ folder: "wissen/lueftungstechnik/tief" })).notes;
    expect(kanal).toMatchObject({ own_title: false, sections: 2 });
    const [regeln] = (await browse({ folder: "wissen" })).notes;
    expect(regeln).toEqual({ file: "wissen/regeln.md", title: "Regeln", own_title: true, sections: 2 });
  });

  it("answers for a bundle the person may not read as for a folder that does not exist", async () => {
    const strip = ({ notes, total, below }: Browsed) => ({ notes, total, below });
    const locked = strip(await browse({ folder: "gesperrt" }));
    expect(locked).toEqual(strip(await browse({ folder: "gibt-es-nicht" })));
    expect(locked).toEqual({ notes: [], total: 0, below: { notes: 0, sections: 0 } });
  });
});

describe("notes by name", () => {
  it("finds a part of the file name, wherever it stands; a name that begins with it first", async () => {
    // «baustellenkontrollen» has the word neither in its title nor in its
    // text: only the file name can find it.
    expect(files(await browse({ words: ["Kontro"] }))).toEqual([
      "wissen/inbox/kontrollblatt.md",
      "wissen/lueftungstechnik/baustellenkontrollen.md",
    ]);
    // A heading is no name: «Kontrolle der Kanäle» is for the search of the text.
    expect(files(await browse({ words: ["kanal"] }))).toEqual(["wissen/lueftungstechnik/tief/kanal.md"]);
  });

  it("never names a note of a bundle the person may not read, nor counts it", async () => {
    const b = await browse({ words: ["geheime"] });
    expect(b).toMatchObject({ notes: [], total: 0 });
    expect((await browse({ words: ["kontrollen"] })).total).toBe(1);
  });

  it("finds a name written without umlauts by the word with them, and the other way round", async () => {
    expect((await browse({ words: ["Lüftung"] })).total).toBe(3);
    expect((await browse({ words: ["lu\u0308ftung"] })).total).toBe(3);
    expect(files(await browse({ words: ["kanaele"] }))).toEqual([]);
  });

  it("wants every word, in the path or in the title", async () => {
    expect(files(await browse({ words: ["lüftung", "rundgang"] }))).toEqual([
      "wissen/lueftungstechnik/baustellenkontrollen.md",
    ]);
    expect((await browse({ words: ["lüftung", "regeln"] })).total).toBe(0);
  });

  it("takes %, _ and a backslash as they are, not as placeholders", async () => {
    expect(files(await browse({ words: ["%"] }))).toEqual(["wissen/lueftungstechnik/a_b.md"]);
    expect(files(await browse({ words: ["a_b"] }))).toEqual(["wissen/lueftungstechnik/a_b.md"]);
    expect((await browse({ words: ["\\"] })).total).toBe(0);
  });

  it("gives one page and the whole number, also past the end", async () => {
    const first = await browse({ words: ["wissen"], limit: 2 });
    expect([first.notes.length, first.total]).toEqual([2, 5]);
    const last = await browse({ words: ["wissen"], limit: 2, offset: 4 });
    expect([last.notes.length, last.total]).toEqual([1, 5]);
    const past = await browse({ words: ["wissen"], limit: 2, offset: 10 });
    expect([past.notes.length, past.total]).toEqual([0, 5]);
  });
});

describe("what is refused", () => {
  it("both, neither, or only blanks", async () => {
    for (const args of [{}, { folder: "wissen", words: ["a"] }, { words: [] }, { words: ["  "] }]) {
      expect((await call("human", args)).isError, JSON.stringify(args)).toBe(true);
    }
  });

  it("an agent", async () => {
    expect((await call("agent", { folder: "wissen" })).isError).toBe(true);
  });
});
