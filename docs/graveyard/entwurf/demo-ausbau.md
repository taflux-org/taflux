# Entwurf: Demo «Ingenieurbüro» realistisch ausbauen

**Stand:** Entwurf, vom Nutzer freigegeben, Bau begonnen (§11). Anforderungen
(§2) und Entscheide (§5, §10) vom Nutzer; §6–§9 von Claude entworfen und
vom Nutzer übernommen. Vorrang: kommt zusammen mit den Prüf-Suchen
und der Untergrenze als Nächstes, vor den übrigen offenen Punkten.

<a id="tfx-1b7e2c4"></a>
## 1. Anlass

Die Demo «Ingenieurbüro» (`taflux demo init --scenario ingenieurbuero`,
[demo-ingenieurbuero.md](demo-ingenieurbuero.md),
`../../../packages/mcp-server/src/demo/fixture-ingenieurbuero.ts`) hat rund 40
Notizen mit zusammen 43 Abschnitten, fast jede Notiz einen Abschnitt mit
ein bis zwei Sätzen. Der Nutzer: «Mit der heutigen Demo kann
ich kaum etwas zeigen, 40 Mini-Notizen, da denkt mein Gegenüber, es ist
nicht mal annähernd ein MVP vorhanden.»

Dazu braucht die Suche nach Bedeutung Text, an dem man Rangfolge,
Reranker und Untergrenze prüfen kann
([suche-nach-bedeutung-im-editor.md](suche-nach-bedeutung-im-editor.md#tfx-62415f1),
§8, Zahlen erst nach Messung).

<a id="tfx-4d09a6e"></a>
## 2. Anforderungen

- **30 bis 400 Dateien**; 400 ist die obere Grenze. Nicht viel mehr
  Dateien, sondern **mehr Inhalt je Datei**.
- Je Datei **1 bis 10 Abschnitte**, die meisten mit **3**.
- Je Abschnitt 2 bis 10 Sätze, meist rund 4.
- Themen, Bundles, Personen und Rollen bleiben; sie passen.
- Danach Prüf-Suchen (15–20 Anfragen mit erwartetem ersten Treffer).

<a id="tfx-8f3a5d1"></a>
## 3. Was feststeht

- Der Text wird als feste Dateien geschrieben (deterministisch, wie
  heute), nicht beim Bau von einem Modell erzeugt.
- Alle Namen und Inhalte bleiben erfunden; «Normen» nur als eigene kurze
  Zusammenfassungen, nie kopierter Normtext
  ([demo-ingenieurbuero.md](demo-ingenieurbuero.md) §8, Entscheid 5).
- Die Szenarien 1–8 der Demo müssen weiter funktionieren (Leserkreis,
  Kanten, Vorrang, Agent im Auftrag).
- Text aus Vorlagen mit Bausteinen taugt nicht: An ihm lernt man über die
  Suche nach Bedeutung nichts. Für Menge und Tempo gibt es schon den
  Lastgenerator (`test/load/`).

<a id="tfx-c62e907"></a>
## 4. Grösse, grob gerechnet

Mit 150–200 Dateien, im Mittel rund 3,5 Abschnitten zu je 4 Sätzen
ergeben sich rund 500–700 Abschnitte, etwa zwölf- bis fünfzehnmal so viel
Text wie heute. Das ist viel Schreibarbeit; sie lässt sich in Teilen
liefern (je Bundle), jeweils mit Prüfung durch den Nutzer.

Der Bau läuft über die normalen Schreibwege (`generate.ts`). Bei rund
0,3 s je Schreiben dauert ein Bau mit 600 Abschnitten einige Minuten;
das ist zu messen.

<a id="tfx-2e9b7f0"></a>
## 5. Entscheide

Alle Empfehlungen übernommen, dazu ein Auftrag (§6–§9):

1. **Rund 200 Dateien** mit zusammen rund 650 Abschnitten (Obergrenze
   400 Dateien).
2. **Heutige Notizen ausbauen und neue dazu**, als eigene Grösse neben
   der heutigen.
3. **Die grosse Grösse ist die Vorgabe** für `taflux demo init --scenario
   ingenieurbuero`; die Tests verlangen ausdrücklich `--size klein`.
4. **Verteilung gewichtet** (rund die Hälfte in Projekten, ein Viertel in
   Brandschutz, Normen, Qualität, ein Viertel in Administration, Personal,
   Akquise), jedes Bundle bekommt etwas. Absichtlich im Text:
   gleichbedeutende Wörter, gleiche Wörter in verschiedenen Bundles,
   ähnlich klingende falsche Treffer.
5. **Claude schreibt den Text je Bundle**, der Nutzer prüft ihn. Ablage
   als Markdown-Dateien (im IDE lesbar und änderbar), daneben je Notiz
   wenige Angaben (wer schrieb, was bestätigt ist, Datum); der Generator
   schreibt beides über die normalen Schreibwege.
6. **Prüf-Suchen** als eigener Test mit echten Modellen
   (`pnpm test:search-quality`), zuerst als Tabelle (Anfrage, erwarteter
   Treffer, Rang, Zeit), erst später rot/grün.
7. **Schweizer Deutsch** wie heute (Ferien, Offerte, «ss»).
8. **Auftrag des Nutzers:** Die Geltungsbereiche der Bundles (`scope`,
   ADR 0036) werden angepasst: neben übergreifenden, für alle lesbaren
   Bundles (Richtlinien, Brandschutz, ein Spezialprojekt) gibt es lokale,
   private Bundles; die meisten Projekte sind lokal und privat. Die Demo
   muss Widersprüche zeigen können: die Fehlermeldungen beim Bestätigen
   und das Auflösen. Projekte bekommen glaubwürdige Namen. Weitere
   Szenarien und die Anforderungen an den Inhalt entwirft Claude
   (§6–§9, vom Nutzer zu prüfen).

<a id="tfx-770e301"></a>
## 6. Projekte (Vorschlag)

Alle Namen erfunden; Orte real, aber ohne reales Bauwerk dahinter.

| Heute | Neuer Name | Worum es geht | Warum es zur Demo passt |
| --- | --- | --- | --- |
| Projekt A | **Wohnüberbauung Sonnenhalde, Winterthur** | drei Mehrfamilienhäuser, Holz-Hybrid, Tiefgarage | Wohnbau-Alltag, Lärmschutz, Ferienplanung des Teams |
| Projekt B | **Schulanlage Rietli, Uster** | Schulhaus mit Sporthalle im 2. UG | trägt den heutigen verdeckten Widerspruch «Fluchtweglänge im 2. UG» |
| Projekt C | **Wohn- und Geschäftshaus Bahnhofplatz West, Wil** | Läden, Wohnungen, gemeinsame Tiefgarage mit D | Lüftung «gilt nur mit» D (Szenario 3, 4) |
| Projekt D | **Bürohaus Bahnhofplatz Ost, Wil** | Büros, Entrauchung der gemeinsamen Tiefgarage | Ausnahme zur Brandschutzregel (Szenario 8) |
| Projekt E | **Gewerbehalle Shed, Frauenfeld** | Halle mit Sheddach | Verfeinerung Absturzsicherung (Szenario 8) |
| neu | **Spezialprojekt Holzbau-Brandschutz** | firmenweites Pilotprojekt: Brandschutz im mehrgeschossigen Holzbau | übergreifend und für alle lesbar; Erkenntnisse gelten in allen Projekten |

**Pfade und Gruppen:** Vorschlag, in der grossen Grösse sprechende Pfade
(`projekte/sonnenhalde`, `projekte/rietli`, `projekte/bahnhofplatz-west`,
`projekte/bahnhofplatz-ost`, `projekte/shed-frauenfeld`,
`projekte/holzbau-brandschutz`) und Gruppen (`team-sonnenhalde` usw.);
im Baum des Editors sieht man die Pfade, «projekt-a» wirkt wie ein
Platzhalter. Die kleine Grösse behält `projekt-a` … `projekt-e` (Tests).

<a id="tfx-eb3c562"></a>
## 7. Bundles: Leserkreis und Geltungsbereich (Vorschlag)

Geltungsbereich nach ADR 0036: `shared` gilt übergreifend, `local` nur im
eigenen Bundle. Ein Widerspruch zwischen zwei **lokalen** Bundles blockiert
nicht («anders geregelt in»); ein Widerspruch zwischen einem lokalen und
einem übergreifenden Bundle blockiert weiter. Heute hat kein Bundle der
Demo einen `scope`, alle gelten also als `shared`.

| Bundle | Leserkreis | `scope` | Gedanke |
| --- | --- | --- | --- |
| `grundlagen` (Richtlinien, Qualität) | alle | shared | Firmenregeln |
| `normen` | alle | shared | eigene Zusammenfassungen |
| `brandschutz` | alle | shared | verbindlich für alle Projekte |
| `arbeitssicherheit` | alle | shared | verbindlich |
| `vorlagen` | alle | shared | Vorlagen gelten überall |
| `it` | alle | shared | |
| Spezialprojekt Holzbau-Brandschutz | alle | shared | öffentlich und übergreifend |
| `geschaeftsleitung` | GL | **shared** | privat, aber verbindlich: GL-Beschlüsse gelten für alle, lesen dürfen sie wenige. Daraus entsteht der verdeckte Widerspruch in Szenario 11 |
| `personal`, `finanzen`, `administration`, `akquise` | wie heute | local | intern, gelten nur dort |
| `inbox` | wie heute | local | |
| die fünf Kundenprojekte | je Team (D zusätzlich C) | **local** | privat und nur im Projekt gültig |

<a id="tfx-32cb2c1"></a>
## 8. Szenarien

Die Szenarien 1–8 aus [demo-ingenieurbuero.md](demo-ingenieurbuero.md#tfx-0c5b3d8)
bleiben, mit den neuen Namen. Neu (Vorschlag), je mit der Meldung oder dem
Bild, das man zeigt:

9. **Suche nach Bedeutung.** Sandra Huber sucht «Urlaub»: «Ferienplanung»
   steht oben, obwohl das Wort nirgends vorkommt; «Rettungsweg» findet die
   Fluchtwege; «Angebot» findet Offerten. Mit Filter auf einen Ordner
   wirkt die Suche nur dort (Hauptbedingung aus ADR 0040). Mit der
   Untergrenze (Entwurf Suche §8) stehen nur passende Treffer da, der Rest
   unter «ähnlich nach Bedeutung».
10. **Widerspruch blockiert das Bestätigen.** Im Spezialprojekt
    Holzbau-Brandschutz steht eine neue Regel zur Brandabschnittsgrösse,
    die der Regel in `brandschutz` widerspricht (beide übergreifend). Wer
    die neue Regel bestätigen will, bekommt «widerspricht "…"»
    (`contradiction_open`). Auflösen: Thomas Wyss löst ab (die alte Regel
    wird abgelöst, die neue gilt). Er darf es, weil er als Person in
    `sicherheit` und `team-holzbau` in beiden Bundles ändern und
    bestätigen darf ([§13](#tfx-b86f4b1)).
11. **Verdeckter Widerspruch.** Ein GL-Beschluss (übergreifend, nur GL
    liest) zu Bürozeiten auf Baustellen widerspricht einer Regel in
    `arbeitssicherheit`. Wer die Regel bestätigen will und die GL nicht
    lesen darf, bekommt die Meldung ohne Titel, Pfad oder Bundle
    (`contradiction_open_hidden`, ADR 0036/0037): «… in einem Bundle, das
    du nicht lesen darfst. Auflösen kann das jemand, der beide Abschnitte
    lesen darf.» Andrea Keller (GL) löst auf, als Ausnahme: Der Beschluss
    hat Vorrang, wo er gilt. Dazu der Fall «Länge der Fluchtwege» gegen
    Schulanlage Rietli (lokal gegen übergreifend: blockiert nur die Regel von Rietli, die Brandschutz-Regel lässt sich
    bestätigen, [ADR 0049](../../adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)). Lukas
    Meier sieht, dass er nicht auflösen darf und was ihm fehlt; Thomas
    Wyss (Brandschutz-Fachmann im Team Rietli) löst als Ausnahme auf:
    «Fluchtweglänge im 2. UG» hat Vorrang, wo sie gilt ([§13](#tfx-b86f4b1)).
12. **Zwei Projekte, zwei Regeln, beide gelten.** Sonnenhalde und Rietli
    haben verschiedene Planstandards (Massstab, Plankopf). Beide lokal:
    Kein Widerspruch, sondern «anders geregelt in». Versucht jemand, einen
    Widerspruch zu setzen: abgewiesen (`contradiction_between_local`).
    Aufgelöst als «beide gelten, je für sich» (`outcome: parallel`) bei
    einem älteren Widerspruch aus der Zeit vor dem Geltungsbereich.
13. **Ablösen statt löschen.** Eine veraltete Norm-Zusammenfassung wird
    durch die neue Ausgabe abgelöst; die alte bleibt in der Geschichte,
    Verweise zeigen auf die neue.
14. **Prüfzyklus.** Regeln mit Prüfintervall, deren letzte Bestätigung zu
    lange her ist (Daten über drei Jahre verteilt): «Zur Prüfung» zeigt
    sie, ein Lauf des Prüfzyklus öffnet sie (ADR 0023, 0038).
15. **Vier Augen.** In `brandschutz` ist `four_eyes` an: Wer einen
    Abschnitt zuletzt geändert hat, kann ihn nicht selbst bestätigen
    (`four_eyes_self`, ADR 0020).
16. **Eingang und Ablage.** Ein importiertes Sitzungsprotokoll landet im
    Eingang, Petra Schmid legt es in Akquise ab (ADR 0013).
17. **Vertraulich bleibt im Haus.** Personaldossiers sind `confidential`;
    der Cloud-Endpunkt liest nur, was sein filternder Raum zulässt
    (ADR 0031), ein Agent bekommt eine Auslassungsmeldung statt des Texts.
    Beim Bau prüfen, welche Stufen der Raum der Demo zulässt.
18. **Was hat der Agent bekommen?** Ein Admin sieht in «Auslieferungen»,
    welche Abschnitte ein Agent erhielt und was ausgelassen wurde.

Szenarien 13–18 brauchen meist nur passende Daten, kaum neuen Code;
10–12 brauchen den neuen Geltungsbereich in den Manifesten.

<a id="tfx-ce3038d"></a>
## 9. Anforderungen an den Inhalt

**Menge je Bundle** (Richtwerte, zusammen rund 210 Dateien):

| Bereich | Dateien |
| --- | --- |
| fünf Kundenprojekte | je rund 18, zusammen 90 |
| Spezialprojekt Holzbau-Brandschutz | 10 |
| `brandschutz` | 18 |
| `normen` | 14 |
| `grundlagen` (Richtlinien, Qualität) | 14 |
| `arbeitssicherheit` | 8 |
| `geschaeftsleitung` | 8 |
| `personal` | 10 |
| `finanzen` | 8 |
| `administration` | 10 |
| `akquise` | 10 |
| `it`, `vorlagen` | je 6 |

**Form:** je Datei 1–10 Abschnitte (Median 3), je Abschnitt 2–10 Sätze
(meist 4). Notizarten gemischt: Regel, Protokoll, Checkliste,
Entscheidung, Erfahrung. Klassifizierung gemischt (`public`, `internal`,
`confidential` vor allem in Personal und Finanzen).

**Für die Szenarien und die Prüf-Suchen:**

- Mindestens 8 Paare gleicher Bedeutung, verschieden geschrieben (Ferien/
  Urlaub, Fluchtweg/Rettungsweg, Offerte/Angebot, Baustelle/Bauplatz,
  Brandabschnitt/Brandzone, Sitzung/Besprechung, Lohn/Gehalt,
  Abrechnung/Rapport).
- Gleiche Fachwörter in mehreren Bundles mit verschiedenen Leserkreisen
  (für Szenarien 1–3 und 9).
- Ablenkungen: Texte, die die Wörter einer Prüf-Suche enthalten, aber
  von etwas anderem handeln.
- Kanten: rund 40, davon mindestens 6 Widersprüche (2 offen, davon 1
  verdeckt; 2 als Ausnahme aufgelöst; 1 abgelöst; 1 «beide gelten»),
  2 Verfeinerungen, mehrere «gilt nur mit» und «siehe auch» über
  Bundle-Grenzen.
- Zeit: Erstellt und bestätigt über drei Jahre verteilt; rund 10 % der
  Regeln überfällig für die Prüfung; rund 15 % unbestätigt; einige vom
  Agenten geschrieben (`Taflux-Actor: agent`).
- Mindestens 2 Einträge im Eingang bzw. in der Quarantäne.

<a id="tfx-38f54e2"></a>
## 10. Entschieden (alle nach Empfehlung)

1. **Sprechende Pfade und Gruppen** in der grossen Grösse (§6):
   `projekte/sonnenhalde`, `team-sonnenhalde` usw. Die kleine Grösse
   behält `projekt-a` … `projekt-e`.
2. **`geschaeftsleitung` übergreifend** (§7), damit der verdeckte
   Widerspruch (Szenario 11) entsteht.
3. **Szenarien 9–18** alle übernommen. Szenario 15 braucht `four_eyes:
   true` im Manifest von `brandschutz` (ADR 0020 ist gebaut; die Demo
   setzt den Schalter heute nirgends).
4. **Reihenfolge der Lieferungen:** zuerst Manifeste, Pfade und Generator
   mit `brandschutz` als Probe; dann die Kundenprojekte; dann der Rest.
   Nach jeder Lieferung prüft der Nutzer den Text.

<a id="tfx-b9aaa0d"></a>
## 11. Entschieden zum Bau (alle nach Empfehlung)

1. **Ablage des Texts.** Eine Markdown-Datei je Notiz unter
   `packages/mcp-server/demo/gross/<bundle>/<datei>.md`, gleicher Pfad
   wie später in der Demo. Oben im Frontmatter (Angaben zwischen `---`)
   steht, wer die Notiz schrieb, die Notizart, die Vertraulichkeit und das
   Datum. Jeder Abschnitt ist eine Überschrift `##` (ein Unterabschnitt
   `###`); direkt darunter kann eine unsichtbare Zeile
   `<!-- … -->` Angaben nur für diesen Abschnitt tragen (Schlüssel, wer
   schrieb, wann, wer bestätigte). Was über die Notizen hinausgeht —
   Kanten, Widersprüche, Auflösungen, Agent, Eingang, Prüfzyklus —
   steht mit Datum in TypeScript
   (`../../../packages/mcp-server/src/demo/story-gross.ts`). Der Generator ordnet
   alles nach Datum und schreibt es über die normalen Schreibwege.
2. **Gruppen.** Die grosse Demo hat die Gruppen `team-sonnenhalde`,
   `team-rietli`, `team-bahnhofplatz-west`, `team-bahnhofplatz-ost`,
   `team-shed`. In `../../../docker/dev/personen.yaml` und im Keycloak-Realm trägt
   jede Person beide Namen (etwa Andrea Keller `projekt-a` und
   `team-sonnenhalde`), damit Dev-Login, Rauthy und Keycloak ohne
   Umschalten für beide Grössen gelten. Ein laufendes Rauthy wird einmal
   neu befüllt (`../../../docker/auth/rauthy/fill-demo.mjs`).
3. **Spezialprojekt Holzbau-Brandschutz:** Lesen dürfen alle; pflegen die
   neue Gruppe `team-holzbau` (Thomas Wyss, Nina Frei, Fabian Roth).
4. **Tests.** In `pnpm test` läuft nur eine schnelle Prüfung der
   Textdateien (Schlüssel eindeutig, Personen bekannt, Kanten zeigen auf
   vorhandene Abschnitte, Mengen). Neu ist
   `pnpm --filter @taflux/mcp-server test:demo`: Er baut die grosse Demo
   einmal und prüft die Meldungen der Szenarien und dass zwei Bauten
   dasselbe ergeben. Er läuft vor dem Zurückschreiben, wenn sich Text oder
   Generator der Demo geändert haben (eingetragen in
   [`arbeitsweise.md`, «Die fünf Prüfungen»](../../arbeitsweise.md#tfx-1635859)).
5. **Vier Augen nur in der grossen Demo.** `four_eyes: true` steht nur im
   Manifest von `brandschutz` der grossen Grösse. Hat Thomas Wyss
   geschrieben, bestätigt dort Andrea Keller (Geschäftsleitung). Die kleine
   Grösse bleibt unverändert; ihre Tests rechnen damit, dass Thomas Wyss
   seine Brandschutz-Regeln selbst bestätigt.

<a id="tfx-ae346ec"></a>
## 12. Entschieden: Demo mit Rauthy und Keycloak

**Anlass:** Beim Ausprobieren von Szenario 15 mit Rauthy konnte Thomas
Wyss seinen eigenen Abschnitt bestätigen. Der Generator schreibt die
Personen mit den Kennungen aus `../../../docker/dev/personen.yaml`
(`human:thomas.wyss`). Rauthy gibt jeder Person beim Anlegen eine
zufällige Kennung (`sub`), und taflux nimmt `sub` als Kennung der
angemeldeten Person. Für taflux sind das zwei verschiedene Personen; jede
Regel, die den Autor prüft, geht dann ins Leere. Der Nutzer will alle
Szenarien mit Rauthy oder Keycloak zeigen können, nicht nur mit
Dev-Login.

**Entscheid (alle Empfehlungen):**

1. **Die Demo wird mit den Kennungen des Identity Providers gebaut;**
   taflux selbst ändert nichts daran, wie es eine Person erkennt.
   `../../../docker/auth/rauthy/fill-demo.mjs` schreibt eine Datei mit der
   Kennung jeder Person; `taflux demo init --size gross --ids <datei>`
   übersetzt beim Bau jede Person der Demo in ihre Kennung. Keycloak
   bekommt im Realm feste Kennungen gleich denen in `personen.yaml`;
   nimmt Keycloak sie nicht an, schreibt auch dort ein Skript die Datei.
   Dev-Login braucht keine Datei. Wer Rauthy samt Daten löscht, ruft
   beides nochmals auf. Verworfen: die E-Mail statt `sub` als Kennung;
   das ändert, wie taflux im Betrieb eine Person erkennt, und gehört in
   einen eigenen ADR.
2. **Lieferungen 2 und 3 werden zusammengelegt** (`c31`): Projekte und
   alle übrigen Bundles, Szenarien 9–18, Vorgabe `gross`, Dokumentation.
   Der Text kommt in Teilen zur Prüfung (zuerst die Projekte, dann der
   Rest), zurückgeschrieben wird am Ende. Zum Schluss führt der Nutzer die
   Szenarien mit Rauthy vor.
3. **Die Befunde vom Ausprobieren** stehen in der Liste der offenen
   Punkte; der veraltete Startbefehl in `../../../docker/auth/README.md`
   wird mit `c31` behoben.

**Beim Bau festgestellt, vom Entwurf abweichend:**

- **Szenario 16 im Bundle `administration`, nicht `akquise`.** Ablegen
  heisst in das Bundle schreiben; `akquise` pflegt die Geschäftsleitung,
  Petra Schmid darf dort nur lesen. Ausprobiert: Ihr Ablegen nach
  `akquise` wird mit `role_missing_maintainer` abgewiesen. In der Demo
  wartet darum eine Zusammenfassung der Büroversammlung (von einem Agenten
  in ihrem Auftrag) im Eingang von `administration`; dazu wartet ein
  Hinweis aus dem Kundenportal (ohne Person) im allgemeinen Eingang.
- **Szenario 11, zweiter Fall, erst im September 2026.** Ein offener
  Widerspruch sperrt das Bestätigen auf **beiden** Seiten. Stünde der
  Widerspruch von Rietli gegen «Länge der Fluchtwege» schon 2025 in der
  Geschichte, könnte die Brandschutzregel danach nicht mehr bestätigt
  werden, und der Bau bricht ab. Der Abschnitt von Rietli mit 40 m und
  der Widerspruch stehen darum im September 2026.
- **Szenarien 17 und 18 zeigt man live**, sie liegen nicht in den Daten:
  Was ein Agent bekommt und was ausgelassen wurde, entsteht erst, wenn ein
  Agent sucht.

**Text, entschieden (Nutzer):** im Mittel 2,5 bis 4 Abschnitte
je Datei, mindestens ein Fünftel der Dateien mit mehr als 4, mindestens
drei Dateien mit mehr als 7 Abschnitten auf zwei Ebenen. Gebaut: 184
Dateien, 526 Abschnitte (Mittel 2,86), 46 Dateien (25 %) mit mehr als 4,
drei mit 8 oder 9 (`brandschutz/fluchtwege.md`,
`grundlagen/projektablauf.md`, `projekte/rietli/besprechungen.md`).
Geprüft in `../../../packages/mcp-server/test/demo-content.test.ts`.

**Bauzeit:** Der Bau dauerte über 20 Minuten, weil jedes Schreiben jede
Notiz parste. Seit ADR 0042 sind es rund 7 Minuten (1 616 Commits). Der
Rest kommt daher, dass der Generator ohne Suchindex läuft und beim
Bestätigen alle Notizen nach eingehenden Kanten durchsucht; der Server im
Betrieb startet nur mit Suchindex. So belassen.

<a id="tfx-b86f4b1"></a>
## 13. Entschieden: Wer die Widersprüche der Demo auflösen kann

**Anlass:** Der Nutzer versuchte Szenario 11 mit Rauthy. Die Zeile oben
in der Notiz sagte Andrea Keller «Lesen, dann „Bestätigen“», und es war
nicht klar, wo und von wem der Widerspruch aufzulösen ist. Gemessen mit
einem Wegwerf-Test auf einer Kopie der grossen Demo: Auflösen
(`resolve_contradiction`) verlangt die Rollen maintainer und confirmer in
**beiden** Bundles (`../../../packages/mcp-server/src/roles.ts`, ADR 0014). Die
Liste «Widersprüche» der Administration nannte für alle drei offenen
Widersprüche der Demo keine Gruppe, die auflösen kann:

| Szenario | Widerspruch | Wer auflösen konnte |
| --- | --- | --- |
| 10 | Holzbau-Brandschutz gegen `brandschutz` | Thomas Wyss, als Person in zwei Gruppen (die Liste zählt nur Gruppen) |
| 11 | `geschaeftsleitung` gegen `arbeitssicherheit` | niemand: die Geschäftsleitung durfte in `arbeitssicherheit` nur bestätigen |
| 11 | Rietli gegen `brandschutz` | niemand: `team-rietli` hat in `brandschutz` keine Rolle |

**Entschieden:**

- Die Gruppe `geschaeftsleitung` ist in `arbeitssicherheit` auch
  maintainer. Andrea Keller und Martin Graf lösen den Widerspruch zum
  Beschluss «Kontrollgänge auch allein» auf.
- Thomas Wyss ist auch in `team-rietli`, als Fachmann für Brandschutz im
  Projekt. Er löst «Fluchtweglänge im 2. UG» gegen «Länge der Fluchtwege»
  als Ausnahme auf. Lukas Meier darf es nicht; der Editor sagt ihm, was
  ihm fehlt.
- Die Regel selbst bleibt: beide Rollen in beiden Bundles.

**Verworfen:** `team-rietli` bekommt beide Rollen in `brandschutz` (ein
Projektteam dürfte die Brandschutzregeln des ganzen Büros ändern); den
Rietli-Fall unauflösbar lassen (er ist ein Kernstück der Vorführung);
die Regel lockern, etwa beide Rollen nur dort, wo die Kante steht (eine
sicherheitskritische Stelle, eigene Entscheidung).

Geprüft in `../../../packages/mcp-server/test/demo/gross.demo.ts`, Abschnitt
«resolving»: wer darf, löst auf; wer nicht, wird abgelehnt; danach lässt
sich bestätigen.

<a id="tfx-18da7e3"></a>
## 14. Entschieden: Fachwissen aus der Wikipedia

**Anlass:** Für die Messung der Vector Search mit dem echten Modell
([`../../entwurf/leserkreis-partitionen.md`](../../entwurf/leserkreis-partitionen.md#tfx-8239069),
`hnsw.ef_search`) braucht es echten Text in grosser Menge. Lorem ipsum
taugt dafür nicht, und rund 10 000 Abschnitte von Hand zu schreiben dauert
zu lange.

**Entschieden (Nutzer):**

1. **Ein neues Bundle `fachwissen`** in der grossen Grösse, `readers:
   everyone`, `scope: shared`, ohne Vier-Augen-Prinzip. Es pflegt und bestätigt die neue
   Gruppe `redaktion-fachwissen`. Das Vier-Augen-Prinzip hat in der Demo
   höchstens ein Bundle (`brandschutz`), und dorthin kommen keine Texte
   aus der Wikipedia.
2. **Der Text:** Artikel der deutschsprachigen Wikipedia, gekürzt (ohne
   Formeln, ohne die Listen am Ende eines Artikels, ohne sehr kurze
   Abschnitte), sonst unverändert.
   Ein Skript (`../../../packages/mcp-server/scripts/fachwissen-holen.mjs`) holt sie
   einmal über die Programmierschnittstelle (API) der Wikipedia; der
   Nutzer lässt es auf seinem Mac laufen und committet den Ordner
   `../../../packages/mcp-server/demo/fachwissen`. Beim Bau der Demo wird nichts
   heruntergeladen; zwei Bauten ergeben weiterhin dasselbe. Ziel: etwa
   10 000 Abschnitte. **Ordner** folgen den Kategorien der Wikipedia,
   höchstens drei Stufen unter dem Bundle: eine Kategorie der Liste im
   Skript ist ein Ordner direkt im Bundle, ihre Unterkategorie ein Ordner
   darin, deren Unterkategorie ein weiterer
   (`fachwissen/brandschutz/<unterkategorie>/<unter-unterkategorie>/`).
   Ein Artikel liegt in der Kategorie, in der das Skript ihn zuerst
   findet; manche Ordner haben keine Unterordner.
3. **Die Lizenz:** Die Texte stehen unter CC BY-SA 4.0. Im Projekt liegt
   `../../../packages/mcp-server/demo/fachwissen/LIZENZ.txt`. In der erzeugten
   Demo nennt `schema/repo.md` Herkunft und Lizenz, und jede Notiz trägt
   Quelle und Version ihres Artikels im Kopf (`sources`, wie ein Import).
   Das weicht für dieses Bundle von
   [`demo-ingenieurbuero.md`](demo-ingenieurbuero.md), «8. Entscheide»,
   Punkt 5 ab (nur eigene Zusammenfassungen, erfundene Beispiele).
4. **Ein Commit.** Der Generator schreibt alle Notizen von `fachwissen`
   nach den übrigen Schritten mit einem einzigen Commit. Er ruft dafür
   nicht die Werkzeuge auf, sondern dieselben Bausteine im Speicher: den
   Import (`planImport`, mit Quelle und Version), das Bestätigen
   (`confirmSection`), die Kopfzeile und je Datei zweimal das Commit-Gate,
   einmal als Import und einmal als Bestätigung. Über die Werkzeuge wäre
   es je Abschnitt ein Commit, und jedes Bestätigen durchsucht alle
   Notizen nach Kanten (siehe «Bauzeit» in §12).
5. **Wer schreibt und bestätigt:** die erfundene Person
   «demo-user-max-mustermann» (Max Mustermann), nur in der Gruppe
   `redaktion-fachwissen`. Sie ist eine reguläre Person der Demo, in
   beiden Grössen, mit Dev-Login, Rauthy und Keycloak (§11 Punkt 2).
6. **Zur Prüfung kommt nichts dazu:** Alle Abschnitte sind bestätigt, am
   Tag nach dem letzten Schritt der Geschichte.
7. **Verweise zwischen den Artikeln**, aus den Links der Wikipedia: Das
   Skript notiert je Artikel bis zu vier Artikel derselben Sammlung, auf
   die er verlinkt, zuerst die aus demselben Ordner (`links` oben in der
   Datei). Den Links der ersten 200 Artikel folgt es und holt fehlende
   Artikel nach. Der Generator macht daraus, in der Reihenfolge der Pfade:
   - bei den ersten 100 Artikeln mit einem solchen Link am Ende des
     ersten Abschnitts eine Zeile «Siehe auch:» mit dem Titel des
     Zielartikels als Link auf dessen ersten Abschnitt;
   - bei den nächsten 100 bis zu vier Kanten «betrifft» vom ersten
     Abschnitt zum ersten Abschnitt der Ziele, mit der Notiz «Für die Demo
     erzeugt, aus den Links der Wikipedia». Max bestätigt sie mit den
     Abschnitten. Ein Ziel, dessen Abschnitts-Kennung unter den Artikeln
     zweimal vorkommt, bekommt keine Kante: Eine Kante nennt nur Bundle und
     Kennung, und Kennungen sind nur je Datei eindeutig.
8. **Probelauf:** `fachwissen-holen.mjs --test` holt aus den ersten drei
   Kategorien höchstens 50 Artikel (dazu die, auf die ihre Links zeigen).

**Vektor-Cache in Portionen (entschieden, Nutzer):** Der Cache gibt neue
Texte in Portionen von 200 an das Modell und schreibt die Vektoren jeder
Portion in `cache.embeddings`, bevor er die nächste anfragt
(`../../../packages/retrieval/src/embedding-cache.ts`, `embed`). Grund: Das erste
Einlesen der rund 10 000 Abschnitte mit dem echten Modell dauert etwa eine
Stunde. In einem einzigen Aufruf bliebe die Tabelle so lange leer, niemand
sähe den Fortschritt, und ein Abbruch verlöre alles. So verliert ein
Abbruch höchstens eine Portion, und `SELECT count(*) FROM
cache.embeddings` zeigt, wie weit das Einlesen ist. Geprüft in
`../../../packages/retrieval/test/embedding-cache-portions.test.ts`.

**Verworfen:** eine zweite erfundene Person als Autorin, damit das
Vier-Augen-Prinzip hält (nicht nötig ohne Vier-Augen-Prinzip in
`fachwissen`); Gesetzestexte von fedlex.admin.ch (juristisch formuliert,
weniger Abschnitte; vorerst nicht).
