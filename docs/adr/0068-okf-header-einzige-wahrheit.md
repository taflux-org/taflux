# ADR 0068 — Der OKF-Header ist die einzige Wahrheit: eine Datei je Notiz, eine Zeile je Abschnitt, Vertrauen abgeleitet

## Status

Accepted, 2026-11-08 (Umbau auf das Format `taflux-okf/1`). Festgehalten
2026-11-30 aus dem Entwurf
[`graveyard/entwurf/okf-nativ.md`](../graveyard/entwurf/okf-nativ.md), der
die Einzelheiten, Beispiele und Pflichtfälle enthält.
Den Betreiber (`operator`) als Bestätiger in Punkt 16 ersetzt ADR 0014
(Punkt 7): Es bestätigt die angemeldete Person.
Die Inklusionen im Demo (Punkt 13) entfallen mit ADR 0017; das Bundle
`inbox` ersetzt ADR 0013 (Eingang je Bundle).
Den Namen des Schlüssels in Punkt 3 ersetzt ADR 0097 (`x-taflux-state`,
Profil `taflux-okf/2`); in Punkt 15 den Zeitpunkt in Datei-`verified` und
die Bedeutung von `generated` ADR 0095; die OKF-Fassung (v0.3) ADR 0096.
Punkt 12 (der Export übersetzt nicht) lockert ADR 0098 für die Option
`--links remove` des Exports.

## Context

Open Knowledge Format (OKF) v0.2 beschreibt Wissen als Markdown-Datei mit
einem YAML-Header (Frontmatter). Andere Programme (Consumer) lesen diese
Felder: `type`, `status`, `verified`, `stale_after` und weitere.
taflux braucht darüber hinaus Zustand je Abschnitt: Gültigkeit,
Klassifizierung, Verbindlichkeit, Bestätigungen und Kanten.

Diesen Zustand hielt taflux in einer zweiten Datei neben jeder Notiz
(Sidecar, `*.meta.yaml`). Das hatte drei Folgen:

- **Zwei Dateien können auseinanderlaufen.** Text und Zustand müssen im
  selben Commit landen, sonst stimmt die Bestätigung nicht mehr zum Text.
- **Ausliefern hiess Übersetzen.** Der Export baute aus Sidecar und Text
  einen OKF-Header. Jedes Feld konnte dabei falsch übersetzt werden.
- **Gespeichertes Vertrauen veraltet still.** Ein gespeichertes
  `trust: confirmed` blieb stehen, wenn ein Agent den Text danach änderte.

### Out of Scope

- Tripel je Abschnitt (Meilenstein 9): nur der Dateiname ist reserviert.
- Maschinelle Prüfung und Autonomie-Rahmen (Meilenstein 6): nur der Platz
  im Header ist festgelegt.
- Wer bestätigen darf, regeln ADR 0014 und ADR 0016.

## Decision

1. **Keine Sidecar-Datei.** Der YAML-Header der `.md` ist die einzige
   Wahrheit. Das Commit-Gate lehnt jede `*.meta.yaml` ab.
2. **OKF-Felder nativ, mit OKF-Bedeutung:** `type`, `title`,
   `description`, `tags`, `status`, `generated`, `verified`,
   `stale_after`, `sources`. taflux deutet keines davon um.
3. **Alles taflux-Eigene steht unter genau einem Schlüssel `taflux:`.**
   Es gibt keine Präfixe und keine weiteren Schlüssel auf oberster Ebene.
4. **Eine Zeile je Abschnitt** (`taflux.sections`, YAML im Flow-Stil). Ein
   Abschnitt ist eine Zeile im Diff und eine Zeile im `grep`.
5. **Die Gültigkeit ist eine eigene Achse `validity`**
   (`current | superseded | retired`). `status` gehört allein OKF.
6. **Vertrauen wird nicht gespeichert, sondern abgeleitet**, aus
   `verified` je Abschnitt (wer, wann, Hash des Textes) und `reopened`.
   «Vertrauen» bleibt ein Begriff in Oberfläche und Konzept, ist aber kein
   Feld.
7. **Jede Wahrheit steht genau einmal.** Abgeleitetes steht nur dort im
   Header, wo ein fremder Consumer es braucht (die OKF-Felder auf
   Dateiebene, `taflux.classification`). Das Gate rechnet es nach. Eine
   Kante steht nur bei dem Abschnitt, dem sie gehört; die Gegenseite
   erfährt sie aus dem Index.
8. **Tripel liegen später in `<name>.facts.yaml`.** Der Name ist
   reserviert; das Gate lässt die Datei zu, und wer einen Abschnitt
   löscht, löscht auch seine Einträge darin.
9. **Vorgeschlagene Änderungen, maschinelle Prüfung und Autonomie-Rahmen
   sind Zustand** und stehen in der Zeile des Abschnitts. Messwerte
   (Bewertungen, Zähler, Drift) gehören in den Index, nie in den Header.
10. **Eine maschinelle Prüfung ist ein `process:`-Eintrag in `verified`**
    und ergibt in OKF die Stufe *machine-confirmed*.
11. **Klassifizierung, Verbindlichkeit (`tier`) und Pflege (`curation`)
    stehen in jeder Zeile ausgeschrieben.** Vorgaben von Datei, Bundle
    oder `type` werden beim Anlegen übernommen, nicht beim Lesen vererbt.
    `taflux.defaults` trägt nur `owner`, `review_interval` und
    `curation_cap`.
12. **Der Export filtert und übersetzt nicht:** nach Vertrauensraum
    filtern, `retired` entfernen, die Faltung neu rechnen und Auslassungen
    in `taflux.omitted` ausweisen. Ohne Filter ist der Export byte-gleich
    mit dem Repository.
13. **Statt eines Migrationswerkzeugs gibt es `taflux demo`.** Der Befehl
    erzeugt ein vollständiges Demo-Repository über die gewöhnlichen
    Schreibwege, mit fester Uhr und festen Kennungen. Zwei Läufe ergeben
    byte-gleiche Bäume; dieselben Daten sind das Golden Fixture der Tests.
14. **Kanonische Form:** Den Header schreibt nur der Serialisierer der
    Kern-Bibliothek (`header.ts`), in fester Reihenfolge und ohne
    Kommentare. Gleiche Daten ergeben byte-gleiche Ausgabe. Das Gate
    verlangt: Einlesen und neu Schreiben ergibt den Header byte-gleich.
15. **Ableitungen** (`derive.ts`): Ein Abschnitt ist bestätigt, wenn ein
    `human:`-Eintrag den Hash seines heutigen Textes trägt und jünger ist
    als `reopened`. Die Datei bekommt die Stufe ihres schwächsten
    Abschnitts. Ein Consumer liest aus der Datei also nie mehr Vertrauen
    heraus, als ihr schwächster Abschnitt hat. Ändert sich der Text, ändert
    sich der Hash; jede maschinelle Textänderung nimmt den Abschnitt so von
    selbst aus dem Cloud-Index.
16. **Felder, die Vertrauen tragen, schreiben nur eigene Wege des
    Servers:** `verified` und `classification_confirmed_at` nur das
    Bestätigen durch einen Menschen und interne Läufe, `reopened` nur die
    Prüfläufe. Ein Agent kann sie über `set_section_state` nicht setzen.
    Jeder Schreibvorgang rechnet die abgeleiteten Felder neu und schreibt
    Text und Header in einem Commit. Das Gate lehnt neue `human:`-Einträge
    ab, die nicht aus einem Bestätigungsvorgang stammen.
17. **Das Commit-Gate prüft in fester Reihenfolge** (`gate.ts`): Pfade,
    OKF-Minimum, keine Sidecar, Vokabular, Schema `taflux-okf/1`,
    kanonische Form, Ableitungen, Autorenschaft, Bundle-Regeln. Jeder
    Fehlschlag lehnt den Commit ab.

## Considered Options

**Sidecar behalten, Export übersetzt.** So war es. Verworfen, weil zwei
Dateien auseinanderlaufen können und jede Übersetzung eine Fehlerquelle
ist (siehe Context).

**Vertrauen speichern (`trust: confirmed`).** Verworfen: Ein gespeicherter
Wert bleibt stehen, wenn sich der Text ändert. Aus dem Hash abgeleitet,
verfällt die Bestätigung mit jeder Textänderung von selbst.

**Vorgaben zur Lesezeit vererben.** Spart bei einer Zeile je Abschnitt
kaum Platz. Verworfen, weil `grep "classification: secret"` vererbte
Werte nicht fände und weil das Herabstufen einer Datei-Vorgabe still alle
erbenden Abschnitte mitzöge.

**Mehrzeilige Abschnittseinträge.** Lesbarer im Editor, aber ein
Abschnitt wäre im Diff und im `grep` nicht mehr eine Zeile.

**Ein Migrationswerkzeug.** Verworfen, weil es keinen Bestand gab; das
Demo prüft zugleich Schreibwege und Gate.

## Consequences

- Jede `.md` ist jederzeit ein vollständiges OKF-v0.2-Konzept, ohne
  zweite Datei.
- Eine Handbearbeitung des Headers, die von der kanonischen Form
  abweicht, wird abgelehnt, auch wenn sie inhaltlich harmlos wäre.
- Wer eine Bestätigung braucht, bekommt sie nur über den
  Bestätigungsvorgang; ein `git commit` von Hand läuft am Gate vorbei,
  solange Personen Schreibzugriff auf das Repository haben (ADR 0014,
  Punkt 8).
- Das Vertrauen einer Datei muss bei jedem Lesen gerechnet werden, nicht
  nur gelesen.

## References

- Code: `packages/knowledge-store/src/header.ts`, `derive.ts`, `gate.ts`,
  `lifecycle.ts`, `transitions.ts`, `okf-export.ts`, `runtime.ts`,
  `relations.ts`
- Tests: `packages/knowledge-store/test/header.test.ts`,
  `derive.test.ts`, `guards.test.ts`, `okf-export.test.ts`;
  `packages/mcp-server/test/okf-native.test.ts`
- Entwurf: [`graveyard/entwurf/okf-nativ.md`](../graveyard/entwurf/okf-nativ.md)
- ADR 0013, ADR 0014, ADR 0016, ADR 0017
