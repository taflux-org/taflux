# taflux testen

Wie man taflux vollständig prüft, und was jede Prüfung abdeckt. Für die
Entwicklung auf dem eigenen Rechner (macOS oder Linux). Aufsetzen und Starten:
[INSTALL.md](INSTALL.md). Betrieb mit Docker Compose:
[docs/betrieb-container.md](docs/betrieb-container.md).

## 1. Die fünf Prüfungen

Vor jeder Übergabe laufen alle fünf ([`arbeitsweise.md`, «Die fünf Prüfungen»](docs/arbeitsweise.md#tfx-1635859)):

| Prüfung | Befehl | prüft |
| --- | --- | --- |
| Typen | `pnpm typecheck` | TypeScript in allen vier Paketen, dazu die Übersetzungsschlüssel des Editors |
| Lint | `pnpm lint` | ESLint über das ganze Repository |
| Tests | `pnpm test` | Vitest in allen vier Paketen (Unit und Integration) |
| Wirkungstest | `pnpm test:leak` | Leckversuche, deren Erfolg ein Fehlschlag ist (siehe [Glossar](docs/glossary.md)); gegen PostgreSQL |
| Browser | `pnpm --filter @taflux/editor test:e2e` | der Editor in Chromium (Playwright) |

Grün heisst: Exit 0. Ein Lauf mit «bestanden» und Exit 1 ist rot.

Dazu, nur bei Änderungen an Lese- oder Schreibweg: der Lasttest
`pnpm --filter @taflux/mcp-server test:load` (einige Minuten, Zahlen hängen
vom Rechner ab).

Dazu, nur bei Änderungen an Text oder Generator der Demo
(`packages/mcp-server/demo/`, `packages/mcp-server/src/demo/`): die grosse
Demo `pnpm --filter @taflux/mcp-server test:demo`. Sie wird zweimal gebaut
(je rund 7 Minuten, zusammen mit den Prüfungen etwa 15 bis 20), dann
werden ihre Szenarien geprüft. Der Text selbst wird schon in `pnpm test`
geprüft (`demo-content.test.ts`), ohne Bau.

Dazu, nur wenn man die Qualität der Suche ansehen will (Änderungen an
Suche, Modellen oder Text der Demo): die Prüf-Suchen
`pnpm --filter @taflux/mcp-server test:search-quality`. Sie bauen die
grosse Demo, lesen sie mit den echten Modellen ein (beide müssen laufen,
[`betrieb-container.md`](docs/betrieb-container.md), §2a «Modelle auf dem
Mac») und zeigen je Anfrage Rang und Werte, ohne und mit Reranker; noch
nicht rot oder grün. Was sie messen und warum:
[`entwurf/suche-nach-bedeutung-im-editor.md`](docs/entwurf/suche-nach-bedeutung-im-editor.md#tfx-763abe9).

```bash
export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
export TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)
pnpm --filter @taflux/mcp-server test:search-quality
```

Die Tabelle steht danach auch in `/tmp/suchqualitaet.md`. Mit Füllwörtern
in der Wortsuche vergleichen: vor dem Befehl
`export TAFLUX_FTS_STOPWORDS=German,English,Italian,French TAFLUX_FTS_EXTRA_STOPWORDS=wer`
setzen; das Prüfskript nimmt dafür eine eigene Datenbank. Die eigene
Datenbank `taflux_quality` bleibt zwischen den Läufen (sie hält die schon
berechneten Vektoren); `TAFLUX_QUALITY_FRESH=1` legt sie neu an.

### 1.1 Messen: jeder Schritt im Editor unter 100 ms

Seit 2026-11-21 gilt für den Editor ein Leistungsziel (ADR 0029): jeder
Aufruf eines Schritts antwortet bei 2 000 Notizen unter 100 ms. Gemessen
wird bei 200, 1 000 und 2 000 Notizen, jeder Schritt dreimal; mehr Notizen
bringen keine neue Erkenntnis. Ursachen sucht man zuerst bei 200 Notizen.

```bash
for n in 200 1000 2000; do
  TAFLUX_MEASURE_SKIP_BEFORE=1 TAFLUX_MEASURE_NOTES=$n \
    pnpm --filter @taflux/mcp-server exec vitest run \
    --config vitest.load.config.ts test/load/editor-start.load.ts
done
```

`TAFLUX_MEASURE_SKIP_BEFORE=1` lässt den alten Weg weg (alle Notizen lesen,
bei 2 000 Notizen eine Minute). Die Ausgabe nennt den ersten Lauf des
Indexdienstes, einen kleinen Lauf (eine Notiz geändert) und jeden Schritt.

Auf Wunsch zusätzlich bei 20 000 Notizen (`TAFLUX_MEASURE_NOTES=20000`,
rund drei Minuten, davon zwei für den ersten Lauf des Indexdienstes). Dort
gilt für die Prüf-Ansicht die Grenze aus ADR 0035: unter 1 s, unter 3 s
annehmbar. Die Messung vom 2026-11-22 steht in ADR 0035.

### 1.2 Messen: Schreiben bei grossem Bestand

Seit 2026-11-26 misst `mcp-server/test/load/write.load.ts`, wie lange ein
Schreibvorgang dauert, wenn ein Bundle sehr viele Notizen hat (Anlass:
ADR 0042, «Schreiben bis 10 000 Dateien in einem Bundle»; Messungen in
ADR 0053 und ADR 0054). Der Test läuft nur, wenn `TAFLUX_LOAD_WRITE_NOTES`
gesetzt ist; ohne die Variable überspringt ihn auch `test:load`.

```bash
TAFLUX_LOAD_WRITE_NOTES=10000 TAFLUX_LOAD_WRITE_ROUNDS=2 caffeinate -i \
  pnpm --filter @taflux/mcp-server exec vitest run \
  --config vitest.load.config.ts test/load/write.load.ts
```

Bei 10 000 Notizen und zwei Runden rund 3 Minuten (2026-11-29: 156 s),
davon rund 1 Minute für den Aufbau des grossen Bestands und 40 s für den
ersten Lauf des Indexdienstes.

**Was er tut.** Er baut zwei Bestände, jeder mit eigenem Server über HTTP
und eigenem Indexdienst im selben Prozess (`TAFLUX_INDEXER=inprocess`):
die Demo «Ingenieurbüro» plus ein Bundle `bestand/` mit wenigen Notizen
(klein) und dieselbe Demo plus `bestand/` mit vielen Notizen (gross). Jede
Notiz in `bestand/` hat vier bestätigte Abschnitte mit Lorem ipsum; sie
werden als Dateien geschrieben und einmal committet, nicht über den
Schreibweg. Der Server läuft im Modus für eine einzelne Person (ADR 0016),
weil Bestätigen eine Person braucht. In beiden Bundles (`brandschutz/` aus
der Demo und `bestand/`) läuft je Runde dieselbe Folge: Abschnitt anlegen,
Text ändern, bestätigen, verknüpfen, Titel der Notiz ändern, neue Notiz
anlegen (sie wartet im Eingang), diese Notiz ablegen.

| Variable | Vorgabe | Bedeutung |
| --- | --- | --- |
| `TAFLUX_LOAD_WRITE_NOTES` | – (Test übersprungen) | Notizen in `bestand/` im grossen Bestand |
| `TAFLUX_LOAD_WRITE_SMALL` | 20 | Notizen in `bestand/` im kleinen Bestand |
| `TAFLUX_LOAD_WRITE_ROUNDS` | 6 | Runden je Bundle; 2 genügen meist |

**Was die Ausgabe zeigt.** Zuerst je Bestand die Dauer des Aufbaus und des
ersten Laufs des Indexdienstes. Dann eine Zeile je Bestand, Bundle und
Schritt, mit drei Zeiten in ms; die erste Runde steht getrennt, weil sie
einmalige Arbeit eines frisch gestarteten Servers enthält, die übrigen als
Median und Höchstwert:

- **answer**: bis der Schreibaufruf antwortet (der Commit ist gemacht);
- **directory**: von der Antwort, bis `find_sections` den neuen Commit
  nicht mehr als fehlend meldet, also bis der Indexdienst ihn ins
  Verzeichnis eingelesen hat;
- **search**: von der Antwort, bis `search_knowledge` das neue Wort findet;
  nur bei Schritten, die Text schreiben. Seit 2026-11-29 mit 50 Treffern
  statt 5 (mit 5 fiel der gesuchte Abschnitt unter 40 000 fast gleichen
  einmal heraus); die Spalte enthält damit auch die teurere Suche und ist
  mit Läufen davor nicht vergleichbar.

Geprüft wird nur, dass jeder Aufruf gelingt; die Zeiten werden ausgegeben,
nicht geprüft, weil sie vom Rechner abhängen. Aussagekräftig ist der
Vergleich: klein gegen gross, vorher gegen nachher.

## 2. PostgreSQL ist Pflicht

Seit 2026-11-20 brauchen die Tests einen laufenden PostgreSQL
([`entwurf/cloud-endpunkt-und-verzeichnis.md`](docs/entwurf/cloud-endpunkt-und-verzeichnis.md), Entscheide 4 und 17). Ohne
die Umgebungsvariable `TAFLUX_TEST_PG_URL`, oder wenn unter der Adresse
keine Datenbank antwortet, **scheitert** der Lauf gleich am Anfang mit einer
Meldung, die sagt, wie man die Datenbank startet. Bis dahin wurden die
PostgreSQL-Tests übersprungen, und ein Lauf ohne Datenbank war trotzdem
grün.

Die Datenbank braucht:

- PostgreSQL 18,
- die Erweiterung `vector` (pgvector, Vektorsuche),
- die Erweiterung `pg_search` (ParadeDB, BM25-Volltextsuche), beim Start
  geladen (`shared_preload_libraries=pg_search`),
- die Erweiterung `pg_trgm` (Suche nach Buchstabenfolgen),
- einen Benutzer, der Datenbanken anlegen darf.

Genau das bringt das eigene Abbild aus `docker/postgres` mit. Das Postgres
aus dem Compose-Betrieb (`compose.yaml`) hat aber keinen Port nach aussen
(mit Absicht). Darum gibt es für die Entwicklung `compose.dev.yaml`.

**Wie die Tests die Datenbank nutzen:** Beim Start des Laufs legt jedes
Paket, das PostgreSQL braucht, einmal die Vorlage `taflux_test_template` an
(mit den drei Erweiterungen), falls es sie noch nicht gibt. Ein Test, der
eine eigene Datenbank braucht, bekommt eine Kopie dieser Vorlage
(`freshTestDatabase` aus `@taflux/retrieval/testing`) und löscht sie danach.
So sieht kein Test die Zeilen eines anderen.

**Wie ein Test-Server zu seinem Index kommt:** Wie im Betrieb schreibt nur
der Indexdienst in eine Suchdatenbank. In den Tests von `mcp-server` (und
im Integrationstest des Editors) läuft er im Testprozess: je Repository ein
Indexdienst mit einer frischen Datenbank je Trust Space
(`packages/mcp-server/src/indexer/test-harness.ts`, eingerichtet in
`test/index-harness.setup.ts`). Nach jedem Commit eines Servers beginnt er
einzulesen; das Schreiben antwortet, ohne darauf zu warten. Jeder
Lesevorgang über einen Server wartet zuerst, bis dieses Einlesen fertig ist
(ADR 0039, seit 2026-11-23). Ein Test, der eine Datenbank selbst öffnet
(`databaseUrlFor`), wartet vorher mit `await testIndexHarness()!.settled(root)`.
Er liest den **committeten** Stand: Eine Datei, die ein Test nur in den
Ordner schreibt, ohne zu committen, ist erst nach dem Commit im Index.

## 3. Vollständiger Lauf mit PostgreSQL

Voraussetzungen: Docker läuft, `pnpm install` ist gemacht. Die Befehle gehen
vom Projektordner aus (hier `~/code/taflux`; anpassen, falls das Projekt
woanders liegt).

### 3.1 Einmalig: Abbild bauen und Chromium holen

```bash
cd ~/code/taflux
docker build -t taflux-pg-test docker/postgres
pnpm --filter @taflux/editor exec playwright install chromium
```

Der erste Bau des Abbilds dauert 10 bis 30 Minuten, weil `pg_search` in Rust
kompiliert wird. Wurde das Postgres aus dem Compose schon gebaut, kommt das
meiste aus dem Zwischenspeicher von Docker. Ohne diesen Schritt baut
`compose.dev.yaml` das Abbild beim ersten Start selbst.

### 3.2 Test-Datenbank starten, einmal zu Beginn der Arbeit

```bash
docker compose -f compose.dev.yaml up -d --wait
```

Erwartet: «Container taflux-pg-test Healthy». Die Datenbank hört nur auf
`127.0.0.1:55432`, damit sie keinem anderen Postgres auf dem Rechner in die
Quere kommt (`5432` ist oft schon belegt). Die Passwörter `test` sind
Platzhalter, nur für diesen Container, nie im Betrieb.

### 3.3 Alle Prüfungen

Am einfachsten mit dem Skript (seit 2026-11-26). Es startet auch die
Test-Datenbank (§3.2) und setzt die Variable:

```bash
cd ~/code/taflux
bash scripts/pruefungen.sh
```

Was es tut und ausgibt: [`arbeitsweise.md`, «Die fünf Prüfungen»](docs/arbeitsweise.md#tfx-1635859).
Achtung: `TAFLUX_FTS_*` und `TAFLUX_VECTOR_*` aus der Shell wirken auch in
den Tests; das Skript zeigt sie zu Beginn an.

Von Hand, im selben Terminal, damit die Variable gesetzt bleibt:

```bash
cd ~/code/taflux
export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
pnpm build
pnpm typecheck && pnpm lint && pnpm test && pnpm test:leak \
  && pnpm --filter @taflux/editor test:e2e
```

`pnpm build` zuerst: Die Pakete lesen einander aus `dist/`, und
`mcp-server/test/smoke-dist.test.ts` prüft den gebauten Server (ohne Bau
überspringt er sich).

Nur die Tests mit Datenbank, zum Beispiel nach einer Änderung am Index:

```bash
pnpm --filter @taflux/retrieval test
pnpm --filter @taflux/mcp-server exec vitest run test/indexer.test.ts
```

`pnpm test:leak` zeigt einen Lauf («PostgreSQL»). Bis 2026-11-20 waren es
zwei, «SQLite» und «PostgreSQL».

### 3.4 Aufräumen

```bash
docker compose -f compose.dev.yaml down
unset TAFLUX_TEST_PG_URL
```

Das Abbild bleibt für den nächsten Lauf. Entfernen mit
`docker rmi taflux-pg-test`.

## 4. Was die Tests als Prüfmaterial nehmen

- Die meisten Tests bauen kleine Bäume selbst (`mcp-server/test/helpers.ts`).
- Tests mit realistischem Bestand nehmen die Demo «Ingenieurbüro»
  (`packages/mcp-server/src/demo/fixture-ingenieurbuero.ts`). Sie wird einmal
  je Lauf gebaut (`mcp-server/test/kgi-tree.global-setup.ts`, etwa 15
  Sekunden), jeder Test arbeitet auf einer Kopie. Der Integrationstest des
  Editors (`editor/test/demo-quarantine.integration.test.tsx`) baut sie
  selbst.
- Die Tests laufen ohne Netz: Der Embedder ist der deterministische
  `hashing` (`TAFLUX_EMBEDDER=hashing` in `vitest.config.ts`), nie Ollama.

## 5. Was noch nicht geprüft wird

- Tests mit vielen gleichzeitigen Verbindungen gegen PostgreSQL fehlen
  (zwei Server in zwei Prozessen auf derselben Datenbank prüft
  `mcp-server/test/concurrent-writes.test.ts`).
- Die Browser-Tests (`test:e2e`) laufen in der CI nicht.

## 6. Prüfung im Docker-Bau

Das Dockerfile führt in der Stufe `verify` alle Tests und die Leckversuche
aus; ohne Erfolg entsteht kein Abbild. Seit 2026-11-20 läuft diese Stufe
auf dem PostgreSQL-Abbild aus `docker/postgres` (benannter Baukontext
`pg`), und `docker/verify-with-pg.sh` startet PostgreSQL im selben Schritt
wie die Tests. Compose baut das PostgreSQL-Abbild dafür zuerst
(`additional_contexts` in `compose.yaml`). Von Hand:

```bash
docker build -t taflux-pg-test docker/postgres
docker build --build-context pg=docker-image://taflux-pg-test .
```
