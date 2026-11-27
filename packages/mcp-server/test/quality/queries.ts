import type { QueryExplainCandidate } from "@taflux/retrieval";

/**
 * The requests of the test searches (Übergabe 2026-11-26 §2.1, point 3;
 * decided 2026-11-26: a list of right sections per request, the place of
 * the best of them counts). Checked against the text in
 * `demo/gross/` when written; a change to that text can move a section,
 * and then the table shows «–» for it.
 */
export interface ExpectedSection {
  /** Path from the repository root, as the demo writes it. */
  file: string;
  /** Heading of the section; absent: any section of the file. */
  title?: string;
  /** Short name in the table (watched sections only). */
  label?: string;
}

export interface QualityQuery {
  kind:
    | "wörtlich"
    | "anderes Wort"
    | "Frage"
    | "mehrere Bundles"
    | "andere Sprache"
    | "nichts passt"
    | "ähnlich, falsch"
    | "mehrdeutig";
  text: string;
  /** Right sections; empty: nothing in the demo answers the request. */
  expected: ExpectedSection[];
  /** Further sections whose place the table shows («Hinweis»). */
  watch?: ExpectedSection[];
}

export function isExpected(
  expected: readonly ExpectedSection[],
  c: Pick<QueryExplainCandidate, "file" | "title">,
): boolean {
  return expected.some((e) => e.file === c.file && (e.title === undefined || e.title === c.title));
}

const FERIEN = { file: "personal/ferien-und-arbeitszeit.md", title: "Ferienanspruch" };
const KRANKHEIT = { file: "personal/ferien-und-arbeitszeit.md", title: "Krankheit" };
const FLUCHTWEG_LAENGE = { file: "brandschutz/fluchtwege.md", title: "Länge der Fluchtwege" };

export const QUERIES: readonly QualityQuery[] = [
  { kind: "wörtlich", text: "Ferienanspruch", expected: [FERIEN] },
  { kind: "wörtlich", text: "Asbest", expected: [{ file: "arbeitssicherheit/gefahrstoffe.md", title: "Asbest" }] },
  { kind: "wörtlich", text: "BS-1 2024", expected: [{ file: "normen/brandschutznorm.md", title: "Rauch- und Wärmeabzug" }] },
  // The known case (entwurf suche-nach-bedeutung-im-editor §8.1). Unpaid
  // leave and the leave balance answer «Urlaub» too (decided 2026-11-26);
  // the holiday entitlement's own place stays visible beside them.
  {
    kind: "anderes Wort",
    text: "Urlaub",
    expected: [
      FERIEN,
      { file: "personal/ferien-und-arbeitszeit.md", title: "Unbezahlter Urlaub" },
      { file: "administration/ferien.md", title: "Ferienguthaben" },
    ],
    watch: [{ ...FERIEN, label: "Ferienanspruch" }],
  },
  { kind: "anderes Wort", text: "Lohn", expected: [{ file: "personal/loehne.md" }] },
  // «Kündigung» stands nowhere in personal/ or it/; both speak of leaving.
  {
    kind: "anderes Wort",
    text: "Kündigung",
    expected: [
      { file: "it/zugaenge.md", title: "Austritt" },
      { file: "personal/personaldossiers.md", title: "Aufbewahrung" },
    ],
  },
  { kind: "anderes Wort", text: "von zu Hause arbeiten", expected: [{ file: "personal/homeoffice.md" }] },
  // The standard and the sprinkler rule answer the length too; the width
  // does not (decided 2026-11-26).
  {
    kind: "Frage",
    text: "Wie lang darf ein Fluchtweg sein?",
    expected: [
      FLUCHTWEG_LAENGE,
      { file: "normen/fluchtwege-norm.md", title: "Fluchtweglänge" },
      { file: "brandschutz/sprinkler.md", title: "Sprinkler und Fluchtweglänge" },
    ],
  },
  {
    kind: "Frage",
    text: "Was tun nach einem Unfall auf der Baustelle?",
    expected: [{ file: "arbeitssicherheit/notfall.md" }, { file: "arbeitssicherheit/unfallmeldung.md" }],
  },
  { kind: "Frage", text: "Wann stellen wir Rechnung?", expected: [{ file: "finanzen/rechnungsstellung.md", title: "Wann wir abrechnen" }] },
  // The four-eyes rule is about calculations; plans have their own section,
  // and «Ausführung» says every plan is checked before it leaves (added
  // 2026-11-26). «Wer prüft» in pruefung-statik.md is about calculations:
  // not right.
  {
    kind: "Frage",
    text: "Wer prüft Pläne vor dem Versand?",
    expected: [
      { file: "grundlagen/pruefung-statik.md", title: "Prüfung von Plänen" },
      { file: "grundlagen/projektablauf.md", title: "Vier-Augen-Prinzip" },
      { file: "grundlagen/projektablauf.md", title: "Ausführung" },
    ],
  },
  { kind: "Frage", text: "Wer bezahlt meine Weiterbildung?", expected: [{ file: "personal/weiterbildung.md" }] },
  // The office's rule should come before the project; the project's place
  // is shown beside it.
  {
    kind: "mehrere Bundles",
    text: "Entrauchung Tiefgarage",
    expected: [
      { file: "brandschutz/entrauchung.md", title: "Entrauchung von Einstellhallen" },
      { file: "brandschutz/tiefgaragen.md" },
    ],
    watch: [{ file: "projekte/bahnhofplatz-ost/entrauchung.md", label: "Bahnhofplatz Ost" }],
  },
  {
    kind: "mehrere Bundles",
    text: "Fluchtweglänge 2. UG",
    // The management's risk list names the same 40 m in the 2nd basement
    // of Rietli (added 2026-11-26).
    expected: [
      { file: "projekte/rietli/fluchtwege.md", title: "Fluchtweglänge im 2. UG" },
      { file: "geschaeftsleitung/risiken.md", title: "Fluchtwege Rietli" },
    ],
  },
  { kind: "andere Sprache", text: "escape route length", expected: [FLUCHTWEG_LAENGE] },
  // 16–18: what noise scores; the most important rows for the bound.
  { kind: "nichts passt", text: "Pizza bestellen", expected: [] },
  { kind: "nichts passt", text: "Aktienkurs", expected: [] },
  // Must not find «Ferien».
  { kind: "ähnlich, falsch", text: "Ferienwohnung am Meer mieten", expected: [] },
  // 19–25, added after the first run (decided 2026-11-26). «Gehalt» stands
  // nowhere in loehne.md; «krankgeschrieben» nowhere in the demo.
  { kind: "anderes Wort", text: "Gehalt", expected: [{ file: "personal/loehne.md" }] },
  { kind: "anderes Wort", text: "krankgeschrieben", expected: [KRANKHEIT] },
  { kind: "Frage", text: "Wo melde ich mich, wenn ich krank bin?", expected: [KRANKHEIT] },
  // More noise: with only three rows, the bound for noise stood on too few
  // values. No «Kaffee» in the demo.
  { kind: "nichts passt", text: "Kaffeemaschine entkalken", expected: [] },
  { kind: "nichts passt", text: "Wetter morgen", expected: [] },
  // Must not find «Feiertage».
  { kind: "ähnlich, falsch", text: "Feuerwerk am Nationalfeiertag", expected: [] },
  // Must not find «Ferien».
  { kind: "ähnlich, falsch", text: "Ferien in Italien buchen", expected: [] },
  // 26–30, added 2026-11-26 before the bound on the cosine counts
  // (docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-5d3e8b1): each
  // sounds like a topic of the demo (working hours, training, invoices,
  // illness, escape routes) but asks something the demo does not answer.
  { kind: "ähnlich, falsch", text: "Ruhezeiten für Berufschauffeure", expected: [] },
  { kind: "ähnlich, falsch", text: "Kurs für die Hundeschule", expected: [] },
  // Meant as wrong, but the words carry the meaning of the hit: splitting
  // an invoice («Teilzahlungen bei Phasen»), and escape routes in a large
  // room («Fluchtwege in Hallen»). Counted apart since 2026-11-26, so they
  // do not decide a bound for wrong hits.
  { kind: "mehrdeutig", text: "Rechnung beim Abendessen aufteilen", expected: [] },
  { kind: "ähnlich, falsch", text: "Krankenkasse wechseln", expected: [] },
  { kind: "mehrdeutig", text: "Notausgang im Kino", expected: [] },
];
