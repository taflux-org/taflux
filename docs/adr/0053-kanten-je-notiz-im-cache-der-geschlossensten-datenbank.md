# ADR 0053 — Der Indexdienst hält die Kanten jeder Notiz unter dem Git-Hash ihres Inhalts in einer Tabelle der geschlossensten Datenbank; nach einer neuen, verschobenen oder gelöschten Notiz liest er nur noch die geänderten Notizen

## Status

Accepted, 2026-11-28, vom Nutzer so entschieden (Gespräch vom 2026-11-26
bis 2026-11-28). Punkt 4 im Teil «Weiterhin die Kanten **aller**
Notizen» superseded by [ADR 0054](0054-nur-kanten-auf-abschnitte-mit-neuem-ort-neu-schreiben.md),
soweit es das Schreiben betrifft. Punkt 3 superseded by
[ADR 0055](0055-voller-lauf-je-bundle-bei-einer-manifest-aenderung.md),
soweit er die Manifeste in den Hash über die Struktur nimmt (2026-11-29:
zum Schlüssel gehört nur noch das Manifest des eigenen Bundles).

## Context

Eine Kante (Edge) ist eine Verknüpfung von einem Abschnitt zu einem
anderen: gespeichert im Header (zum Beispiel «betrifft»), aus den
Überschriften berechnet (die Gliederung) oder aus einem Link im Text (eine
Erwähnung). Der Indexdienst schreibt die Kanten jeder Notiz in die Tabelle
`edges` jeder Suchdatenbank. Für jede Kante bestimmt er dabei die Datei, in
der das andere Ende liegt; eine Kante, deren anderes Ende es nicht gibt,
schreibt er nicht (`resolveEdges`, `packages/retrieval/src/entries.ts`).

Legt ein Commit eine Notiz neu an, verschiebt er eine oder löscht er eine,
kann sich das andere Ende jeder Kante jeder Notiz ändern: Eine Kante auf
`bnd_…:sec-…` zeigt jetzt auf eine andere Datei, oder ihr Ziel gibt es zum
ersten Mal. Bis zu diesem Entscheid las der kleine Lauf des Indexdienstes
(ADR 0028) darum in diesem Fall **jede Notiz des Repositorys** und parste
sie, jede mit einem eigenen git-Prozess (`git show`). Dasselbe geschah in
einem filternden Raum, wenn er einen Abschnitt zum ersten Mal zulässt.

Gemessen am 2026-11-26 mit `mcp-server/test/load/write.load.ts`: die Demo
«Ingenieurbüro» plus ein Bundle mit 10 000 Notizen zu je 4 Abschnitten,
Server und Indexdienst in einem Prozess. Ein Abschnitt anlegen, ändern,
bestätigen, verknüpfen, ein Titel ändern: je höchstens 1 s, das Einlesen
danach eingeschlossen. Nach einer neuen Notiz und nach dem Ablegen einer
Notiz aus dem Eingang: je 94–99 s, bis Verzeichnis und Suche den Commit
eingelesen hatten. In dieser Zeit warteten im selben Prozess alle Listen
und Suchen auf den Lauf (ADR 0039, Punkt 2). Die Datenbank war dabei fast
untätig: Die Zeit ging in die 10 000 git-Prozesse und das Parsen.

Was der Lauf von einer unveränderten Notiz braucht, ist wenig: ihre Kanten,
noch ohne die Datei am anderen Ende. Das hängt nur ab vom Inhalt der Notiz,
ihrem Pfad, ihrem Bundle und davon, welche Abschnitte der Raum zulässt.

Was es schon gab:
- **Der Embedding Cache** (ADR 0007, Punkt 6): die Vektoren unter dem Hash
  des Texts, in der Tabelle `cache.embeddings` der geschlossensten
  Datenbank. Er betrifft nur die Vektoren.
- **Die Auszüge je Notiz** (ADR 0042): Titel, Beschreibung und gespeicherte
  Kanten unter dem Git-Hash des Inhalts, im Arbeitsspeicher des Servers und
  in `.taflux/cache/`. Sie dienen dem Schreibweg (`index.md` und die
  Verweisliste); der Indexdienst benutzt sie nicht. Ihnen fehlen die
  berechneten Kanten (Gliederung, Erwähnungen) und der Zustand der
  Abschnitte.

### Out of Scope

- Wie schnell der volle Lauf ist (beim ersten Start, nach «Neu einlesen»,
  nach einer Änderung an Manifesten oder `schema/`), regelt dieser Entscheid
  nicht.
- Das Verzeichnis (`catalog`) regelt er nicht; sein kleiner Lauf liest nur
  die geänderten Notizen.
- Die Auszüge des Schreibwegs (ADR 0042) ändert er nicht.

## Decision

1. **Eine Tabelle `cache.note_edges` in der geschlossensten Datenbank**,
   neben `cache.embeddings`, im Schema `cache`, das die lesende Rolle nicht
   erreicht (ADR 0022). Nur der Indexdienst liest und schreibt sie
   (`EdgeCache`, `packages/retrieval/src/edge-cache.ts`).
2. **Was ein Eintrag enthält:** die Kanten einer Notiz in einem Raum, wie
   `unresolvedEdgesForNote` sie liefert: Abschnitts-IDs, Art der Kante,
   Adresse des anderen Endes, Herkunft, Zustand, die Notiz einer Kante
   (eine Zeile) und die Freigabe einer Ausnahme ohne Personen (ADR 0047).
   Kein Text eines Abschnitts. Die Datei am anderen Ende steht nicht darin;
   sie wird bei jedem Lauf neu bestimmt.
3. **Der Schlüssel:** der Git-Hash des Inhalts (`git ls-tree`, ohne die
   Datei zu lesen), der Pfad, ein Hash über alle Dateien, deren Änderung
   mehr als die eigene Datei betrifft (Manifeste, `schema/`, die
   Vertrauensräume; `edgeContextOf`), eine Formatnummer
   (`EDGE_CACHE_FORMAT`) und der Name des Raums. Gleicher Schlüssel heisst
   gleiche Kanten.
4. **Wer liest:** nur der kleine Lauf, der die Kanten aller Notizen neu
   braucht. Er liest die geänderten Notizen aus git, nimmt für jede andere
   Notiz den Eintrag und bestimmt die Dateien am anderen Ende neu. Was im
   Cache fehlt, liest er mit **einem** git-Prozess für alle fehlenden
   Notizen (`prefetch`, `git cat-file --batch`) und trägt es ein.
   Weiterhin die Kanten **aller** Notizen, nicht nur der, die auf die
   geänderte Notiz zeigen: Eine Kante, deren Ziel es noch nicht gab, steht
   in keiner Datenbank; nur die Notizen selbst kennen sie.
5. **Der volle Lauf und «Neu einlesen» lesen den Cache nie.** Sie
   berechnen alles aus den Notizen und überschreiben jeden Eintrag mit
   demselben Schlüssel. Danach entfernen sie jeden Eintrag, den keine Datei
   des Repositorys mehr braucht (anderer Inhalt, andere Struktur, anderes
   Format). Die Konsistenzprüfung (ADR 0027) liest und schreibt den Cache
   nicht.
6. **Die Formatnummer wird erhöht, wenn sich ändert, was ein Eintrag für
   dieselbe Notiz ergäbe**: das Parsen, die Zulassung der Abschnitte
   (`entriesForNote`) oder die Kanten (`unresolvedEdgesForNote`,
   `edgesOfSection`, `deriveStructuralEdges`). Ein Eintrag mit einer
   anderen Nummer wird nie gelesen.
7. **Ein Fehler des Caches ist kein Fehler des Laufs.** Kann der Lauf ihn
   nicht lesen, liest er alle Notizen wie bisher; kann er ihn nicht
   schreiben, schreibt er die Zeilen der Suchdatenbank trotzdem. Beides
   schreibt eine Zeile ins Protokoll. Der Cache macht einen Lauf schneller
   oder nicht, nie falsch.
8. **Keine Kopie im Arbeitsspeicher** (Nutzer, 2026-11-28: nur, wenn
   unbedingt nötig; sie erhöht die Komplexität sehr). Der Lauf holt alle
   nötigen Einträge mit einer einzigen Abfrage.

## Considered Options

- **Nur die Notizen neu berechnen, die auf die geänderte Notiz zeigen**,
  gefunden über das Abschnittsverzeichnis. Verworfen: Eine Kante auf ein
  Ziel, das es noch nicht gab, ist nirgends gespeichert; wird das Ziel
  angelegt, fände niemand sie.
- **Den Cache nur im Arbeitsspeicher des Indexdienstes**, beim Start
  gefüllt. Erster Vorschlag, verworfen vom Nutzer: Nach jedem Neustart wäre
  die erste neue Notiz wieder langsam, oder der Start müsste alle Notizen
  lesen. Die Tabelle hat dafür einen Eintrag, der über ein Update
  hinweg veralten kann (Punkt 6).
- **Die Auszüge in `.taflux/cache/` mitbenutzen** (Vorschlag des Nutzers).
  Verworfen: Die Einträge entscheiden mit, welche Kanten in die Datenbank
  eines filternden Raums kommen (eine Kante nur aus einem Abschnitt, den der
  Raum zulässt). Den Ordner schreiben der Server und jede Person mit Zugang;
  ein falscher Eintrag unter einem echten Hash brächte die ID eines
  Abschnitts in die Cloud-Datenbank, die dort nicht hingehört. Prüfen
  könnte der Indexdienst ihn nur, indem er die Notiz liest. Dazu fehlen den
  Auszügen die berechneten Kanten und die Zustände.
- **Den Auszug aus ADR 0042 erweitern**, damit Schreibweg und Indexdienst
  einen Cache teilen. Verworfen: Im Betrieb laufen beide in getrennten
  Prozessen, ein gemeinsamer Speicher brächte dort nichts.
- **Nur die Schleife auf einen git-Prozess umstellen**, ohne Cache.
  Gewählt als Teil von Punkt 4, aber allein zu wenig: Das Parsen bliebe, bei
  10 000 Notizen und 1,6 ms je Notiz (ADR 0042) rund 16 s je neuer Notiz.
- **Eine Kopie der Tabelle im Arbeitsspeicher.** Nicht gewählt (Punkt 8).

## Consequences

- Nach einer neuen, verschobenen oder gelöschten Notiz liest der kleine Lauf
  nur die geänderten Notizen aus git; für alle anderen genügen eine Abfrage
  an die Tabelle und das Bestimmen der Dateien am anderen Ende.
- Der volle Lauf schreibt zusätzlich einen Eintrag je Notiz und Raum in die
  Tabelle und räumt sie auf.
- **Abwägung, bewusst getragen:** Die Tabelle überdauert ein Update des
  Programms. Ändert ein Update, was ein Eintrag für dieselbe Notiz ergäbe,
  und wird die Formatnummer dabei nicht erhöht, liefern die Einträge
  unveränderter Notizen die alten Kanten, bis die Notiz sich ändert oder
  jemand «Neu einlesen» drückt. Die Konsistenzprüfung findet solche Zeilen,
  weil sie ohne Cache rechnet. Gegen das Vergessen hält ein
  Stolperdraht-Test (ein Test, der rot wird, sobald jemand diese
  Entscheidung unbemerkt ändert) in `mcp-server/test/edge-cache.test.ts`
  je Formatnummer eine Prüfsumme über die Einträge der ganzen Demo fest.
  Ändert der Code, was ein Eintrag enthält, wird er rot; die Abhilfe ist
  eine neue Formatnummer, nicht eine neue Prüfsumme unter der alten. Eine
  Änderung, die bei den Notizen der Demo nichts ändert, sieht er nicht.
- Nach einer Änderung an Manifesten, `schema/` oder den Vertrauensräumen gilt
  kein alter Eintrag mehr; die Struktur ist Teil des Schlüssels. Für die
  Manifeste und die Vertrauensräume folgt ohnehin ein voller Lauf. Für das
  Vokabular, die Rollen und `schema/repo.md` nicht (ADR 0028, ADR 0033):
  Dort liest der nächste Lauf nach einer neuen Notiz alle Notizen einmal,
  mit einem git-Prozess. Das ist gewollt: Liest der Code der Kanten eines
  Tages diese Dateien, kann eine vergessene Formatnummer keine alten
  Einträge gelten lassen.
- Neu zu entscheiden, wenn die eine Abfrage an die Tabelle einen kleinen
  Lauf spürbar langsamer macht (dann eine Kopie im Arbeitsspeicher), oder
  wenn der Schlüssel etwas nicht erfasst, wovon die Kanten abhängen.

## References

- `packages/retrieval/src/edge-cache.ts` (`EdgeCache`,
  `EDGE_CACHE_FORMAT`), `packages/retrieval/src/entries.ts`
  (`unresolvedEdgesForNote`, `resolveEdges`, `edgesForNote`).
- `packages/mcp-server/src/indexer/indexer.ts` (`passFor`,
  `rowsAndRefsFor`, `cachedEdges`, `storeEdges`, `edgeContextOf`,
  `checkLocked`).
- Tests: `packages/mcp-server/test/edge-cache.test.ts`; Messung:
  `packages/mcp-server/test/load/write.load.ts`.
- [ADR 0007](0007-indexdienst-ein-schreiber-endpunkte-lesen.md) (ein
  Schreiber, Embedding Cache), [ADR 0022](0022-row-level-security-zurueckgestellt.md),
  [ADR 0027](0027-konsistenz-check-meldet-repariert-nicht.md),
  [ADR 0028](0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md),
  [ADR 0039](0039-schreiben-wartet-nicht-auf-den-indexdienst.md),
  [ADR 0042](0042-abgeleitete-dateien-aus-auszuegen.md),
  [ADR 0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md).
