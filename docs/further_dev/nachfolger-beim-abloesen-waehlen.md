# «Abgelöst»: die Person wählt den Nachfolger

Stand: gebaut, Variante A mit wählbarer Kante. Wie es heute funktioniert, steht in
[`validity.md`](../technical/glossary/validity.md). Diese Notiz hält fest, warum.

## Was vorher galt

Am Abschnitt lässt sich die Gültigkeit auf «abgelöst» stellen. Ein abgelöster
Abschnitt muss sagen, welcher neuere an seine Stelle tritt. Der Editor fragt
nicht danach: Er nimmt **den ersten anderen Abschnitt der Notiz**
(`changeValidity` in `packages/editor/src/panels/AxesPanel.tsx`) und schreibt
ihn sofort in einem Commit.

**Beispiel:** Eine Notiz hat die Abschnitte «Zweck», «Länge 2019» und
«Länge 2026». Laura stellt «Länge 2019» auf «abgelöst». Als Nachfolger steht
dann «Zweck», nicht «Länge 2026».

**Wer es merkt:** niemand. Am alten Abschnitt steht nur «Abgelöst», ohne den
Namen des Nachfolgers. «Abgelöst durch …» zeigt der Editor nur, wenn es
zusätzlich eine Kante mit der Rolle `supersedes` gibt (`successor` in
`packages/editor/src/panels/NotePanel.tsx`), und die entsteht hier nicht. Den
gespeicherten Wert `superseded_by` sieht nur, wer die Datei öffnet.

Dazu kommt:

- Der gewählte Abschnitt kann selbst abgelöst oder stillgelegt sein.
- Hat die Notiz nur einen Abschnitt, lehnt der Editor ab («kein anderer
  Abschnitt, der ablösen könnte»). Ein Nachfolger in einer anderen Notiz lässt
  sich hier nicht nennen.
- Der Server prüft einen Nachfolger in **derselben** Datei. Eine Adresse
  `taflux://bnd_…/sec-…` nimmt er ungeprüft an (`assertSupersededRefExists` in
  `guards.ts` überlässt die Prüfung dem Aufrufer, und `setSectionStateOp` holt
  sie nicht nach).

Wer einen Widerspruch auflöst («… gilt, … ist abgelöst»), ist nicht betroffen:
Dort stehen beide Abschnitte fest.

## Wie es sein sollte

1. «Abgelöst» schreibt nichts, bevor die Person den Nachfolger gewählt hat.
2. Der Nachfolger darf in jeder Notiz stehen, die sie lesen darf.
3. Am alten Abschnitt steht danach «Abgelöst durch …» mit dem Namen des
   Nachfolgers.
4. Der Server lehnt einen Nachfolger ab, den es nicht gibt oder der nicht mehr
   gilt.

## Varianten

**A: Fenster mit Suche (gewählt).** Die Wahl «abgelöst» öffnet ein Fenster «Welcher
Abschnitt gilt jetzt?». Es schlägt die anderen aktuellen Abschnitte der Notiz
vor und sucht wie «+ Kante hinzufügen» in allen lesbaren Notizen. «Abbrechen»
lässt die Gültigkeit, wie sie ist.

- Dafür: Auch ein Nachfolger in einer anderen Notiz geht ohne Umweg. Die Suche nach einem Ziel gibt es schon (`TargetSearch`).
- Dagegen: Der Server braucht eine zusätzliche Prüfung.

**B: Auswahlliste nur für diese Notiz.** Neben «abgelöst» erscheint eine
Liste der anderen aktuellen Abschnitte. Geschrieben wird erst nach der Wahl.

- Dafür: klein, kein Eingriff im Server.
- Dagegen: Für einen Nachfolger in einer anderen Notiz bleibt nur der Umweg
  über einen Widerspruch.

**C: «Abgelöst» hier nicht mehr anbieten.** Ablösen ginge dann nur noch über
einen aufgelösten Widerspruch oder beim Verschieben einer Notiz.

- Dagegen: Ein Bedienelement fällt weg. Und wer eine alte Fassung ablöst,
  müsste zuerst einen Widerspruch behaupten.

## Entscheid: Die Person wählt, ob eine Kante entsteht

Wer einen Widerspruch auflöst, schreibt zwei Dinge: `superseded_by` am alten
Abschnitt und die Kante «ersetzt» am neuen. Beim Ablösen über die Gültigkeit
wählt die Person:

- **Mit Kante:** Beide Abschnitte sagen es. Das ist vorgewählt, wenn sie im
  Bundle des neuen Abschnitts die Rolle `maintainer` hat.
- **Ohne Kante:** Nur der alte Abschnitt nennt den neuen. Fehlt ihr die Rolle,
  ist «Mit Kante» gesperrt, und ein Tooltip nennt den Grund.

So kann jemand, der nur die Notiz mit dem alten Abschnitt ändern darf, ihn
trotzdem ablösen. Fehlt die Rolle `confirmer`, bleibt die Kante ein Vorschlag,
wie bei jeder anderen Kante.

Verworfen: immer ohne Kante (der neue Abschnitt sagt nicht, was er ersetzt) und
immer mit Kante (ohne Recht im anderen Bundle wäre das Ablösen nicht mehr
möglich).

## Entscheid: Der Server prüft den Nachfolger

Der Nachfolger muss bestehen, gelten, ein anderer Abschnitt sein und in einem
Bundle liegen, das die Person lesen darf (`assertSuccessorHolds` in
`successor-guard.ts`). «Nicht lesbar» und «gibt es nicht» ergeben dieselbe
Meldung. Sonst verriete die Ablehnung, dass es dort etwas gibt. Gelten beide
Abschnitte nur im eigenen Bundle, wird das Ablösen abgelehnt, wie beim
Auflösen eines Widerspruchs.
