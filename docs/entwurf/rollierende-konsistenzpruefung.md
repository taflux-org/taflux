# Entwurf: Rollierende Konsistenzprüfung je Bundle

*Entwurf vom 2026-11-30, Stelle 2 der Arbeit an der Skalierung. Die Richtung
ist mit dem Nutzer am 2026-11-29 vereinbart, die fünf offenen Punkte am
2026-11-30 nach den Empfehlungen entschieden. Der Entscheid steht in
[ADR 0064](../adr/0064-rollierende-konsistenzpruefung-je-bundle.md).*

Nicht zu verwechseln mit dem rollierenden **Prüfzyklus** des Konzepts
(ADR 0023): Der öffnet veraltete Abschnitte wieder, damit ein Mensch sie
erneut bestätigt. Die rollierende **Konsistenzprüfung** hier vergleicht die
Zwischenspeicher des Indexdienstes (Suchindex und Abschnittsverzeichnis)
mit git.

<a id="tfx-caf724e"></a>
## 1. Ausgangslage (nachgesehen am 2026-11-30)

- **Monatliche Konsistenzprüfung** (ADR 0027): Am 1. des Monats rechnete der
  Indexdienst für jeden Trust Space einen ganzen Lauf über alle Notizen,
  ohne zu schreiben, und verglich ihn mit dem Suchindex; dann berechnete er
  das Abschnittsverzeichnis aus jeder Notiz neu und verglich es. Bei
  100 000 Notizen brauchte das bis 6,1 GB Speicher. Der Knopf «Konsistenz
  prüfen» tat dasselbe und antwortete erst danach.
- **Regel 3** (ADR 0025, Punkt 2): Nach jedem kleinen Lauf verglich der
  Indexdienst die Prüfsumme (blob id) jeder Datei im Abschnittsverzeichnis
  mit git und las abweichende Notizen neu ein. Das wuchs mit dem Bestand:
  etwa 80 ms mehr je Lauf bei 100 000 Notizen, geschätzt 0,55 s bei
  1 000 000.
- **Nächtlicher Abgleich** (Absicherung 2): täglich, nur für filternde
  Räume. Bleibt unverändert (§4).

<a id="tfx-c3dfd65"></a>
## 2. Wie es jetzt läuft

**Wer prüft:** der Indexdienst, im eigenen Container (`service.ts`) oder im
Prozess des Endpunkts (`TAFLUX_INDEXER=inprocess`, `wiring.ts`). Beide
benutzen denselben Takt (`indexer/rolling-check.ts`).

**Was eine Prüfung von Bundle B liest und vergleicht:**

1. Für jeden Trust Space liest der Indexdienst die Notizen von B an dem
   Commit, den dieser Raum gelesen hat, und berechnet daraus die Zeilen von
   B und die Kanten, die in B beginnen. Die Ziele der Kanten schlägt er im
   Abschnittsverzeichnis nach, nicht in allen Notizen. Dann vergleicht er
   mit den Zeilen von B und diesen Kanten in der Datenbank des Raums.
2. Für das Abschnittsverzeichnis berechnet er die Einträge der Notizen von
   B neu und vergleicht sie mit den gespeicherten. Abweichende Notizen liest
   er neu ein, wie es Regel 3 bisher für alle tat.
3. Er zählt Abschnitts-Ids, die in einer Notiz zweimal stehen.

Den Suchindex repariert die Prüfung nicht (ADR 0027): Dafür gibt es «Bundle
neu einlesen». Welche Notizen abweichen, schreibt der Indexdienst in sein
Protokoll; die Antwort enthält nur Zahlen.

**Die Einheiten:** jedes Bundle, dazu eine Einheit `''` für die Notizen
ausserhalb jedes Bundles und für Zeilen eines Bundles, das es nicht mehr
gibt.

**Wann:** Ein Umlauf über alle Einheiten dauert höchstens 7 Tage
(`TAFLUX_INDEXER_CHECK_CYCLE_DAYS`, 0 schaltet ab). Der Indexdienst prüft
gleichmässig verteilt, mindestens eine Minute auseinander, zuerst eine nie
geprüfte Einheit, sonst die am längsten nicht geprüfte. Bei 1 000 Bundles
ist das etwa alle 10 Minuten eine.

**Sperre:** Die Prüfung hält dieselbe Sperre wie ein Lauf. Ein kleiner Lauf
nach einem Schreibvorgang wartet dann bis zum Ende der Prüfung; die
Antwort an den Schreibenden wartet nicht.

**Gespeichert** wird je Einheit, wann sie geprüft wurde, an welchem Commit,
wie viele Notizen abwichen, wie viele davon im Abschnittsverzeichnis neu
eingelesen wurden und wie viele Ids doppelt sind: Tabelle
`catalog.bundle_checks` in der Datenbank des Abschnittsverzeichnisses,
Schlüssel ist die Bundle-ID.

<a id="tfx-8599600"></a>
## 3. Was ein Admin sieht und tut

- Im Editor steht bei jedem Bundle der Knopf «Prüfen…», nur für Admins. Er
  zeigt, wann das Bundle zuletzt geprüft wurde und was gefunden wurde, und
  bietet «Jetzt prüfen», «Neu einlesen» und «Vektoren neu berechnen» für
  dieses eine Bundle.
- «Konsistenz prüfen» in den Einstellungen startet einen Umlauf über alle
  Bundles jetzt, eines nach dem anderen, und antwortet sofort.
- Werkzeuge: `check_consistency` (Umlauf starten), `check_bundle`,
  `rebuild_index` mit `bundle`, `recompute_vectors`; alle nur für die Rolle
  admin. `list_bundles` gibt Admins je Bundle `check` mit den Zahlen.

## 4. Nicht Teil dieses Vorhabens

- Der nächtliche Abgleich der filternden Räume (Absicherung 2) bleibt
  täglich: Ein filternder Raum darf höchstens einen Tag lang etwas halten,
  das er nicht halten darf. Wie teuer er bei 1 000 000 Notizen ist, gehört
  zur groben Messung.
- Die Prüfung über alle Notizen auf einmal (`checkConsistency`) bleibt im
  Code; die Tests vergleichen damit, ob ein Lauf richtig schreibt. Kein Takt
  und kein Werkzeug ruft sie mehr auf.
- Ein ganzer Lauf ohne den Baum aller Dateien (Teil 5) und der volle Lauf
  in Portionen (Stelle 3).
