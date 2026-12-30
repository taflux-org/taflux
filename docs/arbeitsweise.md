# Arbeitsweise im Projekt taflux

Verbindliche Arbeitsanweisung für Mensch und KI bei der Softwareentwicklung von taflux.

<a id="tfx-937a6aa"></a>

## 1. Grundregeln

- **Im Zweifel nachfragen, nicht raten.**
- Nur ausdrücklich beauftragte oder bereits entschiedene Arbeiten umsetzen. Eine Warum-Frage ist kein Änderungsauftrag; «Diskutiere» bedeutet, nur zu argumentieren.
- Bei offenen Entwurfsentscheidungen, nicht beauftragten Arbeiten oder Widersprüchen anhalten, den Sachverhalt und die konkreten Varianten vorlegen und eine klare Empfehlung abgeben. Nichts davon selbst entscheiden.
- Sichtbare Funktionen und Bedienelemente nicht ohne Rückfrage entfernen.
- Gesprächsentscheidungen nicht erneut vorlegen, sondern im passenden ADR oder Entwurf festhalten. Widerspricht eine solche Entscheidung dem Konzept, zuerst den Nutzer fragen; das Konzept nicht selbst ändern. Das Konzept ist fachliche Quelle der Wahrheit: Ist es älter als der Code, Abweichung melden und eine Konzeptänderung vorschlagen.
- Nicht besprochene Lücken gelten als unentschieden.
- **Sicherheitsausnahme:** Würde die beauftragte Variante nachweislich eine benannte Sicherheitsaussage verletzen, setze die sichere Variante um und melde die Abweichung im ersten Absatz des Berichts.

<a id="tfx-271c6e8"></a>

## 2. Vor Änderungen: Bestand prüfen

- Systemverhalten vor jeder Behauptung im Code oder mit einem geeigneten Test prüfen; gezielte Suche muss auch nach dem Verhalten suchen, nicht nur nach vermuteten Namen. Für «Kann X das bereits?» wenn möglich gezielt gegen den echten Server testen.
- Dokumentationsabweichungen als Befund melden, nicht selbst auflösen. Berichte nennen Datei und Zeile.
- **Throwaway Tests** (Wegwerf-Tests) sind ohne Rückfrage erlaubt, wenn sie weder Datenbanken mit echten Daten noch Git verändern.
  - Eigene Datei mit `wegwerf` im Namen; nie committen und nach Gebrauch vom Nutzer löschen lassen.
  - Die KI führt den Test selbst aus, und zwar nur in ihrer Arbeitskopie im Container (Abschnitt «Arbeitskopie und Dateien»), nie im Nutzerordner und nie in der Linux-Shell auf dem Mac des Nutzers. Lässt er sich dort nicht ausführen, führt ihn der Nutzer auf seinem Mac aus: Datei zurückschreiben, kopierfertigen Befehl liefern, Ausgabe nach `docs/uebergabe/lauf.log` schreiben lassen und auswerten.
  - Die eigens je Lauf angelegte und gelöschte Test-Datenbank aus `compose.dev.yaml` darf verwendet werden.

<a id="tfx-64b85bd"></a>

## 3. Arbeitskopie und Dateien

- **Nie direkt im Projektordner des Nutzers arbeiten.** Änderungen ausschliesslich in einer Kopie im Container oder in einer Linux-Shell ausserhalb von `mnt/` erstellen.
- Grund: `node_modules` enthält macOS-Programme (z. B. `darwin-arm64`). Linux-Builds oder Installationen können die lokale Mac-Umgebung beschädigen.
- Die Arbeitskopie enthält den Projektordner ohne:
  - `node_modules/`, `dist/`
  - `demo/`, `demo-large/`, `demo-ingenieurbuero/`
  - `backups/`, `docs/example-repo/`
- In der Arbeitskopie im Container darf die KI `pnpm install` (für Linux), Builds, gezielte Tests und Throwaway Tests ausführen, um Fehler vor dem Zurückschreiben zu finden. **Keine ganze Test-Suite**: Die führt der Nutzer auf seinem Mac aus, dort ist sie viel schneller. Die Arbeitskopie ist vom Nutzerordner getrennt; ihr `node_modules/` wird nie zurückgeschrieben.
- Nie Tests, Builds oder Installationen im Nutzerordner oder in der Linux-Shell auf dem Mac des Nutzers (`mnt/`) ausführen.
- **PostgreSQL nicht selbst bauen oder installieren.** Für Tests mit Datenbank gibt es ein fertiges Abbild mit `pg_search` und `pgvector`, gebaut mit `docker/postgres/Dockerfile`: `../taflux-docker/taflux-pg-test-amd64.tar.gz` neben dem Projektordner. Nur dieses Abbild in die Arbeitskopie holen und verwenden; den Ordner `taflux-docker` nur lesend anfragen.
- **Tests und Builds in der Arbeitskopie nur mit `scripts/lauf-pruefen.sh` starten**, nie mit einem festen `sleep` oder einem blossen `timeout`:

  ```bash
  bash scripts/lauf-pruefen.sh <Sekunden> <Logdatei> <Befehl> [Argumente …]
  ```

  Das Skript schreibt die ganze Ausgabe in die Logdatei und prüft sie alle 10 Sekunden. Beim ersten Fehler und nach Ablauf der Zeit beendet es den Befehl samt allen Prozessen, die er gestartet hat. Danach das Log auswerten, nicht blind wiederholen. Exit Code: der des Befehls, `1` bei einem Fehler im Log, `124` nach Ablauf der Zeit.
- Git nur in der Arbeitskopie verwenden (`git diff`, `git add -A` zur Änderungsübersicht). Im Nutzerprojekt keine Git-Befehle; Branch und Commit erstellt der Nutzer.
- Im Nutzerordner niemals schreiben in:
  - `node_modules/`, `dist/`
  - `demo/`, `demo-large/`, `demo-ingenieurbuero/`
  - `backups/`, `.env*`
- `compose.yaml` und `docker/` (mit den übrigen Compose-Dateien in `docker/compose/`) nur ändern, wenn der Auftrag es ausdrücklich verlangt. Sie steuern Datenbank, Rauthy und Demo auf dem Mac.
- Zurückschreiben: nur geänderte oder neu angelegte Dateien an ihren ursprünglichen Ort kopieren.
- Vor dem Zurückschreiben: geänderte Dateien formatieren; `biome ci` muss über die Arbeitskopie fehlerfrei laufen (Linux-Biome in der durch `pnpm-lock.yaml` festgelegten und per Prüfsumme geprüften Version); per Prüfsumme sicherstellen, dass der Nutzer die Dateien nicht verändert hat. Bei Abweichung nicht zurückschreiben, sondern melden.
- Danach bytegenau prüfen, dass jede zurückgeschriebene Datei der Arbeitskopie entspricht.
- Dateien, die entfallen sollen, nicht selbst löschen. Dem Nutzer den Löschpfad nennen.
- `dist/` nie zurückkopieren. Der Nutzer erzeugt es auf dem Mac mit `pnpm build` neu.
- Ohne Zugriff auf den Nutzerordner das vollständige Projekt als Archiv liefern, sofern nicht ausdrücklich anders verlangt. Ausschliessen:
  - `node_modules/`, `dist/`, `._*`
  - `test-results/`, `playwright-report/`
  - Geänderte Dokumente müssen im Archiv unter `docs/` liegen.

<a id="tfx-b7aaff8"></a>

## 4. Code-Stil

- Biome bestimmt die Formatierung (ADR 0092): 2 Leerzeichen, 120 Zeichen Breite, sortierte Imports. `pnpm lint` (`biome ci`) muss fehlerfrei laufen.
- Geänderte Code-Dateien vor dem Zurückschreiben mit `biome check --write <Dateien>` formatieren; keine Formatierung von Hand erzwingen. Kommentare selbst bei etwa 80 Zeichen umbrechen. Markdown formatiert Biome nicht.
- `biome-ignore` direkt vor die betroffene Zeile setzen. Jedes neue oder geänderte Ignore vor dem Commit mit Datei, Zeile, Regel und verständlichem Grund zur Genehmigung vorlegen; gleiche Gründe gruppieren.
- Liste der Änderungen in der Arbeitskopie:
  `git diff -U0 | grep -E '^(\\+\\+\\+|\\+.*biome-ignore)'`

<a id="tfx-dd2025c"></a>

## 5. Auftrag und Prüfablauf

### 5.1 Baseline

- Vor Codeänderungen lässt der Nutzer auf dem Mac `bash scripts/checks.sh` ausführen. Testzahl und Exit Code jeder Prüfung als Baseline festhalten. Bei ausschliesslichen Änderungen unter `docs/` entfällt die Baseline.

### 5.2 Prüfungen ausführen

- **Massgebend sind die Tests und Prüfungen auf dem Mac des Nutzers.** Er führt sie aus und schickt die Ausgabe; Testzahlen und Exit Codes auswerten. Tests in der Arbeitskopie im Container (Abschnitt «Arbeitskopie und Dateien») dienen nur dazu, Fehler früher zu finden; sie ersetzen weder die gezielten Tests noch die fünf Prüfungen auf dem Mac.

- In Blöcken arbeiten: Bibliothek, Server, Editor, Dokumentation.

- Für eine Zwischenprüfung genügt meist ein gezielter Test. Der Befehl beginnt mit `pnpm build`, damit abhängige Pakete die aktuellen `dist/`-Dateien verwenden.

- Beispiel:

  ```bash
  cd /Volumes/priv/taflux-public && pnpm build && pnpm --filter @taflux/mcp-server exec vitest run test/<datei>.test.ts
  ```

- **Grün bedeutet Exit Code 0.** Eine hohe Zahl bestandener Tests bei Exit Code 1 ist rot. Fehler beheben oder im ersten Absatz melden.

- **Log-Ausgabe Wegwerftests in eine Datei:** Der Test leitet die ganze Ausgabe nach `docs/uebergabe/lauf.log` um (`L=docs/uebergabe/lauf.log`, `> $L 2>&1`). Der Ordner ist im `.gitignore`, aber für die KI lesbar; der Nutzer muss nichts kopieren.
- **Bei Rot zuerst das Log lesen:** Testoutput in `lauf.log` nachlesen. Bleibt die Ursache danach unklar, einen Throwaway Test mit Ausgaben (`console.log` mit festem Präfix, z. B. `WEGWERF`) schreiben, der den Zustand Schritt für Schritt ins Log schreibt. Nicht raten und nicht auf Vermutung bauen.

<a id="tfx-1635859"></a>

### 5.3 Die fünf Prüfungen

Auf dem Mac des Nutzers, mit PostgreSQL gemäss `TEST.md`:

1. `pnpm typecheck`
2. `pnpm lint`
3. `pnpm test`
4. `pnpm test:leak`
5. `pnpm --filter @taflux/editor test:e2e`

Alle fünf Prüfungen:

```bash
bash scripts/checks.sh
```

Das Skript:

- startet die Test-DB aus `docker/postgres` (`docker compose -f docker/compose/compose.dev.yaml up -d --wait`);
- setzt `TAFLUX_TEST_PG_URL`, falls die Variable fehlt;
- zeigt `TAFLUX_`-Variablen ohne Schlüssel und Passwörter;
- baut mit `pnpm build` und führt alle fünf Prüfungen nacheinander aus, auch wenn eine fehlschlägt;
- schreibt Logs nach `/tmp/taflux-checks/<Datum-Zeit>/<name>.log`; `/tmp/taflux-checks/latest` verweist auf den neuesten Lauf;
- zeigt je Prüfung Exit Code, Dauer und Testzahl;
- lässt bei `test` immer alle Pakete laufen, auch nach einem roten;
- liest das Ergebnis der Leak-Tests aus dem Lauf von `test`, der sie enthält; ein fehlender oder übersprungener Test gilt als rot. Der Docker-Bau macht es ebenso. `pnpm test:leak` allein lässt sie laufen, ebenso GitHub;
- zeigt die langsamsten Testdateien und schreibt die Dauer jeder Datei und jedes Tests nach `test-durations.log`;
- nennt bei Fehlern den Logpfad und Zeilen mit `FAIL` oder `error`;
- endet nur bei fünf erfolgreichen Prüfungen mit Exit Code 0.

Der Nutzer liefert die Skriptausgabe und bei Fehlern das genannte Log.

- Am Ende eines normalen Codeauftrags alle fünf Prüfungen mit folgendem Befehl ausführen lassen:

  ```bash
  caffeinate -i bash scripts/checks.sh
  ```

- Jeden mehrminütigen Lauf auf dem Mac mit `caffeinate -i` starten.

- Zusätzliche Prüfungen:

  - Lasttest `pnpm --filter @taflux/mcp-server test:load` nur bei Änderungen, die Lese- oder Schreibgeschwindigkeit beeinflussen können.
  - Demo-Build `test:demo` nur bei Änderungen an Demo-Texten oder am Demo-Generator.
  - Details stehen in `TEST.md`.

### 5.4 Abschluss eines Codeauftrags

In dieser Reihenfolge:

1. Falls ein Entwurf unter `docs/entwurf/` entstanden ist: Nutzer fragen, ob er in den Graveyard verschoben werden soll; Empfehlung abgeben. Bei Zustimmung verschieben.
2. Die Änderungen als Patch nach `docs/uebergabe/` legen (Abschnitt «Patch, Prüfung, Commit»).
3. Dem Nutzer den kopierfertigen Befehl aus demselben Abschnitt geben. Er wendet den Patch an und startet die fünf Prüfungen. Die Commit-Nachricht steht gleich darunter.
4. In derselben Antwort alle neuen oder geänderten `biome-ignore` zur Genehmigung vorlegen.
5. Auf die Prüfausgabe warten und mit der Baseline vergleichen. Fehler zuerst untersuchen und beheben.
6. Der Nutzer committet mit der bereits gelieferten Nachricht, sobald alle fünf Prüfungen grün und alle `biome-ignore` genehmigt sind.

### 5.5 Nur Dokumentation geändert

- Sind ausschliesslich Dateien unter `docs/` geändert, entfallen die fünf Prüfungen.

- Stattdessen den Verweis-Test ausführen lassen:

  ```bash
  cd /Volumes/priv/taflux-public && pnpm build && pnpm --filter @taflux/mcp-server exec vitest run test/doc-references.test.ts
  ```

- Die Commit-Nachricht zusammen mit dem Befehl ausgeben. Ist der Test grün, committet der Nutzer.

- Sobald eine Datei ausserhalb von `docs/` geändert wurde – auch nur ein Codekommentar –, gilt der normale Ablauf.

### 5.6 Weitere Testregeln

- Browser-Tests einmalig auf dem Mac einrichten: `pnpm --filter @taflux/editor exec playwright install chromium`. Bei Chromium einer anderen Playwright-Version `PW_CHROMIUM_PATH=<pfad>/chrome` setzen (in `playwright.config.ts` vorgesehen). Test-Harness: `packages/editor/e2e/harness/`; Ansichten über URL-Parameter (`?view=note`, `&long=1`, `&levels=1`, `?view=app`). Neue Tests benötigen oft nur eine neue Harness-Ansicht.
- Beispiel-, Demo- und Testdaten vor dem Ersetzen inhaltlich mit dem bisherigen Bestand vergleichen. Vor dem Löschen auflisten, was entfällt.
- Die Demo «Ingenieurbüro» wird ausschliesslich durch `taflux demo init` aus `packages/mcp-server/src/demo/fixture-ingenieurbuero.ts` erzeugt. Nicht von Hand ändern.

<a id="tfx-3476a30"></a>

### 5.7 Patch, Prüfung, Commit

Besteht ein Auftrag aus mehreren Commits, arbeiten Nutzer und KI gleichzeitig: Der Nutzer prüft und committet eine Änderung, die KI bereitet währenddessen die nächste vor.

1. **Die KI liefert je Commit einen Patch** (eine Datei mit allen Änderungen) nach `docs/uebergabe/<thema>.patch`. Vorher prüft sie per Prüfsumme, dass er auf den Stand des Nutzers passt.
2. **Die KI gibt in derselben Antwort** einen einzigen Befehl, das erwartete Ergebnis (Zahl der Dateien und Testzahlen) und die Commit-Nachricht dazu.

   ```bash
   cd /Volumes/priv/taflux-public && git apply --index docs/uebergabe/<thema>.patch && git status --short && caffeinate -i bash scripts/checks.sh
   ```

   Sind nur Dateien unter `docs/` geändert, steht am Ende statt der fünf Prüfungen der Verweis-Test (Abschnitt «Nur Dokumentation geändert»).
3. **Der Nutzer führt den Befehl aus** und sieht die Änderungen durch. Ist alles grün, committet er sofort mit der gelieferten Nachricht und schickt die Ausgabe. Unterdessen bereitet die KI den nächsten Patch vor, sofern er beauftragt ist. Er baut auf dem vorherigen auf.
4. **Die KI prüft die Ausgabe** und liefert den nächsten Patch, wieder mit Befehl und Commit-Nachricht. Eine Antwort enthält immer nur einen Patch, damit keine Nachricht zum falschen Commit gerät.

- Ist eine Prüfung rot, committet der Nutzer nicht. Die KI liefert keinen nächsten Patch, bis die Ursache bekannt ist. Ändert sich dabei der Patch, liefert sie auch die Commit-Nachricht neu. Wird ein Test ohne Änderung beim zweiten Lauf grün, liegt die Entscheidung über das weitere Vorgehen beim Nutzer.
- Ändert der Nutzer etwas am Patch, passt die KI die folgenden Patches an.
- Alle Commits eines Auftrags kommen in denselben Branch und denselben Pull Request, ausser der Nutzer entscheidet anders.

<a id="tfx-272a867"></a>

### 5.8 Commit-Nachrichten

Auf Englisch, kurz und ohne Kenntnis des Gesprächs verständlich:

```text
feat(version): Give taflux one version, 0.3.0-alpha.1 (ADR 0127)

- The version stands only in the package.json at the top. Server and editor take it over when they are built.
- New guide: what the number means, alpha and beta, how to release with a Git tag.
```

- **Titel:** `<Art>(<Bereich>): <Was sich ändert>`. Arten: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`. Gibt es einen ADR dazu, steht er in Klammern am Ende.
- **Text:** höchstens vier Punkte, je ein bis zwei kurze Sätze. Sie sagen, was jetzt anders ist und, wenn nicht offensichtlich, warum.
- **Weglassen:** Listen geänderter Dateien, Testzahlen, den Weg dorthin und Nummern aus dem Gespräch («Schritt 2», «Commit 3»).
- Muss jemand nach dem Update etwas tun, steht das als eigener Punkt.

<a id="tfx-277dd97"></a>

## 6. Umgang mit Tests

- Tests halten oft bewusste Entscheidungen fest («Stolperdraht-Tests»). Bei einem roten Test zuerst feststellen, welche Entscheidung er schützt und ob sie bewusst geändert werden soll oder ein Fehler vorliegt.
- Tests bei geänderter Entscheidung neu schreiben, nicht abschwächen.
- Verworfene Lösungen samt Grund im ADR oder Entwurf festhalten; der Test verweist mit stabilem Anker darauf.
- Assertions nicht abschwächen oder löschen, nur um Tests grün zu bekommen.
- Jede neue Regel braucht einen Test, der sie von aussen auslösen kann. Ist sie innerhalb einer Zulassungsfunktion nicht einzeln erreichbar, muss sie als eigener Schritt davor liegen.
- Auch heute nicht erreichbare Schutzbedingungen (dead guards) testen, damit spätere neue Aufrufwege sie nicht unbemerkt umgehen.
- Beide Seiten einer Regel im selben Test prüfen, wenn sie sowohl schützt als auch eine Wirkung auslöst.
- Zurückgenommene Regeln durch Tests absichern, die das frühere Eingabeformat weiterhin akzeptieren und den zurückgenommenen Schlüssel ignorieren.
- Sinkt die Testzahl, im Bericht erklären, welche Aussage entfällt und wo sie weiterhin geprüft wird.
- Testvoraussetzungen ausdrücklich festhalten; nicht von aktuellen Voreinstellungen oder impliziten Zuständen abhängig machen.
- `pnpm test:leak` enthält die Tests, die beim Docker-Image-Build laufen. Ein erfolgreicher Leckversuch lässt den Build fehlschlagen.

<a id="tfx-4917fc7"></a>

## 7. Kommentare und sicherheitskritische Stellen

### Kommentare

- Kommentare erklären kurz, **warum** eine Entscheidung nötig ist und welcher Fehler ohne sie entstünde – nicht bloss, was der Code tut.
- Keine Daten oder Änderungsgeschichte in Kommentaren, Testnamen, Meldungen oder normalen Dokumenten; Verlauf und verworfene Alternativen gehören in ADRs. Ausnahmen sind sachlich erforderliche Daten (z. B. Testdaten, Fristen, Fremdversionen). Bestehende datierte Kommentare nur auf Auftrag ändern.
- Bei umgekehrten Entscheidungen alte Begründung und Änderungsgrund im ADR/Entwurf festhalten; Codekommentar beschreibt den aktuellen Zustand und verweist bei Bedarf auf den stabilen Anker.
- Fail-closed-Stellen (im Zweifel ablehnen) kennzeichnen und benennen, was abgelehnt wird.
- ADRs behalten Datum, verworfene Alternativen und den Status `Superseded by ADR nnnn`. Bei Ablösung nur die Statuszeile des alten ADR ergänzen; seinen Inhalt nicht umschreiben.

<a id="tfx-4f13e81"></a>

### Sicherheitskritische Stellen

Diese Stellen nur nach ausdrücklicher Rückfrage ändern:

- **Bundle-Baum:** `bundleTreeProblems`, `repoRootBundleWarning`, `assertFileInBundle`. Gemeinsame Regel: Jede Wissensdatei gehört genau einem Bundle.
- **Offenlegung:** `modelDisclosureFor`, `DEFAULT_DISCLOSURE`, `parseDisclosure` sowie die Unterscheidung zwischen fehlendem und unlesbarem Schlüssel in `parseTrustSpaces`. Die Voreinstellung ist L2. Konfigurationsfehler dürfen nicht zu einer weitergehenden Offenlegung führen.
- **Bestätigung und Autorenschaft:** `confirmingPerson` und `assertAuthorship` im Commit-Gate. Eine Bestätigung ohne benannte Person wird abgewiesen. Nur dieser Bestätigungsweg darf einen `human:`-Eintrag erzeugen.
- **Zulassung:** `spaceAdmits`, `spaceAdmitsEgress`, `assertProfileInvariants`. Neue Regeln als eigenen Schritt davor anlegen, damit sie einzeln testbar sind.
- **Zustandswechsel:** `assertStateTransition` und `applyStateChange`. Änderungen aus Editor und Agent laufen gemeinsam durch diese Stelle. Es gibt die Akteurspalten `human` und `agent`; eine dritte ist eine Entwurfsentscheidung.
- **Werkzeugschnittstelle:** Zod-Schemata in `tools.ts` und `tool-registry.ts`. Jedes Eingabefeld ist eine Zusage an den Aufrufer. Handlungen von Menschen werden vom Server festgehalten und gehören nicht in ein Eingabeschema.
- **OKF-Export:** Die exportierte Datei geht an Dritte. Im Zweifel keine ungesicherte Aussage ausgeben.

<a id="tfx-36630f7"></a>

## 8. Abschlussbericht

Der Bericht enthält:

- Ergebnisse aller fünf Prüfungen: je Testzahl und Exit Code, jeweils im Vergleich zur Baseline.
- Eine kurze Liste der nicht umgesetzten Punkte mit Grund.
- Jede Abweichung von der Sicherheitsausnahme aus Abschnitt «Grundregeln».
- Neue Befunde: Dringendes und Wichtiges im selben Auftrag beheben; alles andere knapp nennen und nicht ungefragt umsetzen.
- Ideen für spätere Arbeiten unter `docs/further_dev/` festhalten.

<a id="tfx-2c8a278"></a>

## 9. Sprache und Zusammenarbeit

- Antworten und Dokumentation kurz, klar und unbelegt-frei auf Deutsch in Schweizer Rechtschreibung (`ss`); Code, Bezeichner und Codekommentare auf Englisch wie im Bestand.
- Texte in `docs/` müssen ohne Kenntnis des Codes verständlich sein.
- Vorgänge konkret und eindeutig beschreiben: Wer tut was, wann und wohin? Keine Code-Bilder, mehrdeutigen Wörter oder Etiketten ohne Inhalt verwenden.
- Geläufige englische IT-Fachbegriffe verwenden und beim ersten Vorkommen Abkürzung sowie knappe deutsche Erklärung ergänzen. Werkzeug- und Feldnamen nur mit ihrer Bedeutung oder Wirkung nennen.
- Einen Fehler vollständig beschreiben: Was ist passiert? Wer bemerkt ihn wann? Was gilt jetzt? Tritt er nur in Tests auf, ausdrücklich sagen.
- Rückfragen nennen knapp den Sachverhalt, die konkreten Auswirkungen der Varianten und die Empfehlung.
- Auszuführende Befehle vollständig und kopierfertig mit erwartetem Ergebnis angeben; blosse Verweise genügen nicht.
- Dinge beim Inhalt nennen, nicht mit eigenen Nummern: «die Übersetzung des Prüfskripts», nicht «Commit 3».
- Bei mehrstufigen Abläufen zuerst kurz Ziel und Zweck erklären, dann nur den nächsten Schritt mit Befehl und erwartetem Ergebnis geben. Erst nach der Rückmeldung den folgenden Schritt nennen.
- Mehrminütige Befehle auf dem Mac mit `caffeinate -i` ausführen.

<a id="tfx-ddfffe9"></a>

## 10. Mehrsprachigkeit der Oberfläche

- Die Oberfläche unterstützt `de-CH`, `en-US`, `it-CH` und `fr-CH`; jede sichtbare Textänderung muss alle vier Sprachen gemäss `i18n.md` berücksichtigen.
- Sichtbare Texte (Beschriftungen, Meldungen, Toasts, `title`, `aria-label`) nie direkt im Code, sondern über `t()` ausgeben.
- Neue Schlüssel samt Platzhaltern gleichzeitig in `packages/editor/src/locales/*.json` ergänzen (`en-US.json` ist massgeblich) und danach `pnpm i18n:gen` ausführen. Fehlende Einträge müssen Generator, `typecheck` oder Tests scheitern lassen.
- Sichtbare Servermeldungen erhalten eine Kennung in `knowledge-store/src/reasons.ts` und einen Text `srv.<kennung>`. Der Editor reagiert auf die Kennung (`errorReason`), nicht auf den englischen Meldungstext.
- Übersetzungstexte enthalten keine Logik. Für Verzweigungen mehrere Schlüssel verwenden; Pluralformen über `one`/`other` und `count`.
- Bei unsicheren italienischen oder französischen Übersetzungen nachfragen, nicht raten.
- Anrede: du / tu. Anführungszeichen: de-CH «…», it-CH «…», fr-CH « … » mit U+202F; innerhalb deutscher Anführungszeichen ‹…›.
- Fachliche Anzeigeformen bleiben in TypeScript (`lib/i18n.tsx`): Achsenwerte, Suchschlüssel und Aliase. Neue Werte brauchen Einträge und Aliase in allen Sprachen.
- Nicht übersetzen: gespeicherte Werte (kanonisches Englisch), `kind`, Abschnittsinhalte, kuratierte Begriffe und `DELETE ALL KNOWLEDGE`. Die Freigabephrase muss bytegenau der Serverkonstante entsprechen.
- Tests mit Oberflächentext laufen standardmässig ohne Provider auf `en-US`. Andere Sprachen nur prüfen, wenn die Locale ausdrücklich gesetzt ist.

<a id="tfx-b613b6e"></a>

## 11. Entscheide und Dokumentation

### ADRs und offene Arbeit

- Architekturentscheide stehen einzeln in `docs/adr/`, nach `adr/README.md` (Michael Nygard): Status, Context mit Out of Scope, Decision, Considered Options, Consequences und References.
- Ein ADR hält fest, was entschieden ist und warum. Er wird bei späteren Codeänderungen nicht nachgeführt.
- Ändert sich ein Entscheid, neuen ADR erstellen und den alten als `Superseded by ADR nnnn` markieren. Nur Form und Sprache dürfen nachträglich verbessert werden.
- Fortschritt, offene Arbeiten und Meilensteine gehören nicht in ADRs:
  - Meilensteinbezogenes: in den Entwurf `docs/entwurf/meilenstein-<n>.md`, Abschnitt «Eingänge aus anderen Entscheiden», mit ADR-Verweis.
  - Nicht einem Meilenstein zugeordnet: `docs/uebergabe/todo.md`.
  - Betrieb: `run-in-containers.md` für Docker Compose, `INSTALL.md` für manuelle Installation und Entwicklung.
- Vor Entwurf oder Umsetzung eines Meilensteins dessen Abschnitt «Eingänge aus anderen Entscheiden» und alle dort verlinkten ADRs lesen.

<a id="tfx-59db44f"></a>

### Dokumentordner

| Ordner            | Inhalt                                                       | In Git |
| ----------------- | ------------------------------------------------------------ | ------ |
| `docs/adr/`       | Architekturentscheide                                        | Ja     |
| `docs/entwurf/`   | Entwürfe und Bauvorlagen; eine Datei je Vorhaben, ohne Präfix im Namen | Ja     |
| `docs/uebergabe/` | Chat-Übergaben, `todo.md` und Archiv des Erledigten          | Nein   |
| `docs/graveyard/` | Abgelöste Dokumente im damaligen Stand                       | Ja     |

- `docs/uebergabe/` ist privat und durch `.gitignore` ausgeschlossen. Auf Wunsch kann dafür ein eigenes privates Repository verwendet werden.
- Entwürfe, Übergaben und `todo.md` verständlich und knapp auf Deutsch schreiben.
- Veraltete Dokumente im Graveyard nicht nachführen.

<a id="tfx-47f8fc4"></a>

### Verweise und Anker

- Verweise auf Abschnitte verwenden stabile Anker, keine Abschnittsnummern.
- Anker stehen direkt vor der Überschrift in einer eigenen Zeile: `<a id="tfx-xxxxxxx"></a>`.
- Format: `tfx-` plus sieben Zeichen aus `0-9a-f`; im Repository eindeutig.
- Neue Anker erzeugen mit:
  `openssl rand -hex 4 | cut -c1-7`
- Bestehende Anker nie löschen oder umbenennen, solange Verweise darauf bestehen. Bei einem Umzug den Anker mitnehmen.
- In Code und Dokumenten keine Verweise wie `§1.3`, `Schritt 10` oder `Entscheid 20` verwenden. Bestehende Verweise ersetzen, wenn die Stelle bearbeitet wird.
- ADR-Nummern bleiben unverändert.
- Codeverweise nennen den Pfad ab Projektordner und den Anker, z. B. `docs/entwurf/vorrang.md#tfx-1e284a9`.
- Markdown-Links sind relativ zur Datei. Keine Links auf `docs/uebergabe/` setzen, da dieser Ordner im veröffentlichten Repository fehlt.
- Verweise auf Übergaben im Code nur als Text nennen. Was das veröffentlichte Repository benötigt, gehört in einen ADR oder Entwurf.
- Der Test `packages/mcp-server/test/doc-references.test.ts` prüft Dokumente, Anker, Markdown-Links, doppelte IDs und alte Namensformen. Ausgenommen sind Graveyard, Übergaben und Fixtures; Übergabeverweise werden nur geprüft, wenn der Ordner vorhanden ist.