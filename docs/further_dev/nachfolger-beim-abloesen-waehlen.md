# «Abgelöst»: die Person wählt den Nachfolger

Stand: Entschieden ist Variante A, das Fenster mit Suche. Nicht gebaut.
Aufgefallen beim Schreiben von
[`validity.md`](../technical/glossary/validity.md).

| | |
| --- | --- |
| **Aufwand** | mittel: Editor, eine Prüfung im Server, Texte in vier Sprachen, Tests |
| **Bester Zeitpunkt** | vor den ersten echten Benutzern: Ein falscher Nachfolger fällt niemandem auf |
| **Zu entscheiden** | ob beim Ablösen auch eine Kante entsteht ([unten](#noch-offen-auch-eine-kante)) |

## Was heute gilt

Am Abschnitt lässt sich die Gültigkeit auf «abgelöst» stellen. Ein abgelöster
Abschnitt muss sagen, welcher neuere an seine Stelle tritt. Der Editor fragt
nicht danach: Er nimmt **den ersten anderen Abschnitt der Notiz**
(`changeValidity` in `packages/editor/src/panels/AxesPanel.tsx`) und schreibt
ihn sofort in einem Commit.

**Beispiel:** Eine Notiz hat die Abschnitte «Zweck», «Länge 2019» und
«Länge 2026». Laura stellt «Länge 2019» auf «abgelöst». Als Nachfolger steht
jetzt «Zweck», nicht «Länge 2026».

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

## Noch offen: auch eine Kante?

Wer einen Widerspruch auflöst, schreibt zwei Dinge: `superseded_by` am alten
Abschnitt und die Kante «ersetzt» am neuen. Beim Ablösen über die Gültigkeit
gibt es zwei Wege:

- **Ohne Kante:** Der Editor liest den Namen direkt aus `superseded_by`. Es
  ändert sich nur die Notiz mit dem alten Abschnitt, und die Rolle
  `maintainer` in deren Bundle genügt wie heute. Am neuen Abschnitt steht nicht, was er
  ersetzt.
- **Mit Kante:** Beide Seiten sagen es. Dafür ändert der Klick auch die Notiz
  des Nachfolgers. Beim Auflösen eines Widerspruchs braucht es dafür die
  Rollen `maintainer` und `confirmer` in beiden Bundles. Wer sie nicht hat, könnte
  nicht mehr ablösen.

**Empfehlung: ohne Kante.** Wer eine Notiz betreut, kann ihre Abschnitte
weiterhin selbst ablösen. Die Kante lässt sich später ergänzen.

## Was zu tun wäre

1. `AxesPanel.tsx`: Bei «abgelöst» das Fenster öffnen, statt zu schreiben. Die
   Vorauswahl bleibt leer, damit niemand einen Vorschlag blind übernimmt.
2. Der Panel bekommt dazu die Suche (`searchTargets`), die `NotePanel.tsx` für
   die Kanten schon weitergibt.
3. Gespeichert wird wie heute mit `set_section_state`: `validity`,
   `superseded_by` und `retention: history` in einem Commit.
4. Server, vor dem Schreiben und als eigener Schritt: Der Nachfolger muss
   bestehen, aktuell sein, ein anderer Abschnitt sein und in einem Bundle
   liegen, das die Person lesen darf. Sonst verriete die Ablehnung, dass es
   dort etwas gibt. Die Meldung für «nicht lesbar» und «gibt es nicht» ist
   darum dieselbe. Gelten beide nur im eigenen Bundle, wird auch das
   abgelehnt, wie beim Auflösen eines Widerspruchs
   (`assertResolveScopeAdmits` in `relation-guards.ts`).
5. `NotePanel.tsx`: «Abgelöst durch …» auch aus `superseded_by` anzeigen. Liegt
   der Nachfolger in einem Bundle, das die Person nicht lesen darf, bleibt es
   bei «Abgelöst», ohne Namen.
6. Texte in `de-CH`, `en-US`, `it-CH` und `fr-CH`; Italienisch und
   Französisch gegenlesen lassen. Danach `pnpm i18n:gen`.
7. Tests:
   - Editor: Die Wahl allein ruft kein Werkzeug auf. Nach der Bestätigung
     steht der gewählte Abschnitt im Aufruf, nicht der erste. «Abbrechen»
     schreibt nichts. Danach steht der Name des Nachfolgers am alten
     Abschnitt; ist er nicht lesbar, steht dort kein Name.
   - Server: ein gültiger Nachfolger in derselben und in einer anderen Notiz
     wird angenommen; ein fehlender, ein abgelöster, der Abschnitt selbst und
     einer in einem nicht lesbaren Bundle werden abgelehnt.
8. In [`validity.md`](../technical/glossary/validity.md) den Hinweis auf den
   ersten anderen Abschnitt streichen.
