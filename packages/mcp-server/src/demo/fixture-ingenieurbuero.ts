/**
 * Demo «Ingenieurbüro» (docs/entwurf/demo-ingenieurbuero.md): Keller Graf
 * Ingenieure AG, ten persons (and Max Mustermann, who has a role only in
 * the large size), eight groups, seventeen bundles. A second
 * scenario beside the original demo (fixture.ts), played by the same
 * generator (generate.ts) through the regular write paths.
 *
 * What it shows (entwurf §7):
 *   1. Reto Brunner (projects C, D, E) finds «Entrauchung Tiefgarage» in
 *      `brandschutz` and in C, D, E — never in A or B, which say the same
 *      words.
 *   2. Martin Graf (management, no project) finds `brandschutz`, no project.
 *   3. `projekt-c` stands in D's readers, so Claudia Baumann finds D's
 *      notes (D shares a garage with C).
 *   4. Narrowing D's readers: Claudia no longer finds D's notes, and the
 *      edge from C's «Lüftung» to D's «Entrauchung» is left out for her,
 *      counted by type (ADR 0017); Reto Brunner (C and D) still sees it.
 *   8. Precedence (ADR 0018): D's smoke extraction contradicts the general
 *      rule, and the contradiction is resolved as an exception; E's roof
 *      rule states the general fall protection more precisely (a
 *      refinement, both hold). Whoever cannot read E sees that there is a
 *      more precise rule, not what it says.
 *   5. Nina Frei's agent writes «Fluchtwege Projekt E»: author Nina, marked
 *      `Taflux-Actor: agent`, not confirmed.
 *   7. Petra Schmid (administration) finds offers in `akquise`, nothing in
 *      `personal`, which says «Offerte» too.
 * Scenario 6 (who may confirm) needs `maintainers` (Meilenstein 5,
 * Schritt 4) and is not shown yet.
 *
 * Groups have no members here (`projekt-a: []`): with sign-in, membership
 * comes from the identity provider, by name. Without sign-in only the seven
 * `everyone` bundles are readable — this demo is meant for Dev-Login or
 * Rauthy.
 *
 * All names and contents are invented. «Normen» are short invented
 * summaries, never copied norm text (entwurf §8, decision 5).
 */
import type { Scenario, Step } from "./scenario.js";

export const KGI_PEOPLE: Scenario["people"] = {
  "andrea.keller": {
    name: "Andrea Keller",
    groups: ["geschaeftsleitung", "projekt-a"],
  },
  "martin.graf": { name: "Martin Graf", groups: ["geschaeftsleitung"] },
  "lukas.meier": { name: "Lukas Meier", groups: ["projekt-b", "projekt-c"] },
  "sandra.huber": {
    name: "Sandra Huber",
    groups: ["projekt-a", "projekt-b"],
  },
  "reto.brunner": {
    name: "Reto Brunner",
    groups: ["projekt-c", "projekt-d", "projekt-e"],
  },
  "nina.frei": { name: "Nina Frei", groups: ["projekt-a", "projekt-e"] },
  "fabian.roth": { name: "Fabian Roth", groups: ["projekt-d", "projekt-e"] },
  "claudia.baumann": {
    name: "Claudia Baumann",
    groups: ["projekt-b", "projekt-c"],
  },
  "thomas.wyss": { name: "Thomas Wyss", groups: ["sicherheit", "projekt-d"] },
  "petra.schmid": { name: "Petra Schmid", groups: ["administration"] },
  // Has a role only in the large size (bundle `fachwissen`); here, as in
  // the Dev-Login list, a person without a group (docs/entwurf/demo-ausbau.md#tfx-18da7e3).
  "demo-user-max-mustermann": { name: "Max Mustermann", groups: [] },
};

export const KGI_GROUPS = [
  "geschaeftsleitung",
  "administration",
  "sicherheit",
  "projekt-a",
  "projekt-b",
  "projekt-c",
  "projekt-d",
  "projekt-e",
] as const;

interface KgiBundle {
  readonly path: string;
  readonly id: string;
  readonly readers: readonly string[];
  /** Who may change knowledge here: role maintainer (ADR 0014; entwurf §5). */
  readonly maintainers: readonly string[];
  /** Who may confirm here, when not the maintainers. */
  readonly confirmers?: readonly string[];
}

/** The seventeen bundles of entwurf §5 (plus nothing else). */
export const KGI_BUNDLES = {
  grundlagen: {
    path: "grundlagen",
    id: "bnd_1c0001",
    readers: ["everyone"],
    maintainers: ["geschaeftsleitung"],
  },
  normen: {
    path: "normen",
    id: "bnd_1c0002",
    readers: ["everyone"],
    maintainers: ["geschaeftsleitung"],
    confirmers: ["geschaeftsleitung", "sicherheit"],
  },
  vorlagen: {
    path: "vorlagen",
    id: "bnd_1c0003",
    readers: ["everyone"],
    maintainers: ["administration"],
  },
  brandschutz: {
    path: "brandschutz",
    id: "bnd_1c0004",
    readers: ["everyone"],
    maintainers: ["sicherheit"],
    confirmers: ["sicherheit", "geschaeftsleitung"],
  },
  arbeitssicherheit: {
    path: "arbeitssicherheit",
    id: "bnd_1c0005",
    readers: ["everyone"],
    maintainers: ["sicherheit"],
    confirmers: ["sicherheit", "geschaeftsleitung"],
  },
  it: {
    path: "it",
    id: "bnd_1c0006",
    readers: ["everyone"],
    maintainers: ["administration"],
  },
  inbox: {
    path: "inbox",
    id: "bnd_1c0007",
    // The general inbox: only imports and quarantined notes without a
    // target (ADR 0013, point 3). Narrow on purpose.
    readers: ["administration", "geschaeftsleitung"],
    maintainers: ["administration"],
  },
  geschaeftsleitung: {
    path: "geschaeftsleitung",
    id: "bnd_1c0008",
    readers: ["geschaeftsleitung"],
    maintainers: ["geschaeftsleitung"],
  },
  personal: {
    path: "personal",
    id: "bnd_1c0009",
    readers: ["geschaeftsleitung"],
    maintainers: ["geschaeftsleitung"],
  },
  finanzen: {
    path: "finanzen",
    id: "bnd_1c000a",
    readers: ["geschaeftsleitung", "administration"],
    maintainers: ["geschaeftsleitung"],
  },
  administration: {
    path: "administration",
    id: "bnd_1c000b",
    readers: ["administration", "geschaeftsleitung"],
    maintainers: ["administration"],
  },
  akquise: {
    path: "akquise",
    id: "bnd_1c000c",
    readers: ["geschaeftsleitung", "administration"],
    maintainers: ["geschaeftsleitung"],
  },
  projektA: {
    path: "projekte/projekt-a",
    id: "bnd_1c00a1",
    readers: ["projekt-a"],
    maintainers: ["projekt-a"],
  },
  projektB: {
    path: "projekte/projekt-b",
    id: "bnd_1c00b1",
    readers: ["projekt-b"],
    maintainers: ["projekt-b"],
  },
  // C and D share a garage: `projekt-c` stands in D's readers (entwurf §5).

  projektC: {
    path: "projekte/projekt-c",
    id: "bnd_1c00c1",
    readers: ["projekt-c"],
    maintainers: ["projekt-c"],
  },
  projektD: {
    path: "projekte/projekt-d",
    id: "bnd_1c00d1",
    readers: ["projekt-d", "projekt-c"],
    maintainers: ["projekt-d"],
  },
  projektE: {
    path: "projekte/projekt-e",
    id: "bnd_1c00e1",
    readers: ["projekt-e"],
    maintainers: ["projekt-e"],
  },
} as const satisfies Record<string, KgiBundle>;

function manifest(b: KgiBundle): string {
  const lines = [`bundle_id: ${b.id}`, "readers:"];
  for (const r of b.readers) lines.push(`  - ${r}`);
  lines.push("maintainers:");
  for (const m of b.maintainers) lines.push(`  - ${m}`);
  if (b.confirmers?.length) {
    lines.push("confirmers:");
    for (const c of b.confirmers) lines.push(`  - ${c}`);
  }
  return `${lines.join("\n")}\n`;
}

export const KGI_SCAFFOLD = {
  ".gitignore": ".taflux/\n",
  "schema/repo.md": `---
type: schema
company: Keller Graf Ingenieure AG
admins: [administration]
quarantine_expiry_days: 14
quarantine_quota_per_client: 50
git_author: name
---

# Repository

Demo «Ingenieurbüro» von taflux (\`taflux demo init --scenario
ingenieurbuero\`). Alle Namen und Inhalte sind erfunden. In git stehen die
Personen mit Namen (\`git_author: name\`), damit man in der Vorführung sieht,
wer was geschrieben hat.
`,
  "schema/vocabulary.md": `---
type: schema
vocabulary:
  types:
    - type: policy
      default_tier: binding
      default_review_interval: 12M
      curation_cap: human_only
      description: Verbindliche Festlegung. Nur Menschen pflegen sie.
      synonyms: [richtlinie, weisung, regel]
    - type: guideline
      default_tier: recommended
      default_review_interval: 6M
      curation_cap: human_on_doubt
      description: Empfohlene Arbeitsweise, nicht bindend.
      synonyms: [leitfaden, merkblatt]
    - type: principle
      default_tier: recommended
      default_review_interval: 12M
      curation_cap: human_only
      description: Ein Grundsatz, an dem sich Regeln messen.
      synonyms: [grundsatz, leitsatz]
    - type: concept
      default_tier: informational
      default_review_interval: 12M
      curation_cap: ai_curated
      description: Ein benannter Begriff, ein Sachstand oder ein Protokoll.
      synonyms: [begriff, protokoll, stand]
  tags: [brandschutz, sicherheit, projekt, normen, administration]
  relations:
    - term: betrifft
      reverse: betrifft
      description: Ändert sich einer der beiden Abschnitte, gehört der andere angesehen. Gilt in beide Richtungen. Die einzige Art zwischen zwei Bundles, die je nur für sich gelten.
      role: related
    - term: ersetzt
      reverse: abgelöst durch
      description: Ablösung — deckungsgleich mit superseded_by.
      role: supersedes
    - term: ausnahme_von
      reverse: gilt mit Ausnahme von
      description: Diese Regel hebt jene für einen Fall auf; sie hat Vorrang, wo sie gilt. Entsteht nur beim Auflösen eines Widerspruchs.
      role: exception
    - term: verfeinert
      reverse: verfeinert durch
      description: Diese Regel sagt dasselbe wie jene genauer; beide gelten.
      role: refinement
    - term: gilt_nur_mit
      reverse: Voraussetzung für
      description: Ohne den Zielabschnitt ist diese Aussage unvollständig.
    - term: beruht_auf
      reverse: Grundlage für
      description: Leitet sich aus einer Norm oder einem fremden Dokument ab.
    - term: widerspricht
      reverse: widerspricht
      description: Beide Abschnitte sagen zur selben Frage Verschiedenes; zu klären.
      role: contradiction
    - term: anders_geregelt_in
      reverse: anders geregelt in
      description: Beide Abschnitte regeln dieselbe Frage verschieden, und beide gelten, jeder in seinem eigenen Bereich. Entsteht nur beim Auflösen eines Widerspruchs.
      role: parallel
---

# Vokabular

Die Werte für \`type\`, Schlagworte und Kantentypen der Keller Graf
Ingenieure AG.
`,
  "schema/trust-spaces.md": `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
    description: Lokales Modell. Hält alles und lässt nichts hinaus.
  - name: cloud
    max_classification: internal
    description: Externes Modell. Sieht internal und darunter, nur Bestätigtes.
    disclosure: L2
    cloud_access: read_write
---

# Vertrauensräume
`,
  "schema/roles.md": `---
type: schema
groups:
${KGI_GROUPS.map((g) => `  ${g}: []`).join("\n")}
---

# Gruppen

Die Gruppen heissen gleich wie beim Identity Provider (Rauthy, Keycloak).
Mitglieder stehen hier keine: Wer in welcher Gruppe ist, sagt die Anmeldung.
\`everyone\` ist eingebaut: jede angemeldete Person.
`,
  ...Object.fromEntries(
    Object.values(KGI_BUNDLES).map((b) => [
      `${b.path}/.taflux.yaml`,
      manifest(b),
    ]),
  ),
} satisfies Record<string, string>;

const B = KGI_BUNDLES;

/** A note by a person (human), with one section. */
function note(
  key: string,
  by: string,
  bundle: KgiBundle,
  file: string,
  type: string,
  noteTitle: string,
  title: string,
  body: string,
  classification: "public" | "internal" | "confidential" = "internal",
): Step {
  return {
    kind: "note",
    key,
    as: "human",
    by,
    file: `${bundle.path}/${file}`,
    type,
    note_title: noteTitle,
    title,
    body,
    classification,
  };
}

/** A further section in a note. */
function section(
  key: string,
  by: string,
  noteKey: string,
  after: string,
  title: string,
  body: string,
): Step {
  return {
    kind: "section",
    key,
    as: "human",
    by,
    note: noteKey,
    after,
    title,
    body,
  };
}

/**
 * A person confirms as in the editor: with the level on screen
 * (`seen_classification`), so the classification counts as confirmed too.
 * Without it nothing would be admitted to the filtering space
 * `cloud` — it only takes sections whose level a person has seen.
 */
const confirm = (key: string, by: string): Step => ({
  kind: "confirm",
  key,
  by,
  level: true,
});

export const KGI_STEPS: Step[] = [
  // --- Grundlagen, Normen, Vorlagen (everyone) ----------------------------
  { kind: "clock", at: "2026-03-02T08:00:00Z" },
  note(
    "gl.leitbild",
    "andrea.keller",
    B.grundlagen,
    "leitbild.md",
    "principle",
    "Leitbild",
    "Leitbild",
    "Wir planen Tragwerke, die sicher, wirtschaftlich und gut unterhaltbar " +
      "sind. Wir sagen früh, was wir nicht wissen.",
  ),
  note(
    "gl.ablauf",
    "andrea.keller",
    B.grundlagen,
    "projektablauf.md",
    "guideline",
    "Projektablauf",
    "Phasen",
    "Jedes Projekt durchläuft Vorstudie, Vorprojekt, Bauprojekt und " +
      "Ausführung. Am Ende jeder Phase steht eine interne Prüfung.",
  ),
  section(
    "gl.vier-augen",
    "andrea.keller",
    "gl.ablauf",
    "gl.ablauf",
    "Vier-Augen-Prinzip",
    "Statische Berechnungen prüft immer eine zweite Ingenieurin oder ein " +
      "zweiter Ingenieur, die nicht selbst gerechnet haben.",
  ),
  note(
    "gl.qm",
    "martin.graf",
    B.grundlagen,
    "qualitaet.md",
    "policy",
    "Qualitätsmanagement",
    "Qualitätsziele",
    "Mängel aus der Ausführung werden innert zehn Arbeitstagen erfasst und " +
      "ausgewertet. Jährlich prüft die Geschäftsleitung die Ziele.",
  ),

  note(
    "no.tragwerk",
    "martin.graf",
    B.normen,
    "tragwerk.md",
    "concept",
    "Tragwerksnormen (Zusammenfassung)",
    "Lastannahmen",
    "Eigene, vereinfachte Zusammenfassung (erfunden für die Demo): " +
      "Nutzlasten, Schnee und Wind werden getrennt angesetzt und kombiniert. " +
      "Massgebend ist die ungünstigste Kombination.",
  ),
  note(
    "no.brand",
    "martin.graf",
    B.normen,
    "brandschutznorm.md",
    "concept",
    "Brandschutznorm BS-1 (Zusammenfassung)",
    "Rauch- und Wärmeabzug",
    "Eigene, vereinfachte Zusammenfassung einer erfundenen Norm BS-1: " +
      "Geschlossene Einstellhallen und Tiefgaragen brauchen eine Entrauchung, " +
      "natürlich oder maschinell, bemessen nach Fläche und Nutzung.",
  ),
  note(
    "no.fluchtweg",
    "martin.graf",
    B.normen,
    "fluchtwege-norm.md",
    "concept",
    "Fluchtwege nach BS-1 (Zusammenfassung)",
    "Fluchtweglänge",
    "Nach der erfundenen Norm BS-1 darf ein Fluchtweg bis zum nächsten " +
      "sicheren Ausgang höchstens 35 m lang sein.",
  ),

  note(
    "vo.bericht",
    "petra.schmid",
    B.vorlagen,
    "berichtsvorlage.md",
    "guideline",
    "Berichtsvorlage",
    "Aufbau eines Berichts",
    "Titelblatt, Zusammenfassung auf einer Seite, Grundlagen, Berechnung, " +
      "Ergebnisse, Anhang. Die Zusammenfassung schreibt die Projektleitung.",
  ),
  note(
    "vo.plan",
    "petra.schmid",
    B.vorlagen,
    "plankopf.md",
    "guideline",
    "Plankopf",
    "Angaben im Plankopf",
    "Projekt, Plannummer, Massstab, Index, Datum, gezeichnet und geprüft " +
      "(Kürzel). Ein neuer Index braucht eine kurze Änderungsnotiz.",
  ),
  note(
    "vo.offerte",
    "petra.schmid",
    B.vorlagen,
    "offertvorlage.md",
    "guideline",
    "Offertvorlage",
    "Gliederung einer Offerte",
    "Ausgangslage, Leistungen nach Phasen, Honorar, Termine, Annahmen und " +
      "Ausschlüsse. Jede Offerte gilt drei Monate.",
  ),

  // --- Brandschutz, Arbeitssicherheit, IT, Inbox (everyone) ---------------
  { kind: "clock", at: "2026-03-09T08:00:00Z" },
  note(
    "bs.entrauchung",
    "thomas.wyss",
    B.brandschutz,
    "entrauchung.md",
    "policy",
    "Entrauchung",
    "Entrauchung von Einstellhallen",
    "Jede Tiefgarage und Einstellhalle erhält eine Entrauchung nach " +
      "BS-1. Für Tiefgaragen ab 600 m² planen wir maschinell; die " +
      "Zuluftöffnungen liegen gegenüber den Abluftöffnungen.",
  ),
  section(
    "bs.entrauchung-pruefung",
    "thomas.wyss",
    "bs.entrauchung",
    "bs.entrauchung",
    "Prüfung der Entrauchung",
    "Vor der Abnahme wird die Entrauchung mit einem Rauchversuch geprüft. " +
      "Das Protokoll gehört ins Projekt.",
  ),
  note(
    "bs.fluchtwege",
    "thomas.wyss",
    B.brandschutz,
    "fluchtwege.md",
    "policy",
    "Fluchtwege",
    "Länge der Fluchtwege",
    "Fluchtwege sind höchstens 35 m lang (BS-1). In Tiefgaragen messen wir " +
      "ab dem entferntesten Parkfeld.",
  ),
  note(
    "bs.brandabschnitt",
    "thomas.wyss",
    B.brandschutz,
    "brandabschnitte.md",
    "guideline",
    "Brandabschnitte",
    "Brandabschnitte planen",
    "Brandabschnitte früh im Vorprojekt festlegen; Durchbrüche für " +
      "Leitungen werden brandschutztechnisch abgeschottet.",
  ),

  note(
    "as.absturz",
    "thomas.wyss",
    B.arbeitssicherheit,
    "absturz.md",
    "policy",
    "Absturzsicherung",
    "Absturzsicherung",
    "Ab 2 m Absturzhöhe ist ein Seitenschutz Pflicht. Ist das nicht möglich, " +
      "tragen alle eine Auffangsicherung.",
  ),
  note(
    "as.notfall",
    "thomas.wyss",
    B.arbeitssicherheit,
    "notfall.md",
    "guideline",
    "Notfallablauf Baustelle",
    "Notfallablauf",
    "Alarmieren, sichern, erste Hilfe leisten, Bauleitung informieren. Die " +
      "Notfallnummern hängen an jedem Baustellenbüro.",
  ),

  note(
    "it.ablage",
    "petra.schmid",
    B.it,
    "ablage.md",
    "guideline",
    "Datenablage",
    "Projektordner",
    "Jedes Projekt hat einen Ordner mit den Unterordnern Pläne, Berechnungen, " +
      "Korrespondenz und Protokolle. Nichts auf dem eigenen Rechner ablegen.",
  ),
  note(
    "it.zugang",
    "petra.schmid",
    B.it,
    "zugaenge.md",
    "guideline",
    "Zugänge",
    "Neue Mitarbeitende",
    "Die Administration richtet am ersten Tag Konto, Mail und Zugang zur " +
      "Anmeldung (taflux) ein; die Gruppen vergibt die Geschäftsleitung.",
  ),

  // --- Geschäftsleitung, Personal, Finanzen, Administration, Akquise -------
  { kind: "clock", at: "2026-03-16T08:00:00Z" },
  note(
    "ge.strategie",
    "andrea.keller",
    B.geschaeftsleitung,
    "strategie.md",
    "principle",
    "Strategie 2026",
    "Schwerpunkte",
    "Mehr Umbauten im Bestand, weniger Neubauten. Brandschutz als eigene " +
      "Stärke ausbauen.",
    "confidential",
  ),
  note(
    "ge.protokoll",
    "martin.graf",
    B.geschaeftsleitung,
    "protokolle.md",
    "concept",
    "GL-Protokolle",
    "Sitzung vom 16. März",
    "Beschlossen: zweite Projektleitung für D und E prüfen; Offerte " +
      "Schulhaus Nord bis Ende Monat.",
    "confidential",
  ),

  note(
    "hr.lohn",
    "martin.graf",
    B.personal,
    "loehne.md",
    "policy",
    "Lohnsystem",
    "Lohnbänder",
    "Löhne folgen vier Bändern nach Funktion und Erfahrung. Anpassungen " +
      "einmal im Jahr, im Januar.",
    "confidential",
  ),
  note(
    "hr.weiterbildung",
    "andrea.keller",
    B.personal,
    "weiterbildung.md",
    "guideline",
    "Weiterbildung",
    "Weiterbildung",
    "Pro Person fünf Tage im Jahr. Für einen Kurs holt die Administration " +
      "eine Offerte ein; die Geschäftsleitung entscheidet.",
    "confidential",
  ),

  note(
    "fi.budget",
    "martin.graf",
    B.finanzen,
    "budget.md",
    "concept",
    "Budget 2026",
    "Budget",
    "Umsatzziel 2,4 Mio. Franken; Personalkosten 70 Prozent.",
    "confidential",
  ),
  note(
    "fi.rechnung",
    "petra.schmid",
    B.finanzen,
    "abrechnung.md",
    "guideline",
    "Abrechnung",
    "Rechnungsstellung",
    "Rechnungen monatlich nach Aufwand oder nach Phasenabschluss, je nach " +
      "Vertrag. Zahlungsfrist 30 Tage.",
  ),

  note(
    "ad.post",
    "petra.schmid",
    B.administration,
    "post.md",
    "guideline",
    "Post und Ablage",
    "Eingehende Post",
    "Post wird am Eingangstag gescannt und dem Projekt zugeordnet. " +
      "Originale von Verträgen gehen ins Archiv.",
  ),
  note(
    "ad.ferien",
    "petra.schmid",
    B.administration,
    "ferien.md",
    "guideline",
    "Ferienplanung",
    "Ferien",
    "Ferien bis Ende Januar eintragen. Pro Projekt bleibt eine Person " +
      "erreichbar.",
  ),

  note(
    "ak.offerte-schulhaus",
    "andrea.keller",
    B.akquise,
    "schulhaus-nord.md",
    "concept",
    "Offerte Schulhaus Nord",
    "Stand der Offerte",
    "Offerte für die Tragwerksplanung Schulhaus Nord in Arbeit; Abgabe Ende " +
      "März. Brandschutzkonzept als Zusatzleistung anbieten.",
  ),
  note(
    "ak.ausschreibung",
    "petra.schmid",
    B.akquise,
    "ausschreibungen.md",
    "concept",
    "Ausschreibungen",
    "Laufende Ausschreibungen",
    "Zwei öffentliche Ausschreibungen beobachtet: Sporthalle Ost, " +
      "Werkhof Süd. Entscheid über Teilnahme an der nächsten GL-Sitzung.",
  ),

  // --- Projekte (A–E) ------------------------------------------------------
  { kind: "clock", at: "2026-03-23T08:00:00Z" },
  // Every project says «Entrauchung» and «Tiefgarage»: who finds which is
  // decided by the reader circle alone (scenario 1).
  note(
    "pa.stand",
    "andrea.keller",
    B.projektA,
    "stand.md",
    "concept",
    "Projekt A – Wohnüberbauung Lindenhof",
    "Stand",
    "Bauprojekt. Tiefgarage mit 80 Plätzen; Entrauchung maschinell, wie im " +
      "Brandschutz festgelegt.",
  ),
  note(
    "pa.statik",
    "sandra.huber",
    B.projektA,
    "statik.md",
    "concept",
    "Projekt A – Statik",
    "Decke über Tiefgarage",
    "Flachdecke 32 cm, Stützenraster 7,5 m. Die Öffnungen für die " +
      "Entrauchung sind in der Bewehrung berücksichtigt.",
  ),
  note(
    "pa.plaene",
    "nina.frei",
    B.projektA,
    "plaene.md",
    "guideline",
    "Projekt A – Pläne",
    "Planlauf",
    "Schalungspläne gehen zuerst an die Statik, dann an den Bauherrn.",
  ),

  note(
    "pb.stand",
    "lukas.meier",
    B.projektB,
    "stand.md",
    "concept",
    "Projekt B – Geschäftshaus Seeblick",
    "Stand",
    "Vorprojekt. Zwei Untergeschosse, Tiefgarage mit natürlicher " +
      "Entrauchung über Lichtschächte.",
  ),
  note(
    "pb.fluchtweg",
    "lukas.meier",
    B.projektB,
    "fluchtwege.md",
    "policy",
    "Projekt B – Fluchtwege",
    "Fluchtweglänge im 2. UG",
    "Im 2. UG lassen wir 40 m Fluchtweg zu, weil eine Sprinkleranlage " +
      "geplant ist.",
  ),
  note(
    "pb.baugrund",
    "claudia.baumann",
    B.projektB,
    "baugrund.md",
    "concept",
    "Projekt B – Baugrund",
    "Grundwasser",
    "Grundwasser auf 4 m unter Terrain; Baugrube mit Spundwand.",
  ),

  note(
    "pc.stand",
    "lukas.meier",
    B.projektC,
    "stand.md",
    "concept",
    "Projekt C – Wohnhaus Bachweg",
    "Stand",
    "Bauprojekt. Die Tiefgarage wird mit der Tiefgarage von Projekt D " +
      "verbunden; die Entrauchung planen wir gemeinsam.",
  ),
  note(
    "pc.lueftung",
    "claudia.baumann",
    B.projektC,
    "lueftung.md",
    "concept",
    "Projekt C – Lüftung Tiefgarage",
    "Lüftung",
    "Lüftung und Entrauchung der Tiefgarage teilen sich die Abluftschächte " +
      "mit Projekt D.",
  ),
  note(
    "pc.termine",
    "reto.brunner",
    B.projektC,
    "termine.md",
    "concept",
    "Projekt C – Termine",
    "Termine",
    "Baueingabe im Mai, Baubeginn im Herbst.",
  ),

  note(
    "pd.stand",
    "fabian.roth",
    B.projektD,
    "stand.md",
    "concept",
    "Projekt D – Wohnhaus Bachweg Ost",
    "Stand",
    "Bauprojekt, Nachbar von Projekt C. Gemeinsame Tiefgarage mit 120 " +
      "Plätzen.",
  ),
  note(
    "pd.entrauchung",
    "thomas.wyss",
    B.projektD,
    "entrauchung.md",
    "policy",
    "Projekt D – Entrauchung",
    "Entrauchung der gemeinsamen Tiefgarage",
    "Die gemeinsame Tiefgarage von C und D wird maschinell entraucht, mit " +
      "zwei Ventilatoren. Abweichend von der Regel liegen Zu- und Abluft " +
      "nicht gegenüber, sondern übereck; der Rauchversuch hat das bestätigt.",
  ),
  note(
    "pd.statik",
    "reto.brunner",
    B.projektD,
    "statik.md",
    "concept",
    "Projekt D – Statik",
    "Fundation",
    "Plattenfundation 60 cm; Fuge zur Tiefgarage von Projekt C.",
  ),

  note(
    "pe.stand",
    "fabian.roth",
    B.projektE,
    "stand.md",
    "concept",
    "Projekt E – Werkhof Süd",
    "Stand",
    "Ausführung. Einstellhalle für Fahrzeuge, Tiefgarage für Personal; " +
      "Entrauchung natürlich über Tore.",
  ),
  note(
    "pe.dach",
    "reto.brunner",
    B.projektE,
    "dach.md",
    "policy",
    "Projekt E – Arbeiten am Dach",
    "Absturzsicherung am Shed-Dach",
    "Am Shed-Dach genügt kein Seitenschutz. Alle tragen eine " +
      "Auffangsicherung an der Lebenslinie, auch unter 2 m Absturzhöhe.",
  ),

  // --- Edges across bundle boundaries -------------------------------------
  { kind: "clock", at: "2026-03-30T08:00:00Z" },
  {
    kind: "relate",
    as: "human",
    key: "bs.entrauchung",
    rel: "beruht_auf",
    to: "no.brand",
  },
  {
    kind: "relate",
    as: "human",
    key: "bs.fluchtwege",
    rel: "beruht_auf",
    to: "no.fluchtweg",
  },
  {
    kind: "relate",
    as: "human",
    key: "ge.strategie",
    rel: "betrifft",
    to: "gl.qm",
  },
  // Project D deviates from the rule: air in and out across a corner, not
  // opposite. A real disagreement, so it is named as a contradiction and
  // resolved as an exception (ADR 0018: an exception arises only that way).
  {
    kind: "relate",
    as: "human",
    key: "pd.entrauchung",
    rel: "widerspricht",
    to: "bs.entrauchung",
    note: "Zu- und Abluft übereck statt gegenüber.",
  },
  // By a person: across bundles an exception names who
  // asked and approved (ADR 0047, docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7,
  // Entscheid 7). Thomas Wyss maintains and confirms in brandschutz
  // (sicherheit) and in Projekt D (projekt-d).
  {
    kind: "resolve",
    by: "thomas.wyss",
    key: "pd.entrauchung",
    other: "bs.entrauchung",
    outcome: "exception",
    winner: "this",
    note: "Gemeinsame Tiefgarage C/D; Rauchversuch vom 25. März bestanden.",
  },
  // Project E is stricter than the general rule, without contradicting it:
  // the rule itself asks for fall arrest where side protection is not
  // possible. A refinement, both hold (ADR 0018). An exception edge would
  // make E's rule win over the general one.
  {
    kind: "relate",
    as: "human",
    key: "pe.dach",
    rel: "verfeinert",
    to: "as.absturz",
    note: "Shed-Dach: Seitenschutz nicht möglich, darum immer Auffangsicherung.",
  },
  // Project C relies on D's smoke extraction: an edge across bundles.
  {
    kind: "relate",
    as: "human",
    key: "pc.lueftung",
    rel: "gilt_nur_mit",
    to: "pd.entrauchung",
  },

  // --- Confirmations -----------------------------------------------------
  { kind: "clock", at: "2026-04-01T08:00:00Z" },
  confirm("gl.leitbild", "andrea.keller"),
  confirm("gl.ablauf", "martin.graf"),
  confirm("gl.vier-augen", "martin.graf"),
  confirm("gl.qm", "andrea.keller"),
  confirm("no.tragwerk", "martin.graf"),
  confirm("no.brand", "thomas.wyss"),
  confirm("no.fluchtweg", "thomas.wyss"),
  confirm("bs.entrauchung", "thomas.wyss"),
  confirm("bs.entrauchung-pruefung", "thomas.wyss"),
  confirm("bs.fluchtwege", "thomas.wyss"),
  confirm("as.absturz", "thomas.wyss"),
  confirm("as.notfall", "thomas.wyss"),
  confirm("vo.bericht", "petra.schmid"),
  confirm("vo.offerte", "petra.schmid"),
  confirm("pa.stand", "andrea.keller"),
  confirm("pd.entrauchung", "fabian.roth"),
  confirm("pe.dach", "fabian.roth"),

  // Project B allows a longer escape route than the rule: an open
  // contradiction, set after the rule is confirmed. Neither side can be
  // confirmed until someone decides.
  {
    kind: "relate",
    as: "human",
    key: "pb.fluchtweg",
    rel: "widerspricht",
    to: "bs.fluchtwege",
    note: "Sprinkler im 2. UG; mit der Feuerpolizei noch nicht abgesprochen.",
  },

  // --- Agent on behalf of a person (scenario 5) ---------------------------
  { kind: "clock", at: "2026-04-02T09:00:00Z" },
  {
    kind: "note",
    key: "pe.fluchtwege",
    as: "agent",
    by: "nina.frei",
    file: `${B.projektE.path}/fluchtwege.md`,
    type: "guideline",
    note_title: "Fluchtwege Projekt E",
    title: "Übersicht",
    body:
      "Entwurf eines Agenten im Auftrag von Nina Frei: Einstellhalle und " +
      "Tiefgarage haben je zwei Ausgänge; der längste Fluchtweg misst 31 m. " +
      "Noch nicht bestätigt.",
    classification: "internal",
  },
];

export const KGI_SCENARIO: Scenario = {
  name: "ingenieurbuero",
  bundles: KGI_BUNDLES,
  scaffold: KGI_SCAFFOLD,
  steps: KGI_STEPS,
  author: { name: "taflux demo", email: "demo@taflux.invalid" },
  seed: "taflux-demo-ingenieurbuero/1",
  start: "2026-03-01T08:00:00Z",
  blindClient: "demo-blindwriter",
  people: KGI_PEOPLE,
};
