# Weitere Möglichkeiten aus OKF v0.3

Stand: nicht gebaut, nicht entschieden. Gesammelt beim Umstieg auf
OKF v0.3 ([`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md)). Jeder Punkt
steht für sich, mit Empfehlung. Was zum Umstieg gehört, steht im Entwurf;
was hier steht, braucht taflux für die Verträglichkeit nicht.

## 1. `superseded_by` auf Dateiebene

**Was OKF sagt** ([`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §5.4): Eine
Datei mit `status: deprecated` darf mit `superseded_by` auf **eine** andere
Datei zeigen, die sie ersetzt. Ein Leser, der nur Gültiges will, folgt dem
Verweis.

**Was taflux tut:** Sind alle lebenden Abschnitte einer Notiz abgelöst,
rechnet taflux `status: deprecated` (`foldNote` in `derive.ts`). Den
Nachfolger kennt nur jede Abschnittszeile (`superseded_by: sec-…` oder
`taflux://bnd_…/sec-…`). Ein fremder Leser erfährt also, *dass* die Datei überholt
ist, aber nicht, *wodurch*.

**Vorschlag:** Liegen die Nachfolger aller abgelösten Abschnitte in genau
einer anderen Notiz desselben Bundles, schreibt taflux deren Pfad (mit `/`)
als `superseded_by` der Datei. Sonst nichts.

**Schwierigkeit:** Der Header wird heute ohne den Index gerechnet, und das
Gate rechnet jedes abgeleitete Feld nach (ADR 0068, Punkt 7). Für den Pfad
eines Nachfolgers in einer anderen Datei braucht beides den Ort dieses
Abschnitts. Verschiebt jemand die Nachfolger-Notiz, müsste taflux die
Vorgänger mit umschreiben, wie es das heute mit Links tut.

**Empfehlung:** zurückstellen. Bauen, wenn ein Empfänger eines Exports
danach fragt. Bis dahin findet ein Leser den Nachfolger nur über die
Abschnittszeilen im `taflux:`-Block.

## 2. Schlüssel mit `x-` in Notizen behalten

**Was OKF sagt** (§4.1): Eigene Schlüssel anderer Programme heissen
`x-<producer>-<name>`, zum Beispiel `x-acme-owner`. Wer eine Datei ändert,
MUSS Schlüssel behalten, die er nicht kennt.

**Was taflux tut:** Das Gate lehnt jeden Schlüssel ausser den bekannten ab
(`serializeHeader`, `header.ts`). taflux ändert eine solche Datei also nie,
es lehnt den Commit ab; das verletzt die Regel nicht. Der Import legt eine
neue Datei an und lässt die Schlüssel weg; seit ADR 0096 nennt er sie.

**Vorschlag:** Schlüssel mit `x-` auf oberster Ebene zulassen und
unverändert behalten, in kanonischer Form: nach `taflux:`, alphabetisch,
der Wert als eine Zeile JSON (JSON ist gültiges YAML im Flow-Stil). Der
Import übernimmt sie dann.

**Abwägung:** Ein Schlüssel, den taflux nicht kennt, prüft niemand; ein
Programm könnte dort Vertrauen behaupten (`x-acme-approved: true`), das
kein Mensch hier gesehen hat. Der Export gäbe es weiter.

**Empfehlung:** zurückstellen. Bauen, wenn ein Betrieb Notizen mit einem
anderen Werkzeug teilt, das `x-`-Schlüssel schreibt. Dann zusammen mit
einer Regel, ob der Export sie weitergibt (Empfehlung dann: nur mit
`--keep-extensions`).

## 3. Ein ganzes OKF-Bundle importieren

**Heute:** `import_note` nimmt **eine** Datei. Ein fremdes Bundle mit 200
Konzepten heisst 200 Aufrufe, und die Links zwischen den Konzepten zeigen
danach ins Leere, weil die Dateien an einem neuen Ort liegen und keine
Abschnitts-Ids haben.

**Vorschlag:** ein Befehl `taflux import-okf <ordner> --bundle <ziel>`
(kein Werkzeug für Agenten, weil er viel auf einmal schreibt):

- liest `index.md` der Wurzel (`okf_version`, `title`, `description`,
  `license`) und meldet die Fassung;
- importiert jede Datei, die nach §3.2 ein Konzept ist, mit den Regeln von
  `import_note` (ADR 0096);
- schreibt Links zwischen den Konzepten auf die neuen Abschnitts-Ids um
  (ein Link auf eine Datei zeigt auf ihren ersten Abschnitt);
- legt alles in **einem** Commit in die Inbox des Ziel-Bundles;
- berichtet je Datei, was wegfiel.

**Empfehlung:** zurückstellen. Bauen, wenn ein Kunde ein OKF-Bundle
mitbringt. Aufwand M bis L.

## 4. Signale der Quellen bei der Recherche

**Was OKF sagt** (§5.1): Eine Quelle darf `author` (wer sie gemacht hat)
und `last_modified` (wann sie sich zuletzt änderte) tragen. Ein Leser
schliesst daraus, wie sehr er ihr traut.

**Was taflux tut:** Recherchiert ein Agent im Web, hält taflux die URL und
den Zeitpunkt des Lesens fest (`sources[].taflux.researched_at`), aber
nicht, wann die Seite selbst zuletzt geändert wurde.

**Vorschlag:** `last_modified` aus der Antwort der Seite übernehmen (der
HTTP-Header `Last-Modified`, wo vorhanden), `author` nur, wenn der Agent ihn
nennt und er nicht eine Person ist (Datenschutz: keine Personennamen in
der Historie, ADR 0020).

**Empfehlung:** zurückstellen; klein, aber erst nützlich, wenn der
Prüfzyklus (ADR 0023) eine geänderte Quelle erkennen soll.

## 5. Attested Computations

**Was OKF sagt** (§10): Ein Konzept `type: Attested Computation` hält eine
gebilligte Berechnung (zum Beispiel eine SQL-Abfrage) mit benannten
Parametern. Ein Agent füllt nur die Parameter; ein Executor führt aus und
gibt eine Quittung zurück; ein Attester (Code ohne Sprachmodell) prüft, dass
genau die gebilligte Berechnung lief.

**Warum nicht für taflux, heute:** taflux hält das Wissen eines Betriebs
(Normen, Projekte, Abläufe), keine Kennzahlen aus einer Datenbank. Executor
und Attester laufen beim Leser; taflux müsste Code ausführen, auf den eine
Notiz zeigt. Das wäre ein neuer Weg, über den Text aus dem Repository
Programme startet, mit eigener Prüfung der Sicherheit.

**Was taflux schon kann:** Eine solche Notiz liest und speichert taflux wie
jede andere; `runtime`, `parameters`, `executor` und `attester` stehen im
Header nicht zur Verfügung (das Gate lehnt sie ab, siehe Punkt 2), der Code
im Abschnitt «Computation» bleibt als Text erhalten.

**Wann neu prüfen:** wenn taflux Berechnungen eines Ingenieurbüros
festhalten soll, deren Ergebnis ein Agent verwendet (zum Beispiel eine
Brandlast nach einem festen Verfahren), und ein Mensch prüfen will, dass
der Agent genau dieses Verfahren benutzt hat.

**Empfehlung:** nicht bauen.

<a id="tfx-af9609a"></a>
## 6. Links beim Schreiben eindeutig machen, danach nach v0.3 lesen

**Was OKF sagt** ([`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §6, §11.2):
Ein Pfad ohne `/` gilt ab dem Ordner der Datei; ein Leser MUSS beide
Formen (mit und ohne `/`) auflösen.

**Was taflux tut:** taflux liest einen Pfad ohne `/` im Text ab der Wurzel
des Repositorys (`parseRef` in `relations.ts`), weil Agenten Links so
schreiben: Die Werkzeuge geben ihnen Pfade ab der Wurzel. Der Suchindex
nimmt den Pfad eines Links unbesehen als Ort des Ziels (`resolveEdges` in
`packages/retrieval/src/entries.ts`). Abwägung und Varianten:
[`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-a1f6978), E7.

**Vorschlag:**

1. Beim Schreiben eines Abschnitts (`write_section`, `create_section`,
   Editor) ersetzt taflux jeden Link mit Pfad, dessen Ziel eine
   Abschnitts-Kennung ist, durch die Form, die `linkHref` schreibt: `/…`
   im selben Bundle, `taflux://bnd_…/sec-…` in einem anderen, `#sec-…` in derselben
   Datei. Den Ort findet taflux über die Kennung (`resolveRef`), nicht über
   den Pfad. Findet es die Kennung nirgends, bleibt der Link, wie er ist.
2. Danach liest taflux einen Link ohne `/` nach v0.3, ab dem Ordner der
   Datei. Im Repository steht dann keiner mehr, ausser von Hand oder aus
   einem Import.
3. Der Text, den ein Agent schickt, und der, den taflux speichert, sind
   dann verschieden. Die Antwort sagt, welche Links umgeschrieben wurden;
   bestätigt wird der gespeicherte Text.

**Empfehlung:** als eigener Auftrag bauen, wenn taflux fremde OKF-Texte
regelmässig einliest (Punkt 3), sonst zurückstellen. Aufwand M.

