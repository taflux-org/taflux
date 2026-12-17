/**
 * The story of the large demo beyond the notes
 * (docs/graveyard/entwurf/demo-ausbau.md#tfx-32cb2c1): edges, contradictions, resolutions, agent, inbox, review cycle. Each
 * step has a day; the generator puts notes, confirmations and these steps in
 * the order of their days (content.ts, `assembleSteps`).
 *
 * Grows with the deliveries of docs/graveyard/entwurf/demo-ausbau.md#tfx-38f54e2,
 * point 4: `brandschutz`
 * first, then the projects, then the rest.
 */
import type { DatedStep } from "./content.js";

export const GROSS_STORY: DatedStep[] = [
  // --- brandschutz: how its rules hang together ---------------------------
  {
    at: "2024-04-15",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.entrauchung-pruefung",
      rel: "gilt_nur_mit",
      to: "bs.entrauchung",
    },
  },
  {
    at: "2024-09-02",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.treppenhaus",
      rel: "betrifft",
      to: "bs.fluchtwege",
      note: "Das Treppenhaus ist der letzte Teil jedes Fluchtwegs.",
    },
  },
  {
    at: "2025-02-10",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.sprinkler.2",
      rel: "betrifft",
      to: "bs.fluchtwege",
      note: "Ein Sprinkler verlängert die zulässige Fluchtweglänge nicht von selbst.",
    },
  },
  {
    at: "2025-05-20",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.tiefgaragen",
      rel: "gilt_nur_mit",
      to: "bs.entrauchung",
    },
  },
  {
    at: "2025-09-08",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.holzbau",
      rel: "betrifft",
      to: "bs.brandabschnitt-groesse",
    },
  },
  {
    at: "2026-01-19",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.erfahrungen.2",
      rel: "betrifft",
      to: "bs.abschottungen",
      note: "Fehlende Abschottungen waren der häufigste Mangel bei Abnahmen.",
    },
  },

  // --- the projects --------------------------------------------------------
  // Scenario 11 (second half): Rietli (local) allows 40 m against the rule
  // of Brandschutz (shared). A contradiction between a local and a shared
  // rule stays in force (ADR 0036): open, it blocks the confirmation of
  // Rietli's rule, not that of Brandschutz (ADR 0049).
  {
    at: "2026-09-07",
    step: {
      kind: "relate",
      as: "human",
      by: "lukas.meier",
      key: "ri.fluchtweg-laenge",
      rel: "widerspricht",
      to: "bs.fluchtwege",
      note: "Sprinkler im 2. UG; mit der Feuerpolizei noch nicht abgesprochen.",
    },
  },
  {
    at: "2026-09-07",
    step: {
      kind: "relate",
      as: "human",
      by: "lukas.meier",
      key: "ri.fluchtweg-laenge",
      rel: "gilt_nur_mit",
      to: "ri.sprinkler",
    },
  },
  // Scenario 8: Ost places supply and exhaust air across a corner, the rule
  // wants them opposite; resolved as an exception after the smoke test.
  {
    at: "2025-02-17",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bo.entrauchung",
      rel: "widerspricht",
      to: "bs.entrauchung",
      note: "Zu- und Abluft übereck statt gegenüber.",
    },
  },
  // West's ventilation and Ost's smoke extraction share the garage. Both
  // projects hold only for themselves (`scope: local`), so «betrifft» is
  // the one type allowed between them (ADR 0086).
  {
    at: "2025-02-17T14:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "reto.brunner",
      key: "bw.lueftung",
      rel: "betrifft",
      to: "bo.entrauchung",
    },
  },
  {
    at: "2025-03-31",
    step: {
      kind: "resolve",
      by: "fabian.roth",
      key: "bo.entrauchung",
      other: "bs.entrauchung",
      outcome: "exception",
      winner: "this",
      note: "Gemeinsame Tiefgarage West/Ost; Rauchversuch vom 25. März 2025 bestanden.",
    },
  },
  {
    at: "2025-03-31T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bo.entrauchung",
      rel: "beruht_auf",
      to: "bo.rauchversuch",
    },
  },
  // Scenario 12: two projects, two plan standards. Set as a contradiction
  // in March 2025, while every bundle still held across bundles; the
  // projects became local on 2025-06-02 (fixture-gross.ts, `localFrom`),
  // and the old contradiction was resolved as «both hold».
  {
    at: "2025-03-17",
    step: {
      kind: "relate",
      as: "human",
      by: "sandra.huber",
      key: "so.planstandard",
      rel: "widerspricht",
      to: "ri.planstandard",
      note: "Massstab, Format und Plankopf verschieden.",
    },
  },
  {
    at: "2025-07-07",
    step: {
      kind: "resolve",
      by: "sandra.huber",
      key: "so.planstandard",
      other: "ri.planstandard",
      outcome: "parallel",
      note: "Jede Bauherrschaft hat ihren eigenen Standard; beide gelten, je im Projekt.",
    },
  },
  {
    at: "2024-09-16",
    step: {
      kind: "relate",
      as: "human",
      by: "sandra.huber",
      key: "so.holz.2",
      rel: "beruht_auf",
      to: "bs.holzbau.2",
    },
  },
  {
    at: "2025-07-07T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "sandra.huber",
      key: "so.fassade",
      rel: "beruht_auf",
      to: "bs.fassaden.2",
    },
  },
  {
    at: "2024-10-21",
    step: {
      kind: "relate",
      as: "human",
      by: "andrea.keller",
      key: "so.tiefgarage.2",
      rel: "gilt_nur_mit",
      to: "bs.entrauchung",
    },
  },
  // --- Spezialprojekt Holzbau-Brandschutz ----------------------------------
  {
    at: "2025-09-01",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "hb.hohlraeume",
      rel: "verfeinert",
      to: "bs.holzbau.3",
      note: "Installationsschächte: Brandsperre in jedem Geschoss.",
    },
  },
  // Scenario 10: a new rule of the special project (shared) contradicts
  // the rule of Brandschutz (shared). Open: confirming the new rule is
  // refused until someone resolves it.
  {
    at: "2026-10-05",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "hb.brandabschnitt",
      rel: "widerspricht",
      to: "bs.brandabschnitt-groesse",
      note: "900 m² statt 600 m² für gekapselte Holztragwerke.",
    },
  },
  {
    at: "2026-10-05T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "nina.frei",
      key: "hb.sonnenhalde.3",
      rel: "betrifft",
      to: "hb.brandabschnitt",
    },
  },

  // --- normen, grundlagen, arbeitssicherheit, Geschäftsleitung -------------
  {
    at: "2024-02-12T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.fluchtwege",
      rel: "beruht_auf",
      to: "no.fluchtweg",
    },
  },
  {
    at: "2024-02-12T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "bs.entrauchung",
      rel: "beruht_auf",
      to: "no.brand-2015",
    },
  },
  {
    at: "2024-01-29T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "andrea.keller",
      key: "ge.strategie",
      rel: "betrifft",
      to: "gl.qm",
    },
  },
  {
    at: "2024-05-06T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "thomas.wyss",
      key: "as.absturz",
      rel: "beruht_auf",
      to: "no.absturz",
    },
  },
  // Scenario 13: the summary of the 2024 edition replaces that of 2015;
  // the old one stays in the history, and what rested on it is pointed to
  // the new one.
  {
    at: "2024-08-26",
    step: {
      kind: "relate",
      as: "human",
      by: "martin.graf",
      key: "no.brand",
      rel: "widerspricht",
      to: "no.brand-2015",
      note: "Neue Ausgabe 2024: maschinell ab 600 m² statt 1 000 m².",
    },
  },
  {
    at: "2024-09-02",
    step: {
      kind: "resolve",
      by: "martin.graf",
      key: "no.brand",
      other: "no.brand-2015",
      outcome: "supersede",
      winner: "this",
      note: "Ausgabe 2024 gilt ab 1. Januar 2025.",
    },
  },
  {
    at: "2025-04-28",
    step: {
      kind: "relate",
      as: "human",
      by: "reto.brunner",
      key: "sh.dach",
      rel: "verfeinert",
      to: "as.absturz",
      note: "Shed-Dach: Seitenschutz nicht möglich, darum immer Auffangsicherung.",
    },
  },
  {
    at: "2025-10-27T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "andrea.keller",
      key: "gl.umbau",
      rel: "betrifft",
      to: "as.gefahrstoffe",
    },
  },
  {
    at: "2025-11-03T13:00:00Z",
    step: {
      kind: "relate",
      as: "human",
      by: "petra.schmid",
      key: "vo.holzfassade",
      rel: "beruht_auf",
      to: "hb.fassaden",
    },
  },
  // Scenario 11: a decision of the management (shared, read by the
  // management only) contradicts a new rule of Arbeitssicherheit. Whoever
  // may not read the management's bundle and wants to confirm the rule is
  // refused without being told where the other side lies.
  {
    at: "2026-10-26",
    step: {
      kind: "relate",
      as: "human",
      by: "andrea.keller",
      key: "ge.kontrollen",
      rel: "widerspricht",
      to: "as.allein",
      note: "Kontrollgänge allein mit Telefonmeldung gegen «nie allein».",
    },
  },
  // Scenario 14: the review cycle opens what is overdue (ADR 0023, 0038).
  { at: "2026-11-16T06:00:00Z", step: { kind: "cycle", cap: 25 } },
];
