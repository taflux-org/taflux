# Architecture Decision Records (ADR)

Ein Architecture Decision Record (ADR) hält **einen** ArchitekturEntscheid 
fest: warum er nötig war, was entschieden wurde, was verworfen
wurde und was der Entscheid mit sich bringt. Jeder Entscheid bekommt eine
nummerierte Datei.

Die Form geht auf Michael Nygard zurück («Documenting Architecture
Decisions», 2011). Seine Vorlage hat die Abschnitte Title, Status, Context,
Decision und Consequences. Wir ergänzen drei Teile, die in vielen
Weiterentwicklungen der Vorlage üblich sind: **Out of Scope** (als
Unterabschnitt von Context), **Considered Options** und **References**.

## Regeln

- **Ein ADR beschreibt einen Entscheid, keinen Umsetzungsstand.** Was gebaut
  ist, was noch fehlt und was später kommt, steht nicht im ADR, weil es mit
  der Zeit falsch wird. Es gehört:
  - zu einem Meilenstein → in dessen Entwurf, Abschnitt «Eingänge aus
    anderen Entscheiden» (z. B. [`entwurf/meilenstein-5.md`](../entwurf/meilenstein-5.md));
  - zu keinem Meilenstein → in die Liste der offenen Punkte;
  - zum Betrieb → in [`run-in-containers.md`](../run-in-containers.md) bzw. `INSTALL.md`.
- **Ein ADR wird nicht umgeschrieben.** Ändert sich der Entscheid, ersetzt
  ihn ein neuer ADR, und der alte bekommt den Status «Superseded by ADR
  nnnn». Nur Form und Sprache dürfen nachgebessert werden, nicht der
  Inhalt des Entscheids.
- **Sprache:** Ein ADR ist auf Englisch geschrieben, einfach und klar, wie
  die bestehenden ADRs. Sinngemäss gilt
  [`arbeitsweise.md`, «Verständlich schreiben»](../arbeitsweise.md#tfx-2c8a278):
  ein Fachbegriff beim ersten Vorkommen mit Abkürzung in Klammern und im
  selben Satz mit seinem Zweck oder Nutzen, keine Bilder aus dem Code.
  Dieses README selbst bleibt auf Deutsch.

## Vorlage

```markdown
# ADR nnnn — Titel: der Entscheid in einem Satz

## Status

Accepted, 2026-11-16.

## Context

Welches Problem, welche Einflussfaktoren/ Spannungsfelder/ 
Anforderungen / Zielkonflikte (forces) und welche Rahmenbedingungen führen
zu diesem Entscheid? Wertneutral: noch keine Lösung, nur die Lage.

### Out of Scope

Was dieser Entscheid ausdrücklich nicht regelt. Ein Satz je Punkt, so
formuliert, dass er wahr bleibt, auch wenn das Ausgeschlossene später gebaut
wird («Leserkreise je Person regelt dieser Entscheid nicht.»), nicht als
Plan («kommt mit Meilenstein 5»).

## Decision

Was entschieden ist, in der Form «Wir …» bzw. als Liste. Mit der Begründung
(rationale) dort, wo sie nicht aus dem Context folgt.

## Considered Options

Die verworfenen Alternativen, je mit dem Grund, warum nicht.

## Consequences

Was der Entscheid mit sich bringt, solange er gilt: was dadurch leichter
wird, was schwerer, welche Kosten bewusst getragen werden (trade-offs), und
wann er neu zu entscheiden wäre (revisit triggers). Keine Pläne, kein
Umsetzungsstand.

## References

Betroffener Code, ausführliche Entwürfe, Tests, externe Quellen.
```

### Was in jeden Abschnitt gehört

| Abschnitt | Inhalt |
|---|---|
| **Title** | Nummer und der Entscheid in einem Satz, nicht nur das Thema («Eingang über rpxy statt Caddy», nicht «Eingang»). |
| **Status** | Proposed, Accepted, Deprecated, Superseded by ADR nnnn — mit Datum des Entscheids. |
| **Context** | Die Lage vor dem Entscheid: das Problem, worauf es ankommt, Rahmenbedingungen, Messungen. |
| **Out of Scope** | Was der Entscheid nicht regelt, als dauerhaft wahre Abgrenzung. |
| **Decision** | Der Entscheid selbst, mit Begründung. |
| **Considered Options** | Was erwogen und verworfen wurde, und warum. |
| **Consequences** | Vor- und Nachteile, die der Entscheid mit sich bringt; wann neu zu entscheiden. |
| **References** | Code, Entwürfe, Tests, Quellen. |

## Liste

| Nr. | Title | Status |
|---|---|---|
| [0001](0001-mehrsprachigkeit-ohne-i18n-bibliothek.md) | Mehrsprachigkeit des Editors ohne i18n-Bibliothek | Accepted |
| [0002](0002-eingang-rpxy.md) | Eingang über rpxy statt Caddy | Accepted |
| [0003](0003-suchindex-in-postgres-je-raum-eine-datenbank.md) | Suchindex in PostgreSQL, abgeleitet aus git, eine Datenbank je Vertrauensraum | Accepted; Punkte 4–5 superseded by 0030 |
| [0004](0004-hybride-suche-pg-search-und-pgvector.md) | Hybrid Search: Full-Text Search mit pg_search (BM25), Vector Search mit pgvector | Accepted |
| [0005](0005-vektoren-qwen3-mrl-halfvec-reranker.md) | Embeddings mit Qwen3-Embedding-4B, Two-Pass Retrieval (MRL, halfvec), Reranking mit Qwen3-Reranker-4B | Accepted |
| [0006](0006-schreiben-nacheinander-sperre-je-repository.md) | Schreibvorgänge nacheinander: ein Write Lock je Repository, Dateien atomar ersetzen | Accepted |
| [0007](0007-indexdienst-ein-schreiber-endpunkte-lesen.md) | Ein Indexdienst schreibt die Suchdatenbanken, die Endpunkte lesen nur | Accepted; Zeilen im Protokoll superseded by 0112 |
| [0008](0008-partitionierung-nach-bundle.md) | Suchtabelle partitioniert nach Bundle | Superseded by 0071 |
| [0009](0009-suche-nur-in-lesbaren-bundles.md) | Die Suche bekommt die lesbaren Bundles als Pflichtangabe und filtert vor dem Ranking | Accepted; Punkt 5 superseded by 0017, Punkt 6 by 0022, SQLite by 0030 |
| [0010](0010-leserkreis-an-der-werkzeuggrenze.md) | Leserkreis an der Werkzeuggrenze: Eingaben, die Wissen bezeichnen, werden vor dem Werkzeug geprüft | Accepted |
| [0011](0011-anmeldung-beim-idp-agent-im-auftrag.md) | Anmeldung beim IdP des Kunden; ein Agent handelt immer im Auftrag einer Person | Accepted; Punkt 9 superseded by 0017 |
| [0012](0012-agenten-tokens-des-idp-direkt-pruefen.md) | Agenten: taflux prüft die Tokens des IdP selbst; welche Empfänger gelten | Accepted |
| [0013](0013-eingang-je-bundle.md) | Eingang je Bundle: eine neue Notiz nennt ihr Ziel und wartet im Eingang dieses Bundles | Accepted |
| [0014](0014-rollen-je-bundle.md) | Rollen je Bundle: reader, maintainer, confirmer, admin | Accepted; Punkt 7 teils abgelöst durch 0051 |
| [0015](0015-gesperrte-bundles-unsichtbar.md) | Übersichten verraten nichts Gesperrtes: gesperrte Bundles unsichtbar, Protokoll der Auslieferungen nur für admins | Accepted; Includes superseded by 0017, Protokoll der Auslieferungen by 0112 |
| [0016](0016-einzelperson-ohne-idp.md) | Einzelperson: eine Person allein arbeitet ohne Identity Provider, festgelegt in der Konfiguration des Servers | Accepted; mit PostgreSQL seit 0030; in Teilen abgelöst durch 0051 |
| [0017](0017-keine-includes-kanten-ueber-bundle-grenzen.md) | Keine Includes mehr: Bundles stehen nebeneinander, Kanten dürfen in jedes Bundle zeigen | Accepted |
| [0018](0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md) | Kante «verfeinert» für Präzisierungen; «ausnahme_von» entsteht nur beim Auflösen eines Widerspruchs | Accepted |
| [0019](0019-schreiben-im-team-direkt-auf-main.md) | Schreiben im Team: taflux committet direkt auf `main`, Pull Requests nur für Änderungen von aussen, Speichern prüft «inzwischen geändert» | Accepted |
| [0020](0020-vier-augen-prinzip-zuletzt-geaendert-von.md) | Vier-Augen-Prinzip: taflux hält im Header fest, wer einen Abschnitt zuletzt geändert hat (`last_change`, mit Prüfsumme), und lehnt sonst die Bestätigung ab | Accepted |
| [0021](0021-eine-entscheidungsstelle-authorize.md) | Eine Entscheidungsstelle: `authorize()` entscheidet über Berechtigungen, eine reine Funktion; Ablehnungen ins Audit-Log | Accepted |
| [0022](0022-row-level-security-zurueckgestellt.md) | Row-Level Security zurückgestellt; stattdessen Stolperdraht-Test, Kommentare und engere Rechte der Leserollen; Restrisiko bewusst getragen | Accepted; neu entschieden in 0032 |
| [0023](0023-pruefzyklus-im-editor-server-index-ohne-takt.md) | Der Server des Editors startet den Prüfzyklus täglich, mit einer Obergrenze je Bundle; der Suchindex braucht keinen festen Takt | Accepted; Punkte 9–12 superseded by 0030 |
| [0024](0024-editor-listen-vom-server-aus-dem-verzeichnis.md) | Die Listen des Editors kommen seitenweise vom Server, aus dem Verzeichnis; beim Start lädt der Editor keine Notiz und keine ganze Liste | Accepted |
| [0025](0025-verzeichnis-und-suchindex-zwischenspeicher-wahrheit-in-git.md) | Verzeichnis und Suchindex sind Zwischenspeicher aus git: Marker, Abgleich, Formatnummer; jederzeit aus git neu aufzubauen | Accepted; Punkt 2 superseded by 0064 |
| [0026](0026-alles-oder-nichts-nicht-committete-aenderungen-bleiben-unberuehrt.md) | Ein Schreibvorgang ist alles oder nichts, und er schreibt nicht über eine Datei, die an taflux vorbei geändert und nicht committet ist | Accepted |
| [0027](0027-konsistenz-check-meldet-repariert-nicht.md) | Eine Konsistenzprüfung vergleicht Suchindex und Verzeichnis mit git; sie meldet nur Zahlen und repariert nichts, von Hand und einmal im Monat | Accepted; Punkt 3 und Punkt 4 (Verzeichnis) superseded by 0064 |
| [0028](0028-kleiner-lauf-und-neu-einlesen-des-indexdienstes.md) | Der Indexdienst schreibt nach einem Commit nur die geänderten Notizen; alles neu nur bei leerer Datenbank, Strukturänderung, neuer Formatnummer oder auf Anfrage | Accepted; Punkt 2 (schema/) superseded by 0033 |
| [0029](0029-leistungsziel-jeder-schritt-unter-100-ms.md) | Leistungsziel: jeder Schritt im Editor unter 100 ms bei 2 000 Notizen; gerechnet wird in der Datenbank | Accepted; Punkt 1 für die Prüf-Ansicht mit mehr als 1 000 wartenden Abschnitten superseded by 0035 |
| [0030](0030-ein-indexdienst-fuer-jeden-betrieb-sqlite-entfernt.md) | Ein Indexdienst für jeden Betrieb: jede Installation hat PostgreSQL, SQLite ist entfernt | Accepted |
| [0031](0031-cloud-endpunkt-ohne-geschlossenen-bestand.md) | Der Cloud-Endpunkt hält keinen geschlossenen Bestand: nur schreiben als Voreinstellung, lesen nur aus einer gefilterten Datenbank, Verbindungen nur von innen nach aussen | Accepted |
| [0032](0032-row-level-security-weiter-zurueckgestellt.md) | Row-Level Security bleibt zurückgestellt, auch nachdem Editor und Cloud aus der Datenbank lesen | Accepted |
| [0033](0033-neu-einlesen-nur-wo-eine-aenderung-wirkt.md) | Eine Änderung an Vokabular, Rollen oder Einstellungen liest nur neu ein, was davon abhängt; Neu-Einlesen wird nicht aufgeschoben | Accepted; Punkt 1 (Vokabular) superseded by 0034, Punkt 1 (Bundle-Manifest) by 0055 |
| [0034](0034-vokabular-wirkt-nur-auf-die-metadaten-kopie.md) | Eine Änderung an Vokabular, Rollen oder Einstellungen schreibt nur die Metadaten-Kopie für die Cloud neu; das Abschnittsverzeichnis speichert nur eigene Prüfintervalle | Accepted |
| [0035](0035-leistung-bei-grossem-bestand.md) | Die Prüf-Ansicht darf bei mehr als 1 000 wartenden Abschnitten bis 1 s brauchen (3 s annehmbar); Listen holen zuerst die Seite, die Gesamtzahl bleibt genau, die Wortsuche vergleicht mit einer gespeicherten Spalte | Accepted |
| [0036](0036-widersprueche-ueber-bundle-grenzen.md) | Eine Verweigerung nennt nichts aus einem unlesbaren Bundle; Regeln können nur im eigenen Bundle gelten (`scope`); «beide gelten, je für sich» als vierter Ausgang beim Auflösen | Accepted; Punkt 1 (für eine übergreifende Regel gegen eine lokale) und Punkt 2 (Geltung am Abschnitt) superseded by 0049 |
| [0037](0037-verborgene-widersprueche-sichtbar-machen.md) | Verborgene Kanten nicht mehr in der Trefferliste; die geöffnete Notiz warnt vor «Bestätigen» und graut den Knopf aus; Liste «Widersprüche» für den Admin (`list_open_contradictions`) | Accepted |
| [0038](0038-pruefzyklus-ueber-das-abschnittsverzeichnis.md) | Der Prüfzyklus liest nur die Dateien, die das Abschnittsverzeichnis als möglicherweise fällig nennt; neue Spalte `last_valid_at`, Format 7 | Accepted |
| [0039](0039-schreiben-wartet-nicht-auf-den-indexdienst.md) | Ein Schreibaufruf wartet nicht auf den Lauf des Indexdienstes; der nächste Lesevorgang im selben Prozess wartet (`settled`); ein Lauf fragt git seltener | Accepted |
| [0040](0040-suche-nach-bedeutung-im-editor.md) | Das Suchfeld des Editors sucht nach Bedeutung; Filter wirken vor der Rangfolge; Suchen im Editor ist keine Auslieferung | Accepted |
| [0041](0041-reranker-kopf-aus-beiden-armen.md) | Suche nach Bedeutung im Editor erst nach Enter; der Reranker liest einen kleinen Kopf aus beiden Armen, und nur wenn nötig | Accepted |
| [0042](0042-abgeleitete-dateien-aus-auszuegen.md) | `index.md` und Verweisliste aus Auszügen je Notiz, gespeichert unter dem Hash des Inhalts | Accepted |
| [0043](0043-im-suchpanel-waehlt-nur-die-tastatur.md) | Im Suchpanel wählt nur die Tastatur eine Zeile aus; die Maus zeigt nur, nach einer echten Bewegung | Accepted |
| [0044](0044-jede-relation-hat-eine-gegenrichtung.md) | Jede Relation im Vokabular hat den Pflichtnamen `reverse` für die Gegenrichtung; am Ziel steht er statt «← Begriff» | Accepted |
| [0045](0045-reranker-4b-nur-fuer-agenten.md) | Der Reranker ist Qwen3-Reranker-4B und liest nur in der Suche der Agenten; die Suche im Editor läuft ohne ihn | Accepted |
| [0046](0046-kanten-ueber-bundle-grenzen-nennen-schreiben-bestaetigen.md) | Kanten über Bundle-Grenzen: unlesbare Stellen werden gezählt, fremde Dateien nicht geschrieben, eine Kante bestätigt nur, wer beide Enden sieht | Accepted; Punkt 3 teilweise superseded by 0048 |
| [0047](0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md) | Ausnahme über Bundle-Grenzen: Antrag im Projekt, Genehmigung bei den Verantwortlichen der Regel, beide an den Hash der zwei Texte gebunden | Accepted; Punkt 8 geändert durch 0050 |
| [0048](0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md) | Eine Kante öffnet keinen Abschnitt wieder: `set_relation` schreibt einen Vorschlag, nur `settle_relation` urteilt, und eine Bestätigung gilt für genau die zwei Texte | Accepted; Punkt 4 geändert durch 0050 |
| [0049](0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md) | Eine Regel, die nur in ihrem Bundle gilt, blockiert keine übergreifende Regel; die Geltung steht nur noch am Bundle | Accepted |
| [0050](0050-ausnahme-durch-aufloesen-bei-vier-augen-nur-antrag.md) | Wer einen Widerspruch als Ausnahme zu einer Regel in einem Bundle mit Vier-Augen-Prinzip auflöst, schreibt nur den Antrag; genehmigen muss eine andere Person | Accepted |
| [0051](0051-immer-eine-bekannte-person.md) | taflux läuft nur mit einer bekannten Person: angemeldet oder im Modus für eine einzelne Person; ein Agent handelt immer im Auftrag einer Person | Accepted |
| [0052](0052-apache-2-0-fuer-das-ganze-repository.md) | taflux steht vollständig unter der Apache License 2.0; das gestufte Lizenzmodell entfällt | Accepted |
| [0053](0053-kanten-je-notiz-im-cache-der-geschlossensten-datenbank.md) | Der Indexdienst hält die Kanten jeder Notiz unter dem Git-Hash ihres Inhalts in einer Tabelle der geschlossensten Datenbank; nach einer neuen, verschobenen oder gelöschten Notiz liest er nur noch die geänderten Notizen | Accepted; Punkt 4 teils abgelöst durch 0054, Punkt 3 teils durch 0055 |
| [0054](0054-nur-kanten-auf-abschnitte-mit-neuem-ort-neu-schreiben.md) | Ein kleiner Lauf schreibt von anderen Notizen nur die Kanten neu, die auf einen Abschnitt zeigen, dessen Ort sich geändert hat; das gilt bei jedem Lauf | Accepted |
| [0055](0055-voller-lauf-je-bundle-bei-einer-manifest-aenderung.md) | Ändert sich das Manifest eines Bundles, liest der Indexdienst nur dieses Bundle neu; der Kanten-Cache hängt nur noch am Manifest des eigenen Bundles | Accepted |
| [0056](0056-worker-threads-fuer-die-arbeit-je-notiz.md) | Der Indexdienst rechnet die Arbeit je Notiz ab 500 Notizen in Worker-Threads und parst eine Notiz für die Begriffe nicht ein zweites Mal | Accepted |
| [0057](0057-raeume-und-verzeichnis-gleichzeitig-schreiben.md) | Der Indexdienst schreibt die Räume und das Verzeichnis gleichzeitig; ein Raum, der scheitert, hält die anderen nicht auf | Accepted; Punkt 3 superseded by 0066; Punkte 1 und 3 für den vollen Lauf superseded by 0067; Zeitpunkt des Verzeichnisses superseded by 0129 |
| [0058](0058-indizes-nach-dem-laden-bei-leerer-datenbank.md) | In eine leere Datenbank lädt der Indexdienst ohne die teuren Indizes und baut sie am Ende derselben Transaktion | Accepted |
| [0059](0059-kleiner-lauf-nur-ueber-die-betroffenen-notizen.md) | Der kleine Lauf fragt nur nach den Notizen und Abschnitten, die ein Schreibvorgang betrifft | Accepted |
| [0060](0060-bundle-karte-am-letzten-commit-und-git-fuer-viele-dateien.md) | Manifeste und Rollen gelten am letzten Commit; der Schreibvorgang listet nur sein Bundle; git für viele Dateien | Accepted |
| [0061](0061-den-baum-eines-commits-einmal-listen.md) | Den Baum eines Commits einmal je Lauf listen; ein Schreibvorgang listet nur den Ordner seines Bundles | Accepted; Punkt 1 für den kleinen Lauf superseded by 0066 |
| [0062](0062-commit-ohne-den-index-von-git.md) | taflux committet ohne den Index von git und hält dabei dessen Sperre selbst | Accepted |
| [0063](0063-regel-fuer-neue-namen.md) | Neue Datei- und Ordnernamen folgen einer Regel; ein belegter Name im Eingang wird abgelehnt | Accepted |
| [0064](0064-rollierende-konsistenzpruefung-je-bundle.md) | Die Konsistenzprüfung läuft rollierend je Bundle; Regel 3 vergleicht nach einem kleinen Lauf nur die geschriebenen Bundles | Accepted |
| [0065](0065-betriebsmeldungen-mit-bericht.md) | Betriebsmeldungen für Admins mit einem Bericht, den der Admin selbst weitergibt | Accepted |
| [0066](0066-kleiner-lauf-ohne-den-ganzen-baum.md) | Ein kleiner Lauf liest nur die Dateien und Ordner, die er braucht, nicht den ganzen Baum des Commits | Accepted |
| [0067](0067-voller-lauf-in-portionen.md) | Ein voller Lauf schreibt in Portionen: zuerst das Verzeichnis, dann jede Portion in die offene Transaktion jedes Raums | Accepted |
| [0068](0068-okf-header-einzige-wahrheit.md) | Der OKF-Header ist die einzige Wahrheit: eine Datei je Notiz, eine Zeile je Abschnitt, Vertrauen abgeleitet | Accepted |
| [0069](0069-treffer-einer-suche-mit-einer-abfrage-lesen.md) | Eine Suche liest ihre Treffer, deren Inhaltsverzeichnis und die anderen Enden ihrer Kanten mit je einer Abfrage | Accepted |
| [0070](0070-planungsgroesse-1-000-000-notizen-gemessen.md) | Planungsgrösse 1 000 000 Notizen, gemessen: der heutige Aufbau trägt sie, mit drei Befunden bei Personen, die sehr viele Bundles lesen dürfen | Accepted |
| [0071](0071-search-table-partitioned-by-reader-groups.md) | The search table is partitioned by reader groups, not by bundle | Accepted |
| [0072](0072-narrowed-search-index-first-exact-up-to-a-limit.md) | A search narrowed to folders asks the vector index first, compares one by one up to a limit, and says when it did not; agents may name up to five folders | Accepted |
| [0073](0073-word-search-reads-the-note-title.md) | The word search reads the title of the note too, at a lower weight than the section's own title | Accepted |
| [0074](0074-edge-ends-and-section-lookups-read-only-their-partitions.md) | Edge ends and section lookups read only their partitions | Accepted |
| [0075](0075-similar-sections-in-the-editor-without-reranker-and-delivery.md) | Similar sections in the editor's panel come from a search of their own, without reranker and without a delivery line | Accepted |
| [0076](0076-word-search-finds-word-beginnings.md) | The word search finds word beginnings, weighted below an exact hit | Accepted |
| [0077](0077-index-service-reads-an-announced-commit-at-once.md) | The index service reads an announced commit at once | Accepted |
| [0078](0078-my-area-a-bundle-read-by-one-person.md) | «My area»: a bundle read by one person | Accepted; point 8 changed by 0124 |
| [0079](0079-staleness-search-after-the-answer-for-people.md) | The staleness search runs after the answer for people | Partly superseded by ADR 0085 |
| [0080](0080-list-recently-created-and-maybe-outdated.md) | The list «recently created and maybe outdated» | Superseded by ADR 0085 |
| [0081](0081-review-interval-of-a-type-set-by-an-admin.md) | The review interval of a type is set by an admin in the editor | Accepted |
| [0082](0082-confirmation-list-keeps-only-entries-a-fixed-rule-selects.md) | The confirmation list of a section keeps only the entries a fixed rule selects | Accepted |
| [0083](0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md) | The cloud endpoint runs on a host of its own; the inside fetches its inbox and its count requests over HTTPS | Accepted |
| [0084](0084-hosts-set-up-with-compose-cloud-init-and-scripts.md) | The hosts are set up with Docker Compose, cloud-init and scripts; the DMZ host is replaced, not changed, and has no SSH | Accepted |
| [0085](0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md) | Edges are suggested by a language model, in a process of their own, into a log; people accept or reject them | Accepted |
| [0086](0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md) | Between two bundles with scope local only the type with the role `related`; a term with a role is protected | Accepted |
| [0087](0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md) | Edge suggestions: every type, either direction, only what `set_relation` takes, the best five per section | Accepted; point 8 superseded by 0112 |
| [0088](0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md) | Notes move within their bundle in one commit, with a preview; bundles are renamed and deleted by admins | Accepted; point 7 changed by 0124, point 9 changed by 0101, point 8 superseded by 0112 |
| [0089](0089-node-26-pnpm-installed-by-npm-on-debian-bookworm.md) | taflux runs on Node 26; the image installs pnpm with npm in the version `packageManager` names, on Debian bookworm | Accepted; point 2 replaced by 0123 |
| [0090](0090-tsdown-builds-the-packages-instead-of-tsup.md) | tsdown builds knowledge-store, retrieval and mcp-server instead of tsup | Accepted |
| [0091](0091-biome-lints-instead-of-eslint-no-formatter-yet-typescript-7-only.md) | Biome lints instead of ESLint; no formatter yet; TypeScript 7 is the only TypeScript | Accepted; point 6 superseded by 0092 |
| [0092](0092-biome-formats-the-code-two-spaces-width-120-imports-sorted.md) | Biome formats the code: Biome's defaults with 2 spaces and width 120, imports sorted | Accepted |
| [0093](0093-one-folder-tree-for-every-place-ark-tree-view-inbox-left-out.md) | Every place that shows folders uses one model and one Ark tree view; the inbox is in none of them | Accepted; points 4 and 6 changed by 0101 |
| [0094](0094-app-shell-split-into-src-shell-without-a-change-of-behaviour.md) | The editor's shell is split into files under `src/shell/`, without a change of behaviour | Accepted |
| [0095](0095-generated-only-on-a-change-of-content-file-verified-with-the-latest-time-per-actor.md) | `generated` changes only with the content; the file's `verified` names each actor's latest valid confirmation | Accepted |
| [0096](0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md) | taflux writes OKF v0.3 and reads what others write in it: single values as lists, bundle metadata admitted, import keeps description and resource | Accepted; links decided by 0098, footnotes by 0100 |
| [0097](0097-taflux-keys-x-taflux-state-and-x-taflux-source.md) | taflux's own data in a header lives under `x-taflux-state`, and in a source under `x-taflux-source`; the profile is `taflux-okf/2` | Accepted |
| [0098](0098-links-follow-okf-v0-3-taflux-uri-unique-section-ids-export-for-in-house-use.md) | Links follow OKF v0.3, a section in another bundle is addressed as `taflux://<bundle>/<section>`, section ids are unique in the whole base, and the export is a copy for in-house use | Accepted; point 6 amended by 0099 |
| [0099](0099-section-ids-start-with-four-hex-digits-and-are-checked-against-the-whole-base.md) | Section ids start with four hex digits and are checked against the whole base, by the database or else by `git grep` | Accepted |
| [0100](0100-a-footnote-cites-a-source-entry-and-taflux-writes-its-definition-in-the-section.md) | A footnote cites a `sources` entry, and taflux writes its definition into the section from that entry | Accepted |
| [0101](0101-explorer-shows-bundles-folders-and-notes-in-a-navigation-drawer.md) | The explorer shows bundles, folders and notes in a navigation drawer; every note says where it lies and who may read it | Accepted; points 1 and 6 extended by 0102, a rejected option changed by 0107 |
| [0102](0102-explorer-with-favourites-and-a-list-view-bundles-and-roles-in-one-table.md) | The explorer has favourites and a list view, the search field says where it searches, and bundles and roles stand in one table | Accepted; point 5 replaced by 0103, point 1 changed by 0107 |
| [0103](0103-the-search-field-shows-the-place-as-a-symbol-and-the-list-names-it.md) | The search field shows where it searches as a symbol of fixed width, one panel holds the only folder tree, and the list names its place | Accepted; path and × above the list changed by 0107 |
| [0104](0104-the-view-stands-in-the-search-field-and-the-list-is-as-wide-as-the-field.md) | The view stands in the search field, and the list of results is as wide as the field | Accepted; points 1 and 2 replaced by 0105 |
| [0105](0105-views-below-the-field-one-search-panel-and-a-list-in-three-steps.md) | The views stand below the search field, the search panel has one mode, and the list shows more or less in three steps | Accepted; extended by 0106 |
| [0106](0106-in-l-a-match-names-the-section-it-stands-below.md) | In L a match names the section it stands below | Accepted |
| [0107](0107-explorer-docks-beside-the-list-and-shows-folders-before-notes.md) | The explorer docks beside the list, shows folders before notes, and the path above the list leads into it | Accepted; point 4 extended by 0108, point 5 changed by 0119 |
| [0108](0108-in-the-explorer-tab-leads-from-a-row-to-its-symbols.md) | In the explorer Tab leads from a row to its symbols | Accepted |
| [0109](0109-each-search-and-each-folder-found-is-a-step-in-the-browser-history.md) | Each search and each folder found is a step in the browser history | Accepted |
| [0110](0110-the-text-an-agent-replaced-is-shown-to-people-only.md) | The text an agent replaced is shown to people only; no agent reads text from the Git history | Accepted |
| [0111](0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md) | The edge suggestions may ask a language model at a provider, but only one that may see the whole closed trust space | Accepted |
| [0112](0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md) | The audit log records no searches, and nothing that Git already holds | Accepted |
| [0113](0113-encrypted-log-of-the-sections-an-agent-received.md) | An encrypted log records which sections an agent received; taflux can write it but not read it | Accepted |
| [0114](0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md) | The cloud agent learns that a rule has an exception or contradiction it cannot see; the index service writes a number next to the rule | Accepted |
| [0115](0115-https-for-the-gateways-in-a-compose-file-of-its-own.md) | HTTPS for the gateways in a Compose file of its own, with the certificate from files | Accepted |
| [0116](0116-compose-files-for-the-cloud-endpoint-on-a-server-of-its-own.md) | Compose files for the cloud endpoint on a server of its own, with two ways to use it | Accepted |
| [0117](0117-identity-provider-on-a-server-of-its-own-reached-through-a-forwarder.md) | The identity provider has a server of its own; each taflux server reaches it through a forwarder with one fixed address | Accepted |
| [0118](0118-a-note-from-a-cloud-endpoint-waits-in-the-inbox-of-its-target-bundle.md) | A note from a cloud endpoint waits in the inbox of its target bundle; the takeover chooses the place, not the endpoint | Accepted |
| [0119](0119-the-explorer-docks-beside-the-list-in-l-too.md) | The explorer docks beside the list in L too | Accepted |
| [0120](0120-embedding-model-at-a-provider-needs-a-consent-and-local-refuses-the-internet.md) | An embedding model at a provider needs a consent in the knowledge base, and «local» refuses an address on the internet | Accepted |
| [0121](0121-the-server-of-the-identity-provider-is-replaced-its-accounts-are-on-a-volume.md) | The server of the identity provider is replaced, not changed; its accounts and keys are on a volume of their own | Accepted |
| [0122](0122-the-inside-server-at-infomaniak-gets-new-addresses-and-ready-images.md) | The inside server at Infomaniak gets ready images over SSH; for a private demo, it gets a new address at every start | Accepted |
| [0123](0123-the-taflux-image-builds-on-debian-trixie.md) | The taflux image builds on Debian trixie, like the PostgreSQL image | Accepted |
| [0124](0124-my-area-is-chosen-among-the-bundles-and-deleted-by-its-person.md) | «My area» is chosen among the bundles and deleted by the person it belongs to | Accepted |
| [0125](0125-to-review-holds-what-the-person-can-settle.md) | «To review» holds what the person can settle; a waiting section opens for whoever can settle it | Accepted |
| [0126](0126-the-added-compose-files-stand-in-docker-compose.md) | The added Compose files stand in `docker/compose/`; `compose.yaml` stays at the top | Accepted |
| [0127](0127-one-version-in-one-place-semantic-versioning-with-alpha-and-beta.md) | taflux has one version, in one place, after Semantic Versioning, with alpha and beta | Accepted |
| [0128](0128-for-an-agent-a-section-in-quarantine-does-not-exist.md) | For an agent, a section in quarantine does not exist | Accepted |
| [0129](0129-the-directory-does-not-wait-for-the-vectors.md) | The directory does not wait for the vectors | Accepted |
| [0130](0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md) | Agents read several sections with their edges in one call, from the search index | Accepted |
| [0131](0131-a-search-returns-excerpts-and-at-most-one-whole-text.md) | A search returns excerpts and at most one whole text, and the server tells the agent how to go on | Accepted |
| [0132](0132-an-agent-changes-a-section-only-with-the-checksum-of-the-text-it-read.md) | An agent changes a section only with the checksum of the text it read | Accepted |
| [0133](0133-agents-learn-about-notes-and-edges-from-the-database.md) | Agents learn about notes and edges from the database | Accepted |
| [0134](0134-a-search-follows-the-edges-of-its-first-hits-itself.md) | A search follows the edges of its first hits itself and brings their whole texts | Accepted |
| [0135](0135-every-section-an-agent-gets-has-a-link-into-the-editor.md) | Every section an agent gets has a link into the editor | Accepted |
| [0136](0136-the-data-of-an-answer-does-not-repeat-its-text-for-agents.md) | The data of an answer does not repeat its text for agents | Accepted |

## Quellen zur Form

- Michael Nygard: *Documenting Architecture Decisions*, 15.11.2011 —
  <https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions>
- Martin Fowler: *Architecture Decision Record* —
  <https://martinfowler.com/bliki/ArchitectureDecisionRecord.html>
- Sammlung von Vorlagen (u. a. Nygard, MADR mit «Considered Options»):
  <https://adr.github.io/adr-templates/>
- Wikipedia, *Architectural decision* (Abschnitt zu Decision Records):
  <https://en.wikipedia.org/wiki/Architectural_decision>
