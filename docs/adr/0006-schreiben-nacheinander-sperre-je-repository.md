# ADR 0006 — Schreibvorgänge nacheinander: ein Write Lock je Repository, Dateien atomar ersetzen

## Status

Accepted, 2026-11-14 (freigegeben); Einzelheiten 2026-11-16.

## Context

Ein Lasttest am 2026-11-09 zeigte Datenverlust bei gleichzeitigen
Schreibvorgängen:

- Gleichzeitige Commits scheiterten an git selbst, weil git nur einen
  Vorgang zur Zeit je Repository erlaubt (`.git/index.lock`).
- Zwei Schreibvorgänge auf dieselbe Datei lasen denselben Stand; der spätere
  überschrieb den früheren (lost update), obwohl beide «ok» meldeten.
- Eine Notiz stand mit 0 Bytes auf der Platte, während git sie vollständig
  hatte. Das Schreiben leerte die Datei zuerst; ein gleichzeitiger Vorgang
  merkte sich diesen leeren Stand als «vorher», und sein Rollback schrieb
  ihn zurück.

Geschrieben wird von mehreren Prozessen: Agent-Server, Editor-Server und der
Ablauf der Quarantäne (`taflux-expire-quarantine`), im Compose-Verbund in
getrennten Containern auf demselben Ordner. Der Index-Service (ADR 0007)
liest nur, was als Commit ankommt; verlöre das Schreiben Änderungen, käme
das nie in der Suche an, ohne dass es jemand merkt.

### Out of Scope

- Wie schnell ein einzelner Schreibvorgang ist: Dieser Entscheid ordnet
  Schreibvorgänge, er beschleunigt sie nicht.
- Schreibvorgänge an taflux vorbei (Editor des Betriebssystems, `git` im
  Terminal): Sie werden nicht gesperrt, nur abgewartet, wenn sie gerade
  git's eigene Sperre halten.

## Decision

1. **In ein Repository schreibt immer nur ein Vorgang zur Zeit.** Jedes
   Werkzeug, das in `tool-registry.ts` als schreibend markiert ist, hält den
   Write Lock für sein ganzes Lesen, Ändern, Schreiben und Committen.
   - **Innerhalb eines Prozesses:** eine Warteschlange (Mutex) je Repository,
     geteilt von allen Sitzungen.
   - **Zwischen Prozessen:** eine Lock-Datei `.taflux/write.lock`, exklusiv
     angelegt (`O_EXCL`), mit Prozessnummer, Rechnername und Zeitpunkt. Der
     Halter frischt sie alle 5 Sekunden auf (Heartbeat). Eine Lock-Datei, die
     30 Sekunden nicht aufgefrischt wurde, oder deren Prozess auf demselben
     Rechner nicht mehr läuft, gilt als verwaist (stale) und wird
     übernommen.
   - Wer länger als 30 Sekunden warten müsste, bekommt die Meldung
     `write_busy` (in allen vier Sprachen), und es wird nichts geschrieben.
2. **Ein Lock für das ganze Repository, nicht je Datei.** Ein Schreibvorgang
   ändert selten nur eine Datei (Verzeichnis des Bundles, Verweisliste,
   Gegenstück einer Kante, beim Verschieben die Verweise), und der Index von
   git ist ohnehin eine Datei für alles.
3. **Dateien werden atomar ersetzt:** Der Text geht zuerst in eine temporäre
   Datei im selben Ordner, dann wird sie umbenannt (`rename`). Wer liest,
   sieht den alten oder den neuen Text, nie einen halben. Lesende warten
   deshalb nie auf den Lock.
4. **Die Sperre von git wird abgewartet:** Hält ein anderes Programm (IDE,
   Terminal) gerade `.git/index.lock`, wird der git-Schritt bis zu fünfmal
   innerhalb von rund 1,5 Sekunden wiederholt. Diese Lock-Datei entfernt
   taflux nie, denn sie könnte zu einem git gehören, das noch läuft.
5. **Der Ablauf der Quarantäne** prüft erst alle Dateien und schreibt dann;
   scheitert sein Commit, stellt er den alten Stand wieder her.

## Considered Options

**Lock je Datei.** Welche Dateien ein Vorgang berührt, steht erst mitten im
Vorgang fest. Locks in falscher Reihenfolge führen zu Deadlocks
(gegenseitigem Warten) oder Race Conditions.

**Nur eine Warteschlange im Prozess.** Schützt nicht vor dem zweiten Server
und dem Ablauf der Quarantäne.

**Lock über die Datenbank (Advisory Lock).** Ohne Postgres (SQLite-Betrieb)
nicht vorhanden; das Schreiben muss in beiden Betriebsarten sicher sein.

**Die Lock-Datei von git (`index.lock`) mitbenutzen.** Gehört git; ein
fremdes Programm könnte sie jederzeit anlegen oder entfernen.

## Consequences

- Gleichzeitige Schreibvorgänge warten aufeinander, statt zu scheitern.
  Gemessen: Acht gleichzeitige Schreibvorgänge kommen alle an und stehen
  alle in git.
- Die Wartezeit wächst mit der Dauer eines Schreibvorgangs. Gemessen am
  2026-11-16 bei 300 Notizen: rund 1,5 Sekunden je Schreibvorgang, weil er
  den ganzen Baum auflistet und für die Verweisliste jede Datei liest. Bei
  vielen gleichzeitigen Schreibern wird die Grenze von 30 Sekunden früher
  erreicht.
- Ist eine Notiz ein Symbolic Link (symlink), ersetzt das Schreiben den Link
  durch eine Datei, statt durch ihn hindurch zu schreiben.
- Stürzt ein Prozess ab, blockiert seine Lock-Datei andere Rechner bis zu
  30 Sekunden.
- Ein Prozess, dessen Event Loop länger als 30 Sekunden steht, kann seinen
  Lock verlieren, ohne es zu merken.

## References

- Code: `packages/mcp-server/src/write-lock.ts`, `tools.ts`
  (`registerTools`), `fs-adapter.ts` (`writeFile`), `git-adapter.ts`
  (`gitWhenFree`), `bin/expire-quarantine.ts`
- Tests: `packages/mcp-server/test/concurrent-writes.test.ts`,
  `test/quarantine-expiry.test.ts`, Lasttest `test/load/server.load.ts`
  (`pnpm --filter @taflux/mcp-server test:load`)
