# ADR 0022 — Row-Level Security zurückgestellt; ein Test, Kommentare und engere Rechte stattdessen; das Restrisiko tragen wir

## Status

Accepted, 2026-11-19. Supersedes ADR 0009, Punkt 6. Anlass zum
Neuentscheid eingetreten; neu entschieden in ADR 0032 (bleibt
zurückgestellt).

## Context

ADR 0009, Punkt 6 sah eine zweite Sicherung in PostgreSQL vor: Row-Level
Security (RLS). Das ist eine Regel in der Datenbank selbst. taflux nennt ihr
je Transaktion die lesbaren Bundles, und sie liefert nur Zeilen aus diesen
Bundles. Vergisst eine künftige Abfrage den Filter auf die Bundles, käme so
nichts heraus statt fremder Abschnitte.

Beim Entwurf ([`further_dev/rls.md`](../further_dev/rls.md)) zeigte sich:

- Eine einfache Regel auf `docs` würde zwei Funktionen still beschädigen:
  die Zahl der Kanten in Bundles, die man nicht lesen darf (ADR 0017), und
  die Zählung «aus Vertrauensgründen zurückgehalten» (ADR 0007, Punkt 8).
  Dagegen braucht es fünf Massnahmen: ein neues Schema für die Kanten, eine
  geänderte Schnittstelle `IndexPort`, eine Zählung über den Indexdienst,
  Tests mit eigenen Datenbankrollen und eine Lastmessung.
- Die Lücke, die RLS schliesst, ist schmal:
  - Alle Abfragen der Endpunkte an den Suchindex stehen in zwei Dateien
    (`postgres-index.ts`, `sqlite-index.ts`), nachgesehen 2026-11-19.
  - Die Suche verlangt die Liste der lesbaren Bundles als Pflichtangabe,
    ohne sie lässt sich der Code nicht bauen (ADR 0009).
  - Notizen liest taflux aus Dateien, geprüft vor jedem Werkzeug
    (ADR 0010, ADR 0021). Dort hilft RLS nicht.
  - Die Trust Spaces sind durch eigene Datenbanken getrennt (ADR 0003).
- Gefunden beim Entwurf: Die Leserollen durften jede Partition von `docs`
  direkt lesen und den Vektor-Zwischenspeicher (Embedding Cache) ebenso
  (`docker/postgres/roles.sh`, `SELECT` auf alle Tabellen, auch künftige).
  Wer eine Partition direkt abfragt, umgeht jede Regel auf `docs`.

### Out of Scope

- Das Lesen von Notizen aus der Datenbank statt aus Dateien (`todo.md` §R).
  Kommt es, ist dieser Entscheid neu zu treffen (siehe Consequences).

## Decision

1. **RLS wird nicht gebaut.** Der Entwurf mit seinen Befunden liegt in
   [`further_dev/rls.md`](../further_dev/rls.md).
2. **Ein Test schlägt fehl, wenn eine Abfrage den Filter vergisst**, der
   Stolperdraht-Test (`packages/retrieval/test/bundle-filter-tripwire.test.ts`).
   Der Name ist ein Bild: Ein Stolperdraht löst Alarm aus, wenn jemand
   darüber geht. Hier heisst das: Der Test liest den Quelltext und schlägt
   fehl, sobald eine Abfrage ohne Filter auf die Bundles darin steht. Wie er
   arbeitet, steht unten an einem Beispiel.
3. **Kommentare an der Stelle:** Der Kopf von `postgres-index.ts` und
   `sqlite-index.ts` sagt, dass die Datenbank den Filter nicht nachprüft,
   was sonst betroffen wäre, und wo der Test steht. Wer dort eine Abfrage
   schreibt, liest das zuerst.
4. **Engere Rechte der Leserollen** (`taflux_closed`, `taflux_cloud`): nur
   `SELECT` auf `docs`, `edges` und `taflux_meta`. Kein Recht auf die
   Partitionen von `docs` und keins auf `embeddings`. Diese Rechte setzt
   der Indexdienst, wenn er die Tabellen anlegt, und bei jedem Start
   (`READER_RIGHTS_SQL`). `roles.sh` gibt keine Rechte mehr auf künftige
   Tabellen. Getestet gegen PostgreSQL 16 (`pg-reader-rights.test.ts`).
5. **Das Restrisiko tragen wir bewusst** (siehe unten).

### Worin das Risiko besteht, an einem Beispiel

*Ergänzt am 2026-11-19, am Tag des Entscheids, damit ein Mensch ohne
Datenbankwissen ihn nachvollziehen kann. Der Entscheid selbst ist
unverändert.*

Die Demo «Ingenieurbüro» hat das Bundle `personal` mit dem Abschnitt
«Lohnbänder» («Löhne folgen vier Bändern nach Funktion und Erfahrung …»).
Lesen darf es nur die Gruppe `geschaeftsleitung`. Petra Schmid arbeitet in
der Administration; sie darf `personal` nicht lesen.

**Heute:** Petra sucht im Editor nach «Lohn». taflux bestimmt zuerst, welche
Bundles Petra lesen darf (`readableBundlesFor`): die sieben für `everyone`
und dazu `finanzen`, `administration`, `akquise`. `personal` ist nicht
dabei. Die Abfrage an den Suchindex enthält diese Liste als Bedingung
(`… WHERE bundle_id = ANY(…)`). Die Datenbank liefert darum nur Abschnitte
aus diesen Bundles. «Lohnbänder» kommt in der Antwort nicht vor, auch nicht
als Titel.

**Was schiefgehen kann:** Eine Entwicklerin baut in einem halben Jahr ein
neues Werkzeug, etwa «ähnliche Abschnitte finden». Sie schreibt dafür in
`postgres-index.ts` eine neue Abfrage an die Tabelle `docs` und vergisst
die Bedingung mit der Liste der lesbaren Bundles. Petra öffnet einen
Abschnitt über Spesen und lässt sich ähnliche Abschnitte zeigen. Die neue
Abfrage sucht nun in *allen* Bundles des Trust Space. Petra bekommt
«Lohnbänder» angezeigt, mit Titel und, je nach Werkzeug, mit Text.

Mit RLS wäre an dieser Stelle nichts passiert: Die Datenbank selbst hätte
die Zeilen aus `personal` zurückgehalten, auch ohne Bedingung in der
Abfrage. Ohne RLS ist die Bedingung in der Abfrage die einzige Sicherung.

**Wer betroffen wäre:** eine Person, oder ein Agent in ihrem Auftrag, an
einem Endpunkt desselben Trust Space. Sie sähe Abschnitte aus Bundles
dieses Trust Space, die sie nicht lesen darf.

**Was sie sehen könnte:** alles, was über die fehlerhafte Abfrage
ausgeliefert wird. Bei der Suche wären das die Treffer mit dem vollen Text
der ersten drei und den Titeln der übrigen, bei anderen Werkzeugen das
Inhaltsverzeichnis einer Notiz oder Titel und Zustand verknüpfter
Abschnitte.

**Beide Arten des Index sind gleich betroffen**, PostgreSQL und SQLite. RLS
hätte nur PostgreSQL geschützt; SQLite hatte nie eine zweite Sicherung.

### Wie der Stolperdraht-Test dieses Risiko klein hält

Der Test läuft bei jedem `pnpm test` und in der CI. Er führt keine Abfrage
aus, sondern liest den Quelltext aller Pakete: jede Datei unter
`packages/<Paket>/src` und `packages/<Paket>/scripts`, heute 188 Dateien.
Die Tests selbst liest er nicht. Er findet SQL in allen Arten von
Zeichenketten (in `` ` ``, `"` und `'`). Für jede Abfrage, die Abschnitte
liest (`SELECT … FROM docs`, in SQLite auch `fts` und `vec`), prüft er:

- Enthält sie die Bedingung auf die Bundles (`bundle_id … ANY`,
  `bundle_id … IN` oder die gemeinsame Hilfsfunktion `bundleCondition`)?
  Dann ist sie in Ordnung.
- Wenn nicht: Steht die Methode, in der sie steht, auf der Liste des Tests,
  mit einem Grund? Auf der Liste stehen heute 17 Einträge, etwa
  `classify` («liefert eine Stufe, nie einen Abschnitt») oder `stage`
  («Inhaltsverzeichnis einer Datei, die schon ein Treffer ist»).
- Sonst schlägt der Test fehl und nennt Datei, Methode und Zeile.

**Im Beispiel:** Die neue Methode `similar` mit ihrer Abfrage ohne
Bedingung steht nicht auf der Liste. Der Test schlägt fehl, bei ihr
lokal oder spätestens in der CI, und nennt Datei, Methode `similar`, Zeile
und Abfrage. Das gilt auch, wenn sie die Abfrage nicht in die Index-Dateien
schreibt, sondern etwa direkt in ein Werkzeug des Servers. Die Entwicklerin hat dann zwei Wege: Sie ergänzt die
Bedingung, oder sie setzt die Methode auf die Liste und schreibt hin, wer
stattdessen filtert. Der zweite Weg ist eine bewusste Handlung mit
Begründung, die bei der Durchsicht der Änderung sichtbar ist. Aus «hat es
vergessen» wird so «hat es entschieden und begründet».

Drei weitere Prüfungen im selben Test halten ihn ehrlich:

- Er prüft, dass er wirklich liest: Die Liste der Dateien muss die beiden
  Index-Dateien und alle vier Pakete enthalten. Ein falscher Pfad würde
  sonst nichts finden und still bestehen.

- Eine Methode auf der Liste, die inzwischen gefiltert liest oder nicht
  mehr existiert, lässt den Test ebenfalls fehlschlagen. So bleibt keine
  Ausnahme stehen, die niemand mehr braucht.
- Gegenproben mit kleinen Beispielen zeigen, dass der Test eine Abfrage
  ohne Bedingung findet und eine mit Bedingung durchlässt. Beim Bau wurde
  zudem im echten `postgres-index.ts` die Bedingung der Volltextsuche
  entfernt; der Test meldete `bm25Keys`. Und in
  `mcp-server/src/reader-circle.ts` wurde zur Probe eine Abfrage ohne
  Bedingung angehängt; der Test meldete sie mit Datei und Zeile.

*Bis zum zweiten Schritt am 2026-11-19 las der Test nur die zwei
Index-Dateien und keine Zeichenketten in `'`. Eine Abfrage in einer anderen
Datei wäre durchgegangen; das stand als Lücke in der Tabelle unten.*

### Was der Test nicht auffängt, und was dort stattdessen hilft

| Lücke | Was dort hilft |
| --- | --- |
| Die Abfrage steht mit **falscher Begründung** auf der Liste. | Die Durchsicht der Änderung: Ein neuer Eintrag in der Liste ist eine sichtbare Zeile mit Begründung. |
| Die Abfrage steht **ausserhalb der Pakete**, etwa in einem Skript unter `docker/`. Heute liest dort keine Datei Abschnitte aus der Datenbank (nachgesehen 2026-11-19). | Die Endpunkte enthalten nur Code aus den Paketen. Die Skripte unter `docker/` laufen beim Einrichten, nicht bei Anfragen von Personen. |
| Die Abfrage ist so **zusammengesetzt**, dass `SELECT` und `FROM docs` nicht in derselben Zeichenkette stehen. | Die Kommentare im Kopf beider Index-Dateien; die Durchsicht der Änderung. |
| Die Abfrage liest eine **Partition direkt** (`docs_…` statt `docs`). | Die engeren Rechte (Punkt 4): Die Leserollen dürfen keine Partition lesen; die Datenbank lehnt ab. |
| Die Bedingung steht da, aber mit einer **falschen Liste**. | Die Liste entsteht nur in `readableBundlesFor`, und die Suche verlangt sie als Pflichtangabe (ADR 0009). Tests mit Personen prüfen, dass die Suche nur Lesbares findet (`index-contract.test.ts`, `reader-circle-search.test.ts`, `test:leak`). |

Das Restrisiko ist darum: Jemand schreibt eine neue Abfrage ohne
Bedingung, setzt sie mit einer falschen Begründung auf die Liste, und bei
der Durchsicht fällt es niemandem auf. Dann sähe eine Person Abschnitte
ihres eigenen Trust Space, die sie nicht lesen darf, wie oben im Beispiel.

### Was dabei nicht betroffen wäre

- **Der andere Trust Space:** Jeder hat seine eigene Datenbank mit eigenen
  Zugangsdaten (ADR 0003). Der Cloud-Endpunkt erreicht die geschlossene
  Datenbank nicht. Was nicht in den Raum `cloud` darf, liegt dort gar
  nicht. Ein Fehler wie im Beispiel bringt also nichts aus dem
  geschlossenen Raum in die Cloud.
- **Das Lesen einer Notiz** (`read_note`, `read_section`, `list_notes`,
  Verweise, Prüfliste): Es liest Dateien und wird vor jedem Werkzeug von
  `authorize()` geprüft (ADR 0010, ADR 0021). Selbst wenn Petra den Titel
  «Lohnbänder» sähe, verweigert taflux ihr das Öffnen der Notiz.
- **Schreiben, Bestätigen, Verwalten:** Rollen und Vier-Augen-Prinzip
  entscheidet `authorize()`; der Suchindex spielt dabei keine Rolle.
- **Die Zählungen** «zurückgehalten»: Sie liefern nur Zahlen.

## Considered Options

- **RLS mit den fünf Massnahmen** ([`further_dev/rls.md`](../further_dev/rls.md)). Verworfen für
  jetzt: viel Umbau für eine schmale Lücke, und jeder Umbau kann selbst die
  Zählungen beschädigen, die er schützen soll.
- **Nur Kommentare und dieser ADR.** Verworfen: Ein Kommentar schlägt nicht
  an. In diesem Projekt halten Regeln, weil Tests sie festhalten
  ([`arbeitsweise.md`, «Umgang mit Tests»](../arbeitsweise.md#tfx-277dd97)).
- **Ohne die engeren Rechte.** Verworfen: Sie sind klein, haben keine
  Nebenwirkung und nehmen den Leserollen nur Rechte, die sie nie nutzen.

## Consequences

- **Was besser wird:** Eine vergessene Abfrage wird ein roter Test statt ein
  Leck. Die Leserollen können keine Partition und keinen Vektor mehr direkt
  lesen.
- **Was mehr Arbeit macht:** Eine neue Abfrage ohne Filter braucht einen
  Eintrag mit Begründung in der Liste des Tests.
- **Was wir bewusst in Kauf nehmen:** Die Datenbank prüft den Filter nicht
  nach. Ein Fehler, der am Test vorbeikommt, zeigt einer Person
  Suchtreffer aus Bundles ihres Trust Space, die sie nicht lesen darf (siehe
  oben). Das passt zum Bedrohungsmodell im Konzept: «sensibel, nicht
  hochsensibel».
- **Bestehende Installationen** führen `roles.sh` einmal neu aus
  ([`betrieb-container.md`](../betrieb-container.md), §4 «Laufender Betrieb»).
- **Neu entscheiden, wenn:**
  - ein Endpunkt Notizen aus der Datenbank liest statt aus Dateien
    (`todo.md` §R, Voraussetzung für das Cloud-Gateway in Schritt 7). Dann
    wird die Datenbank der Hauptweg zum Wissen, und die zweite Sicherung
    trägt mehr;
  - ein Kunde RLS ausdrücklich verlangt.

## References

- [`further_dev/rls.md`](../further_dev/rls.md) (Entwurf und Befunde)
- ADR 0003, 0007, 0008, 0009, 0010, 0017, 0021
- `packages/retrieval/test/bundle-filter-tripwire.test.ts`,
  `packages/retrieval/test/pg-reader-rights.test.ts`
