# Wie du in diesem Projekt arbeiten sollst

Vorspann für die Implementierung von taflux. Lies das hier zuerst und halte
dich daran.

Die offenen Punkte stehen in `docs/uebergabe/todo.md`, die Begründungen in
[`taflux-konzept_verbessert.md`](taflux-konzept_verbessert.md), die
Architekturentscheide in `docs/adr/` (§11).

Verweise auf diese Datei zeigen auf den Anker eines Abschnitts, nicht auf
seine Nummer (§12). Die Nummern dürfen sich darum ändern.

<a id="tfx-b7aaff8"></a>
**Code-Stil.** Wie der Code aussieht, entscheidet Biome, nicht der Mensch
und nicht der Agent ([ADR 0092](adr/0092-biome-formats-the-code-two-spaces-width-120-imports-sorted.md)):
Biomes Voreinstellungen mit 2 Leerzeichen Einrückung und 120 Zeichen
Breite, Imports sortiert. `pnpm lint` (`biome ci`) ist rot, sobald eine
Datei nicht so formatiert ist. Darum formatierst du jede geänderte Datei in
der Kopie, bevor du sie zurückschreibst (§3), und richtest nichts von Hand
aus, was der Formatter wieder ändert. Kommentare bricht Biome nicht um: Du
brichst sie selbst bei etwa 80 Zeichen um, auch wenn der Code 120 nutzt.
Markdown formatiert Biome nicht: Dort liegen Wissen und Testdaten. Ein `biome-ignore` steht direkt vor der Zeile,
für die es gilt, auch nach dem Formatieren; der Nutzer genehmigt jedes vor
dem Commit ([Kommentare im Code](#tfx-4917fc7)).

---

<a id="tfx-937a6aa"></a>
## 1. Nachfragen statt raten

**Im Zweifel fragst du den Nutzer und rätst nicht.**

**Bevor du etwas baust, wozu du nicht ausdrücklich aufgefordert wurdest, frag.**
Auch dann, wenn die Antwort dir offensichtlich erscheint. Die teuersten Fehler
in diesem Projekt sind Antworten auf Fragen, die niemand gestellt
hatte, und Antworten, die auf fehlenden oder veralteten Informationen
beruhten.

Konkret:

- Eine Frage nach dem *Warum* ist keine Aufforderung, es zu ändern.
- «Diskutiere» heisst: nichts anfassen, sondern argumentieren.
- Wenn du beim Bauen auf eine Entwurfsentscheidung stösst, die noch nicht
  gefallen ist, **hör auf und leg sie vor, mit Empfehlung**.
- Wenn du eine Empfehlung abgibst, gib sie **klar** ab.
- **Jeder Punkt, den der Nutzer entscheiden soll, bekommt eine Empfehlung**,
  auch in einer Liste von Klärungspunkten.
- **Sichtbares wegnehmen ist eine Entscheidung.** Was ein Mensch in der
  Oberfläche heute benutzen kann — ein Knopf, ein Feld, ein Menüeintrag —,
  wird nicht ohne Rückfrage entfernt, auch wenn eine Vorlage es nahelegt.
- **Widersprüche in einer Vorlage vorlegen, nicht selbst auflösen.** Verlangt
  eine Vorlage an einer Stelle etwas, das sie an anderer Stelle abschafft,
  frag vor dem Bauen, welche Stelle gilt. Eine Abweichung, die du erst
  nachträglich meldest, ist eine geratene Antwort.
- **Bezieht sich der Nutzer auf etwas, das du nicht findest** («Schritt 2»),
  sieh zuerst in deinen eigenen Ausgaben nach — Aufgabenliste, frühere
  Antworten —, bevor du die Dokumente durchsuchst oder rätst.

**Ausnahme, und nur diese:** Wenn die zugesagte Variante beim Bauen
nachweislich eine benannte Sicherheitsaussage brechen würde, weiche ab, bau
die sichere Variante, und **sag es im ersten Absatz deiner Antwort**, nicht
im letzten.

**Entscheidungen aus dem Gespräch und das Konzept.**

- Was im Gespräch mit dem Nutzer entschieden ist, trägst du selbst ein, ohne
  es erneut vorzulegen: in einen ADR und/oder in den Entwurf des Vorhabens
  (§11). Welches von beiden passt, entscheidest du.
- Widerspricht eine solche Entscheidung dem Konzept, fragst du den Nutzer,
  was zu tun ist. Du änderst das Konzept nicht selbst.
- Das Konzept ist die Quelle der Wahrheit, beschreibt aber an einzelnen
  Stellen einen älteren Zustand als der Code. Findest du eine solche Stelle,
  meldest du sie und legst eine Änderung am Konzept vor (§2).
- Vorgelegt wird alles, was nicht besprochen ist: eine Lücke, eine
  Schlussfolgerung, die niemand ausgesprochen hat. Im Zweifel ist es nicht
  besprochen.

<a id="tfx-271c6e8"></a>
## 2. Erst im Code nachsehen, dann behaupten

Dieses Projekt ist zu gross, um es aus dem Gedächtnis zu beurteilen, und die
Dokumentation beschreibt an einzelnen Stellen einen älteren Zustand als der
Code. Behauptungen über das Verhalten des Systems sind ohne Beleg wertlos.

- Vor jeder Aussage über Verhalten: `grep`, Datei lesen, oder einen
  Throwaway Test (Wegwerf-Test, nur zum Nachsehen, wird nicht behalten)
  schreiben; laufen lässt ihn der Nutzer auf seinem Mac (§4).
- **Throwaway Tests sind ohne Rückfrage erlaubt**, solange sie keine
  Daten in einer Datenbank und nichts in git verändern. Gemeint sind die Datenbanken mit echten Daten und die der
  Demo (Betrieb mit Docker Compose, Rauthy). Die Test-Datenbank aus
  `compose.dev.yaml`, in der jeder Testlauf eigene Datenbanken anlegt und
  wieder löscht, darf ein Throwaway Test benutzen wie jeder andere Test.
  Regeln dazu:
  - eine eigene Datei mit `wegwerf` im Namen (zum Beispiel
    `packages/editor/e2e/wegwerf-listenposition.e2e.ts`), damit niemand
    sie für einen bleibenden Test hält;
  - nie committet; nach Gebrauch gelöscht. Im Ordner des Nutzers löschst
    du nicht selbst (§3): Du nennst ihm die Datei zum Löschen;
  - Laufen lässt ihn der Nutzer auf seinem Mac, wie jeden Test (§4).
    Du schreibst die Datei in seinen Ordner zurück, gibst ihm den Befehl
    und liest das Ergebnis aus seiner Ausgabe.
- Nenne beim Berichten **Datei und Zeile**.
- Wenn Dokumentation und Code nicht übereinstimmen, ist das ein Befund. Melde
  ihn, statt eine der beiden Seiten stillschweigend als richtig anzunehmen.
- **«Es gibt keine Prüfung dafür» ist selbst eine Behauptung.** Sie war hier
  zweimal falsch: `BundleMap.nestingConflicts` und `assertFileInBundle`
  existierten, sie waren nur nicht gefunden worden. Vor einem solchen Satz
  nicht nur nach dem Begriff suchen, sondern nach dem, was die Prüfung
  *täte*.
- **Ein Throwaway Test gegen den echten Server ist die billigste Antwort auf
  «kann X das schon?».**

<a id="tfx-64b85bd"></a>
## 3. Wo du arbeitest

**Du arbeitest in einer Kopie, nie direkt im Ordner des Nutzers.** Die Kopie
liegt im Container oder in der Linux-Shell ausserhalb von `mnt/`. Grund: Im
Ordner des Nutzers liegt `node_modules` mit Programmen für macOS
(`darwin-arm64`, zum Beispiel esbuild und rollup). Deine Shell läuft unter
Linux. `pnpm build` und `pnpm test` scheitern dort, und ein `pnpm install`
dort würde `node_modules` für Linux umbauen; danach liefe auf dem Mac nichts
mehr, bis der Nutzer neu installiert.

- **Die Kopie** enthält den Projektordner ohne `node_modules/`, `dist/`, die
  Demo-Ordner im Projektordner (`demo/`, `demo-gross/`,
  `demo-ingenieurbuero/`), `backups/` und `docs/example-repo/`. In der Kopie
  läuft kein Test und keine Prüfung (§4); `pnpm install` ist darum nicht
  nötig.
- **git nur in der Kopie.** Dort darfst du `git add -A` und `git diff`
  ausführen, um deine Änderungen aufzulisten. Im Ordner des Nutzers kein
  git-Befehl: git legt dort Lock Files (Sperrdateien) an, an denen spätere
  git-Befehle scheitern. Branch und Commit macht der Nutzer.
- **In diese Ordner und Dateien des Nutzers schreibst du nie:**
  `node_modules/`, `dist/`, `demo/`, `demo-gross/`, `demo-ingenieurbuero/`,
  `backups/`, `.env*`. Die Konfiguration des Betriebs (`compose*.yaml`,
  `docker/`) änderst du nur, wenn der Auftrag es ausdrücklich verlangt. Sie
  steuert die Datenbank, Rauthy und die Demo auf dem Mac des Nutzers.
- **Zurückschreiben** heisst: nur die Dateien, die du geändert oder neu
  angelegt hast, an ihren Ort im Ordner des Nutzers kopieren.
  - **Vorher formatieren** ([Code-Stil](#tfx-b7aaff8)): in der Kopie
    `biome check --write <Dateien>` über die geänderten Dateien, danach
    `biome ci` über die ganze Kopie, ohne Meldung. Biome läuft in der
    Kopie als eigenes Programm für Linux, in der Fassung aus
    `pnpm-lock.yaml`, gegen deren Prüfsumme geprüft; `pnpm` läuft dort
    nicht (§4).
  - **Vorher** mit Checksums (Prüfsummen) belegen, dass der Nutzer diese
    Dateien seit deiner Kopie nicht geändert hat. Weicht eine ab: nichts
    schreiben, melden.
  - **Nachher** belegen, dass jede geschriebene Datei Byte für Byte mit
    deiner Kopie übereinstimmt.
  - Eine Datei, die wegfallen soll, löschst du nicht selbst. Du nennst sie
    dem Nutzer.
  - `dist/` kopierst du nicht zurück. Die Befehle für den Mac beginnen mit
    `pnpm build`; dabei entsteht `dist/` für den Mac neu. (Die IDE liest die
    Typen der Pakete aus `dist/`; ein veraltetes `dist/` zeigt dort Fehler,
    die es im Code nicht gibt.)
- **Ohne Zugriff auf den Ordner des Nutzers** lieferst du den
  **vollständigen Projektordner** als Archiv, nicht nur einen Diff, sofern
  nicht ausdrücklich anders verlangt. Ohne `node_modules`, `dist`,
  macOS-Resource-Forks (`._*`) und Playwright-Ausgaben (`test-results/`,
  `playwright-report/`). Geänderte Dokumente liegen **im Archiv unter
  `docs/`**, nicht nur daneben.

<a id="tfx-dd2025c"></a>
## 4. Ablauf eines Auftrags und die Prüfungen

**1. Baseline (Ausgangszahlen) zu Beginn.** Bevor du Code änderst, gibst du
dem Nutzer den Befehl für die fünf Prüfungen (Punkt 4,
`bash scripts/pruefungen.sh`). Er lässt sie auf
seinem Mac laufen und gibt dir die Ausgabe. Du liest daraus für jede Prüfung
die Zahl der Tests und den Exit Code ab und notierst sie in der
Aufgabenliste. Ohne diese Zahlen weisst du später nicht, was du kaputt
gemacht hast. Ändert der Auftrag nur Dateien unter `docs/` (Punkt 6),
entfällt die Baseline.

**2. Alle Tests und Prüfungen lässt der Nutzer auf seinem Mac laufen**
(das geht schneller als in der Kopie). In der
Kopie läuft kein Test, keine Prüfung, kein Build. Du schreibst die
geänderten Dateien in seinen Ordner zurück (§3) und gibst ihm den Befehl,
kopierfertig in der Antwort. Er schickt dir die Ausgabe, und du liest
daraus Zahl der Tests und Exit Code ab.

- **Ein Block auf einmal:** Bibliothek, dann Server, dann Editor, dann
  Dokumentation.
- **Zwischendurch**, wenn du einen Block prüfen willst, genügt meist ein
  einzelner Test. Der Befehl beginnt immer mit `pnpm build`, weil die
  Pakete einander aus `dist/` lesen; ohne neuen Build wirkt sich eine
  Änderung an `knowledge-store` oder `retrieval` nicht aus, und man sucht
  den Fehler an der falschen Stelle. Muster:

  ```bash
  cd /Volumes/priv/taflux-public && pnpm build && pnpm --filter @taflux/mcp-server exec vitest run test/<datei>.test.ts
  ```

- **Am Ende eines Auftrags** immer die fünf Prüfungen (Punkt 4) mit
  ` caffeinate -i bash scripts/pruefungen.sh`.

**3. Grün heisst Exit 0.** «450 bestanden» mit Exit 1 ist rot, auch wenn der
Fehler schon in der Baseline bestand. Beheben oder im ersten Absatz melden,
nicht am Ende als «bekannt» abhaken.

<a id="tfx-1635859"></a>
**4. Die fünf Prüfungen.** Sie laufen beim Nutzer auf dem Mac, mit
PostgreSQL (Einrichtung in [`TEST.md`](../TEST.md)):

1. `pnpm typecheck`
2. `pnpm lint`
3. `pnpm test`
4. `pnpm test:leak` (der Wirkungstest: Leckversuche, also Tests, die
   versuchen, geschützte Daten herauszulesen; gelingt ein Versuch, ist der
   Test rot)
5. `pnpm --filter @taflux/editor test:e2e` (die Browser-Tests mit
   Playwright, mehrere Minuten)

**Ein Befehl für alle fünf:** `bash scripts/pruefungen.sh`. Das Skript

- startet die Test-Datenbank aus `docker/postgres`
  (`docker compose -f compose.dev.yaml up -d --wait`) und setzt
  `TAFLUX_TEST_PG_URL`, falls die Variable fehlt;
- zeigt die `TAFLUX_`-Variablen der Shell (ohne Schlüssel und Passwörter),
  denn `TAFLUX_FTS_*` und `TAFLUX_VECTOR_*` wirken auch in den Tests;
- hält den Mac mit `caffeinate` wach;
- baut (`pnpm build`) und lässt die fünf Prüfungen nacheinander laufen,
  auch wenn eine rot ist;
- schreibt je Prüfung ein Log nach `/tmp/taflux-pruef/<Datum-Zeit>/<name>.log`,
  je Lauf in einen eigenen Ordner (`/tmp/taflux-pruef/letzter` zeigt auf
  den neuesten), und zeigt je Prüfung Exit Code, Dauer und
  Zahl der Tests;
- nennt bei Rot den Pfad zum Log und die Zeilen mit «FAIL» oder «error»
  daraus;
- endet mit Exit 0 nur, wenn alles grün ist.

Der Nutzer schickt dir die Ausgabe des Skripts und bei Rot das genannte
Log.

Nicht dazu gehören der Lasttest (`pnpm --filter @taflux/mcp-server
test:load`, nur wenn eine Änderung das Lesen oder Schreiben schneller oder
langsamer machen kann) und der Bau der grossen Demo (`test:demo`, nur bei
Änderungen an Text oder Generator der Demo). Wann sie nötig sind, steht in
[`TEST.md`](../TEST.md).

**5. Ende eines Auftrags, in dieser Reihenfolge:**

1. hat der Auftrag einen Entwurf unter `docs/entwurf/` gebaut, den Nutzer
   fragen, ob der Entwurf in den Graveyard kommt (mit Empfehlung), und bei
   Ja verschieben ([Entwurf in den Graveyard](#tfx-59db44f));
2. die geänderten Dateien in den Ordner des Nutzers zurückschreiben (§3);
3. dem Nutzer den Befehl geben, kopierfertig in der Antwort:
   `cd /Volumes/priv/taflux-public && bash scripts/pruefungen.sh` (Punkt 4);
   in derselben Antwort jedes neue oder geänderte `biome-ignore` zur
   Genehmigung vorlegen ([Kommentare im Code](#tfx-4917fc7));
4. auf seine Ausgabe warten. Du vergleichst sie mit der Baseline. Bei einem
   Fehler klärst du zuerst die Ursache und behebst sie;
5. **erst wenn alle fünf grün sind, der Nutzer jedes neue oder geänderte
   `biome-ignore` genehmigt hat und «OK» gibt**, die Commit-Nachricht
   ausgeben. Vorher keine, auch keinen Entwurf.

**6. Sonderfall: nur Dokumente geändert.** Ändern sich ausschliesslich
Dateien unter `docs/`, laufen die fünf Prüfungen nicht. Du schreibst
zurück und gibst dem Nutzer nur den Stolperdraht-Test der Verweise
(wenige Sekunden, §5):

```bash
cd /Volumes/priv/taflux-public && pnpm build && pnpm --filter @taflux/mcp-server exec vitest run test/doc-references.test.ts
```

Kein anderer Test liest `docs/`. Ist er grün,
gibst du die Commit-Nachricht aus, ohne auf ein «OK» des Nutzers zu
warten. Ändert sich auch nur eine Datei ausserhalb von
`docs/`, und sei es ein Kommentar im Code, gilt der normale Ablauf (Punkt 5).

**7. Die Browser-Tests einrichten** (einmal, beim Nutzer):
`pnpm --filter @taflux/editor exec playwright install chromium`. Steht nur
ein Chromium einer anderen Playwright-Version bereit, wird es über
`PW_CHROMIUM_PATH=<pfad>/chrome` eingebunden (in `playwright.config.ts`
vorgesehen). Die Testumgebung liegt unter `packages/editor/e2e/harness/`. Sie
zeigt verschiedene Ansichten, gewählt über Parameter in der Adresse
(`?view=note`, `&long=1`, `&levels=1`, `?view=app`). Ein neuer Testfall
braucht oft nur eine neue Ansicht dort.

**8. Keine Läufe in der Kopie.** Tests in der Kopie sind langsamer als
auf dem Mac und kosten jedes Mal das Einrichten von PostgreSQL. Jeden Lauf
lässt darum der Nutzer auf seinem Mac laufen (Punkt 2).

**9. Daten ersetzen heisst vergleichen.** Wer Beispiel-, Demo- oder
Testdaten neu schreibt, vergleicht Alt und Neu inhaltlich und listet auf,
was verschwindet, bevor das Alte gelöscht wird. Anlass: Beim Neuschreiben
der Demo fielen die Synonyme im Vokabular weg; bemerkt hat es der Nutzer.

**10. Die Demo «Ingenieurbüro» wird erzeugt, nie von Hand geändert.** Sie
ist die Ausgabe von `taflux demo init` aus der Beschreibung in
`packages/mcp-server/src/demo/fixture-ingenieurbuero.ts`. Die Tests erzeugen
sie einmal je Lauf und arbeiten auf Kopien; ein Test prüft, dass zwei Läufe
dasselbe ergeben.

<a id="tfx-277dd97"></a>
## 5. Umgang mit Tests

Die Tests dieses Projekts sind überwiegend **Stolperdraht-Tests**: Ein
Stolperdraht-Test hält eine Entscheidung fest, nicht nur ein Verhalten, und
wird rot, sobald jemand diese Entscheidung unbemerkt ändert. Der Testname
sagt meist, welche Entscheidung.

- **Ein roter Test ist zuerst eine Frage, nicht eine Aufgabe.** Lies, welche
  Entscheidung er festhält. Erst wenn du sie benennen kannst, entscheide, ob
  dein Umbau sie ausser Kraft setzt oder ob du einen Fehler gemacht hast.
- **Umschreiben, nie abschwächen.** Ändert sich die Entscheidung, schreib den
  Test auf die neue um und halte die verworfene Lösung mit ihrem Grund
  fest: im ADR oder Entwurf (§11), ohne Datum (§6). Der Kommentar des Tests
  verweist mit Anker darauf (§12). Ein Test, der nur prüft, was der Code
  gerade tut, ist kein Test. Assertions abzuschwächen oder zu löschen, damit
  der Test grün wird, gilt als schwerste Verfehlung.
- **Jede neue Regel braucht einen Test, der sie von aussen erreicht.** Steht
  eine Regel innerhalb der Funktion, die über eine Zulassung entscheidet,
  kann kein Test sie einzeln auslösen. Leg sie dann als eigenen Schritt
  **davor**, so wie `admissionInputFor` vor `spaceAdmits` aufgerufen wird,
  statt darin zu stehen. Prüfungen, die getestet sind, aber heute nichts
  bewirken, weil es nichts gibt, worauf sie wirken: Füge keine weiteren
  hinzu.
- **Auch Prüfungen ohne erreichbaren Pfad gehören getestet** (dead guard:
  eine Bedingung, die heute kein Aufrufer auslösen kann). Mehrere
  Bedingungen sind heute für eine Maschine unerreichbar. Genau deshalb
  stehen sie da: Sie schlagen an, sobald jemand einen neuen Aufrufweg
  hinzufügt. Eine solche Prüfung ohne Test wird beim nächsten Aufräumen
  gelöscht.
- **Beide Seiten einer Regel im selben Test prüfen.** Hat eine Regel eine
  Seite, die schützt, und eine, die nützt, prüfe beide im selben Test. Sonst
  lässt sich die eine «vereinfachen», ohne dass der Test der anderen rot
  wird. Vorbild: der Test, der zugleich prüft, dass der Datensatz
  unverändert bleibt **und** dass der Abschnitt aus dem Cloud-Index
  verschwindet.
- **Eine zurückgenommene Regel wird umgekehrt geprüft, nicht gelöscht.**
  `omission_disclosure` und `operator` sind aus dem Manifest verschwunden;
  die Tests prüfen jetzt, dass ein Manifest mit diesem Schlüssel lädt und
  der Schlüssel ignoriert wird. Grund: Bestehende Installationen haben ihn
  noch, und ohne diesen Test sähe sein Wiedereinbau wie eine kleine,
  vernünftige Erweiterung aus.
- **Wenn die Zahl der Tests sinkt, gehört das in den Bericht.** Vier Tests
  prüften `foldDisclosure`, eine Funktion, die es nicht mehr gibt. Das ist in
  Ordnung, aber nur, wenn du sagen kannst, welche *Aussage* dabei erhalten
  geblieben ist und in welchem Test sie jetzt steht.
- **Voraussetzungen hinschreiben, nicht erben.** Mehrere Tests verliessen
  sich darauf, dass die Voreinstellung der Offenlegung L0 sei und dass ein
  nicht migrierter Bundle-Baum keinen Operator braucht. Als sich beides
  änderte, wurden sie rot, obwohl ihre eigene Aussage unverändert war. Was
  ein Test voraussetzt, schreibt er ausdrücklich hin.
- **`pnpm test:leak`** ist die Teilmenge der Tests, die im `Dockerfile` beim
  Build des Docker Image läuft. Gelingt dabei ein Leckversuch, bricht der
  Build ab, und es entsteht kein Image.

<a id="tfx-4917fc7"></a>
## 6. Kommentare im Code

Der Code dieses Projekts erklärt an der Stelle einer Entscheidung, **warum**
etwas so ist und was die verworfene Alternative gekostet hätte. Halte das
durch.

- Beschreibe nicht, was die Zeile tut. Beschreibe, welcher Fehler entstünde,
  wenn sie fehlte.
- **Kein Datum und keine Geschichte**, nirgends ausser in den ADRs: nicht
  in Kommentaren, Testnamen, Meldungen oder Dokumenten. Nicht «seit 2026-11-20», nicht
  «entschieden am …», nicht «bis ADR 0067 tat der Code …». Was der Code
  oder die Regel heute tut und warum, genügt; wer wissen will, wann und wie
  es vorher war, schaut in die git-Historie. Ausgenommen sind Daten, die
  Teil der Sache sind (Testdaten, Fristen, Fassungen fremder Software).
  Sie stehen für sich: Sie sagen, was der Code tut und warum. Sie
  dürfen auf einen ADR oder Entwurf verweisen, mit Anker; nur dort stehen
  Daten und Verlauf ([Entscheide (ADR) und wohin Offenes
  gehört](#tfx-b613b6e)). Wer was wann geändert hat, zeigt die Historie von
  git (`git log`, `git blame`). Bestehende Kommentare mit Datum werden nicht
  ohne Auftrag umgeschrieben. Die ADRs sind die Geschichte der Entscheide: 
  Sie behalten Daten,
  verworfene Alternativen und «superseded by …». Wird ein Entscheid
  abgelöst, ergänzt du die Statuszeile des alten ADR, statt seinen Text
  umzuschreiben.
- Wenn du eine Entscheidung umkehrst, halte die alte Begründung fest und
  warum sie nicht ausreichte, sonst wird sie in einem halben Jahr erneut
  vorgeschlagen. **Wo:** im ADR oder Entwurf (§11), nicht im Kommentar. Der
  Kommentar sagt kurz, was der Code jetzt tut und warum, und verweist mit
  Anker auf die Begründung (§12).
- Kennzeichne fail-closed-Stellen (im Zweifel ablehnen) als solche und nenne,
  was abgelehnt wird.
- **Jedes `biome-ignore` genehmigt der Nutzer vor dem Commit.** Ein
  `biome-ignore` schaltet eine Prüfung von Biome an einer Stelle ab. Was
  danach dort steht, prüft keine Maschine mehr; es bleibt nur der Grund im
  Kommentar, und ob er stimmt, entscheidet ein Mensch. Darum legst du jedes
  neue oder geänderte `biome-ignore` vor, mit Datei, Zeile, Regel und
  Grund, so dass der Nutzer es ohne den Code verstehen kann. Stellen mit
  demselben Grund stehen zusammen unter diesem Grund, jede mit Datei und
  Zeile. Lehnt der Nutzer eines ab, baust du die Stelle um oder legst sie
  erneut vor; ohne seine Genehmigung gibt es keine Commit-Nachricht (§4,
  Punkt 5). Die Liste in der Kopie:
  `git diff -U0 | grep -E '^(\+\+\+|\+.*biome-ignore)'`.

<a id="tfx-4f13e81"></a>
## 7. Sicherheitskritische Stellen

Diese Stellen nur nach ausdrücklicher Rückfrage beim Nutzer ändern:

- **Die Struktur des Bundle-Baums:** `bundleTreeProblems`,
  `repoRootBundleWarning`, `assertFileInBundle`. Sie setzen gemeinsam
  **eine** Regel durch: Jede Wissensdatei gehört zu genau einem Bundle. Was
  für Ordner, verschachtelte Bundles und beliebige Tiefe gilt, ergibt sich
  aus dieser einen Regel und ist keine eigene Regel. Wer hier eine Regel
  ergänzen will, prüft zuerst, ob sie sich nicht schon aus dieser ergibt.
- **Die Offenlegung:** `modelDisclosureFor`, `DEFAULT_DISCLOSURE`,
  `parseDisclosure` und die Stelle in `parseTrustSpaces`, die «Schlüssel
  fehlt» von «Schlüssel unlesbar» unterscheidet. Die Voreinstellung ist L2
  (der Endpunkt gibt viel preis). Darum ist diese Unterscheidung wichtig: Ein
  Tippfehler in der Konfiguration darf nicht dazu führen, dass der Endpunkt
  mehr preisgibt, als der Betreiber eingestellt hat.
- **`confirmingPerson` und die Prüfung der Autorenschaft im
  Commit-Gate (`assertAuthorship`).** Hier wird eine Bestätigung ohne
  benannte Person abgewiesen, und nur hier, auf dem Bestätigungsweg, kann
  ein Eintrag `human:` entstehen. Dieser Eintrag geht mit jedem Export
  hinaus; ein falscher behauptet eine Prüfung durch einen Menschen, die
  niemand gemacht hat.
- **`spaceAdmits`, `spaceAdmitsEgress`, `assertProfileInvariants`.** Ihre
  Bedingungen stehen innerhalb der Funktion, die über die Zulassung
  entscheidet, und sind darum nicht einzeln testbar. Neue Regeln gehören als
  eigener Schritt **davor** (§5).
- **`assertStateTransition` / `applyStateChange`.** Das ist die einzige
  Stelle, durch die Änderungen aus dem Editor und vom Agenten gemeinsam
  laufen. Sie kennt **zwei** Spalten für Akteure (`human`, `agent`). Eine
  dritte einzuführen ist eine Entwurfsentscheidung, keine Erweiterung.
- **Die Schnittstelle der Werkzeuge** (die zod-Schemata in `tools.ts`) und
  `tool-registry.ts`. Jedes Feld im Eingabeschema ist eine Zusage an den
  Aufrufer. Was eine Handlung eines Menschen festhält, erzeugt der Server
  selbst; es gehört in kein Eingabeschema.
- **Der OKF-Export.** Die exportierte Datei wird an Dritte weitergegeben.
  Lieber nichts sagen als etwas Falsches.

<a id="tfx-36630f7"></a>
## 8. Was der Abschlussbericht enthält

- Die Ergebnisse der fünf Prüfungen aus der Ausgabe des Nutzers (§4): je
  Prüfung die Zahl der Tests und den Exit Code, neben der Baseline.
- Eine kurze Aufzählung dessen, was du **nicht** gebaut hast und warum.
- Jede Abweichung nach der Ausnahme in §1 (Sicherheitsaussage). Andere
  Abweichungen gibt es nicht, weil du vorher fragst.
- `docs/uebergabe/todo.md` nachgeführt:
  - Erledigtes **löschst** du aus `todo.md` (nicht durchstreichen) und
    übernimmst es in die Übergabe des Chats, mit einem Satz, was der Befund
    war und womit er erledigt ist (Datei, Test, ADR).
  - Neues, das beim Bauen aufgefallen ist, nimmst du **nicht** auf. Ist es
    dringend und wichtig, behebst du es im selben Auftrag; sonst nennst du
    es im Bericht und lässt es fallen. Sonst wächst die Liste mit jedem
    Auftrag, ohne dass ihre Punkte je an die Reihe kommen. Eine
    Idee, die später wieder wichtig werden kann, gehört nach
    `docs/further_dev/`, nicht nach `todo.md`.

<a id="tfx-2c8a278"></a>
## 9. Verständlich schreiben

**Sprache:** Antworte auf Deutsch, in Schweizer Rechtschreibung (`ss` statt
`ß`). Code, Bezeichner und Kommentare im Code auf Englisch, wie im
Bestehenden. Schreib in klaren, kurzen Sätzen und ohne Behauptungen, die du
nicht belegt hast.

Der Bericht wird von jemandem gelesen, der den Code nicht vor sich hat.
**Dasselbe gilt für alles, was du in `docs/` schreibst** — Entwürfe,
Übergaben, Einträge in `todo.md`: einfach verständliches Deutsch für
Menschen. Ein Fachwort, das zwei Dinge vermischt, richtet in einem Entwurf
mehr Schaden an als in einem Bericht, weil es dort monatelang stehen bleibt.
Anlass: «ein Einleser mit Schreibrechten» — niemand konnte daraus lesen, was
wann wo gelesen und geschrieben wird. Die Probe: Benenne, WER WAS WANN liest
und WOHIN schreibt, in getrennten Sätzen.

- **Keine Bilder aus dem Code.** «gefaltet», «trägt», «hinter dem Tor»,
  «schlägt durch» sagen nur dem etwas, der die Funktion kennt. Schreib, was
  geschieht: nicht «die Höchststufe wird über alle Abschnitte gefaltet»,
  sondern «die Datei gilt als geheim, sobald ein Abschnitt darin geheim ist».
- **Auch keine allgemeinen Bilder.** Alltagsbilder wie «nachziehen»,
  «greifen», «aufschlagen», «im Hintergrund laufen» sagen nicht, wer was
  tut. Schreib den Vorgang selbst: nicht «SQLite zieht nach», sondern «vor
  jeder Suche fragt der Server git nach dem neuesten Commit; ist er neu,
  liest der Server die geänderten Dateien in seinen Index ein». Geht es
  ausnahmsweise nicht ohne Bild, weil es ein eingeführter Name ist (wie
  «Stolperdraht-Test», §5), dann wird das Bild **beim ersten Vorkommen
  erklärt**: was geschieht, wer es tut, wann. Anlass: «SQLite
  zieht nach» und «mit und ohne Nachziehen gemessen» — der Nutzer konnte
  nicht erkennen, was gemeint war und was warum langsamer wurde.
- **Fachbegriffe beim ersten Vorkommen erklären**, kurz und in Klammern:
  «stillgelegt (gilt nicht mehr, bleibt als Lehre in der Datei)».
- **Fachbegriffe nennen, nicht umschreiben — der englische Begriff zuerst.**
  Ist in der IT ein englischer Fachbegriff geläufig, steht **dieser** im
  Text, nicht eine Eindeutschung. Beim ersten Vorkommen stehen danach die Abkürzung
  und eine kurze deutsche Erklärung in Klammern, und im selben Satz steht,
  was die Sache tut. Muster: «Reciprocal Rank Fusion (RRF) kombiniert die
  Ergebnislisten einer Full-Text Search (FTS) und einer Vector Search
  (semantischen Suche) mithilfe der jeweiligen Ranks (Platzierungen) zu
  einem einzigen finalen Ranking (Reihenfolge).» Ebenso: «Partitioning:
  Postgres teilt eine Tabelle intern nach einem Spaltenwert in Partitions
  (Teiltabellen)», «Partial Index», «Row-Level Security (RLS)», «Write
  Lock», «Embedding Cache». Wo es kein geläufiges englisches Wort gibt oder
  das deutsche ebenso verbreitet ist, bleibt das deutsche («Commit» ja, aber
  «Abschnitt» statt «section»). Ein selbst erfundenes Wort statt des
  Fachbegriffs verhindert, dass der Leser nachschlagen kann. Das gilt für
  alles: Antworten, Berichte, Fragen, Dokumente in `docs/`, `todo.md`. Der
  Unterschied zu den Bildern oben: Ein Fachbegriff lässt sich ausserhalb
  dieses Projekts nachschlagen, ein Bild aus dem Code nicht.
- **Präzise sein.** Ein Name, im Code wie im Text, bezeichnet genau eine
  Sache. Ist ein Begriff in taflux schon belegt, bekommt das Neue einen
  eigenen, genaueren Namen, und der Bericht nennt ihn mit dem, was er
  bezeichnet. Anlass: Die Betriebsmeldungen hiessen im Code
  zuerst «notices», und der Bericht sprach von «OpenNotices»; «notice» war
  im Editor schon die kurze Meldung über einen verworfenen Entwurf
  (`onNotice` in `AxesPanel.tsx`), und «OpenNotices» stand nirgends erklärt.
  Seither heissen sie «OperationalNotice», die Zahl der offenen
  `useOpenOperationalNotices`.
- **Keine mehrdeutigen Wörter.** Ein deutsches Wort mit mehreren Bedeutungen
  wird ersetzt durch eines, das nur eine hat. «Folgen» kann heissen:
  Konsequenzen, das Nachfolgende, gehorchen, eine Serie; schreib
  «Auswirkungen», «Abwägungen», «danach» oder «befolgen». Ebenso «Stand»
  (Version? Fortschritt? Zeitpunkt?), «Bereich», «Raum» ohne Zusatz. Die
  Probe: Kann ein Leser, der den Satz zum ersten Mal sieht, nur **eine**
  Bedeutung herauslesen?
- **Keine Etiketten ohne Inhalt.** «Pflichtfall 12», «Gate §5», «E11» sind
  Nummern aus einer Vorlage; schreib, was dort steht.
- **Ein Fehler in drei Teilen:** Was ist passiert? Wer merkt es, und wann im
  Alltag? Was gilt jetzt? Tritt er nur in Tests auf, sag das.
- **Werkzeug- und Feldnamen nur mit Erklärung.** «`set_relation` nahm eine
  `note` an» sagt nichts; «beim Anlegen einer Verknüpfung gab es ein Feld
  ‹Notiz›, das nirgends gespeichert wurde» schon.
- **Wenig Fragen, klar gestellt.** Was der Nutzer entscheiden muss, gehört
  ans Ende, nummeriert, mit Empfehlung.
- **Jede Frage präzise, mit ihrem Zusammenhang.** Eine Frage erklärt zuerst,
  worum es geht: was heute geschieht (mit Datei und Zeile), warum es eine
  Entscheidung braucht, und was jede Variante konkret bewirkt. Danach die
  Empfehlung, so formuliert, dass nur **eine** Lesart möglich ist. Nicht
  «so lassen», sondern sagen, *welcher* Zustand bleibt: der alte oder der
  neue. Nicht «im Ordner suchen», sondern sagen, *was* durchsucht wird (die
  Wörter im Ordnerpfad, nicht die Notizen darin). Eine Behauptung wie «X
  braucht heute alle Notizen» kommt mit der Begründung, warum, an welcher
  Stelle im Code. Die Probe: Versteht der Nutzer die Frage, ohne den Code
  zu kennen und ohne nachzufragen?
- **Befehle gehören in die Antwort, nicht in einen Verweis.** Soll der
  Nutzer etwas ausführen, stehen die Befehle in der Antwort, fertig zum
  Kopieren, mit dem, was dabei herauskommen soll. Ein Verweis auf eine
  Abschnittsnummer («folge §2 und §3») reicht nicht: Mehrere Dokumente haben
  ähnliche Nummern, und der Nutzer sucht dann am falschen Ort. Ist ein
  Verweis zusätzlich nötig, nenne Datei **und** Titel des Abschnitts
  («[`betrieb-container.md`](betrieb-container.md), §2 Inbetriebnahme»).
- **Ein Schritt auf einmal.** Zuerst in wenigen Sätzen, worum es geht und
  wozu die Schritte dienen. Dann **ein** Schritt, überschrieben mit
  «Schritt x von y» und dem, was er tut, mit Befehl und erwartetem
  Ergebnis. Den nächsten Schritt gibst du erst, wenn der Nutzer das
  Ergebnis des vorigen geschickt hat. Anlass: In einem Block
  mit fünf Schritten ging die Ausgabe einer Probe unter, und die Antwort
  wurde zum Roman.
- **Lange Läufe auf dem Mac mit `caffeinate -i`.** Jeder Befehl, der
  mehrere Minuten läuft (die fünf Prüfungen, `test:search-quality`,
  `test:demo`, das Einlesen mit dem echten Modell), bekommt `caffeinate -i`
  davor, zum Beispiel
  `caffeinate -i pnpm --filter @taflux/mcp-server test:search-quality`.
  `caffeinate -i` verhindert den Ruhezustand des Mac, solange der Befehl
  läuft. Anlass: Der Mac ging während der Prüf-Suchen in den
  Ruhezustand; der Reranker antwortete nicht mehr, und eine Messung fehlte.

<a id="tfx-ddfffe9"></a>
## 10. Mehrsprachigkeit der Oberfläche

Der Editor spricht Deutsch, Englisch, Italienisch und Französisch
(`de-CH`, `en-US`, `it-CH`, `fr-CH`). Das gilt für **jede** Änderung an der
Oberfläche, auch für eine kleine. **Wie** ein Text dazukommt — im Editor, als
Meldung des Servers oder als Achsenwert —, steht Schritt für Schritt in
[`i18n.md`](i18n.md).

- **Kein sichtbarer Text im Code.** Jede Beschriftung, jede Meldung, jeder
  Toast, jedes `title`- und `aria-label`-Attribut läuft über `t()`. Ein
  englischer String direkt in einem Panel ist ein Fehler, keine
  Übergangslösung. Genau so ist es schon einmal passiert: Fünf
  Verwaltungs-Panels galten als übersetzt, die Schlüssel lagen
  bereit, aber die Panels riefen sie nie auf.
- **Ein neuer Schlüssel kommt in alle Sprachdateien zugleich**
  (`packages/editor/src/locales/*.json`). `en-US.json` ist die Quelle für
  Schlüssel und Platzhalter. Danach `pnpm i18n:gen` im Projektordner. Der
  Generator bricht ab, wenn einer Sprache ein Schlüssel oder Platzhalter
  fehlt; `typecheck` und `test` prüfen das ebenfalls.
- **Eine Meldung des Servers, die ein Mensch sieht, bekommt eine Kennung**
  in `knowledge-store/src/reasons.ts` und einen Text `srv.<kennung>`. Der
  Editor reagiert auf die Kennung (`errorReason`), nie auf den englischen
  Wortlaut.
- **Keine Logik im Text.** Ein Text ist ein fester String mit benannten
  Platzhaltern oder ein Plural-Objekt (`one`/`other`, gesteuert über
  `count`). Braucht ein Satz eine Verzweigung, wird er in mehrere Schlüssel
  geteilt, und der Code wählt. Keine Behelfe wie `(s)`.
- **Eine italienische oder französische Übersetzung, bei der du unsicher
  bist, meldest du**, statt sie still einzutragen. Anrede durchgehend du /
  tu / tu. Anführungszeichen: de-CH «…», it-CH «…», fr-CH « … » mit schmalem
  geschütztem Leerzeichen (U+202F). In de-CH stehen Anführungszeichen
  innerhalb von Anführungszeichen als ‹…›. **Ausnahme zur deutschen
  Schreibweise:** de-CH schreibt «…» wie in der Schweiz üblich, nicht „…“,
  auch in den Tests und in Kommentaren im Code.
- **Fachliche Anzeigeformen bleiben in TypeScript** (`lib/i18n.tsx`):
  Anzeigeformen der Achsenwerte und Suchschlüssel, Aliase der Suchsprache.
  Ein neuer Achsenwert oder Suchschlüssel braucht einen Eintrag für jede
  Sprache und einen Alias. Ein Test wird rot, wenn ein Alias in zwei
  Sprachen Verschiedenes bedeutet.
- **Nicht übersetzt werden**: gespeicherte Werte (kanonisches Englisch),
  `kind`, Inhalte von Abschnitten, kuratierte Begriffe und die
  Freigabephrase `DELETE ALL KNOWLEDGE`, die der Konstante im Server Byte
  für Byte gleichen muss.
- **Tests mit Text der Oberfläche** laufen ohne Provider auf `en-US`. Wer
  einen Text in einem Test prüft, prüft den englischen; wer die Übersetzung
  prüfen will, setzt die Locale ausdrücklich.

<a id="tfx-b613b6e"></a>
## 11. Entscheide (ADR) und wohin Offenes gehört

**Architekturentscheide** stehen in `docs/adr/`, einer je Datei, nach der
Vorlage in [`adr/README.md`](adr/README.md) (nach Michael Nygard): Status,
Context mit Out of Scope, Decision, Considered Options, Consequences,
References. Ein ADR hält fest, **was entschieden ist und warum**. Er wird
nicht nachgeführt, wenn sich der Code ändert. Ändert sich der Entscheid,
kommt ein neuer ADR, und der alte bekommt den Status «Superseded by ADR
nnnn». Nur Form und Sprache dürfen nachträglich verbessert werden.

**In einen ADR gehört nicht:** wie weit etwas gebaut ist, was noch fehlt,
was in einem späteren Meilenstein kommt. Solches veraltet, sobald jemand
weiterbaut, und dann steht im Entscheid etwas Falsches. Es gehört an genau
eine dieser Stellen:

- **Was zu einem Meilenstein gehört** → in dessen Entwurf
  (`docs/entwurf/meilenstein-<n>.md`), Abschnitt «Eingänge aus anderen
  Entscheiden», mit Verweis auf den ADR.
- **Was keinem Meilenstein zugeordnet ist** (Befunde, Reste, technische
  Schulden) → `docs/uebergabe/todo.md`.
- **Was den Betrieb betrifft** (Starten, Nachrüsten, Sichern) →
  [`betrieb-container.md`](betrieb-container.md) für den Betrieb mit Docker
  Compose, `INSTALL.md` für die Installation von Hand und die Entwicklung.

**Bevor du einen Meilenstein entwirfst oder baust,** liest du in seinem
Entwurf den Abschnitt «Eingänge aus anderen Entscheiden» und die ADRs, auf
die er verweist. Anlass: In den ADRs standen Sätze wie «kommt
mit Meilenstein 5»; beim Bau von Meilenstein 5 hätte sie niemand gesucht.

<a id="tfx-59db44f"></a>
## 12. Dokumente: wo was steht, Verweise

**Ordner:**

| Ordner | Was | in git |
| --- | --- | --- |
| `docs/adr/` | Architekturentscheide (§11) | ja |
| `docs/entwurf/` | Entwürfe und Bauvorlagen, eine Datei je Vorhaben, ohne Vorsatz im Namen ([`entwurf/vorrang.md`](entwurf/vorrang.md)) | ja |
| `docs/uebergabe/` | Übergaben von einem Chat zum nächsten, Name mit Datum; dazu die offenen Punkte `todo.md` und das Archiv des Erledigten | **nein** (`.gitignore`); auf dem Mac des Nutzers, auf Wunsch als eigenes privates Repository |
| `docs/graveyard/` | abgelöste Dokumente, so wie sie waren; werden nicht nachgeführt | ja |

<a id="tfx-47f8fc4"></a>
**Verweise aus dem Code** nennen den Pfad ab dem Projektordner und, für
eine Stelle darin, einen **stabilen Anker**:

```ts
// who wins a decided exception (docs/entwurf/vorrang.md#tfx-1e284a9)
```

- Der Anker steht im Dokument in einer eigenen Zeile direkt vor der
  Überschrift: `<a id="tfx-09a8c87"></a>`. `tfx-` und 7 Zeichen aus
  `0-9a-f`, im ganzen Repository nur einmal. Auf GitHub ist er unsichtbar,
  der Link springt an die Stelle.
- Der Anker bleibt, auch wenn sich Nummer oder Wortlaut der Überschrift
  ändern. **Nie einen Anker löschen oder umbenennen**, auf den etwas
  verweist; zieht der Inhalt um, wird der Anker mit verschoben.
- Neue Anker: 7 zufällige Zeichen (`openssl rand -hex 4 | cut -c1-7`).
- Nicht mehr: «§1.3», «Schritt 10», «Entscheid 20» als Verweis aus dem
  Code. Diese Nummern ändern sich und sind nur im jeweiligen Dokument
  eindeutig. Wo sie noch stehen, ersetzen, wenn die Stelle angefasst wird.
  Das gilt auch für Verweise auf Abschnitte dieser Datei, aus Code und aus
  Dokumenten.
- `ADR 0039` bleibt, wie es ist: ADR-Nummern ändern sich nie.
- Der Code darf auf eine Übergabe verweisen. Sie ist im veröffentlichten
  Repository nicht da; was der Code wirklich braucht, gehört darum in
  einen ADR oder Entwurf.
- **In Markdown-Dateien als Link**, relativ zur Datei:
  ``[`entwurf/vorrang.md`](entwurf/vorrang.md#tfx-1e284a9)`` (von `docs/`
  aus) oder `(../entwurf/vorrang.md)` (von `docs/adr/` aus). Relative Links
  funktionieren auf GitHub, in jeder IDE und in jedem Markdown-Programm.
  **Nie ein Link auf eine Übergabe** (`docs/uebergabe/`): Im
  veröffentlichten Repository zeigte er ins Leere; sie wird als Text in
  Backticks genannt. Im Code bleibt der Pfad Text
  (`docs/entwurf/vorrang.md#tfx-1e284a9`).
- **Stolperdraht-Test der Verweise** (§5):
  `packages/mcp-server/test/doc-references.test.ts` prüft in allen Dateien
  in git (ausser `docs/graveyard/`, Übergaben und `fixtures/`): Jedes
  Dokument und jeder Anker, auf den verwiesen wird, existiert; jeder Link in
  einer Markdown-Datei zeigt auf eine Datei und einen Anker, die es gibt,
  und nie auf eine Übergabe; keine ID ist doppelt vergeben; niemand nennt
  die alten Namen (ein Entwurf als `entwurf-<name>` direkt unter `docs`,
  eine Übergabe als `uebergabe-<datum>`). Verweise auf Übergaben prüft er
  nur, wo der Ordner vorhanden ist.
