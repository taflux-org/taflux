# ADR 0015 — Übersichten verraten nichts Gesperrtes: gesperrte Bundles sind unsichtbar, das Protokoll der Auslieferungen sehen nur admins

## Status

Accepted, 2026-11-18. Die Angabe der Includes in der Übersicht ist
superseded by ADR 0017 (2026-11-18): Includes gibt es nicht mehr. Das
Protokoll der Auslieferungen ist superseded by [ADR 0112](0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md): Es gibt
keines mehr.

## Context

Das Werkzeug `list_bundles` liefert die Übersicht der Bundles. Der Editor
zeigt sie in den Einstellungen unter «Bundles», und auch Agenten dürfen
sie abfragen. Bis zu diesem Entscheid lieferte es für **jedes** Bundle
Pfad, Leserkreis, Rollen, Includes und die Zahl der Notizen, dazu in
`plain_folders` alle Ordner des Repositorys. Das galt auch für Bundles,
welche die fragende Person nicht lesen darf.

Ähnlich das Protokoll der Auslieferungen (Werkzeug `list_deliveries`,
in den Einstellungen «Delivery»): Es enthält für jede Suche den Suchtext,
von allen Personen. Jede angemeldete Person konnte es lesen. Eine Suche
nach «Kündigung Müller» stand damit für alle lesbar da.

Mit `list_bundles` sah jede angemeldete Person:

- dass es ein Bundle gibt und wie es heisst. Schon ein Name kann etwas
  verraten, zum Beispiel `projekte/uebernahme-firma-x`.
- wie viele Notizen darin liegen.
- die Ordner darin, zum Beispiel `personal/inbox`. Auch ein Ordnername
  kann etwas verraten.
- die Namen aller Gruppen, also auch der Projekte, an denen sie nicht
  arbeitet.

Worauf es dabei ankommt:

- **Der Leserkreis soll auch für Namen gelten.** ADR 0009 und ADR 0010
  schützen den Inhalt. Name, Anzahl und Ordner sind kein Inhalt, sagen
  aber, was es gibt.
- **Ein admin muss verwalten können.** Er setzt Rollen und Leserkreise
  (ADR 0014). Dafür muss er jedes Bundle mit Pfad, Leserkreis und Rollen
  sehen, auch eines, das er nicht lesen darf.
- **Ein admin liest nicht automatisch** (ADR 0014). Verwalten soll nicht
  verraten, was in einem Bundle liegt.
- **Der Server muss filtern, nicht der Editor.** Was der Server schickt,
  liegt im Browser und beim Agenten, auch wenn der Editor es nicht anzeigt.

### Out of Scope

- Was die Suche über ein eingeschlossenes, nicht lesbares Bundle sagt
  (Pfad und Name, ADR 0009), regelt dieser Entscheid nicht.
- Ob jede Person ihre eigenen Suchen im Protokoll sehen soll, regelt
  dieser Entscheid nicht.

## Decision

Wir filtern in `list_bundles` auf dem Server:

- **Wer kein admin ist**, bekommt nur die Bundles, die er lesen darf.
  Andere Bundles erscheinen weder als Eintrag noch in Ordnern, noch in
  Meldungen zur Form des Baums. Von den Gruppen bekommt er nur die, die in
  den gelieferten Bundles vorkommen.
- **Ein admin** bekommt jedes Bundle mit Pfad, Leserkreis, Rollen und
  Includes. Bei einem Bundle, das er nicht lesen darf, fehlen die Zahl der
  Notizen und alle Ordner darin.
- **Ohne Anmeldung** gibt es keine Rollen (ADR 0014). Dann gilt die Regel
  für admins: alle Bundles, Zahlen und Ordner nur, wo gelesen werden darf.
- Ein Ordner ausserhalb aller Bundles (zum Beispiel `projekte/`)
  erscheint nur, wenn er zu einem gelieferten Bundle führt oder selbst
  Notizen enthält.

Das Protokoll der Auslieferungen (`list_deliveries`) liest mit Anmeldung
nur ein admin. Es dient der Kontrolle, was ausgeliefert und was
zurückgehalten wurde; das ist Verwaltung.

Im Editor bleibt, was jemand nicht darf, in den Einstellungen sichtbar und
grau, mit dem Grund. Was der Server nicht schickt, zeigt der Editor nicht.

## Considered Options

- **Name und Pfad für alle sichtbar, nur ohne Inhalt** (wie die Suche bei
  Includes, ADR 0009): verworfen. Schon der Name kann etwas verraten, und
  wer nicht verwaltet, braucht ihn nicht.
- **Im Editor ausblenden, der Server liefert weiter alles**: verworfen.
  Die Daten lägen trotzdem im Browser und beim Agenten.
- **Ein admin sieht alles, auch Zahlen und Ordner**: verworfen. Das
  widerspräche «ein admin liest nicht automatisch» (ADR 0014).
- **Im Protokoll sieht jede Person nur ihre eigenen Suchen**: verworfen
  für jetzt. Dafür müsste das Protokoll die Person bei jeder Suche
  speichern; das schliesst die Einstellung «Nachvollziehbarkeit» bisher
  aus (Suchen nie mit Person).

## Consequences

- Eine Person ohne Leserecht erfährt aus der Übersicht nicht, dass es ein
  Bundle gibt.
- Ein admin verwaltet Bundles, ohne zu sehen, wie viel darin liegt.
- Wer kein admin ist, kann nicht nachsehen, was bei einer Auslieferung
  zurückgehalten wurde. Die Antwort auf die eigene Suche sagt es weiter
  (Auslassungsmeldung).
- Ein Include kann noch den Pfad eines Bundles nennen, das die Person
  nicht lesen darf, wenn dessen Leserkreis nachträglich verengt wurde.
  Das ist die Lage aus ADR 0009 und bleibt so.
- Neu zu entscheiden, wenn eine Person ohne admin-Rolle Bundles anlegen
  oder Leserkreise ändern soll: Dann braucht auch sie die Namen.

## References

- `packages/mcp-server/src/operations/bundles.ts` (`listBundlesOp`)
- `packages/mcp-server/src/roles.ts` (`list_deliveries` nur admin)
- Tests: `packages/mcp-server/test/roles.test.ts`
  («list_bundles names nothing the person may not read»),
  `packages/editor/test/settings-roles.test.tsx`
- ADR 0009, ADR 0010, ADR 0014
