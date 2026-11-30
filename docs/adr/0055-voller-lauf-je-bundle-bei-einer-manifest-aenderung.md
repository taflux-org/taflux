# ADR 0055 — Ändert sich das Manifest eines Bundles, liest der Indexdienst nur dieses Bundle neu; der Kanten-Cache hängt nur noch am Manifest des eigenen Bundles

## Status

Accepted, 2026-11-29, vom Nutzer so entschieden (Vorhaben 1 «Voller Lauf
je Bundle», Gespräch vom 2026-11-29). Löst ab:

- [ADR 0033](0033-neu-einlesen-nur-wo-eine-aenderung-wirkt.md), Punkt 1,
  soweit er das Bundle-Manifest betrifft («alles neu»);
- [ADR 0053](0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md),
  Punkt 3, soweit er die Manifeste in den Hash über die Struktur nimmt.

## Context

Ein Bundle ist ein Ordner mit einem Manifest (`.taflux.yaml`). Das
Manifest nennt die `bundle_id` (die feste Kennung des Bundles), die Leser,
die Rollen und `scope`. Bundles liegen nicht ineinander
(`knowledge-store/src/bundles.ts`).

Nach ADR 0028 und ADR 0033 liest der Indexdienst alle Notizen aller
Bundles neu, sobald sich irgendein Manifest ändert, auch beim Anlegen eines
neuen Bundles. Gemessen am 2026-11-29 (Mac des Nutzers, ein Raum, ein
Bundle): bei 100 000 Notizen 631 s, bei 10 000 Notizen 32,5 s. Während
dieser Zeit zeigt die Suche den alten Stand.

Eine Änderung am Manifest von X wirkt auch auf Zeilen anderer Bundles: auf
deren Kanten nach X. Eine Kante auf `bnd_…:sec-…` nennt ihr Ziel mit der
`bundle_id`. Ein Throwaway Test am 2026-11-29 gab dem Bundle `brandschutz/`
der Demo «Ingenieurbüro» eine neue `bundle_id`. Danach fiel eine bestätigte
Kante «Ausnahme von» aus einem anderen Bundle aus `edges`, weil ihre
Adresse `bnd_1c0004:sec-bf08bd` nicht mehr galt. Keine ID von X hatte dabei
die Datei gewechselt.

Der Kanten-Cache (`cache.note_edges`, ADR 0053) speichert je Notiz ihre
Kanten, ohne die Datei am anderen Ende. Sein Schlüssel enthält einen Hash
über alle Manifeste (`edgeContextOf`). Nach jeder Manifest-Änderung passt
darum kein Eintrag mehr. Ein Lauf, der die Kanten der anderen Notizen nach
X braucht (ADR 0054), müsste alle Notizen aus git lesen und parsen, bei
100 000 Notizen rund 135 s. Die Kanten einer Notiz hängen aber nur von ihr
selbst, den zugelassenen Abschnitten des Raums und dem Pfad ihres eigenen
Bundles ab (`unresolvedEdgesForNote`, Parameter `bundleRoot`), nicht von
fremden Manifesten.

### Out of Scope

- «Neu einlesen» und «Vektoren neu berechnen» für ein einzelnes Bundle
  regelt dieser Entscheid nicht, auch nicht, ob die Konsistenzprüfung die
  betroffenen Bundles nennt.
- Eine Tree-id je Bundle, mit der ein abgebrochener Lauf weitermachen
  könnte, regelt er nicht
  ([`further_dev/repository-je-bundle.md`](../further_dev/repository-je-bundle.md)).
- Die Arbeit eines gewöhnlichen Schreibvorgangs je Bundle regelt er nicht.
- Einen Bestand mit einem einzigen grossen Bundle macht er nicht schneller.

## Decision

1. **Ändert sich ein Manifest** (neu, gelöscht, verschoben oder im Inhalt
   geändert), macht der Indexdienst den **Lauf für dieses Bundle X**, in
   jedem Raum und im Verzeichnis. Welches Feld sich geändert hat, spielt
   keine Rolle. Das ist ein kleiner Lauf (ADR 0028) mit diesen Zusätzen:
   - Als geändert gilt jede Wissensdatei, deren Bundle sich zwischen dem
     gelesenen und dem neuen Commit unterscheidet (Pfad oder Manifest des
     Bundles). Das sind die Notizen im alten und im neuen Ordner von X. Der
     Lauf liest sie neu und schreibt ihre Zeilen neu.
   - Jede ID dieser Notizen, vorher und nachher, gilt als «Ort geändert»
     (`idsWhosePlaceChanged`, ADR 0054), auch wenn sie in derselben Datei
     bleibt. Damit setzt der Lauf die Kanten aus anderen Bundles nach X
     neu.
   - Ändern sich mehrere Manifeste oder dazu Notizen, gilt das alles
     zusammen, in einem Lauf und einer Transaktion je Raum.
2. **Der volle Lauf über alles** bleibt, wenn ein Manifest vorher oder
   nachher unlesbar ist oder der Bundle-Baum am neuen Commit ein Problem
   hat (`bundleTreeProblems`, zum Beispiel ein Bundle in einem anderen, an
   taflux vorbei committet). Der Lauf für ein Bundle setzt voraus, dass
   jede Notiz vorher und nachher zu höchstens einem Bundle gehört. Er
   bleibt auch für eine leere Datenbank, eine Änderung unter `schema/`
   (ausser `vocabulary.md`, `roles.md` und `schema/repo.md`, ADR 0033 und
   0034) oder an den Vertrauensräumen, eine neue Formatnummer und «Neu
   einlesen».
3. **Der Schlüssel des Kanten-Caches** (ersetzt ADR 0053, Punkt 3, in
   diesem Teil): Der Hash über die Struktur nimmt die Manifeste nicht mehr
   auf, nur noch `schema/` und die Vertrauensräume. Dafür gehört zum Schlüssel
   jeder Notiz das Manifest ihres eigenen Bundles, sein Pfad und sein
   Git-Hash (ohne Bundle: leer). Der ganze Inhalt des Manifests, nicht nur
   sein Pfad: Liest eine Kante eines Tages ein weiteres Feld daraus, kann
   kein alter Eintrag gelten. Ändert sich das Manifest von X, verlieren nur
   die Einträge der Notizen von X ihre Gültigkeit. Die Formatnummer
   (`EDGE_CACHE_FORMAT`) bleibt: Der Inhalt eines Eintrags ändert sich
   nicht.
4. **Ob ein Lauf für ein Bundle etwas übersehen hat, zeigt die
   Konsistenzprüfung** (ADR 0027). Sie rechnet aus git, was ein voller Lauf
   schreiben würde, und vergleicht. Seine Arbeitsweise ändert sich nicht.

## Considered Options

- **Weiter alles neu lesen.** Am einfachsten. Verworfen: 631 s bei 100 000
  Notizen für eine Änderung, die meist ein einziges Bundle betrifft.
- **Lauf für das Bundle, Schlüssel des Kanten-Caches unverändert.**
  Verworfen: Nach jeder Manifest-Änderung fände der Lauf keinen Eintrag
  und müsste für die Kanten nach X alle anderen Notizen lesen und parsen.
  Gespart wäre nur das Schreiben.
- **Je nach geändertem Feld weniger tun.** Ein Throwaway Test am
  2026-11-29 (Demo, voller Lauf, ein Feld im Manifest von `brandschutz/`
  geändert, voller Lauf, alle Zeilen beider Räume verglichen, ohne
  `commit` und die fortlaufende `note_id` des Verzeichnisses) zeigte:

  | geändert | was sich in der Datenbank ändert |
  | --- | --- |
  | `readers`, `maintainers`, `confirmers`, `four_eyes` | nur die Kopie des Manifests in `meta_files` |
  | `scope` | dazu die Spalte `scope` der Abschnitte des Bundles im Verzeichnis |
  | `bundle_id` | dazu `docs`, `edges` und das ganze Verzeichnis |

  Eine Änderung nur an Lesern oder Rollen bräuchte also keinen Lauf, eine
  an `scope` nur das Verzeichnis. Verworfen (Nutzer, 2026-11-29):
  Manifest-Änderungen sind selten, und bei einem kleinen oder mittleren
  Bundle kostet der Lauf für X Sekunden. Spürbar wäre der Gewinn nur bei
  einem grossen Bundle, dessen Leser sich ändern. Dafür bräuchte es einen
  Vergleich der Manifeste, drei Wege statt einem und eine Liste, welches
  Feld welche Zeile ändert. Fehlt in dieser Liste eines Tages ein Feld,
  stehen veraltete Zeilen in der Datenbank, bis jemand «Neu einlesen»
  drückt.
- **Ein git-Repository je Bundle**
  ([`further_dev/repository-je-bundle.md`](../further_dev/repository-je-bundle.md)).
  Trennt auch die gewöhnlichen Schreibvorgänge, ist aber ein Umbau von
  Ablage, Commits und `schema/`. Nicht jetzt.

## Consequences

- Ein neues Bundle in einem leeren Ordner kostet praktisch nichts: X hat
  keine Notizen, nur die Metadaten-Kopie wird neu geschrieben. Vorher
  löste es einen vollen Lauf über alles aus.
- Jede andere Manifest-Änderung kostet das Lesen der Notizen von X, den
  Kanten-Cache aller anderen Notizen (bei 1,8 Mio. Kanten 1,16 s gemessen,
  ADR 0053) und das Schreiben der Kanten nach X. Auch eine Änderung nur der
  Leser liest X neu, obwohl sich dabei keine Zeile ändert.
- Gemessen am 2026-11-29 (Throwaway Test, Mac des Nutzers, ein Raum, Demo
  plus 10 000 Notizen im Bundle `bestand/`):

  | Manifest-Änderung | Lauf | aus git gelesen |
  | --- | --- | --- |
  | Leser von `brandschutz/` (3 Notizen) | 0,42 s | 3 Notizen |
  | neues Bundle in einem leeren Ordner | 0,19 s | keine |
  | neue `bundle_id` für `brandschutz/` | 0,39 s | 3 Notizen |
  | Leser von `bestand/` (10 000 Notizen) | 36,8 s | 10 000 Notizen |
  | zum Vergleich: voller Lauf, wie vorher bei jeder Manifest-Änderung | 36,2 s | 10 041 Notizen |

  Bei einem grossen Bundle kostet der Lauf für das Bundle also so viel wie
  ein voller Lauf. Die erste Messung ergab dort 140,8 s: Ein kleiner Lauf
  las jede geänderte Notiz mit einem eigenen `git show` (91 s) und parste
  sie für die IDs zweimal (17 s). Seither liest er sie mit einem
  git-Prozess, wie der volle Lauf. Das betraf jeden Commit, der Tausende
  Notizen ändert, nicht nur diesen Entscheid.
- Nach einer Manifest-Änderung bleibt der Kanten-Cache der anderen Bundles
  gültig. Vorher las der nächste Lauf nach einer neuen Notiz irgendwo
  wieder alle Notizen.
- **Einmal nach dem Update:** Der Schlüssel jedes Eintrags im Kanten-Cache
  ändert sich, weil der Hash über die Struktur anders gebildet wird. Der
  erste Lauf, der die Kanten anderer Notizen braucht, findet keinen
  Eintrag und liest alle Notizen einmal, bei 100 000 Notizen einige
  Minuten. Die alten Einträge entfernt der nächste volle Lauf.
- Nach einer neuen `bundle_id` bleibt die alte Partition (Teiltabelle) von
  `docs` leer stehen. Das tut sie auch nach einem vollen Lauf: `replaceAll`
  leert `docs` mit `DELETE`, Partitionen werden nur angelegt.
- Kanten aus anderen Bundles, die X mit der alten `bundle_id` nennen,
  zeigen danach ins Leere, wie nach einem vollen Lauf. Das ist kein neues
  Verhalten.
- **Abwägung, bewusst getragen:** Welche Notizen als geändert gelten,
  bestimmt jetzt auch der Vergleich der Bundle-Zuordnung, nicht nur der
  Vergleich der Commits in git. Übersieht er eine Notiz, stimmen Zeilen
  nicht, bis jemand «Neu einlesen» drückt; die Konsistenzprüfung findet
  sie. Ein Stolperdraht-Test prüft für jede Art von Manifest-Änderung
  (neu, gelöscht, verschoben, neue `bundle_id`, nur Leser) beides: dass die
  Konsistenzprüfung danach keine Abweichung findet, und dass der Lauf nur
  die Notizen von X gelesen hat.
- Neu zu entscheiden, wenn Bundles ineinander liegen dürfen, oder wenn
  Manifest-Änderungen an grossen Bundles häufig werden (dann die
  Unterscheidung nach Feldern oben).

## References

- `packages/mcp-server/src/operations/search-index.ts` (`structureEffect`,
  `changesStructure`), `packages/mcp-server/src/indexer/indexer.ts`
  (`passFor`, `catalogPass`, `idsWhosePlaceChanged`, `edgeContextOf`),
  `packages/retrieval/src/edge-cache.ts`, `packages/retrieval/src/entries.ts`
  (`unresolvedEdgesForNote`), `packages/knowledge-store/src/bundles.ts`
  (`bundleTreeProblems`).
- [ADR 0027](0027-konsistenz-check-meldet-repariert-nicht.md),
  [ADR 0028](0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md),
  [ADR 0033](0033-neu-einlesen-nur-wo-eine-aenderung-wirkt.md),
  [ADR 0034](0034-vokabular-wirkt-nur-auf-die-metadaten-kopie.md),
  [ADR 0053](0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md),
  [ADR 0054](0054-nur-kanten-auf-abschnitte-mit-neuem-ort-neu-schreiben.md).
