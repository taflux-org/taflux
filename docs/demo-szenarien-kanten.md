# Kanten mit Notiz — die drei Szenarien im Demo

Stand 2026-11-09. Diese Datei beschreibt, was das Demo (`taflux demo init`,
erzeugt aus `packages/mcp-server/src/demo/fixture.ts`) zu Kanten mit Notiz
zeigt: Zusammenhang, Grund und Nutzen. Szenario 4 zeigt einen aufgelösten
Widerspruch. Am Schluss steht der Grundsatz «kein bekannter Widerspruch im
bestätigten Wissen» und wie er seit dem 2026-11-09 sichergestellt ist.

Begriffe:

- **Kante:** eine Verbindung von einem Abschnitt zu einem anderen, mit einem
  Typ aus dem Vokabular (etwa «betrifft», «ausnahme_von», «widerspricht»).
- **Notiz:** eine Zeile von höchstens 200 Zeichen an der Kante. Sie sagt,
  warum die beiden Abschnitte zusammengehören.
- **Bestätigt:** Ein Mensch hat genau diesen Text geprüft und dafür
  eingestanden.

## 1. Eine Person hält einen Widerspruch fest

Das Demo hat zwei Reiseregeln, die sich nicht vertragen. Die Grundregel
«Lange Strecken» (Bundle `foundation`, für alle sichtbar) sagt: Auch bei
Fahrten über drei Stunden gilt die 2. Klasse. Die interne Regel «Bahn erste
Klasse» (Bundle `internal`, nur fürs Team) sagt: Über drei Stunden fährt man
erste Klasse, damit man unterwegs arbeiten kann. Bisher stand das nirgends
ausdrücklich. Man merkte es nur, wenn man beide Texte zufällig nebeneinander
las, etwa im Projekt Alpha, das beide Bundles einschloss (Includes sind
seit 2026-11-18 entfallen, ADR 0017).

Im Februar legt eine Person bei der internen Regel eine Kante
«widerspricht» zur Grundregel an. Dazu schreibt sie die Notiz: «Intern gilt
ab drei Stunden die erste Klasse. Klärung mit der Geschäftsleitung offen.»
Der Editor markiert damit beide Abschnitte als widersprüchlich. Wer die
Grundregel liest, sieht unter «Zusammenhang» sofort, dass eine interne
Regel davon abweicht und warum. Wer die interne Regel bearbeitet, wird
daran erinnert, dass die Frage noch nicht entschieden ist.

Erreicht wird zweierlei. Ein bekannter Widerspruch wird sichtbar, statt im
Kopf einzelner Leute zu bleiben. Und die Notiz sagt, wie der Stand ist:
offen, bei der Geschäftsleitung. Ohne sie wüsste der nächste Leser nicht, ob
der Widerspruch ein Versehen oder eine bewusste Ausnahme ist. Für das
Szenario schloss `internal` `foundation` ein: Eine Kante durfte nur in
ein eingeschlossenes Bundle zeigen (bestätigt 2026-11-09). Seit 2026-11-18
darf eine Kante in jedes Bundle zeigen (ADR 0017).

Solange der Widerspruch offen ist, lässt sich keine der beiden Regeln
bestätigen; im Demo sind beide unbestätigt. In der Prüfliste stehen sie
zuoberst unter «Widerspruch klären». Ein Agent, der eine der beiden findet,
bekommt dazu den Hinweis «widerspricht …, offen, nicht entschieden» und soll
beide nennen statt zu wählen.

## 2. Ein Agent begründet seinen Vorschlag

Die Regel «Flug» sagt: Geflogen wird nur, wenn die Bahn mehr als sechs
Stunden braucht. Der «Grundsatz» im selben Dokument sagt: Öffentliche
Verkehrsmittel haben Vorrang. Ein Agent erkennt, dass die Flugregel
eigentlich eine Umsetzung dieses Grundsatzes ist und ohne ihn unvollständig
wirkt. Er schlägt deshalb eine Kante «gilt_nur_mit» von «Flug» zu
«Grundsatz» vor. Wie jede Kante eines Agenten ist sie nur ein Vorschlag, bis
ein Mensch sie annimmt.

Neu gibt der Agent eine Begründung mit: «Die Sechs-Stunden-Grenze setzt den
Vorrang der Bahn aus dem Grundsatz um.» Wer die Flugregel prüft, sieht diesen
Satz unter «Wartet auf Prüfung», direkt beim Vorschlag. Bisher stand dort nur
«neu: gilt_nur_mit → Grundsatz». Man musste dann selbst herausfinden, was sich
der Agent dabei gedacht hatte. Im Demo bleibt der Vorschlag absichtlich
offen, weil die Flugregel nie bestätigt wird. So sieht man ihn beim
Ausprobieren in der Prüfliste.

Erreicht wird, dass die Prüfung eines Vorschlags schnell geht und begründet
ist. Die Person kann die Begründung in Sekunden gegen die beiden Texte halten
und dann annehmen oder ablehnen. Eine Begründung, die nicht stimmt, ist
zudem ein deutlicher Hinweis, dass der Agent falsch liegt.

## 3. Eine Person ergänzt später eine Notiz, ohne neue Prüfung

Im Februar hat eine Person die Kante «betrifft» von der «Tagespauschale» im
Projekt Alpha (45 Franken) zur «Erstattung» im Spesenreglement gesetzt,
damals ohne Notiz. Später wird die Erstattungsregel bestätigt. Ihre
Prüffrist ist inzwischen abgelaufen, sie gilt aber weiterhin als bestätigt.
Im November liest jemand beide Abschnitte und will festhalten, warum die
Verbindung besteht. Er öffnet bei der Kante «Notiz…» und schreibt: «Ansatz
im Kundenvertrag vereinbart. Ändert sich das Reglement, Vertrag prüfen.»

Weil die Erstattungsregel bestätigt ist, fragt der Editor beim Speichern, ob
beide Abschnitte erneut geprüft werden müssen. Die Person antwortet «Nein,
nur speichern», denn sie hat beide gerade gelesen, und die Notiz ändert
keinen der beiden Texte. Die Erstattungsregel bleibt deshalb bestätigt und
muss nicht noch einmal durch die Prüfung.

Erreicht wird, dass Wissen über einen Zusammenhang nachgetragen werden
kann, ohne Prüfarbeit auszulösen, die niemand braucht. Ändert später jemand
das Spesenreglement, steht neben der Kante, was dann zu tun ist: den
Kundenvertrag prüfen. Die Kante sagt damit nicht mehr nur, dass zwei
Abschnitte zusammenhängen, sondern auch, worauf man achten muss.

## 4. Ein Widerspruch wird zur Ausnahme

Das Projekt Alpha weicht von derselben Grundregel ab: Die Regel «Anreise» im
Kundenprojekt sagt, dass Reisen zum Kunden über drei Stunden in der ersten
Klasse stattfinden. Im Februar hält eine Person das zuerst als offenen
Widerspruch fest, mit der Notiz «Kunde verlangt Anreise erster Klasse.
Klärung mit der Projektleitung.» Im Mai entscheidet die Projektleitung. Die
Person öffnet unter «Zusammenhang» bei der Kante «Auflösen…». Der Editor
schlägt vor, dass die Alpha-Regel Vorrang hat: Das Bundle `alpha` schliesst
die Grundlage ein, und die Grundregel ist nur eine Empfehlung. Die Person
wählt «Anreise ist eine Ausnahme zu Lange Strecken» und schreibt dazu
«Entscheid Projektleitung 12.05.2026: im Kundenvertrag vereinbart,
Mehrkosten im Projektbudget.»

Aus der Kante «widerspricht» wird damit «ausnahme_von», mit der Entscheidung
als Notiz. Beide Regeln dürfen danach bestätigt werden. Wer die Grundregel
liest, sieht «Ausnahme dazu: Anreise, hat dort Vorrang»; ein Agent bekommt
dasselbe als Hinweis im Suchtreffer. Erreicht wird, dass eine bewusste
Abweichung als solche erkennbar ist und nicht als Fehler. Die Entscheidung
und ihr Grund stehen an der Stelle, an der man sie braucht.

## 5. Eine Notiz zieht in einen kleineren Leserkreis (2026-11-11)

Nicht über Kanten, aber über Verweise: Die Notiz «Auslandeinsätze»
(`bundles/internal/auslandeinsatz.md`) enthält mit «Gesundheitsabklärung»
eine Regel, die nur Menschen lesen sollen. Dafür gibt es das Bundle
`bundles/personal`, gelesen von der Gruppe `menschen` (nur Menschen, kein
Agent). Die Notiz «Vor der Abreise» im Kundenprojekt Alpha verlinkt auf die
Meldung des Auslandeinsatzes.

So stellt man es nach: «Auslandeinsätze» öffnen, «Verschieben…», Ziel
`bundles/personal`. Das Verschieben wird abgelehnt, weil `alpha` nicht nach
`personal` zeigen darf. Im Dialog erscheint «Stattdessen ablösen». Weil
`internal` auch von Agenten gelesen wird, `personal` aber nicht, sagt der
Dialog: Hier tritt ein **Platzhalter ohne Inhalt** an die Stelle der alten
Notiz, ohne Verweis. «Ablösen» legt die Notiz in `personal` neu an. In
`internal` bleiben nur die Abschnitts-IDs mit «In geschützten Bereich
verlegt»; der Link aus «Vor der Abreise» zeigt weiter dorthin. Der alte Text
steht noch im git-Verlauf.

Die beiden anderen Wege der alten Notiz zeigt das Demo auch: «Bahn erste
Klasse» (`internal`) nach `foundation` ablösen lässt die alte als
«abgelöst» mit Hinweis stehen; «Grundsatz» (`foundation`) nach `alpha` lässt
sie «ausser Kraft» ohne Hinweis stehen.

## Grundsatz: kein bekannter Widerspruch im bestätigten Wissen

**Stand 2026-11-09: gebaut**, nach [`entwurf/vorrang.md`](entwurf/vorrang.md).

- Ein Abschnitt lässt sich nicht bestätigen, solange eine «widerspricht»-Kante
  ihn mit einem gültigen Abschnitt verbindet, egal an welchem Ende sie steht
  und auch dann, wenn sie nur der Vorschlag eines Agenten ist. Die Meldung
  nennt die andere Seite.
- Aufgelöst wird mit «Auflösen…» (Werkzeug `resolve_contradiction`, nur für
  Menschen): Ausnahme, Ablösung oder «die Kante war falsch».
- Suchtreffer tragen einen Hinweis auf offene Widersprüche und Ausnahmen, mit
  der anderen Seite, wer gilt, und der Notiz, aber nur, wenn der
  Vertrauensraum die andere Seite sieht. Was er nicht sieht, steht nur im
  Audit-Log.

Was davor galt, steht unten als Befund.

## Befund vor dem Bau (2026-11-09)

**Grundsatz (Vorschlag des Nutzers, 2026-11-09):** Eine KI kommt mit
Widersprüchen schlecht zurecht. Im aktuell gültigen, bestätigten Wissen soll
es deshalb keine Widersprüche geben. Ein Widerspruch zu Archivwissen
(abgelöst oder stillgelegt) ist in Ordnung.

**Befund im Code vor dem Bau:**

- **Nicht sichergestellt.** Wer einen Abschnitt bestätigt, wird nicht auf
  einen offenen Widerspruch hingewiesen; die Bestätigung geht durch.
  Szenario 1 zeigt genau diesen Zustand.
- **Teilweise schon da:** Eine neue Kante öffnet beide Enden wieder, auch
  eine «widerspricht»-Kante, auch der Vorschlag eines Agenten. Wird ein
  Widerspruch zwischen zwei bestätigten Abschnitten erfasst, sind danach
  beide unbestätigt, fallen aus dem Cloud-Index und aus der strengen Suche.
  Die Lücke ist das erneute Bestätigen bei weiterhin offenem Widerspruch.
- **Archiv ist schon getrennt:** Die Suche liefert abgelöste und
  stillgelegte Abschnitte nie als gültig aus.
- **Agenten erfahren nichts vom Widerspruch.** Ein Suchtreffer enthält keine
  Kanten. Liefert die lokale Suche beide Seiten, sieht der Agent zwei
  widersprüchliche Texte ohne Hinweis. Das Konzept verlangt «beide
  ausgeliefert, als widersprüchlich markiert». Das ist nicht gebaut; der
  Grund `contradiction` ist in der Offenlegungstabelle nur vorgesehen.
- **Dasselbe gilt für Ausnahmen.** Auch «ausnahme_von» kommt beim Agenten
  nicht an. Er sieht Regel und Ausnahme, weiss aber nicht, welche Vorrang
  hat.
- **Nicht markierte Widersprüche** findet niemand. Garantieren lässt sich
  nur: kein *bekannter* Widerspruch im bestätigten Wissen.

Die Entscheidungen dazu stehen in `todo.md`, Abschnitt L.
