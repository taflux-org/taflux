# Bauvorlage: OKF-nativer Header

*Arbeitsanweisung für den Umbau von Sidecar-Datei auf OKF v0.2-Frontmatter mit `taflux:`-Erweiterung. Grundlage: Entscheidungen vom 2026-11-03. Es gibt keinen Bestand; es wird nichts migriert.*

DAFÜR: npm kommando zum Löschen und Aufbau von Demo Daten - wie Du das machst - obliegt Deiner Verantwortung.
- mindestens 5 maximal 10 Dateien mit je einem bis max. 10 Absätzen. Maximale Hierarchietiefe der Absätze ist drei.
- Verknüpfung von Absätzen Datei-intern (prev / next sibling usw.) und Dateiübergreifend mit stabiler Abschnitts-id
- falls Du die sqlite Datenbank benötigst - frag mich und sag, wo ich sie finde 

------

## 0. Ziel in einem Satz

**Jede `.md`-Datei im Repository ist zu jedem Zeitpunkt ein vollständiges, vertrauenskorrektes OKF-v0.2-Konzept — ohne zweite Datei, ohne Übersetzung beim Export.** Was OKF nicht abbildet, steht in genau einem Namensraum `taflux:`, eine Zeile je Abschnitt.

## 1. Entscheidungen

| # | Entscheidung |
|---|---|
| E1 | Keine Sidecar-Datei. Der YAML-Header der `.md` ist die einzige Wahrheit. `*.meta.yaml` existiert nicht mehr; das Gate lehnt sie ab. |
| E2 | OKF-Felder werden **nativ** und **mit OKF-Semantik** geschrieben, nie umgedeutet: `type`, `title`, `description`, `tags`, `status`, `generated`, `verified`, `stale_after`, `sources`. |
| E3 | Alles taflux-Eigene steht unter genau einem Schlüssel `taflux:`. Keine `ta-`-Präfixe, keine weiteren Top-Level-Schlüssel. |
| E4 | Zustand je Abschnitt in **Flow-Stil, eine Zeile je Abschnitt** (`taflux.sections`). Ein Abschnitt ist eine Zeile im Diff und eine Zeile im `grep`. |
| E5 | Lebenszyklus ist eine eigene Achse **`validity`** (`current \| superseded \| retired`). Der Schlüssel `status` gehört ausschliesslich OKF. |
| E6 | Vertrauen wird **nicht gespeichert, sondern abgeleitet** aus `verified` je Abschnitt (Akteur, Zeitpunkt, Text-Hash) und `reopened`. `trust` bleibt Begriff in Oberfläche und Konzept, ist aber kein Feld. |
| E7 | Jede Wahrheit wird genau einmal gespeichert. Abgeleitetes wird nur gespeichert, wo ein fremder Consumer es braucht (OKF-Felder auf Dateiebene, `taflux.classification`). Das Gate prüft Übereinstimmung durch Neuberechnung. |
| E8 | Tripel (Meilenstein 9) liegen in `<name>.facts.yaml`. Jetzt nur reservieren, nicht bauen. |
| E9 | `proposed_changes`, `ai_review` und der Autonomie-Rahmen (Meilenstein 6) sind Zustand und stehen in der Abschnittszeile. Messwerte (Scores, Zähler, Drift) gehen in den Index, nie in den Header. |
| E10 | Eine maschinelle Prüfung (`ai_review: validated`) wird als `process:`-Eintrag in `verified` geführt und ergibt in OKF ehrlich die Stufe *machine-confirmed*. |
| E11 | **Klassifizierung, Verbindlichkeit und Pflegezuständigkeit werden je Abschnitt ausgeschrieben, nicht zur Lesezeit vererbt.** Datei- und Bundle-Vorgaben werden beim Anlegen **übernommen** (wie `operator`). `taflux.defaults` trägt nur noch `owner`, `review_interval`, `curation_cap`. |
| E12 | Der Export ist **Filterung**, keine Übersetzung: Vertrauensraum, `retired` entfernen, Auslassungen ausweisen, Faltung neu rechnen. |
| E13 | Statt eines Migrationswerkzeugs: `taflux demo` erzeugt ein vollständiges Demo-Repository (oder klont das veröffentlichte). Dieselben Daten sind das Golden-Fixture der CI. |

**Begründung zu E11** (die einzige Entscheidung, die über die Besprechung hinausgeht): Mit einer Zeile je Abschnitt spart Vererbung kaum Platz, kostet aber zweierlei. `grep "classification: secret"` fände vererbte Werte nicht, und die Herabstufung einer Datei-Vorgabe — bisher die riskanteste Einzeloperation, weil sie still alle erbenden Abschnitte mitzieht — existiert dann schlicht nicht mehr. Vorgaben sind Vorschläge beim Anlegen, keine Regeln beim Lesen.

<a id="tfx-56131bb"></a>
## 2. Das Format: `taflux-okf/1`

### 2.1 Beispiel

```yaml
---
type: guideline
title: Spesenreglement
description: Was erstattet wird, in welcher Höhe, mit welchem Beleg.
tags: [finanzen, spesen]
status: draft
generated: { by: human:mmuster, at: 2026-10-30T08:12:00Z }
verified:
  - { by: human:mmuster, at: 2026-09-12T10:00:00Z }
stale_after: 2026-12-12T00:00:00Z
sources:
  - { id: src-7f2a, resource: "dms:finanzen/reglement (Fassung 14)", title: Spesenreglement Finanzen, last_modified: 2026-10-01T00:00:00Z, taflux: { doc: d-91c3, version: 14, hash: "sha256:…" } }
taflux:
  profile: taflux-okf/1
  classification: internal
  defaults: { owner: leitung-finanzen, review_interval: 3M, curation_cap: human_on_doubt }
  sections:
    - { id: sec-b1e8d4, validity: current, tier: binding, classification: internal, classification_confirmed_at: 2026-09-12T10:00:00Z, curation: human_only, sources: [src-7f2a], verified: [{ by: human:mmuster, at: 2026-09-12T10:00:00Z, hash: "sha256:3f9a…" }] }
    - { id: sec-c2f9a1, validity: superseded, superseded_by: sec-d4e117, retention: history, tier: binding, classification: internal, curation: human_only, verified: [{ by: human:mmuster, at: 2026-06-02T09:00:00Z, hash: "sha256:a01c…" }] }
    - { id: sec-d4e117, validity: current, tier: binding, classification: internal, curation: human_only, edges: [{ type: ersetzt, to: sec-c2f9a1, state: confirmed }] }
---
```

### 2.2 Dateiebene

| Schlüssel | Art | Regel |
|---|---|---|
| `type`, `title`, `description`, `tags` | primär | wie bisher; `type`/`tags` aus dem Vokabular |
| `status` | **abgeleitet** | Faltung §3.3; immer ausgeschrieben, nie weggelassen |
| `generated` | primär | bei jedem Schreibvorgang gesetzt: `by` = Akteur des Vorgangs, `at` = Zeitpunkt. Wird **nie** aus `verified` abgeleitet |
| `verified` | **abgeleitet** | Faltung §3.3 |
| `stale_after` | **abgeleitet** | Faltung §3.3 |
| `sources` | primär | Quelleinträge der Datei; Abschnitte verweisen per `id`. Herkunftszeiger und Recherche-Angaben stehen im Eintrag unter `taflux:` |
| `taflux.profile` | primär | immer `taflux-okf/1` |
| `taflux.classification` | **abgeleitet** | Maximum über alle Abschnitte (für Consumer, die die Datei am Stück lesen) |
| `taflux.defaults` | primär | nur `owner`, `review_interval`, `curation_cap` |
| `taflux.sections` | primär | §2.3 |

`sources[].taflux` kennt: `doc`, `version`, `hash` (Herkunftszeiger eines Imports, nie Dateipfad im Klartext), `researched_at`, `query` (Recherche; `resource` ist dann die URL). `last_modified` ist das native OKF-Feld und der Ausgabekanal des Source Watchers.

### 2.3 Abschnittszeile

Eine Zeile je Überschrift mit Abschnitts-ID, in **fester Schlüsselreihenfolge**. Fehlende optionale Schlüssel werden weggelassen, nie leer geschrieben.

| # | Schlüssel | Pflicht | Inhalt |
|---|---|---|---|
| 1 | `id` | ja | Abschnitts-ID, muss einer Überschrift entsprechen |
| 2 | `validity` | ja | `current \| superseded \| retired` |
| 3 | `superseded_by` | bei `superseded` | Abschnitts-ID oder `bnd_…:sec-…`; sonst verboten |
| 4 | `retention` | nein | `lesson \| history \| reference`; verboten bei `current` |
| 5 | `tier` | ja | `binding \| recommended \| informational` |
| 6 | `classification` | ja | `public \| internal \| confidential \| secret` |
| 7 | `classification_confirmed_at` | nein | nur serverseitig, nur durch menschlichen Akt |
| 8 | `curation` | ja | `human_only \| human_on_doubt \| ai_curated` |
| 9 | `owner` | nein | Rolle/Team, nie Person; sonst `defaults.owner` |
| 10 | `review_interval` | nein | sonst `defaults`, sonst `type`-Vorgabe |
| 11 | `origin` | nein | `import` |
| 12 | `sources` | nein | Liste von `sources[].id` der Datei |
| 13 | `monitor` | nein | Kennung eines Wert-Monitors |
| 14 | `reopened` | nein | `{ at, reason }`, `reason ∈ interval \| source \| neighbor \| hint \| edge` |
| 15 | `verified` | nein | Liste `{ by, at, hash }`; nur serverseitig |
| 16 | `ai_review` | nein | `{ status, checked_at, evidence, chain }` (M6) |
| 17 | `frame` | nein | Autonomie-Rahmen `{ features, hash }` (M6) |
| 18 | `proposed_changes` | nein | `[{ key, from, to, reason, at }]` |
| 19 | `edges` | nein | `[{ type, to, state }]`, `type` aus dem geschlossenen Kantenvokabular. *Nachtrag 2026-11-09: zusätzlich `note?` (eine Zeile, höchstens 200 Zeichen), siehe Konzept «Typisierte Kanten».* |

Die Reihenfolge der Zeilen folgt der Reihenfolge der Überschriften in der Datei.

### 2.4 Kanonische Serialisierung

Der Header wird **ausschliesslich** vom Serialisierer der Kern-Bibliothek geschrieben. Er ist deterministisch: gleiche Daten ergeben byte-gleiche Ausgabe.

- Dateiebene im Blockstil in der Reihenfolge der Tabelle §2.2; `sources`- und `verified`-Einträge je eine Flow-Zeile.
- `taflux.sections`: je Abschnitt genau eine Flow-Zeile, Schlüssel in der Reihenfolge §2.3.
- Zeitstempel ISO 8601 mit `Z`, sekundengenau. Hashes in Anführungszeichen. Strings nur quotiert, wo YAML es verlangt.
- Keine Kommentare im Header (sie überlebten keinen Round-Trip).

Das Gate prüft: *Parsen und erneut Serialisieren ergibt den Header byte-gleich.* Damit ist jede Handbearbeitung, die vom kanonischen Format abweicht, ein abgelehnter Commit — auch wenn sie inhaltlich harmlos wäre.

### 2.5 Reserviert: `<name>.facts.yaml`

Ab Meilenstein 9 Ablage der Tripel je Abschnitt. Jetzt: Name reservieren, Gate lässt die Datei zu (sie ist keine `.md` und für OKF unsichtbar), Löschen eines Abschnitts entfernt seine Einträge darin. Kein Schema, kein Code.

<a id="tfx-1dd0cec"></a>
## 3. Ableitungen

### 3.1 Bezeichnungen je Abschnitt

- `B` = sha256 über den normalisierten Abschnittstext (dieselbe Normalisierung wie bisher für den Bestätigungsanker).
- `R` = `reopened.at`, sonst −∞.
- `H` = menschliche Einträge (`by` beginnt mit `human:`) mit `hash = B`.
- `P` = Prozess-Einträge (`process:`) mit `hash = B`.

### 3.2 Zustand je Abschnitt

| Abgeleitet | Regel |
|---|---|
| **bestätigt** (`trust: confirmed`) | ∃ h ∈ H mit h.at > R |
| **bestätigt, nicht diese Fassung** | nicht bestätigt ∧ ∃ `human:`-Eintrag mit `hash ≠ B` |
| **unbestätigt** | sonst |
| OKF-Stufe | *human-reviewed* wenn bestätigt; *machine-confirmed* wenn ∃ p ∈ P mit p.at > R; sonst *unverified* |
| `last_reviewed` | spätestes `at` aller `human:`-Einträge (auch mit altem Hash — es ist die Letztsichtung) |
| `stale_after` | spätestes `at` aller Einträge in H ∪ P mit at > R, plus Intervall; fehlt, wenn es keinen gibt |
| **cloud-fähig** | Klassifizierung auflösbar ∧ Raum erlaubt sie ∧ `classification_confirmed_at` gesetzt ∧ H ≠ ∅ ∧ OKF-Stufe ≠ *unverified* |

Die letzte Zeile ist die bisherige Fail-closed-Regel, nur ohne gespeichertes `trust`: H ≠ ∅ heisst «ein Mensch hat genau diesen Text gesehen» — damit verlässt jede maschinelle Textänderung den Cloud-Index von selbst, weil sich B ändert.

**Erneuern (M6)** hängt einen `process:taflux-renewal`-Eintrag mit aktuellem B an. Der Text bleibt, der menschliche Eintrag bleibt gültig, die Frist läuft weiter.

**Rollierender Zyklus, Source Watcher, Kaskade, Veraltungshinweis** setzen `reopened`. Das ist ein Commit — die Herabstufung bleibt ein sichtbares Ereignis, und die Backlog-Obergrenze wirkt, weil nur wiedereröffnet wird, was der Lauf auswählt. Ein überfälliger, noch nicht wiedereröffneter Abschnitt bleibt bestätigt und exportiert ein `stale_after` in der Vergangenheit.

### 3.3 Faltung auf Dateiebene

Gefaltet wird über alle Abschnitte mit `validity ≠ retired`.

| Feld | Regel |
|---|---|
| `status` | `deprecated` wenn alle `superseded`; sonst `draft` wenn mindestens einer nicht *human-reviewed*; sonst `stable` |
| `verified` | Stufe der Datei = niedrigste Stufe ihrer Abschnitte. *human-reviewed*: je beteiligtem `human:`-Akteur ein Eintrag mit dem **ältesten** gültigen `at`, dazu je `process:`-Akteur einer. *machine-confirmed*: **nur** die `process:`-Einträge. *unverified*: kein `verified`. |
| `stale_after` | frühestes über die Abschnitte; weglassen, wenn keiner eines hat |
| `taflux.classification` | höchste Stufe |

Die zweite Zeile ist die Kernregel: Ein Consumer leitet aus der Datei nie eine höhere Stufe ab als die ihres schwächsten Abschnitts.

<a id="tfx-97255df"></a>
## 4. Schreibpfade

| Operation | schreibt |
|---|---|
| `create_section` | Abschnittszeile; `classification`, `tier`, `curation` **übernommen** aus Datei-/Bundle-/`type`-Vorgabe (Agent darf höher einstufen); kein `verified`; `generated` |
| `write_section` | Text; `generated`. `verified` bleibt unberührt (der alte Hash passt dann nicht mehr — das ist gewollt) |
| `set_section_state` | `validity`, `superseded_by`, `retention`, `tier`, `classification` (nur höher), `curation` (nur Richtung `human_only`), `owner`, `review_interval`, `edges` (nur hinzufügen). Verweigert `verified`, `classification_confirmed_at`, `reopened`, `frame` |
| `propose_state_change` | `proposed_changes` |
| `confirm_section` (app-only, Token) | hängt `{ by: human:<operator>, at, hash: B }` an; bei gesehener Stufe `classification_confirmed_at`; entfernt erledigte `proposed_changes`; leert `reopened` nicht (es bleibt als Historie im Feld, bis ein neues kommt) |
| Herabstufung Klassifizierung (app-only) | `classification`, `classification_confirmed_at` |
| interne Läufe | `reopened`; M6: `ai_review`, `process:`-Einträge |

Jeder Schreibvorgang rechnet die abgeleiteten Felder neu und schreibt Text und Header in **einem** Commit. `generated` wird nie aus `verified` abgeleitet und umgekehrt.

**Autorenschaft des Vertrauens.** `human:`-Einträge in `verified` und `classification_confirmed_at` entstehen ausschliesslich im app-only Pfad. Das Gate vergleicht den Header vor und nach dem Commit: Neu hinzugekommene `human:`-Einträge sind nur in Commits zulässig, die der Server als Bestätigungsvorgang markiert hat. Wie die Markierung heute zwischen Editor-Backend und MCP-Prozess transportiert wird, ist beim Code-Lesen festzustellen und beizubehalten.

<a id="tfx-9a228aa"></a>
## 5. Commit-Gate

In dieser Reihenfolge; jeder Fehlschlag lehnt ab.

0. Pfadprüfung (`_views/`, `schema/`: nur OKF-Minimum).
1. OKF-Minimum: parsebares Frontmatter, nicht-leeres `type`.
2. Keine `*.meta.yaml` im Baum.
3. Vokabular für `type`, `tags`, Kantentypen.
4. Schema `taflux-okf/1`: genau eine Zeile je Überschrift mit ID und keine Zeile ohne Überschrift; IDs eindeutig; Pflichtfelder; Abhängigkeiten (`superseded_by`, `retention`); `sources`-Verweise auflösbar.
5. Kanonische Form (§2.4): Round-Trip byte-gleich.
6. Ableitungen (§3.3): abgeleitete Felder gleich Neuberechnung.
7. Autorenschaft (§4).
8. Bundle-Regeln wie bisher (Sichtbarkeit, Inklusion, Verweise). *Inklusion und die Verweisregel sind seit 2026-11-18 entfallen (ADR 0017).*

<a id="tfx-984f3ca"></a>
## 6. Export: Filtern statt Übersetzen

`taflux export --bundle <pfad> --space <raum> --out <ziel>`

1. Abschnitte mit `validity: retired` aus Text **und** `taflux.sections` entfernen.
2. Abschnitte, die im Raum nicht sichtbar sind, ebenso entfernen.
3. Faltung §3.3 über den Rest neu rechnen.
4. `taflux.omitted: { count, reasons }` ergänzen, wo etwas entfernt wurde.
5. Optional `--plain`: `taflux:`-Block und `sources[].taflux` entfernen; die nativen Felder bleiben korrekt, weil sie vor dem Entfernen gerechnet wurden.
6. Audit-Ereignis wie bisher; Schreiben ins Repository selbst verweigern.

Es gibt keine Feldübersetzung mehr. Ohne Filter (offener Raum, nichts `retired`) ist der Export byte-gleich mit dem Repository — das ist der Nachweis, dass das Repository nativ ist, und gehört als Test in die CI.

Der `operator` aus `schema/repo.md` wird **zur Bestätigungszeit** gebraucht, nicht mehr zur Exportzeit. Die Prüfung «ohne `operator` keine Bestätigung» bleibt; die Prüfung «ohne `operator` kein Export» entfällt.

<a id="tfx-0db1a28"></a>
## 7. Demo-Daten: `taflux demo`

```
taflux demo init [<ziel>]          # erzeugt ein Demo-Repository lokal
taflux demo init --from <git-url>  # klont das veröffentlichte Demo-Repository
```

- **Eine Quelle:** Der Generator liest eine im Paket enthaltene Fixture-Beschreibung (Texte, Zustände, Kanten). Aus ihr entstehen das lokale Demo, das veröffentlichte Demo-Repository und das CI-Golden-Fixture. Kein zweiter, handgepflegter Datensatz.
- **Deterministisch:** feste Uhr, feste IDs, feste Commit-Autoren (`operator: human:demo`). Zweimal ausgeführt ergibt byte-gleiche Bäume.
- **Echte Historie:** Der Generator erzeugt die Zustände über die regulären Schreibpfade (§4) in einer Folge von Commits, nicht durch Hinschreiben des Endzustands. Damit prüft das Demo zugleich Schreibpfade und Gate.
- **Inhalt** — ein Behälter mit `schema/` und den Bundles `foundation`, `internal`, `alpha`, `inbox`; mindestens je ein Abschnitt für:
  - bestätigt und frisch; bestätigt und überfällig (`stale_after` in der Vergangenheit); bestätigt, nicht diese Fassung; unbestätigt; wiedereröffnet durch Intervall und durch Quelle;
  - `superseded` mit Nachfolger, `retired` mit `retention: lesson`;
  - jede Klassifizierungsstufe, `secret` ohne `classification_confirmed_at`;
  - `proposed_changes` (Anhebungswunsch);
  - je ein Kantentyp, davon eine `ausnahme_von` über Dateigrenzen;
  - Recherche-Quelle mit `researched_at`/`query`; importierter Abschnitt mit `origin: import` und Herkunftszeiger;
  - eine Datei mit *machine-confirmed*-Abschnitt (als Fixture, auch wenn M6 noch nicht läuft);
  - eine Inklusion `alpha → foundation` und eine widersprüchliche Regel zwischen zwei gleichrangig eingeschlossenen Bundles. *(Inklusionen seit 2026-11-18 entfallen, ADR 0017; die alte Demo seit 2026-11-18 ersetzt.)*
- Am Ende druckt der Befehl drei Beispielaufrufe (`grep`, `taflux export`, MCP-Suche), die zeigen, was das Demo vorführt.

## 8. Pflichtfälle (Tests)

1. Round-Trip: jede Fixture-Datei parsen und serialisieren ergibt byte-gleiche Ausgabe.
2. Gate lehnt ab: Mehrzeilen-Abschnittseintrag; fehlende Zeile zu einer Überschrift; Zeile ohne Überschrift; `*.meta.yaml`; `status: current` (falscher Wertebereich); abweichendes `verified` auf Dateiebene; von Hand ergänzter `human:`-Eintrag.
3. `write_section` an bestätigtem Abschnitt → «bestätigt, nicht diese Fassung», Datei `status: draft`, Datei-`verified` entfällt, Abschnitt verlässt den Cloud-Index.
4. `confirm_section` → neuer Eintrag mit aktuellem Hash; Datei wird `stable`, wenn alle übrigen bestätigt sind.
5. Ein unbestätigter Abschnitt unter vier bestätigten → Datei ohne `verified`.
6. Datei mit einem *machine-confirmed*- und sonst *human-reviewed*-Abschnitten → Datei-`verified` enthält **nur** `process:`-Einträge.
7. `reopened` durch Zyklus → unbestätigt trotz gültigem Hash; nur so viele wiedereröffnet wie die Obergrenze zulässt.
8. Erneuern mit `process:taflux-renewal` → Stufe bleibt *human-reviewed*, `stale_after` rückt vor.
9. `grep -rn "classification: secret" --include=*.md` findet **jeden** `secret`-Abschnitt samt ID (gilt wegen E11).
10. Agent über MCP: `set_section_state` mit `verified`, `classification_confirmed_at`, niedrigerer `classification` oder `curation` Richtung Autonomie → abgelehnt.
11. Export im offenen Raum ohne `retired` → byte-gleich zum Repository. Export in einen gefilterten Raum → kein `secret` im Text, nicht im Header, nicht im Aggregat; `taflux.omitted` gesetzt.
12. `taflux demo init` zweimal → byte-gleich; jedes Demo-Bundle besteht das Gate; jede Demo-Datei ist für einen OKF-Consumer konform (CI-Lauf gegen den angepinnten OKF-Commit).
13. Löschen eines Abschnitts entfernt Text, Zeile und (falls vorhanden) seine Einträge in `<name>.facts.yaml`.
14. Alle bestehenden Unit- und Browser-Tests grün; Editor zeigt die sechs Achsen unverändert (Vertrauen jetzt abgeleitet).

## 9. Umbaureihenfolge

1. **Kern-Bibliothek:** Datenmodell, Parser, kanonischer Serialisierer, Ableitungen (§3). Sidecar-Lese-/Schreibcode entfernen. Bestehende Funktionen für Aggregat und Export-Faltung (`computeAggregate`, `rollUpForExport` o. ä.) zu **einer** Faltung zusammenführen — es gibt nur noch eine.
2. **Gate** (§5).
3. **MCP-Werkzeuge** (§4): Feldnamen `status → validity`, `trust` aus Ein- und Ausgaben als gespeichertes Feld entfernen und als abgeleitetes in `structuredContent` liefern.
4. **Index-Bau:** Cloud-Eignung nach §3.2.
5. **Export** (§6).
6. **Editor:** liest/schreibt nur noch über MCP wie bisher; Anzeigen auf abgeleitetes Vertrauen umstellen; Dropdown «Gilt» schreibt `validity`.
7. **`taflux demo`** (§7) und CI-Fixture darauf umstellen.
8. **Konzept nachführen** (§10).

## 10. Dokumentationsauftrag

Das Konzept `taflux-konzept_verbessert.md` wird so geschrieben, **als sei der OKF-native Header von Anfang an der Plan gewesen**: keine «Korrektur»-, «Nachtrag»- oder «ursprünglich»-Formulierungen zu diesem Thema, keine Herleitung über die Sidecar.

Betroffene Stellen:

- TL;DR, Eigenschaft 1 und 2: «Zustand pro Abschnitt im OKF-Header», nicht «in einer Sidecar-Datei».
- **Datenmodell:** «Zwei Dateien pro Wissenseinheit» wird «Eine Datei pro Wissenseinheit»; «Die Sidecar-Datei konkret» wird «Der Header konkret» (Inhalt aus §2); Feld-Regeln entsprechend.
- **Die OKF-Abbildung:** neu um E2/E3/E7 gebaut; Faltung nach §3.3; `verified` mit drei Stufen inkl. *machine-confirmed*; «Ausliefern ist Übersetzen» wird «Ausliefern ist Filtern» (§6).
- **Die sechs Achsen:** Achse 1 heisst `validity`; Achse 3 als abgeleitete Achse beschreiben (§3.2) inkl. `reopened`; «Drei Ebenen» auf E11 umschreiben (Vorgaben werden übernommen, nicht vererbt) — der Absatz zur Herabstufung der Datei-Vorgabe entfällt, ebenso der entsprechende Risikopunkt im Vertraulichkeits-Routing.
- Fail-closed-Bedingungen der Achse 0 auf §3.2 formulieren.
- Verzeichnisstruktur: «Jede `.md`-Datei hat ihre `.meta.yaml` daneben» streichen; `<name>.facts.yaml` als reserviert nennen.
- Rollierender Zyklus, Source Watcher, Maschinelle Pflege: «setzt auf `trust: unconfirmed`» wird «setzt `reopened`»; Erneuern als `process:`-Eintrag.
- Commit-Ablauf und Gate-Schritte (§5); MCP-Konventionen «Atomarität» (eine Datei).
- Roadmap M2: «Alle sechs Achsen im OKF-Header», `taflux demo` statt Migrationsmodus; Umsetzungsstand-Kasten: `taflux-migrate` entfällt.
- Offener Punkt «Wo die Datei-Vorgaben leben» ist entschieden und wird gestrichen.
- Der Hinweis «OKF ist v0.1-Draft» wird auf v0.2 korrigiert.
- Prüf-Checkliste um §8 ergänzen; Lern-Agent-Anhang: Feldnamen.

------

*Vor dem Bau beim Code-Lesen zu klären und in diese Vorlage nachzutragen: (a) die bestehende Text-Normalisierung für den Hash, (b) wie der Bestätigungsvorgang heute als solcher markiert wird, (c) welche Panels Sidecar-Felder direkt lesen.*

### Antworten aus dem Code-Lesen (2026-11-08)

**(a) Text-Normalisierung für den Hash.** Dieselbe wie der frühere Bestätigungsanker (`confirmation.ts`, `reviewed_body_hash`): Zeilenenden CRLF → LF, dann `trim()`, SHA-256 über den Abschnittstext ohne Überschrift. `B` wird jetzt mit Präfix `sha256:` geschrieben (`derive.ts`, `bodyHash`). Folge: Zeilenenden und Leerzeilen am Rand entwerten keine Bestätigung, jede andere Änderung schon. Die Überschrift gehört nicht zu `B`; eine geänderte Überschrift wiedereröffnet den Abschnitt (`reopened.reason: heading` — ein sechster Grund neben den fünf aus §2.3).

**Nachtrag 2026-11-09 (Linkadressen).** Neue Bestätigungen speichern nicht mehr `B`, sondern `anchorHash`: `B` über den Text, in dem jedes Linkziel auf einen Abschnitt (`](…sec-…)`) auf die Abschnitts-ID gekürzt ist. Abschnitts-IDs sind eindeutig, also bleibt der Inhalt gleich gebunden; nur die Adresse (Datei, Bundle) zählt nicht mehr. Grund: Verschieben schreibt Links in anderen Notizen auf die neue Adresse um, ohne deren Prüfung aufzuheben. Ein Eintrag zählt, wenn sein Hash `B` oder `anchorHash` des Textes ist; ältere Einträge (genaues `B`) bleiben gültig, `verified` bleibt append-only.

**(b) Wie der Bestätigungsvorgang als solcher markiert wird.** Heute über die Prozessgrenze, nicht über ein Token: Das Editor-Backend läuft als `actor: human`, der MCP-Prozess der Agenten als `agent`; `confirm_section` ist app-only und verlangt einen benannten `operator` in `schema/repo.md`. Beim Umbau beibehalten und dem Gate bekannt gemacht: Die Schreibpfade übergeben `Authorship { actor, confirming, internalRun }` im selben Prozess an `runCommitGate`; neue `human:`-Einträge und `classification_confirmed_at` sind nur bei `confirming`, `process:`-Einträge nur bei `internalRun` zulässig, und keiner darf entfernt oder geändert werden. Ein Review-Token gibt es noch nicht. **Für den nächsten Meilenstein (Team-Funktionen, Authentisierung) als Todo vermerkt** (`todo.md` K): Mit Authentisierung muss die Markierung über die Prozessgrenze reisen, gebunden an Person, Abschnitt und Fassungs-Hash.

**(c) Welche Panels Sidecar-Felder direkt lasen.** Der Editor las sie nicht aus Dateien, sondern als `state` aus `structuredContent` von `read_note`, `list_review_queue` und `search_knowledge` — aber feldgenau: `AxesPanel` (`trust`, `status`, `last_reviewed`, «Wieder zur Prüfung» als `trust`-Patch), `NotePanel` (`trust` für den Bestätigen-Knopf, `previous_body`, `relations[].change/note` für ausstehende Kanten, Bestätigen als `set_section_state { trust: confirmed }`), `RelationsPanel` (`status`, `mirror`, `change`, `note`), `ResultList` (`relations` für die Widerspruchsmarke, `status`, `trust`), `App` und `query.ts` (`last_reviewed`, `trust` als Achse «Geprüft»). Umgestellt auf `state.validity`, `derived.trust`/`derived.last_reviewed`, `previous_body` auf Abschnittsebene, `edges` mit `state` und `confirm_section` mit `seen_classification`. Die Widerspruchsmarke wird über den ganzen Bestand gerechnet, weil die Kante nur noch bei ihrem Eigentümer steht; «Erwähnt von» liefert der Server aus dem Index.
