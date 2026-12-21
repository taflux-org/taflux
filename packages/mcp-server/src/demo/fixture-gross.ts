/**
 * Demo «Ingenieurbüro», large size (docs/entwurf/demo-ausbau.md): the same
 * firm, persons and topics as the small size (fixture-ingenieurbuero.ts),
 * with projects under speaking names, local and shared bundles (ADR 0036)
 * and far more text per note.
 *
 * The text is not here: one Markdown file per note under
 * `packages/mcp-server/demo/gross/` (content.ts reads them). Edges,
 * contradictions and the other steps beyond the notes are in
 * story-gross.ts. This file holds what both need: bundles, groups,
 * persons, schema.
 *
 * The small size stays as it is: the tests build it, and several of them
 * rely on its paths and on Thomas Wyss confirming his own fire rules
 * (no four-eyes there; docs/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 5).
 */
import type { Scenario } from "./scenario.js";
import { KGI_SCAFFOLD } from "./fixture-ingenieurbuero.js";
import {
  assembleSteps,
  contentSteps,
  DemoContentError,
  grossContentDir,
  readDemoContent,
} from "./content.js";
import { GROSS_STORY } from "./story-gross.js";
import { fachwissenContentDir, readFachwissen } from "./fachwissen.js";

/**
 * Persons as in the small size; the project groups carry the speaking
 * names (docs/entwurf/demo-ausbau.md#tfx-b9aaa0d, point 2). `docker/dev/personen.yaml`
 * lists both names per person, so one sign-in serves both sizes.
 */
/** The invented person who writes and confirms the bundle `fachwissen`. */
export const FACHWISSEN_EDITOR = "demo-user-max-mustermann";

export const GROSS_PEOPLE: Scenario["people"] = {
  "andrea.keller": {
    name: "Andrea Keller",
    groups: ["geschaeftsleitung", "team-sonnenhalde"],
  },
  "martin.graf": { name: "Martin Graf", groups: ["geschaeftsleitung"] },
  "lukas.meier": {
    name: "Lukas Meier",
    groups: ["team-rietli", "team-bahnhofplatz-west"],
  },
  "sandra.huber": {
    name: "Sandra Huber",
    groups: ["team-sonnenhalde", "team-rietli"],
  },
  "reto.brunner": {
    name: "Reto Brunner",
    groups: ["team-bahnhofplatz-west", "team-bahnhofplatz-ost", "team-shed"],
  },
  "nina.frei": {
    name: "Nina Frei",
    groups: ["team-sonnenhalde", "team-shed", "team-holzbau"],
  },
  "fabian.roth": {
    name: "Fabian Roth",
    groups: ["team-bahnhofplatz-ost", "team-shed", "team-holzbau"],
  },
  "claudia.baumann": {
    name: "Claudia Baumann",
    groups: ["team-rietli", "team-bahnhofplatz-west"],
  },
  // In team-rietli as the fire-safety specialist of the project
  // (docs/entwurf/demo-ausbau.md#tfx-b86f4b1): resolving needs
  // both roles in both bundles, and before, nobody could resolve Rietli
  // against Brandschutz (scenario 11).
  "thomas.wyss": {
    name: "Thomas Wyss",
    groups: ["sicherheit", "team-bahnhofplatz-ost", "team-holzbau", "team-rietli"],
  },
  "petra.schmid": { name: "Petra Schmid", groups: ["administration"] },
  // Writes and confirms the articles of `fachwissen` and nothing else
  // (docs/entwurf/demo-ausbau.md#tfx-18da7e3).
  [FACHWISSEN_EDITOR]: {
    name: "Max Mustermann",
    groups: ["redaktion-fachwissen"],
  },
};

export const GROSS_GROUPS = [
  "geschaeftsleitung",
  "administration",
  "sicherheit",
  "team-sonnenhalde",
  "team-rietli",
  "team-bahnhofplatz-west",
  "team-bahnhofplatz-ost",
  "team-shed",
  "team-holzbau",
  "redaktion-fachwissen",
] as const;

export interface GrossBundle {
  readonly path: string;
  readonly id: string;
  readonly readers: readonly string[];
  readonly maintainers: readonly string[];
  readonly confirmers?: readonly string[];
  /** ADR 0036: `shared` holds across bundles, `local` only in its own. */
  readonly scope: "local" | "shared";
  /**
   * The day the bundle became `local`; before it, its manifest names no
   * scope and it holds across bundles, as every bundle did before ADR 0036.
   * Gives scenario 12 a contradiction from that time between two projects.
   */
  readonly localFrom?: string;
  readonly four_eyes?: boolean;
}

/**
 * The bundles of docs/entwurf/demo-ausbau.md#tfx-eb3c562. `geschaeftsleitung` is shared though
 * only the management reads it: its decisions bind everyone, and that is
 * what makes the hidden contradiction of scenario 11 possible.
 */
export const GROSS_BUNDLES = {
  grundlagen: {
    path: "grundlagen",
    id: "bnd_1c0001",
    readers: ["everyone"],
    maintainers: ["geschaeftsleitung"],
    scope: "shared",
  },
  normen: {
    path: "normen",
    id: "bnd_1c0002",
    readers: ["everyone"],
    maintainers: ["geschaeftsleitung"],
    confirmers: ["geschaeftsleitung", "sicherheit"],
    scope: "shared",
  },
  vorlagen: {
    path: "vorlagen",
    id: "bnd_1c0003",
    readers: ["everyone"],
    maintainers: ["administration"],
    scope: "shared",
  },
  // Four eyes (scenario 15, ADR 0020): whoever changed a section last
  // cannot confirm it; Andrea Keller confirms what Thomas Wyss wrote.
  brandschutz: {
    path: "brandschutz",
    id: "bnd_1c0004",
    readers: ["everyone"],
    maintainers: ["sicherheit"],
    confirmers: ["sicherheit", "geschaeftsleitung"],
    scope: "shared",
    four_eyes: true,
  },
  // The management maintains Arbeitssicherheit too
  // (docs/entwurf/demo-ausbau.md#tfx-b86f4b1): without, nobody could resolve
  // its decision against «Nie allein auf eine Baustelle» (scenario 11).
  arbeitssicherheit: {
    path: "arbeitssicherheit",
    id: "bnd_1c0005",
    readers: ["everyone"],
    maintainers: ["sicherheit", "geschaeftsleitung"],
    confirmers: ["sicherheit", "geschaeftsleitung"],
    scope: "shared",
  },
  it: {
    path: "it",
    id: "bnd_1c0006",
    readers: ["everyone"],
    maintainers: ["administration"],
    scope: "shared",
  },
  inbox: {
    path: "inbox",
    id: "bnd_1c0007",
    readers: ["administration", "geschaeftsleitung"],
    maintainers: ["administration"],
    scope: "local",
  },
  geschaeftsleitung: {
    path: "geschaeftsleitung",
    id: "bnd_1c0008",
    readers: ["geschaeftsleitung"],
    maintainers: ["geschaeftsleitung"],
    scope: "shared",
  },
  personal: {
    path: "personal",
    id: "bnd_1c0009",
    readers: ["geschaeftsleitung"],
    maintainers: ["geschaeftsleitung"],
    scope: "local",
  },
  finanzen: {
    path: "finanzen",
    id: "bnd_1c000a",
    readers: ["geschaeftsleitung", "administration"],
    maintainers: ["geschaeftsleitung"],
    scope: "local",
  },
  administration: {
    path: "administration",
    id: "bnd_1c000b",
    readers: ["administration", "geschaeftsleitung"],
    maintainers: ["administration"],
    scope: "local",
  },
  akquise: {
    path: "akquise",
    id: "bnd_1c000c",
    readers: ["geschaeftsleitung", "administration"],
    maintainers: ["geschaeftsleitung"],
    scope: "local",
  },
  sonnenhalde: {
    path: "projekte/sonnenhalde",
    id: "bnd_1c00a1",
    readers: ["team-sonnenhalde"],
    maintainers: ["team-sonnenhalde"],
    scope: "local",
    localFrom: "2025-06-02",
  },
  rietli: {
    path: "projekte/rietli",
    id: "bnd_1c00b1",
    readers: ["team-rietli"],
    maintainers: ["team-rietli"],
    scope: "local",
    localFrom: "2025-06-02",
  },
  bahnhofplatzWest: {
    path: "projekte/bahnhofplatz-west",
    id: "bnd_1c00c1",
    readers: ["team-bahnhofplatz-west"],
    maintainers: ["team-bahnhofplatz-west"],
    scope: "local",
    localFrom: "2025-06-02",
  },
  // West and Ost share a garage: West's team reads Ost (scenario 3).
  bahnhofplatzOst: {
    path: "projekte/bahnhofplatz-ost",
    id: "bnd_1c00d1",
    readers: ["team-bahnhofplatz-ost", "team-bahnhofplatz-west"],
    maintainers: ["team-bahnhofplatz-ost"],
    scope: "local",
    localFrom: "2025-06-02",
  },
  shed: {
    path: "projekte/shed-frauenfeld",
    id: "bnd_1c00e1",
    readers: ["team-shed"],
    maintainers: ["team-shed"],
    scope: "local",
    localFrom: "2025-06-02",
  },
  holzbau: {
    path: "projekte/holzbau-brandschutz",
    id: "bnd_1c00f1",
    readers: ["everyone"],
    maintainers: ["team-holzbau"],
    confirmers: ["team-holzbau", "sicherheit"],
    scope: "shared",
  },
  // Articles of the German Wikipedia (CC BY-SA 4.0), all written and
  // confirmed by one person in one commit: no four-eyes rule here
  // (docs/entwurf/demo-ausbau.md#tfx-18da7e3).
  fachwissen: {
    path: "fachwissen",
    id: "bnd_1c000d",
    readers: ["everyone"],
    maintainers: ["redaktion-fachwissen"],
    confirmers: ["redaktion-fachwissen"],
    scope: "shared",
  },
} as const satisfies Record<string, GrossBundle>;

/** The manifest as it is on the day the demo starts (see `localFrom`). */
export function grossManifest(b: GrossBundle): string {
  const lines = [`bundle_id: ${b.id}`, "readers:"];
  for (const r of b.readers) lines.push(`  - ${r}`);
  lines.push("maintainers:");
  for (const m of b.maintainers) lines.push(`  - ${m}`);
  if (b.confirmers?.length) {
    lines.push("confirmers:");
    for (const c of b.confirmers) lines.push(`  - ${c}`);
  }
  if (b.four_eyes) lines.push("four_eyes: true");
  if (!b.localFrom) lines.push(`scope: ${b.scope}`);
  return `${lines.join("\n")}\n`;
}

/**
 * What a single-person build puts in place of the firm's persons and groups
 * (`taflux demo init --single-person-mode`): one person, one group.
 */
export interface SinglePerson {
  readonly id: string;
  readonly name: string;
  readonly group: string;
}

/** The person of docs/getting-started-demo/02-einzelperson.md. */
export const DEFAULT_SINGLE_PERSON: SinglePerson = {
  id: "reto",
  name: "Reto Brunner",
  group: "inhaber",
};

/**
 * The bundles for one person (`--single-person-mode`): every group in
 * readers, maintainers and confirmers becomes the one group, `everyone`
 * stays, and no bundle keeps the four-eyes rule: with one person nobody
 * else could confirm.
 */
export function singlePersonBundles(
  group: string,
): Record<string, GrossBundle> {
  const one = (list: readonly string[]): string[] => [
    ...new Set(list.map((g) => (g === "everyone" ? g : group))),
  ];
  const bundles: Record<string, GrossBundle> = GROSS_BUNDLES;
  return Object.fromEntries(
    Object.entries(bundles).map(([k, b]): [string, GrossBundle] => [
      k,
      {
        path: b.path,
        id: b.id,
        readers: one(b.readers),
        maintainers: one(b.maintainers),
        ...(b.confirmers ? { confirmers: one(b.confirmers) } : {}),
        scope: b.scope,
        ...(b.localFrom ? { localFrom: b.localFrom } : {}),
      },
    ]),
  );
}

const REPO_TEXT_FIRM = `# Repository

Demo «Ingenieurbüro» von taflux, grosse Fassung (\`taflux demo init\`).
Alle Namen und Inhalte sind erfunden, ausser im Bundle \`fachwissen\`.
In git stehen die Personen mit Namen (\`git_author: name\`), damit man in
der Vorführung sieht, wer was geschrieben hat.

Die Notizen in \`fachwissen\` sind Artikel der deutschsprachigen Wikipedia
(https://de.wikipedia.org) unter der Lizenz CC BY-SA 4.0
(https://creativecommons.org/licenses/by-sa/4.0/deed.de). Quelle und
Version jedes Artikels stehen im Kopf seiner Notiz (\`sources\`), die
Autorinnen und Autoren in der Versionsgeschichte des Artikels. Die Texte
sind gekürzt, sonst unverändert: Weggelassen sind Formeln, die Listen am
Ende eines Artikels und sehr kurze Abschnitte; Überschriften von
Unterabschnitten sind mit der Überschrift darüber zusammengezogen.
Ergänzt ist bei 100 Artikeln eine Zeile «Siehe auch» mit einem Link auf
einen anderen Artikel; bei 100 weiteren verbinden Kanten «betrifft» den
Artikel mit Artikeln, auf die er in der Wikipedia verlinkt.
`;

const ROLES_TEXT_FIRM = `# Gruppen

Die Gruppen heissen gleich wie beim Identity Provider (Rauthy, Keycloak).
Mitglieder stehen hier keine: Wer in welcher Gruppe ist, sagt die Anmeldung.
\`everyone\` ist eingebaut: jede angemeldete Person.
`;

function singlePersonRepoText(p: SinglePerson): string {
  return `# Repository

Demo «Ingenieurbüro» von taflux, grosse Fassung, für den Modus
«Einzelperson» (\`taflux demo init --single-person-mode\`). Alle Inhalte
sind erfunden, ausser im Bundle \`fachwissen\`, falls es mitgebaut ist.

Gebaut für eine Person: ${p.name} (\`${p.id}\`), Gruppe \`${p.group}\`.
Alles, was in der Firmen-Demo zehn Personen geschrieben und bestätigt
haben, steht hier unter ihrem Namen; die Vier-Augen-Regel gibt es nicht.
In den Texten kommen die erfundenen Kolleginnen und Kollegen weiter vor.
`;
}

function singlePersonRolesText(p: SinglePerson): string {
  return `# Gruppen

Eine Gruppe für eine Person im Modus «Einzelperson» (ADR 0016): \`${p.group}\`.
Die Person steht in der Umgebungsdatei (\`TAFLUX_SINGLE_PERSON_GROUPS\`),
nicht hier. \`everyone\` ist eingebaut: jede angemeldete Person.
`;
}

/**
 * Schema and manifests, the files written before any knowledge. Without
 * a person: the firm (groups of the identity provider). With one: her
 * group only, and she is the admin.
 */
export function grossScaffold(single?: SinglePerson): Record<string, string> {
  const bundles = single ? singlePersonBundles(single.group) : GROSS_BUNDLES;
  const groups: readonly string[] = single ? [single.group] : GROSS_GROUPS;
  const admins = single ? single.group : "administration";
  return {
    ".gitignore": ".taflux/\n",
    "schema/repo.md": `---
type: schema
company: Keller Graf Ingenieure AG
admins: [${admins}]
quarantine_expiry_days: 14
quarantine_quota_per_client: 50
git_author: name
---

${single ? singlePersonRepoText(single) : REPO_TEXT_FIRM}`,
    "schema/vocabulary.md": KGI_SCAFFOLD["schema/vocabulary.md"]!,
    "schema/trust-spaces.md": KGI_SCAFFOLD["schema/trust-spaces.md"]!,
    "schema/roles.md": `---
type: schema
groups:
${groups.map((g) => `  ${g}: []`).join("\n")}
---

${single ? singlePersonRolesText(single) : ROLES_TEXT_FIRM}`,
    ...Object.fromEntries(
      Object.values(bundles).map((b) => [
        `${b.path}/.taflux.yaml`,
        grossManifest(b),
      ]),
    ),
  };
}

/** Schema as in the small size, except the groups and the repo text. */
export const GROSS_SCAFFOLD: Record<string, string> = grossScaffold();

/**
 * The large scenario: text from `demo/gross/` (content.ts), story from
 * story-gross.ts, in the order of their days. Read anew on each call, so
 * an edit to a text file shows in the next build without a rebuild of
 * the package.
 */
export function grossScenario(
  dir: string = grossContentDir(),
  fachwissenDir: string | undefined = fachwissenContentDir(),
  options: { singlePerson?: SinglePerson } = {},
): Scenario {
  const notes = readDemoContent(dir);
  const bundles: GrossBundle[] = Object.values(GROSS_BUNDLES);
  for (const n of notes) {
    if (!bundles.some((b) => n.file.startsWith(`${b.path}/`))) {
      throw new DemoContentError(`${n.file}: lies in no bundle of the demo`);
    }
  }
  const steps = assembleSteps(contentSteps(notes, GROSS_PEOPLE), [
    ...GROSS_STORY,
    ...bundles
      .filter((b): b is GrossBundle & { localFrom: string } => !!b.localFrom)
      .map((b) => ({
        at: `${b.localFrom}T07:00:00Z`,
        step: { kind: "scope" as const, bundle: b.path, scope: b.scope },
      })),
  ]);
  // The articles of `fachwissen` come last, the day after the story's last
  // step: before it, the story's review cycle and scenarios would see them;
  // confirmed on the newest day, none of them is due for review
  // (docs/entwurf/demo-ausbau.md#tfx-18da7e3, point 6).
  const articles = readFachwissen(fachwissenDir);
  if (articles.length > 0) {
    const last = [...steps].reverse().find((s) => s.kind === "clock");
    const day = Date.parse(last?.kind === "clock" ? last.at : "2024-01-08T08:00:00Z");
    steps.push(
      { kind: "clock", at: new Date(day + 86_400_000).toISOString() },
      {
        kind: "articles",
        by: FACHWISSEN_EDITOR,
        bundle: GROSS_BUNDLES.fachwissen.path,
        articles,
      },
    );
  }
  const scenario: Scenario = {
    name: "ingenieurbuero",
    bundles: GROSS_BUNDLES,
    scaffold: GROSS_SCAFFOLD,
    steps,
    author: { name: "taflux demo", email: "demo@taflux.invalid" },
    seed: "taflux-demo-ingenieurbuero-gross/1",
    start: "2024-01-08T08:00:00Z",
    blindClient: "demo-blindwriter",
    people: GROSS_PEOPLE,
  };
  const single = options.singlePerson;
  if (!single) return scenario;
  // One person (`--single-person-mode`): every person of the story keeps
  // her key, so the steps stay as they are, but acts as the one person,
  // with her name, her identifier and her one group.
  return {
    ...scenario,
    bundles: singlePersonBundles(single.group),
    scaffold: grossScaffold(single),
    people: Object.fromEntries(
      Object.keys(GROSS_PEOPLE).map((k) => [
        k,
        { name: single.name, groups: [single.group] },
      ]),
    ),
    personIds: Object.fromEntries(
      Object.keys(GROSS_PEOPLE).map((k) => [k, single.id]),
    ),
  };
}
