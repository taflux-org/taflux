# ADR 0042 — `index.md` und Verweisliste aus Auszügen je Notiz, gespeichert unter dem Hash des Inhalts

## Status

Accepted, 2026-11-25, vom Nutzer so entschieden. Ändert, wie die
abgeleiteten Dateien eines Bundles (`index.md` und die Verweisliste,
Referrer Register) berechnet werden; was in ihnen steht, bleibt gleich.

## Context

Nach jedem Schreiben erzeugt der Server `index.md` und die Verweisliste
jedes Bundles neu, das der Commit berührt
(`packages/mcp-server/src/operations/write-path.ts`, `finalizeWrite`; dazu
Ablegen aus dem Eingang und Bundle anlegen). Bis zu diesem Entscheid las
und parste er dafür **jede Notiz des ganzen Repositorys**: zweimal für
Titel und Beschreibung (`listNoteTitles`), einmal für die Kanten
(`loadNoteStates`). Erst danach wurde nach Bundle gefiltert.

Gemessen am 2026-11-25: Eine Notiz der Demo zu parsen dauert im Mittel
1,6 ms (2 KB). Im CPU-Profil des Demo-Baus war das Parsen 65 % der Zeit;
der Bau der grossen Demo (rund 1 600 Commits) dauerte über 20 Minuten, die
Zeit je Commit wuchs mit dem Bestand. Bei 10 000 Notizen wären es,
hochgerechnet, rund 50 s je Schreiben. Der Nutzer verlangt, dass das
Schreiben bis 10 000 Dateien **in einem Bundle** taugt.

Was die beiden Dateien brauchen: `index.md` hat eine Zeile je Notiz des
Bundles (Titel und Beschreibung) und die Namen der Unter-Bundles aus den
Manifesten; die Verweisliste die ausgehenden Kanten der Abschnitte des
Bundles. Beides hängt je Datei nur vom **Inhalt dieser Datei** ab.

**Out of Scope:** der Bau der Demo ohne Suchindex. Dort suchen
Bestätigen und Ablegen Kanten noch durch alle Notizen (`filesToRead` ohne
Verzeichnis); der Server im Betrieb fragt dafür den Index.

## Decision

1. **Ein Auszug je Notiz** (`packages/mcp-server/src/note-summaries.ts`):
   Titel, Beschreibung und die Kanten der Abschnitte, aus einem einzigen
   Parsen. Ein Auszug enthält keinen Pfad; eine Notiz ohne Titel wird unter
   ihrem Pfad aufgeführt, den der Aufrufer ergänzt.
2. **Gespeichert unter dem Git-Hash des Inhalts** (blob hash), wie ihn
   `git ls-tree` liefert, ohne die Datei zu lesen. Gleicher Hash heisst
   gleicher Inhalt, also gleicher Auszug: Ein Eintrag veraltet nie und
   wird nie geändert, nur hinzugefügt. Nicht unter dem Änderungsdatum: Es
   ändert sich bei jedem `clone` oder `checkout` ohne neuen Inhalt.
3. **Wo gespeichert:** im Arbeitsspeicher des Prozesses (begrenzt auf
   200 000 Einträge) und, wenn `.gitignore` den Ordner `.taflux/` nennt, in
   `.taflux/cache/summaries-v1/<bundle_id>.json`, **eine Datei je Bundle**.
   Nicht eine Datei je Notiz, wie zuerst vorgeschlagen: `listFiles(".")`,
   das jedes Schreiben aufruft, geht auch durch `.taflux/`, und 10 000
   kleine Dateien dort würden jedes Schreiben verlangsamen. Schreiben zwei
   Prozesse dieselbe Datei, gewinnt der letzte; was dem anderen fehlt, wird
   später nochmals geparst. Ändert sich, was ein Auszug enthält, wird
   `SUMMARY_VERSION` erhöht; alte Dateien werden dann nicht mehr gelesen.
4. **Beim Schreiben** (`regenerateDerived` in `bundle-registry.ts`):
   - Ändert der Commit an Titel, Beschreibung und Kanten seiner Notizen
     nichts (Bestätigen, Text ändern, Prüfen), bleiben `index.md` und die
     Verweisliste, wie sie sind, und es wird nichts weiter gelesen. Der
     Aufwand hängt dann nicht von der Grösse des Bundles ab.
   - Sonst holt ein Aufruf `git ls-tree` Pfad und Hash aller Dateien des
     Bundles (`GitPort.blobsUnder`), ohne eine zu lesen. Die Auszüge kommen
     aus dem Speicher; geparst wird nur, was dort fehlt. Dann werden die
     Zeilen sortiert und zusammengesetzt. Die Dateien dieses Commits kommen
     aus seinem Text, eine bereits verschobene oder gelöschte Datei aus der
     Festplatte.
   - Fehlt eine der beiden Dateien, wird sie in jedem Fall geschrieben.
5. **«Abgeleitete Dateien neu erzeugen»** (`rebuild_views`, die Reparatur)
   liest weiterhin die Dateien auf der Festplatte, nicht den letzten
   Commit, und parst jeden Inhalt dank des Speichers einmal.
6. **Was in den Dateien steht, ändert sich nicht.** Belegt: Die kleine
   Demo ergibt vor und nach der Änderung denselben Commit (`b1cc735`,
   110 Commits, darin alle `index.md` und Verweislisten).

## Considered Options

- **Nur die Notizen des betroffenen Bundles lesen**, jede einmal parsen
  (erster Vorschlag, 2026-11-24). Verworfen: Bei 10 000 Notizen in einem
  Bundle bleibt es bei 10 000-mal Parsen je Schreiben.
- **`index.md` stellenweise ändern:** nur die geänderte Datei lesen und
  ihre Zeile in `index.md` ersetzen (Vorschlag des Nutzers). Verworfen:
  Die erzeugte Datei würde zu ihrer eigenen Quelle. Eine veraltete oder von
  Hand geänderte `index.md` bliebe falsch; Umzug, Umbenennen und Löschen
  bräuchten je eigenen Code. Der Speicher bringt denselben Gewinn und setzt
  die Datei aus dem Stand des Repositorys zusammen.
- **Auszüge im Suchindex (PostgreSQL)** ablesen. Verworfen: Der Index
  liegt hinter dem neuesten Commit zurück (ADR 0039); der Schreibweg
  müsste auf ihn warten oder die Lücke selbst schliessen.

## Consequences

- Ein Schreiben, das Titel, Beschreibung und Kanten nicht ändert, parst
  nur seine eigenen Notizen. Ein Schreiben, das sie ändert, parst nur die
  geänderten Notizen und liest die Liste des Bundles aus git.
  Der Bau der grossen Demo (1 616 Commits) dauerte danach 7 Minuten statt
  über 20 (gemessen 2026-11-25); der Rest ist der Bau ohne Suchindex (Out
  of Scope).
- **Abwägung, vom Nutzer so angenommen:** Bleiben die Dateien bei einem
  Schreiben stehen (Punkt 4), wird eine veraltete `index.md` erst beim
  nächsten Schreiben richtig, das einen Titel, eine Beschreibung oder eine
  Kante im selben Bundle ändert, oder mit «Abgeleitete Dateien neu
  erzeugen». Bis 2026-11-25 wurde sie bei jedem Schreiben neu berechnet.
- Die Dateien beschreiben den **letzten Commit** (dazu die Änderung des
  laufenden Schreibens), nicht die Festplatte: Eine Änderung, die jemand
  an taflux vorbei macht und nicht committet, erscheint nicht darin.
  Committet er sie, erscheint sie beim nächsten Neuberechnen.
- **Umgeschriebener Stolperdraht:** `mcp-server/test/uncommitted-guard.test.ts`,
  «all or nothing». Bisher legte er eine von Hand geänderte, nicht
  committete `index.md` hin und erwartete, dass **jedes** Schreiben im
  Bundle abgewiesen wird, weil jedes `index.md` neu schrieb. Das gilt nicht
  mehr. Die Regel selbst bleibt: Ein Schreiben, das eine von Hand
  geänderte Datei überschreiben würde, wird ganz abgewiesen. Der Test
  ändert darum jetzt einen Titel (das schreibt `index.md`) und erwartet die
  Abweisung; zusätzlich legt er einen Abschnitt an (das schreibt `index.md`
  nicht) und erwartet, dass das Schreiben gelingt und die Änderung von Hand
  unberührt und nicht committet bleibt.
- Im Ordner `.taflux/cache/` liegt je Bundle eine Datei. Sie darf
  jederzeit gelöscht werden.
- Stolperdrähte: `mcp-server/test/derived-summaries.test.ts` (gleich wie
  das Lesen aller Notizen, für jedes Bundle der Demo, aus git und aus dem
  Ordner; ein Bundle mit 10 000 Notizen: ein Bestätigen parst höchstens
  eine Notiz und liest keine Liste; ein neuer Titel parst nur die
  geänderte Notiz; eine an taflux vorbei committete Änderung bekommt einen
  neuen Auszug).

## References

- `packages/mcp-server/src/note-summaries.ts`,
  `packages/mcp-server/src/bundle-registry.ts` (`regenerateDerived`),
  `packages/mcp-server/src/git-adapter.ts` (`blobsUnder`).
- ADR 0039 (Schreiben wartet nicht auf den Indexdienst).
- [`entwurf/demo-ausbau.md`](../graveyard/entwurf/demo-ausbau.md#tfx-ae346ec)
  (Anlass: Bau der grossen Demo).
