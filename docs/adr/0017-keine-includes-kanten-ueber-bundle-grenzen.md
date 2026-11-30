# ADR 0017 — Keine Includes mehr: Bundles stehen nebeneinander, Kanten dürfen in jedes Bundle zeigen

## Status

Accepted, 2026-11-18. Punkt 5 am selben Tag vor dem ersten Commit
präzisiert: Nur umgeschriebene Verweise ANDERER Notizen unterliegen der
Regel «jeder Leser kann folgen»; Kanten, die von der Kopie wegführen,
werden immer mitgenommen. Löst ab: ADR 0009 Punkt 5 (nicht lesbare Includes
nennen), ADR 0011 Punkt 9 (Includes nach Gruppennamen prüfen) und in
ADR 0015 die Angabe der Includes in der Übersicht der Bundles.

## Context

Bisher konnte ein Bundle andere Bundles einschliessen (Feld `includes` im
Manifest `.taflux.yaml`). Ein solches Include trug vier Regeln:

1. **Suchraum:** Eine Suche, die in einem Bundle beginnt, durchsucht auch
   die eingeschlossenen Bundles.
2. **Vorrang:** Bei einem Widerspruch schlug die Bundle-Struktur vor, dass
   das einschliessende Bundle gewinnt.
3. **Verweise:** Eine Kante (eine typisierte Verbindung zwischen zwei
   Abschnitten, z. B. «widerspricht» oder «beruht_auf») durfte nur ins
   eigene oder in ein eingeschlossenes Bundle zeigen, und nur, wenn alle
   Leser des eigenen Bundles auch das Ziel lesen durften.
4. **Prüfung beim Commit:** Ein Include auf ein Bundle mit kleinerem
   Leserkreis wurde abgewiesen.

Im Gespräch am 2026-11-18 zeigte sich, dass keine dieser Regeln mehr ein
Include braucht:

- Die Suche nimmt seit ADR 0009 ohnehin alle Bundles, die der Fragende
  lesen darf. Ein Suchraum, der in einem Bundle beginnt, wird nirgends
  gebaut.
- Vorrang gilt seit dem 2026-11-09 nur zwischen zwei Abschnitten, die eine
  Kante verbindet («ausnahme_von», «widerspricht»; [`entwurf/vorrang.md`](../entwurf/vorrang.md)).
  Das Include lieferte nur noch einen Vorschlag; entscheiden tut ein Mensch.
- Firmenweite Regeln liegen in einem Bundle, das alle lesen. Niemand muss
  sie in ein Projekt kopieren.
- Die Verweisregel hatte einen Grund: Ein Verweis auf etwas, das manche
  Leser nicht sehen dürfen, zeigt für sie ins Leere. Ihn still wegzulassen
  verschweigt etwas; ihn zu nennen verrät, dass es das Ziel gibt. Das
  Bedrohungsmodell von taflux ist aber «sensibel, nicht hochsensibel»: Die
  blosse Existenz gesperrter Information gilt nicht als Leck
  ([`entwurf/meilenstein-5.md`](../entwurf/meilenstein-5.md) §2). Eine Kante verbindet nur zwei Kennungen
  (von, nach) und hat eine Notiz; nennt man für Unbefugte nur Zahl und
  Typ, verrät sie nichts vom Inhalt.

Worauf es zusätzlich ankommt:

- **Wer schreibt den Zeiger?** Eine Kante, die eine Person bewusst setzt,
  ist etwas anderes als ein Zeiger, den taflux beim Verschieben oder
  Ablösen einer Notiz selbst umschreibt. Wird eine Notiz in ein Bundle mit
  kleinerem Leserkreis abgelöst, bleibt im alten Bundle ein Platzhalter
  ohne Inhalt und ohne Zeiger, damit dort niemand erfährt, wohin der
  Inhalt ging (supersede_note, entschieden 2026-11-09, Punkt 3).
- **Bestand im Feld:** Manifeste mit `includes` gibt es in Bäumen, die vor
  dem 2026-11-18 geschrieben wurden.

### Out of Scope

- Eine Suche, die nur in einem gewählten Bundle sucht, regelt dieser
  Entscheid nicht (Notiz: [`further_dev/suchraum-herkunft.md`](../further_dev/suchraum-herkunft.md)).
- Welche Kantentypen es gibt und wie eine Ausnahme entsteht, regelt
  ADR 0018.
- Was ein Vertrauensraum einem Modell zeigt (Klassifizierung, Offenlegung),
  regelt dieser Entscheid nicht.

## Decision

1. **Es gibt keine Includes.** Bundles stehen nebeneinander. Ein Manifest
   mit dem Schlüssel `includes` lädt weiter; taflux liest den Schlüssel
   nicht und lässt ihn beim Umschreiben des Manifests unverändert stehen.
   `create_bundle` nimmt keine Includes mehr an; `taflux export
   --with-includes` wird mit einer Meldung abgewiesen.
2. **Eine Kante darf in jedes Bundle zeigen.** Wer sie setzt, muss beide
   Enden lesen dürfen; das prüft der Leserkreis an der Werkzeuggrenze
   (ADR 0010). Der Commit-Gate (die Prüfung vor jedem Commit) prüft
   keine Bundle-Grenzen mehr.
3. **Wer ein Ende nicht lesen darf, sieht die Kante nicht, aber dass es
   sie gibt:** Zahl und Typ, nie Adresse, Titel oder Notiz des anderen
   Endes. In der Liste der Kanten eines Abschnitts (`list_relations`,
   Feld `not_readable`) und bei Suchtreffern für Widerspruch, Ausnahme und
   Verfeinerung (`precedence_hidden`; im Editor seit 2026-11-23 nicht mehr
   in der Trefferliste, sondern unter «Details» der geöffneten Notiz,
   ADR 0037). Gezählt wird nur, was der
   Leserkreis weglässt; was ein Vertrauensraum nicht zulässt, liegt gar nicht
   im Index des Endpunkts und wird weiterhin nur ins Protokoll
   geschrieben.
4. **Vorrang ohne Bundle-Ordnung.** Beim Auflösen eines Widerspruchs
   schlägt die Struktur keinen Gewinner mehr vor. Sie sagt nur noch, ob
   eine verbindliche Regel (`tier: binding`) beteiligt ist, ob beide
   Abschnitte im selben Bundle liegen oder ob es keine Ordnung gibt. Jedes
   Ergebnis ist erlaubt; eine Ausnahme darf in beide Richtungen zeigen,
   die Kante selbst sagt, welche Regel die Ausnahme ist.
5. **Verweise anderer Notizen schreibt taflux nur dorthin um, wo jeder
   Leser folgen kann.** Beim Verschieben (`file_note`) und Ablösen
   (`supersede_note`) schreibt taflux Verweise in anderen Notizen auf den
   neuen Ort um. Das geschieht nur, wo jeder Leser des Bundles, in dem der
   Verweis steht, das Ziel lesen darf (`everyReaderCanFollow`). Sonst
   bleibt der alte Verweis stehen (er zeigt dann auf den Platzhalter), und
   ein Verschieben wird abgewiesen, mit Ablösen als Ausweg. Begründung:
   Ein solcher Verweis in einem weiteren Bundle würde sagen, wohin der
   Inhalt ging, und genau das soll der Platzhalter verhindern.
   **Kanten, die von der Kopie wegführen** (ihre eigenen Kanten, «ersetzt»
   zurück zur alten Notiz), nimmt taflux immer mit: Sie verraten nichts
   darüber, wohin die Notiz ging. Wer ein Ende nicht lesen darf, sieht Zahl
   und Typ wie bei jeder Kante (Punkt 3).

## Considered Options

**Includes behalten, nur die Verweisregel lockern.** Verworfen: Das
Include trüge dann keine Regel mehr, wäre aber weiter ein Pflichtfeld zum
Pflegen, mit eigener Prüfung beim Commit. Ein Feld ohne Wirkung wird früher
oder später für eine Berechtigung gehalten.

**Eine Kante auf Unlesbares still weglassen.** Verworfen: Wer eine Liste
für vollständig hält, entscheidet auf falscher Grundlage (USP 2: keine
stille Auslassung).

**Eine Kante auf Unlesbares vollständig zeigen (Adresse, Titel, Notiz).**
Verworfen: Titel und Notiz sind Inhalt des anderen Bundles.

**Auch umgeschriebene Verweise anderer Notizen überall hin zulassen.**
Verworfen: Beim Ablösen in ein Bundle mit kleinerem Leserkreis würde jeder
umgeschriebene Verweis im weiteren Bundle verraten, wohin der Inhalt ging;
der Platzhalter wäre wirkungslos. Gefunden beim Bau am 2026-11-18, als die
Tests von supersede_note rot wurden.

**Auch die Kanten der Kopie nur mitnehmen, wo jeder Leser folgen kann.**
So am 2026-11-18 zuerst gebaut; Kanten fielen dann weg (`edges_dropped`).
Verworfen am selben Tag: Diese Kanten führen von der Kopie weg und sagen
nichts darüber, wohin die Notiz ging. Ein «Auslass-Bundle» als Ziel für
solche Kanten wurde erwogen und ist mit dieser Regel unnötig: Die Zählung
nach Typ (Punkt 3) und der Platzhalter übernehmen seine Aufgabe.

**Vorrang über eine Achse «Geltungsbereich» am Abschnitt** (firmenweit,
Bereich, Projekt). Verworfen: Vorrang braucht die Feststellung, dass zwei
Abschnitte dieselbe Frage verschieden beantworten, und die kann nur eine
Kante festhalten ([`entwurf/vorrang.md`](../entwurf/vorrang.md) §2).

## Consequences

- **Was einfacher wird:** Kein Graph zwischen Bundles, keine Zirkel, keine
  Frage nach Transitivität (A schliesst B ein, B schliesst C ein), keine
  Prüfung beim Commit, kein Feld im Manifest. Ein Leserkreis kann
  jederzeit verengt werden, ohne dass ein anderes Bundle das verhindert.
- **Was sichtbarer wird:** Kanten über Bundle-Grenzen sind normal. Wer
  einen Teil nicht lesen darf, sieht, dass es dort mehr gibt.
- **Was wir in Kauf nehmen:** Wer eine Kante oder eine Zahl ausgelassener
  Kanten sieht, erfährt, dass es dort etwas gibt, das er nicht lesen darf.
  Das erlaubt das Bedrohungsmodell; bei einem strengeren
  Bedrohungsmodell (Need-to-know auf Existenzebene) neu zu entscheiden.
- **Was im Feld bleibt:** Manifeste mit `includes` und erzeugte
  `index.md` mit dem Abschnitt «Included bundles». Der Schlüssel wirkt
  nicht; `rebuild_derived` schreibt die `index.md` ohne den Abschnitt neu.
- **Neu entscheiden, wenn** Kunden ein Bedrohungsmodell brauchen, in dem
  schon die Existenz gesperrter Abschnitte geheim ist, oder wenn eine Suche
  in einem gewählten Bundle gebraucht wird und dafür eine feste Beziehung
  zwischen Bundles nötig wäre.

## References

- Code: `packages/knowledge-store/src/bundles.ts` (Manifest, BundleMap),
  `packages/knowledge-store/src/gate.ts` (Stufe 2d stillgelegt),
  `packages/knowledge-store/src/precedence.ts`,
  `packages/mcp-server/src/bundle-registry.ts` (`everyReaderCanFollow`),
  `packages/mcp-server/src/tools/relations.ts` (`not_readable`),
  `packages/mcp-server/src/operations/precedence.ts`
  (`precedence_hidden`), `packages/mcp-server/src/operations/inbox.ts`,
  `packages/mcp-server/src/operations/supersede-note.ts`,
  `packages/mcp-server/src/bin/export-okf.ts`
- Tests: `knowledge-store/test/bundles.test.ts`,
  `knowledge-store/test/precedence-pairs.test.ts`,
  `mcp-server/test/precedence.test.ts`,
  `mcp-server/test/move-references.test.ts`,
  `mcp-server/test/supersede-note.test.ts`,
  `mcp-server/test/reader-circle-search.test.ts`,
  `mcp-server/test/demo-ingenieurbuero.test.ts` (Szenarien 4 und 8),
  `mcp-server/test/okf-native.test.ts`
- [`entwurf/vorrang.md`](../entwurf/vorrang.md), [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md) §2 und §7,
  [`further_dev/suchraum-herkunft.md`](../further_dev/suchraum-herkunft.md)
- ADR 0009, ADR 0010, ADR 0011, ADR 0015, ADR 0018
