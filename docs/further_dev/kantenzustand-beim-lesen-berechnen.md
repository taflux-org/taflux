# Zustand einer Kante beim Lesen berechnen statt speichern

Stand 2026-11-27: nicht entschieden, nichts gebaut. Festgehalten auf Wunsch
des Nutzers (2026-11-27), mit dem Hinweis: Eine Lösung muss skalieren. Der
Zustand einer Kante wird sehr oft gelesen. Ein Cache wäre abzuwägen, und
zuerst, ob sich der Umbau überhaupt lohnt.

## Was heute gespeichert und was berechnet wird

**Gespeichert** wird der Zustand einer Kante in der Datei der Notiz, die
die Kante besitzt (Feld `state` der Kante im Header der Datei): `proposed`
(vorgeschlagen), `confirmed` (bestätigt) oder `removed` (Löschwunsch). Eine
Kante ohne `state` gilt als bestätigt; sie stammt aus der Zeit vor den
Zuständen (`knowledge-store/src/relations.ts`, Kommentar in `settleEdge`).
Das Commit-Gate lässt nur diese drei Werte zu
(`knowledge-store/src/gate.ts`, Zeile 269, `EDGE_STATE`).

**Berechnet** wird seit ADR 0048 beim Lesen, ob die Bestätigung einer Kante
noch gilt: `edgeConfirmationStatus` (`knowledge-store/src/confirmation.ts`).
Eine bestätigte Kante mit Block `confirmation` trägt die Fingerabdrücke
(`sectionFingerprint`) beider Texte zur Zeit der Bestätigung. Beim Lesen
vergleicht der Server sie mit den Fingerabdrücken der beiden Texte jetzt.
Stimmt einer nicht mehr, ist die Bestätigung erloschen (`lapsed`). Dafür
liest der Server **beide** Dateien: die des Besitzers und die am anderen
Ende.

## Wer den gespeicherten Zustand heute liest

| Wer | Wo | Wozu |
| --- | --- | --- |
| Prüfliste | `mcp-server/src/operations/review-queue.ts` (`pendingEdges`) | ob an einem Abschnitt noch eine Kante auf ein Urteil wartet |
| Kontext einer Notiz | `mcp-server/src/operations/note-context.ts` | Vorschläge als solche zeigen, Löschwünsche weglassen |
| Suche und Vorrang | `mcp-server/src/operations/find-sections.ts` (`liveEdges`), `precedence.ts` (`live`) | welche Kanten bei einem Treffer gelten; Löschwünsche zählen nicht |
| Suchindex | `retrieval/src/postgres-index.ts`, Tabelle `edges`, Spalte `state` (geschrieben aus `retrieval/src/entries.ts`) | dasselbe für den Cloud-Endpunkt, der keine Dateien liest |
| Verzeichnis | `mcp-server/src/indexer/catalog-rows.ts`, `retrieval/src/catalog.ts` (`openEdgePaths`, `confirmedEdgePaths`) | welche Dateien offene oder an Texte gebundene Kanten tragen |
| Liste der Kanten | `mcp-server/src/operations/relations.ts` (`listRelationsOp`) | Zustand je Kante, dazu `lapsed` |
| Kanten zu bestätigen | `mcp-server/src/operations/edge-proposals.ts` (`list_edge_proposals`) | offene und erloschene Kanten |
| Bestätigen eines Abschnitts | `mcp-server/src/operations/section-state.ts` | offene Kanten ohne Rolle nebenbei bestätigen |
| OKF-Export | `knowledge-store/src/okf-export.ts` | nur bestätigte Kanten gehen als bestätigt hinaus; eine erloschene als `proposed` |
| Editor | `editor/src/lib/corpus.ts`, `editor/src/panels/RelationsPanel.tsx` | Anzeige |

## Was «berechnen statt speichern» bedeuten würde

Der Zustand stünde nicht mehr in der Datei, sondern ergäbe sich bei jedem
Lesen aus dem Zustand beider Enden. Die Idee (`todo.md`, 2026-11-26): Dann
schriebe beim Bestätigen niemand in fremde Dateien. Seit ADR 0048 ist
dieser Anlass weitgehend erledigt: Kein Bestätigen schreibt mehr in eine
fremde Datei, und keine Kante öffnet einen Abschnitt wieder.

Was es kosten würde:

- **Jedes Lesen einer Kante liest beide Enden.** Heute genügt für die
  meisten Leser oben das Feld `state` in der Datei des Besitzers oder die
  Spalte `edges.state` im Index. Berechnet, bräuchte jeder Leser zusätzlich
  den Zustand des anderen Endes: dessen Datei oder dessen Zeile im Index.
- **Der Cloud-Endpunkt hat keine Dateien** (ADR 0031). Er kennt nur seinen
  eigenen Index. Liegt das andere Ende in einem Bundle, das nicht in
  seinem Index ist (zum Beispiel ein Projekt mit `local`), kann er den
  Zustand nicht berechnen. Der Indexdienst müsste ihn darum beim Einlesen
  berechnen und in den Index schreiben. Dann ist er wieder gespeichert, nur
  an einem anderen Ort, und muss bei jeder Änderung am anderen Ende neu
  berechnet werden, auch wenn sich die Datei des Besitzers nicht geändert
  hat (heute schreibt der Indexdienst nach einem Commit nur die
  Notizen neu, die sich geändert haben, ADR 0028, Punkt 1).
- **Das Leistungsziel** (ADR 0029): jeder Schritt im Editor unter 100 ms
  bei 2 000 Notizen. Schon heute liest `list_edge_proposals` für die
  erloschenen Kanten jede Datei mit einer an Texte gebundenen bestätigten
  Kante und deren anderes Ende (`edge-proposals.ts`, nach
  `confirmedEdgePaths`). Das ist bei wenigen Kanten billig, aber noch nicht
  gemessen (`todo.md`, «`list_edge_proposals` bei vielen offenen
  Verknüpfungen messen»). Ein berechneter Zustand für **alle** Kanten
  machte diese Kosten zur Regel.

**Ein Cache** (der berechnete Zustand je Kante, gespeichert unter den
Fingerabdrücken beider Enden, wie bei ADR 0042 die Auszüge unter dem Hash
des Inhalts) würde das Lesen billig halten. Er muss aber bei jeder
Änderung an einem der beiden Texte ungültig werden, und das andere Ende
liegt oft in einer anderen Datei, einem anderen Bundle oder einem anderen
Index.

## Die offene Frage aus `todo.md`, beantwortet

Gefragt war: Fällt eine Kante auf `proposed` zurück, wenn ihr Ziel die
Bestätigung verliert? **Nein.** `edgeConfirmationStatus` vergleicht nur die
Fingerabdrücke der beiden Texte; der Zustand des Abschnitts am anderen
Ende (bestätigt oder nicht) geht nicht ein (`confirmation.ts`, Zeilen
73–86). Die Bestätigung einer Kante erlischt erst, wenn sich einer der
beiden Texte ändert. Eine Kante ohne Block `confirmation` (Kanten ohne
Rolle, Kanten von vor ADR 0048, die Kante «ersetzt» aus `supersede_note`)
erlischt nie (Ergebnis `legacy`).

## Empfehlung, falls es wieder aufkommt

Erst messen, dann entscheiden. Der ursprüngliche Anlass ist seit ADR 0048
erledigt. Was noch fehlt, ist eine Messung von `list_edge_proposals` mit
vielen bestätigten Kanten; erst wenn sie das Leistungsziel verfehlt, lohnt
ein Cache, und erst wenn ein Fehler auftritt, der aus dem gespeicherten
Zustand entsteht, lohnt das Berechnen.
