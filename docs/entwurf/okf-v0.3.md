# Entwurf: Umstieg auf OKF v0.3

*Entwurf vom 2026-12-18, aus einem Auftrag des Nutzers. Entscheide: §7,
erster Absatz. Die Fassung v0.3
von OKF liegt angepinnt unter [`../okf/okf-v0.3.md`](../okf/okf-v0.3.md),
die abgelöste unter [`../okf/okf-v0.2.md`](../okf/okf-v0.2.md). Die
Entscheide stehen in §7 mit Empfehlung; was entschieden ist, kommt in die
ADRs 0095 bis 0097. Die Erweiterungen, die nicht zur Verträglichkeit
gehören, liegen in [`../further_dev/okf-bundle-metadaten.md`](../further_dev/okf-bundle-metadaten.md)
und [`../further_dev/okf-weitere-moeglichkeiten.md`](../further_dev/okf-weitere-moeglichkeiten.md).*

<a id="tfx-cd1d348"></a>
## 1. Worum es geht

taflux schreibt jede Notiz als OKF-Konzept (ADR 0068): Die Datei ist
zugleich die Wahrheit von taflux und ein gewöhnliches OKF-Dokument, das
jedes fremde Programm lesen kann. Heute ist das OKF v0.2. OKF v0.3 ist
erschienen. Die Fassung präzisiert v0.2 und hat zwei Breaking Changes
(Änderungen, nach denen ein Leser einen bestehenden Wert anders versteht)
und drei neue, freiwillige Felder.

Ziel dieses Entwurfs, nach der 80/20-Regel:

- **Schreiben:** Was taflux schreibt, liest ein v0.3-Leser so, wie taflux
  es meint, vor allem das Vertrauen (wer hat was bestätigt).
- **Lesen:** Was ein anderes Programm in v0.3 schreibt, kann taflux mit
  `import_note` übernehmen, ohne das Wesentliche zu verlieren.
- **Keine neue Idee ohne Nutzen:** Was v0.3 anbietet, aber taflux nichts
  bringt, bleibt draussen, mit Begründung.

**Out of scope:** der Import eines ganzen fremden Bundles in einem Schritt
(heute: eine Datei je Aufruf von `import_note`); Attested Computations
(§10 der Spezifikation); ein Werkzeug, das bestehende Repositories auf
einen Schlag umschreibt (§7, E4).

<a id="tfx-2706e88"></a>
## 2. Das Wichtigste in Kürze

1. **Ein v0.3-Leser hält heute fast jede taflux-Datei für ungeprüft.**
   v0.3 zählt eine Bestätigung (`verified`) nur noch, wenn ihr Zeitpunkt
   gleich oder später ist als `generated.at` (§5.3). taflux setzt
   `generated` aber bei **jedem** Schreibvorgang neu, auch beim Bestätigen
   selbst und beim Setzen einer Kante
   (`packages/mcp-server/src/operations/write-path.ts`, Zeilen 237 und
   298). Dazu schreibt die Datei je Person den **ältesten** gültigen
   Zeitpunkt (`packages/knowledge-store/src/derive.ts`, `oldestPerActor`).
   Beides zusammen: Die Bestätigungen liegen fast immer vor `generated.at`,
   und der Leser fällt auf *unverified*. Das trifft taflux unabhängig davon,
   welche Fassung ein Bundle angibt: Die neue Regel gilt für jeden Leser,
   der v0.3 kann. Die Richtung ist sicher (weniger Vertrauen, nie mehr),
   aber es nimmt taflux genau das, wofür es da ist.
2. **Das Konzept war schon richtig, der Code nicht.** Das Konzept sagt:
   «`generated.at` bedeutet ‹letzte sinnvolle Datei-Änderung›»
   ([`../taflux-konzept_verbessert.md`](../taflux-konzept_verbessert.md),
   Abschnitt «Die OKF-Abbildung», Vorspann). Schon v0.2 sagte dasselbe.
   Der Code setzt `generated` dagegen bei jedem Schreibvorgang. Das ist ein
   Befund nach [`arbeitsweise.md`, «Erst im Code nachsehen»](../arbeitsweise.md#tfx-271c6e8).
3. **Der Rest ist klein:** einzelne Werte als Liste lesen,
   `okf_version: "0.3"` schreiben, die neuen Schlüssel der Bundle-Wurzel
   zulassen, beim Import `description`, `resource` und `sources` behalten.
   Eine Ausnahme braucht einen eigenen Entscheid: wie taflux einen Link
   ohne `/` im Text liest (§7, E7).
4. **Der Schlüssel `taflux:` heisst neu `x-taflux-state:`** (entschieden,
   §7, E3). v0.3 empfiehlt für eigene Schlüssel `x-<producer>-<name>`.
   Ursprünglich empfohlen war «behalten», weil es nur ein SHOULD ist; da es
   noch keine Daten gibt, kostet die Umbenennung wenig.

<a id="tfx-ed1e945"></a>
## 3. Analyse: was v0.3 ändert und was das für taflux heisst

Spalte «Muss»: ohne die Änderung ist taflux nicht v0.3-verträglich.
«Soll»: verbessert den Import oder die Qualität. «Nein»: bewusst nicht.
Aufwand: S bis etwa 50 Zeilen, M bis etwa 200, L darüber, je mit Tests.

| # | v0.3 | taflux heute | Auswirkung | Aufwand | Einstufung |
| --- | --- | --- | --- | --- | --- |
| 1 | §5.3: nur **aktuelle** Bestätigungen zählen (`at ≥ generated.at`) | `generated` bei jedem Schreiben neu; Datei-`verified` mit dem ältesten Zeitpunkt je Person | v0.3-Leser sieht fast alles als *unverified* (§2) | M | Muss (Paket A) |
| 2 | §5.2: `generated.at` = letzte sinnvolle Änderung des Inhalts; Format, Leerraum, Link-Reparatur zählen nicht | jede Änderung, auch Kanten, Einstufung, Bestätigung | wie 1 | (in 1) | Muss (Paket A) |
| 3 | §6, §6.2: ein Pfad ohne `/` gilt ab dem **Ordner der Datei** | Links im Text ohne `/` liest taflux ab der Wurzel des Repositorys (`relations.ts`, `parseRef`); das Beispiel `packages/mcp-server/test/fixtures/okf-example/knowledge/retrieval.md`, Zeile 21, ist so geschrieben | Ein fremder Link `glossary.md#sec-…` zeigt in taflux ins Leere; unser Beispiel zeigt für v0.3-Leser ins Leere. Aber: Agenten schreiben solche Links heute ab der Wurzel des Repositorys | S bis M | Beispiel: Muss (Paket B); Lesen: Entscheid (§7, E7) |
| 4 | §11.2: ein einzelner Wert gilt als Liste mit einem Eintrag (`tags: x`, `sources:` als einzelne Zuordnung) | `readHeader` und der Import verwerfen ihn still (`header.ts`, `import.ts` `partitionTags`) | Tags und Quellen gehen beim Import verloren | S | Muss (Paket C) |
| 5 | §8.1: Bundle-Wurzel darf `title`, `description`, `license` und `x-…` tragen | das Gate lehnt jeden Schlüssel ausser `okf_version` ab (`gate.ts`, `assertOkfIndexConformance`) | taflux lehnt fremde v0.3-Bundles ab, und schreiben kann es die Felder nicht | S | Muss (Paket B) |
| 6 | §12: `okf_version: "0.3"` | `OKF_VERSION = "0.2"` (`bundles.ts`) | ohne Änderung wendet ein Leser für Pfade die v0.2-Regel an | S | Muss (Paket B) |
| 7 | §4: Werte, die wie Zahl oder Wahrheitswert aussehen, in Anführungszeichen | `plainIsSafe` prüft nur nach YAML 1.2; `yes`, `no`, `on`, `off` bleiben ohne Anführungszeichen | Ein Leser mit YAML 1.1 (zum Beispiel PyYAML) liest `title: yes` als `true` | S | Soll (Paket B) |
| 8 | §4.1: `resource` auf Dateiebene | fehlt in `FILE_KEYS` (`header.ts`) | Ein importiertes Konzept über ein Asset verliert seinen Verweis | S | Soll (Paket D) |
| 9 | §5.1: `sources` mit `author`, `usage_count`, `last_modified`; Zitate als Fussnote `[^id]` | taflux kennt diese Felder schon; der Import verwirft aber alle fremden `sources` | Die Fussnoten im importierten Text zeigen auf nichts mehr | M | Soll (Paket C) |
| 10 | §4.1: unbekannte Schlüssel nicht ablehnen; wer eine Datei ändert, MUSS sie behalten | Gate lehnt jeden unbekannten Schlüssel ab; der Import verwirft sie | Das Gate ändert keine fremde Datei, es lehnt ab: kein Verstoss. Der Import legt eine neue Datei an: kein Verstoss. Gemeldet wird der Verlust heute nicht | S | Soll (Paket C, nur Meldung) |
| 11 | §4.1: eigene Schlüssel als `x-<producer>-<name>` | ein Schlüssel `taflux:` | SHOULD, kein MUST; künftige Fassungen schützen nur `x-…` | M (Daten werden neu erzeugt) | Ja, entschieden (§7, E3) |
| 12 | §5.4: `superseded_by` auf Dateiebene | `status: deprecated` wird gerechnet; einen Pfad zum Nachfolger schreibt taflux nicht | Ein Leser findet den Nachfolger nur über die Abschnittszeilen | M | Später ([`okf-weitere-moeglichkeiten.md`](../further_dev/okf-weitere-moeglichkeiten.md)) |
| 13 | §3.2: Dateien und Ordner mit `.` gehören nicht zum Bundle | `.taflux.yaml`, `.taflux/` | passt schon | – | – |
| 14 | §3.2: `.md` ohne `type` ist kein Konzept, nur eine Warnung | Gate verlangt `type` in jeder `.md` | taflux ist strenger; erlaubt | – | – |
| 15 | §7: Schema `team:`; nur `human:` gibt *human-reviewed* | taflux schreibt in `verified` nur `human:` und `process:` | passt schon | – | – |
| 16 | §10: Attested Computations | – | kein Bedarf (§6) | L | Nein |
| 17 | §9: `log.md` ohne Frontmatter | taflux schreibt kein `log.md`; git hält die Geschichte | passt schon | – | – |

<a id="tfx-aa49da9"></a>
## 4. Kritisch: wo OKF besser ist, wo taflux besser ist

<a id="tfx-6a5c835"></a>
### 4.1 Wo OKF v0.3 taflux etwas voraus hat

- **Die Regel der aktuellen Bestätigung ist für einen fremden Leser
  billig und richtig.** Er muss nur zwei Zeitpunkte vergleichen. taflux
  rechnet intern mit dem Hash des Texts (genauer, siehe 4.2), muss seine
  Zeitpunkte aber so schreiben, dass auch die billige Regel stimmt. Das
  hat taflux bisher nicht getan (§2).
- **Die Bundle-Wurzel darf sich beschreiben** (`title`, `description`,
  `license`). Ein Agent mit vielen Bundles wählt damit das richtige. taflux
  hat dafür nichts; `list_bundles` nennt Pfad, Kennung, Leserkreis,
  Rollen und die Zahl der Notizen, aber nicht, wofür ein Bundle da ist.
  Vorschlag: [`okf-bundle-metadaten.md`](../further_dev/okf-bundle-metadaten.md).
- **Eine Fussnote je Aussage** (`[^id]`) belegt genauer als taflux, das die
  Quellen je Abschnitt führt. taflux übernimmt Fussnoten beim Import und
  ordnet sie dem Abschnitt zu (Paket C).
- **`superseded_by` mit Pfad** führt einen Leser direkt zum Nachfolger.

<a id="tfx-c032fb4"></a>
### 4.2 Wo taflux genauer ist als OKF

- **Vertrauen je Abschnitt und an den Text gebunden.** OKF bindet eine
  Bestätigung an einen Zeitpunkt, taflux an den Hash (Prüfsumme) des
  bestätigten Texts. Der Zeitpunkt irrt in zwei Richtungen: Wird ein Text
  geändert und wieder auf den bestätigten Stand zurückgesetzt, hält OKF ihn
  für ungeprüft, obwohl genau dieser Text bestätigt ist. Und OKF weiss
  nicht, *welcher* Teil sich geändert hat. taflux schreibt die Datei-Felder
  darum so, dass ein OKF-Leser nie **mehr** Vertrauen ablesen kann als
  gedeckt; weniger in seltenen Fällen nehmen wir in Kauf (§5, A2).
- **`human:` ist bei OKF eine Behauptung.** Jedes Programm kann
  `verified: { by: "human:x" }` schreiben. taflux lässt einen
  `human:`-Eintrag nur über den Bestätigungsweg entstehen (Commit-Gate,
  `assertAuthorship`). Folge für den Import: Fremde Bestätigungen werden
  nie übernommen, nur gemeldet (Paket C).
- **Messwerte gehören nicht in den Header.** OKF legt `usage_count` in die
  Quellen. taflux hält Zähler im Index (ADR 0068, Punkt 9), weil ein Feld,
  das sich bei jedem Lesen ändert, die git-Historie mit Rauschen füllt. Für
  den Import behält taflux `usage_count` nicht (fehlender Zeitraum, siehe
  Paket C).
- **Querverweise über Bundle-Grenzen.** OKF hat dafür keine Form. taflux
  schreibt `bnd_…:sec-…`. Das ist nach RFC 3986 kein gültiger URI Reference
  (ein Doppelpunkt im ersten Pfadteil, ein `_` im Schema); ein Leser hält
  es für einen kaputten Link. OKF verlangt, dass ein Leser kaputte Links
  annimmt (§6.1). Das genügt; ändern wir nicht.

<a id="tfx-6cbeba4"></a>
### 4.3 Wo taflux nachbessern muss (Befunde)

- `generated` bei jedem Schreiben neu, entgegen Konzept und Spezifikation
  (§2, Punkt 2).
- Datei-`verified` mit dem **ältesten** Zeitpunkt je Person. Unter v0.2
  war das zulässig, unter v0.3 schadet es.
- Links ohne `/` im Text werden ab der Wurzel des Repositorys gelesen; das
  eigene Beispiel `packages/mcp-server/test/fixtures/okf-example` ist so geschrieben.
- `readHeader` und der Import verwerfen einzelne Werte, wo eine Liste
  erwartet wird, still.
- Der Import verwirft `description`, `resource` und alle `sources`; die
  Fussnoten im Text zeigen danach ins Leere. Was verloren geht, sagt die
  Antwort heute nicht.
- `plainIsSafe` kennt nur YAML 1.2. `yes` steht ohne Anführungszeichen da.

<a id="tfx-29c5b0f"></a>
## 5. Entwurf: was geändert wird

<a id="tfx-aba1027"></a>
### Paket A — Vertrauen, das ein v0.3-Leser richtig liest (Muss)

**A1. `generated` nur bei einer Änderung des Inhalts.** Ein Schreibvorgang
setzt `generated: { by, at }` nur dann neu, wenn sich der Inhalt der Notiz
ändert. Sonst bleibt `generated`, wie es ist. Inhalt heisst:

- der Titel (`title`) und die Beschreibung (`description`) der Notiz;
- der Text unter dem Header, mit den Überschriften, in seiner Reihenfolge;
- **nicht** die Adressen in Links auf Abschnitte (`](…sec-…)`): Verschiebt
  jemand eine Notiz, schreibt taflux die Links in anderen Notizen um. Das
  ist eine Link-Reparatur und nach §5.2 keine Änderung des Inhalts. Es ist
  dieselbe Regel wie beim Hash einer Bestätigung (`anchorHash` in
  `derive.ts`).

Nicht Inhalt sind: Einstufung, Gültigkeit, Kanten, Bestätigungen, `tags`,
`type`. `generated.by` nennt, wer den Inhalt zuletzt geändert hat, nicht
mehr, wer zuletzt geschrieben hat. Ein neuer Abschnitt, ein gelöschter und
eine geänderte Reihenfolge sind Änderungen des Inhalts (§7, E2).

Gebaut als eine reine Funktion in der Kern-Bibliothek
(`generatedFor(before, after, candidate)` in `derive.ts`), die alle Wege
nutzen, die `generated` setzen (`finalizeWrite`, `composeExtraNote`). Wege,
die eine neue Datei anlegen, setzen `generated` wie bisher.

**A2. Datei-`verified` mit dem jüngsten gültigen Zeitpunkt je Person.**
`foldNote` schreibt je Akteur den **spätesten** gültigen Zeitpunkt statt
des frühesten. Was eine Datei an Stufe trägt (das schwächste Glied), bleibt
unverändert.

Warum das genügt: Ist jeder Abschnitt von einem Menschen bestätigt, dann
ist auch der Abschnitt bestätigt, der sich zuletzt geändert hat, und zwar
nach dieser Änderung. Dessen Bestätiger hat also einen Zeitpunkt
`≥ generated.at`. Ein v0.3-Leser findet ihn und liest *human-reviewed*.
Weniger, als gedeckt ist, liest er in drei seltenen Fällen:

- ein Text wurde auf einen früher bestätigten Stand zurückgesetzt;
- ein Abschnitt wurde gelöscht oder verschoben, die übrigen sind noch
  bestätigt (E2);
- die Datei ist *machine-confirmed*, aber der zuletzt geänderte Abschnitt
  hat nur eine menschliche Bestätigung (die Datei schreibt dann nur die
  `process:`-Einträge, Pflichtfall 6 bleibt).

**Mehr, als gedeckt ist, liest er nie:** `verified` enthält wie bisher nur
die Einträge, die die Stufe des schwächsten Abschnitts tragen.

**A3. Der Prüf-Leser in den Tests liest nach v0.3.** Der unabhängige Leser
`packages/knowledge-store/test/okf-consumer.ts` (geschrieben aus der
Spezifikation, nicht aus dem Code von taflux) bekommt die v0.3-Regeln: nur
aktuelle Bestätigungen, unbekannter `status` ist nicht `stable`, die
Bundle-Wurzel darf `title`, `description`, `license` und `x-…` tragen, eine
`.md` ohne `type` ist kein Konzept und kein Fehler. Ein neuer Test lässt
eine Notiz über die echten Schreibwege anlegen, ändern, bestätigen und
eine Kante setzen und prüft, dass der Prüf-Leser danach *human-reviewed*
liest. Heute wäre dieser Test rot; das ist der Stolperdraht für Paket A.

<a id="tfx-773bb6e"></a>
### Paket B — Format der Bundle-Wurzel und der Werte (Muss)

- `OKF_VERSION = "0.3"` (`bundles.ts`). Bestehende `index.md` schreibt
  `rebuild_derived` neu, sonst jeder Schreibvorgang im Bundle.
- `assertOkfIndexConformance` lässt an der Bundle-Wurzel neben
  `okf_version` auch `title`, `description`, `license` und Schlüssel mit
  `x-` zu. Alle anderen lehnt es weiter ab. taflux selbst schreibt sie noch
  nicht (Vorschlag in [`okf-bundle-metadaten.md`](../further_dev/okf-bundle-metadaten.md)).
- `plainIsSafe` prüft zusätzlich nach YAML 1.1: Liest ein Parser mit
  YAML 1.1 den Wert anders, kommt er in Anführungszeichen. Betrifft Werte
  wie `yes`, `no`, `on`, `off`, `y`, `n`, `1_000`. Zeitpunkte bleiben ohne
  Anführungszeichen: v0.3 verlangt, dass ein Leser beide Formen annimmt,
  und eine Änderung hier schriebe den Header jeder Datei um.
- `packages/mcp-server/test/fixtures/okf-example`: den Link in `knowledge/retrieval.md` mit `/`
  schreiben (`/knowledge/glossary.md#sec-a10001`; diese Form lesen v0.2,
  v0.3 und taflux gleich), in `index.md` `okf_version: "0.3"`.

<a id="tfx-d63d870"></a>
### Paket C — Lesen und Import (Muss / Soll)

- **Links im Text ohne `/`:** bleiben vorerst, wie sie sind (§7, E7).
- **Einzelne Werte als Liste** (`readHeader`, `partitionTags`): `tags: x`
  gilt als `[x]`, eine einzelne Zuordnung unter `sources` als Liste mit
  einem Eintrag. Ein `tags`-Text wird nicht an Kommas getrennt (§11.2).
- **Import** (`planImport`, `import_note`):
  - behält `description` und `resource` (Paket D);
  - übernimmt **keine** fremden `sources` und ordnet keine Fussnoten zu
    (E5, entschieden: erst ein Konzept, siehe
    [`fussnoten-je-abschnitt.md`](../graveyard/entwurf/fussnoten-je-abschnitt.md));
  - übernimmt **nie** `verified`, `generated`, `status`, `stale_after` und
    `superseded_by`. Was davon in der Quelle stand, nennt die Antwort unter
    `dropped_fields`, zusammen mit unbekannten Schlüsseln. Grund: siehe
    4.2, `human:` ist eine Behauptung; und ADR 0068 «Nothing imported is
    reviewed» gilt weiter.

<a id="tfx-fbfa87f"></a>
### Paket D — `resource` auf Dateiebene (Soll)

`resource` wird ein Feld der Datei (`FILE_KEYS`, Reihenfolge nach
`description`), wird gelesen und geschrieben und bei jedem Schreiben aus
dem bisherigen Header übernommen wie `description`. Ein Werkzeug zum Setzen
gibt es nicht; das Feld kommt nur über den Import. Ein Werkzeug wäre eine
Änderung an der Schnittstelle der Werkzeuge und braucht einen eigenen
Entscheid.

<a id="tfx-f396fca"></a>
## 6. Was nicht geändert wird, und warum

- **`taflux:` bleibt** (E3).
- **Kein Werkzeug zum Umschreiben bestehender Repositories** (E4).
- **Attested Computations:** taflux hält Wissen eines Betriebs (Normen,
  Projekte, Abläufe), keine Kennzahlen mit Abfragen. Ein Executor und ein
  Attester laufen beim Leser; taflux müsste dafür Code ausführen, auf den
  eine Notiz zeigt. Das wäre ein neuer Weg, über den Text aus dem
  Repository Programme startet. Begründung und Bedingung, unter der es neu
  zu prüfen wäre:
  [`okf-weitere-moeglichkeiten.md`](../further_dev/okf-weitere-moeglichkeiten.md).
- **Keine `log.md`:** git hält die Geschichte vollständig und prüfbar.
- **Keine Fussnoten im Export:** Der Export filtert und übersetzt nicht
  (ADR 0068, Punkt 12). Die Quellen je Abschnitt stehen im `taflux:`-Block.
- **Die Spalte `last_change` bleibt die Grundlage des Vier-Augen-Prinzips**
  und wird nicht zu `generated` umgebaut: `generated` gilt für die Datei,
  `last_change` je Abschnitt, und `last_change` verlässt das Haus nie.

<a id="tfx-260657c"></a>
## 7. Entscheide

**Stand 2026-12-18, vom Nutzer entschieden:** E1 nach Vorschlag A1
(Vergleich beim Schreiben, kein Zeitpunkt je Abschnitt), E2 ja, E4 kein
Werkzeug (es gibt noch keine Daten; Demo und Testdaten werden neu
erzeugt), E6 ja. **E3:** umbenennen in `x-taflux-state` (Block) und
`x-taflux-source` (in einem Eintrag von `sources`), Profil `taflux-okf/2`
(ADR 0097); die Empfehlung «behalten» unten ist überholt. **E5:** Fussnoten erst nach einem eigenen Konzept
([`fussnoten-je-abschnitt.md`](../graveyard/entwurf/fussnoten-je-abschnitt.md));
bis dahin übernimmt der Import keine fremden `sources`. **E7:** Verweise
über Bundle-Grenzen werden echte URIs im Schema `taflux:`; Form, Lesen von
Pfaden ohne `/` und Umsetzung in einem eigenen Chat mit Entwurf. Die
Abwägungen unten bleiben, wie sie gewogen wurden.

**E1. Bedeutung von `generated` und Zeitpunkt in Datei-`verified`.**
Heute: `generated` bei jedem Schreiben; Datei-`verified` mit dem ältesten
Zeitpunkt je Person, so auch im Konzept (Abschnitt «`verified`: drei
Stufen, ehrlich ausgewiesen»: «mit dem **ältesten** gültigen Zeitpunkt»).
Vorschlag: A1 und A2. Das ändert eine Aussage des Konzepts; die Änderung am
Konzept steht in §9.
**Empfehlung: A1 und A2 bauen und das Konzept so ändern.**

**E2. Gilt ein gelöschter oder verschobener Abschnitt als Änderung des
Inhalts?** Ja heisst: Ein v0.3-Leser liest die Datei danach als
*unverified*, bis jemand einen Abschnitt neu bestätigt, obwohl jeder
verbleibende Abschnitt bestätigt ist. Nein heisst: Die Datei behauptet
*human-reviewed* für eine Zusammenstellung, die so niemand gesehen hat.
**Empfehlung: Ja.** Es ist die ehrliche Lesart von §5.2, die Richtung ist
sicher, und Löschen ist selten.

**E3. `taflux:` behalten oder in `x-taflux` umbenennen?** Umbenennen
hiesse: jede Datei jedes Repositorys umschreiben, alle Tests, alle Texte,
die `grep`-Gewohnheit. Gewinn: Schutz davor, dass eine künftige OKF-Fassung
einen Schlüssel `taflux` selbst definiert, was praktisch ausgeschlossen
ist. **Empfehlung: behalten**, als bewusste Abweichung von einem SHOULD in
ADR 0097 festgehalten, mit der Bedingung, unter der neu zu entscheiden ist
(OKF macht `x-` zur Pflicht, oder ein Leser lehnt `taflux:` ab).

**E4. Bestehende Repositories umschreiben?** Ohne Umschreiben gilt: Eine
Datei bekommt die neuen Werte beim nächsten Schreiben. Bis dahin liest ein
v0.3-Leser sie als ungeprüft (die sichere Richtung). Eine erneute
Bestätigung behebt es sofort, weil sie `generated` nicht mehr verschiebt.
Die Demo entsteht mit `taflux demo` ohnehin neu; `index.md` schreibt
`rebuild_derived` neu. taflux ist pre-alpha, ohne Bestand im Betrieb.
**Empfehlung: kein Werkzeug.** Wie ADR 0068, Punkt 13.

**E5. Import: fremde Quellen und Fussnoten übernehmen (Paket C)?**
**Empfehlung: ja**, ohne `usage_count`, und fremde Bestätigungen nie.

**E6. `resource` als Feld der Datei (Paket D)?** **Empfehlung: ja**, nur
lesen, schreiben und übernehmen; kein Werkzeug zum Setzen.

<a id="tfx-a1f6978"></a>
**E7. Wie liest taflux einen Link ohne `/` im Text, zum Beispiel
`[x](ordner/notiz.md#sec-…)`?** Heute liest taflux den Pfad ab der Wurzel
des Repositorys (`parseRef` in `relations.ts`). v0.3 sagt: ab dem Ordner
der Datei, die den Link enthält. Beide Lesarten kommen vor:

- Agenten bekommen von den Werkzeugen Pfade ab der Wurzel
  (`internal/guidelines/auth-service.md`) und schreiben Links oft genau so.
  Der Test `packages/mcp-server/test/m3-relations.test.ts` (Zeilen 71 und
  270) setzt diese Lesart voraus.
- Fremde OKF-Texte schreiben ab dem Ordner der Datei.

Der Suchindex nimmt den Pfad eines Links unbesehen als Ort des Ziels
(`resolveEdges` in `packages/retrieval/src/entries.ts`: zuerst
`ref.file`, erst ohne Pfad die Suche nach der Kennung). Eine falsche
Lesart heisst darum: Der Index kennt die Verbindung nicht, und das Ziel
zeigt nicht an, wer auf es verweist.

- **Variante a, v0.3 sofort:** Links von Agenten ab der Wurzel zeigen im
  Index ins Leere, bis jemand sie neu schreibt.
- **Variante b, so lassen:** Fremde Texte mit Links ab dem Ordner zeigen
  ins Leere. Das trifft heute nur Importe, deren Ziele ohnehin selten im
  Repository liegen.
- **Variante c, beim Schreiben vereinheitlichen, dann v0.3 lesen:** Wenn
  taflux einen Abschnitt schreibt, ersetzt es jeden Link mit Pfad durch
  die eindeutige Form (`/…` im selben Bundle, `bnd_…:sec-…` sonst), über
  die Kennung des Ziels, die im Repository eindeutig ist. Danach steht im
  Repository kein Link ohne `/` mehr, und taflux kann ihn beim Lesen nach
  v0.3 deuten. Aufwand M, eigener Auftrag.

**Empfehlung: b jetzt, c als eigener Auftrag**
([`okf-weitere-moeglichkeiten.md`](../further_dev/okf-weitere-moeglichkeiten.md),
Punkt 6). Die Abweichung von §11.2 («MUST resolve both in-bundle forms»)
steht in ADR 0096.

<a id="tfx-8162dfe"></a>
## 8. Aufwand

| Paket | Code | Tests | Grösse |
| --- | --- | --- | --- |
| A | `derive.ts` (`foldNote`, neue `generatedFor`), `write-path.ts` | `derive.test.ts` (Stolperdraht «OLDEST» umschreiben), neuer Test über die Schreibwege, `okf-consumer.ts` | M |
| B | `bundles.ts`, `gate.ts`, `header.ts` (`plainIsSafe`), Beispiel-Bundle | `addressing.test.ts`, `m4-namespaces.test.ts`, `m4b-leak-attempts.test.ts`, `header.test.ts` | S |
| C | `header.ts` (`readHeader`), `import.ts`, `import-note.ts` | `header.test.ts`, Import-Tests | M |
| D | `header.ts`, `derive.ts` (`composeHeader`), `types.ts` | `header.test.ts` | S |

Dazu die Texte: README (EN, DE), Konzept (§9), Glossar wo nötig.

<a id="tfx-596f042"></a>
## 9. Vorgeschlagene Änderung am Konzept

In [`../taflux-konzept_verbessert.md`](../taflux-konzept_verbessert.md),
Abschnitt «`verified`: drei Stufen, ehrlich ausgewiesen», erster Punkt:

> ***human-reviewed*** — jeder Abschnitt ist von einem Menschen bestätigt:
> je beteiligtem `human:`-Akteur ein Eintrag mit dem **jüngsten** gültigen
> Zeitpunkt, dazu je `process:`-Akteur einer. Der jüngste, weil ein Leser
> nach OKF v0.3 nur Bestätigungen zählt, die nicht älter sind als
> `generated.at`.

Und im Vorspann zu «Die OKF-Abbildung» ergänzen:

> `generated` schreibt taflux nur, wenn sich der Inhalt ändert: Titel,
> Beschreibung, Text oder Überschriften. Eine Bestätigung, eine Kante, eine
> Einstufung oder ein umgeschriebener Link auf einen verschobenen
> Abschnitt ändern `generated` nicht.

Dazu überall «OKF v0.2» → «OKF v0.3», wo die gültige Fassung gemeint ist,
und der Vorbehalt am Ende von «Anschluss an das entstehende
Governance-Profil» auf v0.3 und die neue Datei
[`../okf/okf-v0.3.md`](../okf/okf-v0.3.md).

<a id="tfx-2c8f7a1"></a>
## 10. Bezüge

- ADR 0068 (der OKF-Header ist die einzige Wahrheit)
- ADR 0082 (welche Bestätigungen eine Zeile behält)
- ADR 0020 (`last_change`, Vier-Augen-Prinzip)
- ADR 0095, ADR 0096, ADR 0097 (die Entscheide dieses Entwurfs)
- Spezifikation: [`../okf/okf-v0.3.md`](../okf/okf-v0.3.md), §5.2, §5.3,
  §6, §8.1, §11.2, §13
