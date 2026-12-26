# Neue Kante: «beide gelten» nicht anbieten

Stand: nicht gebaut. Aufgefallen beim Schreiben von
[`connect-sections.md`](../technical/ux/user-flows/connect-sections.md).

| | |
| --- | --- |
| **Aufwand** | klein: eine Zeile im Editor, ein Test |
| **Bester Zeitpunkt** | sofort |
| **Zu entscheiden** | nichts |

## Was heute gilt

Die Kantenart mit der Rolle `parallel` heisst in der Demo
`anders_geregelt_in` und sagt: Beide Regeln gelten, jede in ihrem Bereich. Sie
entsteht nur, wenn jemand einen Widerspruch auflöst
([ADR 0036](../adr/0036-widersprueche-ueber-bundle-grenzen.md)). So ist
festgehalten, dass eine Person beide Texte gesehen hat.

Das Formular «Neue Kante» bietet sie trotzdem an. Es lässt nur die Ausnahme weg
(`AddRelation` in `packages/editor/src/panels/EdgeForms.tsx`). Der Server lehnt
die Kante immer ab (`parallel_by_resolving` in `relations.ts`).

Die Arten stehen in alphabetischer Reihenfolge, und die erste ist vorgewählt.
In der Demo ist das genau `anders_geregelt_in`.

**Wer es merkt:** Laura öffnet das Formular, sucht das Ziel, schreibt eine
Bemerkung und klickt auf «Kante hinzufügen». Hat sie die Art nicht geändert,
wird die Kante abgelehnt. Geschrieben wird nichts Falsches, sie verliert nur
Zeit.

## Vorschlag

Das Formular lässt `parallel` weg, wie heute schon `exception`. Dann ist auch
die Vorauswahl immer eine Art, die der Server annimmt.

Der Weg zu «beide gelten» bleibt: «widerspricht» setzen, dann «Auflösen…» und
«Beide gelten, jede in ihrem Bereich» wählen.

**Verworfen:** ein Kästchen «Gleich als ‹beide gelten› auflösen», wie es das für
die Ausnahme gibt. Der Fall ist selten, und das Formular würde länger. Es lässt
sich später ergänzen, wenn jemand es vermisst.

## Was zu tun wäre

1. In `AddRelation` die Arten mit der Rolle `exception` **und** `parallel`
   weglassen und den Kommentar darüber ergänzen.
2. Test in `packages/editor/test/relations.test.tsx`, neben «does not offer the
   exception type when adding an edge»: Ein Vokabular mit `parallel`,
   `exception` und `widerspricht` zeigt nur `widerspricht`, und diese Art ist
   vorgewählt.
3. Der Schutz im Server bleibt. Der bestehende Test in
   `packages/mcp-server/test/scope-parallel.test.ts` deckt ihn ab.
