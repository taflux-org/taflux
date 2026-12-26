# Neue Kante: «beide gelten» nicht anbieten

Stand: gebaut. Wie es heute funktioniert, steht in
[`connect-sections.md`](../technical/ux/user-flows/connect-sections.md). Diese Notiz hält fest, warum.

## Was vorher galt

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

## Entscheid

Das Formular lässt `parallel` weg, wie `exception`. Dann ist auch
die Vorauswahl immer eine Art, die der Server annimmt.

Der Weg zu «beide gelten» bleibt: «widerspricht» setzen, dann «Auflösen…» und
«Beide gelten, jede in ihrem Bereich» wählen.

**Verworfen:** ein Kästchen «Gleich als ‹beide gelten› auflösen», wie es das für
die Ausnahme gibt. Der Fall ist selten, und das Formular würde länger. Es lässt
sich später ergänzen, wenn jemand es vermisst.

Der Schutz im Server bleibt bestehen.
