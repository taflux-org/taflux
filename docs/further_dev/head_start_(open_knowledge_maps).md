# Planungsdokument: Head Start + OKF + YAML Relations + Hybrid Search + pgvector

## 0. Zweck dieses Dokuments

Dieses Dokument dient als **Startkontext für einen neuen KI-Chat mit
leerem Kontext**. Ziel ist die technische Prüfung und Planung eines
eigenen Knowledge-Management-/Discovery-Systems, das:

* Dokumente im **Open Knowledge Format (OKF)** als portable,
  git-fähige Wissensrepräsentation nutzt,
* explizite Relationen in einer **separaten YAML-Datei bzw.
  Relations-Schicht** hält,
* **PostgreSQL + pgvector** als persistente Grundlage verwendet,
* bereits vorhandene **Hybrid Search** aus Full-Text Search (FTS) und
  Vector Search weiterverwendet,
* vorhandene Graphrelationen wie `parent`, `child`, `beinhaltet`,
  `ergänzt`, `verweist_auf`, etc. abbildet,
* und **Open Knowledge Maps / Head Start** als visuelle
  Discovery-/Knowledge-Map-Komponente evaluiert bzw. integriert.

Wichtig: Head Start soll **nicht** die bestehende
Search-/Graph-Infrastruktur ersetzen. Es soll zunächst als
Visualisierungs- und Discovery-Schicht darüber betrachtet werden.

---

# 1. Ausgangslage

Es existiert bereits eine Knowledge-Management-Lösung mit ungefähr
folgender Architektur:

```text
Dokumente / Dateien / Markdown / PDFs
              |
              v
       Parsing / Extraction
              |
       +------+------+
       |             |
       v             v
    FTS Index    Embeddings
                     |
                     v
                  pgvector
       +-------------+-------------+
       |                           |
       v                           v
 Hybrid Search               Relations / Graph
       |                           |
       +-------------+-------------+
                     |
                     v
              Search / RAG UI
```

Die bestehende Lösung besitzt bereits:

* Full-Text Search,
* Vektorsuche,
* Hybrid Ranking,
* PostgreSQL,
* pgvector,
* Dokument-/Chunk-Strukturen,
* explizite Relationen,
* Hierarchien,
* semantische Beziehungen.

Die zentrale neue Idee ist:

```text
                 bestehendes Knowledge System
                            |
                  +---------+---------+
                  |                   |
                  v                   v
            Hybrid Search        Relations
                  |                   |
                  +---------+---------+
                            |
                            v
                    Discovery Adapter
                            |
                            v
                     Head Start / vis
                            |
                            v
                    Knowledge Map UI
```

---

# 2. Warum Head Start?

Head Start ist das Open-Source-Framework hinter der Visualisierung von
Open Knowledge Maps.

Das Repository beschreibt Head Start als:

> A framework for creating web-based knowledge maps.

Es enthält sowohl Frontend-/Visualisierungskomponenten als auch ein
skalierbares Backend zur Erzeugung von Knowledge Maps aus verschiedenen
Datenquellen.

Repository:

https://github.com/OpenKnowledgeMaps/Headstart

Das Repository ist aktuell aktiv gepflegt und steht unter der
**MIT-Lizenz**. Die Repository-Struktur enthält u.a.:

```text
vis/
server/
examples/
local_dev/
doc/
tests...
```

Damit ist die wichtige Frage nicht:

> Können wir Open Knowledge Maps als Cloud-Service für vertrauliche
> Dokumente verwenden?

sondern:

> Können wir die Open-Source-Visualisierung von Head Start lokal mit
> unserem eigenen Datenmodell und unserer eigenen
> Search-/Graph-Infrastruktur betreiben?

Diese zweite Variante ist für vertrauliches Unternehmenswissen
wesentlich attraktiver.

---

# 3. Code-Level-Befund zu Head Start

## 3.1 Repository-Struktur

Das Repository enthält mindestens folgende für die Evaluation relevante
Bereiche:

```text
vis/                    # Visualisierung
server/                 # Backend / Datenverarbeitung
examples/               # Integrations-/Beispiele
doc/                    # Dokumentation
local_dev/              # lokale Entwicklungsumgebung
```

Das README beschreibt zwei konkrete lokale Beispiele:

```text
npm run example:base
npm run example:pubmed
```

Die Visualisierung ist daher nicht ausschließlich an den öffentlichen
OKMaps-Dienst gebunden.

Quelle:

https://github.com/OpenKnowledgeMaps/Headstart

## 3.2 Modularisierung

Das separate Repository `search-flow` ist besonders relevant:

https://github.com/OpenKnowledgeMaps/search-flow

Es beschreibt einen modularen Workflow für Head Start und trennt u.a.:

* Search Form
* Waiting Page
* Visualization

Das ist ein gutes Indiz dafür, dass die bestehende Such-/Discovery-Logik
durch eine eigene Anwendung ersetzt bzw. davor geschaltet werden kann.

## 3.3 Konfiguration

Das Repository besitzt eine `config.example.js`, in der u.a. der
öffentliche Pfad zur gebauten Client-Anwendung konfiguriert wird:

```javascript
module.exports = {
  publicPath : "http://localhost:8080/dist/",
  skin : ""
};
```

Das spricht für eine Einbettung in eine eigene Web-Anwendung bzw. für
eine eigene Skin-/Konfigurationsschicht.

## 3.4 Wichtige Einschränkung

Head Start ist nicht lediglich ein kleiner generischer Graph-Viewer.

Es bringt ein vollständiges Backend und eigene
Data-Processing-/Persistence-Komponenten mit. Für den geplanten Einsatz
sollte deshalb zuerst geprüft werden, ob nur die Visualisierung benötigt
wird oder welche Teile des Head-Start-Backends tatsächlich erforderlich
sind.

**Ziel des PoC:** möglichst wenig Head Start übernehmen.

---

# 4. OKF als Dokumentmodell

Die aktuelle OKF-Spezifikation ist:

https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md

OKF v0.2 definiert Markdown-Dateien mit YAML Frontmatter.

Minimalprinzip:

```markdown
---
type: Concept
title: Beispiel
description: Kurze Beschreibung
tags:
  - example
generated:
  by: human:alice
  at: 2026-10-05T10:00:00Z
---

# Definition

Eigentlicher Wissensinhalt.
```

OKF verlangt für normale `.md`-Dateien insbesondere:

* parsebares YAML Frontmatter,
* ein nicht-leeres `type`,
* standardisierte optionale Metadaten.

OKF unterstützt außerdem Links zwischen Konzepten.

Wichtig ist die Spezifikationsaussage:

> Ein Markdown-Link von Konzept A zu Konzept B bildet eine gerichtete
> Beziehung; die konkrete Relation ist im Standard-Link selbst jedoch
> nicht typisiert.

Daraus folgt für das geplante System:

**OKF ist hervorragend als portable Dokument-/Konzeptrepräsentation
geeignet, aber nicht ausreichend als alleinige typisierte
Graphrepräsentation.**

---

# 5. Separate Relations-YAML

Deshalb soll die explizite Graphstruktur unabhängig von den Dokumenten
gehalten werden.

Beispiel:

```yaml
relations:
  - source: concepts/thermal-management.md
    target: concepts/cooling-system.md
    type: ergänzt

  - source: concepts/thermal-management.md
    target: projects/project-x.md
    type: gehört_zu

  - source: specifications/system-a.md
    target: reports/test-report-17.md
    type: wird_getestet_durch

  - source: concepts/battery.md
    target: concepts/thermal-management.md
    type: beinhaltet
```

Optional:

```yaml
relations:
  - id: rel-001
    source: concepts/a.md
    target: concepts/b.md
    type: ergänzt
    weight: 0.8
    source_type: human
    created_at: 2026-10-05T10:00:00Z
```

## Warum getrennt?

Damit werden drei Dinge sauber getrennt:

1. **Dokumentinhalt**
2. **Dokumentmetadaten / Provenienz**
3. **expliziter Knowledge Graph**

Das erlaubt:

* git-fähige Änderungen,
* einfache Diffbarkeit,
* unabhängige Graphmigration,
* mehrere Relationstypen,
* spätere andere Visualisierungen,
* SQL-/Graph-Abfragen,
* automatische Relationsextraktion.

---

# 6. PostgreSQL + pgvector als operative Ebene

Die YAML-/OKF-Dateien sollten als **kanonische bzw. portable
Wissensrepräsentation** verstanden werden.

PostgreSQL ist dagegen die operative Such-/Anwendungsschicht:

```text
                    OKF Repository
                         |
                  Import / Sync
                         |
          +--------------+--------------+
          |                             |
          v                             v
     documents                      relations
          |                             |
          +-------------+---------------+
                        |
                        v
                   PostgreSQL
                   /        \
                  /          \
                 v            v
              FTS          pgvector
                 \            /
                  \          /
                   v        v
                  Hybrid Search
                        |
                        v
                 Discovery API
                        |
                        v
                    Head Start
```

Damit sind OKF/YAML nicht an PostgreSQL gebunden.

---

# 7. Zielarchitektur

Die bevorzugte Zielarchitektur ist:

```text
                       ┌────────────────────────┐
                       │   OKF Markdown Bundle  │
                       │                        │
                       │ docs/**/*.md           │
                       │ YAML frontmatter       │
                       └───────────┬────────────┘
                                   |
                              importer/sync
                                   |
                       ┌───────────v────────────┐
                       │      PostgreSQL        │
                       │                        │
                       │ documents              │
                       │ chunks                 │
                       │ metadata               │
                       │ relations              │
                       │ embeddings (pgvector)  │
                       └───────────┬────────────┘
                                   |
                 +-----------------+------------------+
                 |                                    |
                 v                                    v
           Hybrid Search                         Graph API
         FTS + pgvector                    typed relations
                 |                                    |
                 +-----------------+------------------+
                                   |
                                   v
                          Discovery Adapter
                                   |
                       +-----------+-----------+
                       |                       |
                       v                       v
                 Head Start Map          eigener Graph UI
                       |                       |
                       +-----------+-----------+
                                   |
                                   v
                             Dokumentdetail
```

---

# 8. Was Head Start leisten soll

Head Start soll im ersten Schritt ausschließlich für folgende Aufgaben
eingesetzt werden:

### A. Semantische Übersicht

Dokumente werden als Punkte in einem semantischen Raum dargestellt.

### B. Cluster-/Themenansicht

Ähnliche Dokumente sollen visuell gruppiert werden.

### C. Exploration

Der Benutzer kann einen Themenbereich auswählen und die darin
enthaltenen Dokumente untersuchen.

### D. Navigation

Ein Punkt führt zurück zum Originaldokument bzw. zur eigenen
Dokumentdetailansicht.

### E. Query-basierte Discovery

Eine konkrete Suche liefert nicht nur eine Trefferliste, sondern:

```text
Suchanfrage
    |
    v
Hybrid Retrieval
    |
    v
relevante Dokumentmenge
    |
    v
Knowledge Map
```

Das ist wichtiger als eine globale Karte über sämtliche Dokumente.

---

# 9. Head Start und bestehender Graph sind unterschiedliche Ebenen

Diese Unterscheidung muss im Design erhalten bleiben.

## Semantic Map

Antwortet auf:

> Welche Dokumente/Themen sind inhaltlich ähnlich?

Beispiel:

```text
       ● ● ●
    ● ● ● ● ●
       ● ●

                   ○ ○ ○
                 ○ ○ ○ ○

                              △ △
                            △ △ △
```

## Explicit Graph

Antwortet auf:

> Welche expliziten Beziehungen existieren?

Beispiel:

```text
A ──beinhaltet──> B
A ──ergänzt─────> C
B ──wird_getestet_durch──> D
A ──gehört_zu──> E
```

Die beiden Modelle sollen **nicht vermischt**, sondern kombiniert
werden.

---

# 10. Empfohlene UI

Drei Ansichten auf derselben Datenbasis:

```text
┌────────────┬────────────┬──────────────┐
│   Search   │    Map     │    Graph     │
└────────────┴────────────┴──────────────┘
```

### Search

Klassische Hybrid-Suche:

* FTS
* Vector Search
* Ranking
* Filter

### Map

Head Start:

* semantische Nähe
* Cluster
* Themenlandschaft
* Discovery

### Graph

Eigene Graphansicht:

* `parent`
* `child`
* `beinhaltet`
* `ergänzt`
* `verweist_auf`
* weitere typisierte Relationen

Alle drei Ansichten müssen dieselben stabilen Dokument-IDs verwenden.

---

# 11. Kritische technische Frage

Die wichtigste Code-Level-Frage für den nächsten Entwicklungsschritt
lautet:

> **Kann Head Starts Visualisierung direkt mit einer vorgegebenen Menge
> von Dokumenten und bereits vorhandenen semantischen/2D-Daten betrieben
> werden, ohne Head Starts eigenes Retrieval-, Persistence- und
> Data-Processing-Backend zu übernehmen?**

Wenn ja, ist die Integration relativ klein.

Idealfall:

```text
PostgreSQL
    |
    | query
    v
Hybrid Search
    |
    | document IDs + metadata + embeddings/coordinates
    v
Adapter
    |
    v
Head Start visualization
```

Alternativ:

```text
PostgreSQL
    |
    v
Hybrid Search
    |
    v
UMAP / clustering
    |
    v
Head Start
```

Die zweite Variante wäre ebenfalls interessant, falls Head Start selbst
die Projektion nicht flexibel genug von außen akzeptiert.

---

# 12. PoC-Phase 1

Ziel: **keine Integration in das produktive System.**

Ein kleines Testdataset:

```text
100–500 OKF documents
10–20 relation types
existing pgvector embeddings
existing FTS
```

Beispieldaten:

```text
documents/
  battery.md
  thermal-management.md
  cooling.md
  testing.md
  specification-a.md
  report-17.md

relations.yaml
```

PoC-Flow:

```text
OKF
 |
 v
PostgreSQL import
 |
 +--> FTS
 |
 +--> pgvector
 |
 +--> relations
 |
 v
hybrid search
 |
 v
20–200 result documents
 |
 v
Head Start
```

Ergebnis:

> Kann ein Benutzer mit der Map schneller relevante Themen und Dokumente
> entdecken als mit einer normalen Trefferliste?

---

# 13. PoC-Phase 2: Relation Overlay

Wenn Phase 1 funktioniert:

```text
Head Start semantic map
          +
relation overlay
```

Beispiel:

```text
     ● A
    / \
   /   \        semantic proximity
  ● B   ● C

  A ───────────> C
       ergänzt
```

Dabei sollte die semantische Karte weiterhin von expliziten Graphkanten
unterscheidbar bleiben.

---

# 14. PoC-Phase 3: Query + Graph + Map

Endziel des PoC:

```text
User:
"Wie beeinflusst thermisches Management
die Batterielebensdauer?"
          |
          v
Hybrid Search
          |
          +--------------------+
          |                    |
          v                    v
Semantic Map             Explicit Graph
          |                    |
          +---------+----------+
                    |
                    v
             Document Detail
```

Dokumentdetails sollten zeigen:

* Titel
* Beschreibung
* relevante Textstellen
* Quellen
* Tags
* Trust/Provenance
* Relations
* Link zum Originaldokument

---

# 15. Sicherheits-/Vertraulichkeitsprinzip

Keine vertraulichen Dokumentinhalte sollen für diesen Use Case an die
öffentliche OKMaps-Infrastruktur gesendet werden.

Bevorzugtes Deployment:

```text
                   private infrastructure
                           |
        +------------------+------------------+
        |                                     |
        v                                     v
   PostgreSQL                            Head Start
   + pgvector                            instance
        |                                     |
        +------------------+------------------+
                           |
                     internal network
```

Die externe Open-Source-Komponente ist nur Software.

Die Daten bleiben intern.

---

# 16. Lizenz

Head Start ist laut Repository unter **MIT** lizenziert.

Das ist grundsätzlich sehr gut für einen Firmen-internen Fork bzw. eine
Integration.

Vor produktivem Einsatz müssen trotzdem die Lizenzen der **gesamten
Dependency-Kette** geprüft werden.

Insbesondere:

* npm dependencies
* Python dependencies
* PHP dependencies
* Docker base images
* ggf. Submodules
* Fonts / Icons / Assets
* verwendete externe Modelle

---

# 17. Technische Risiken

## R1 --- Head Start ist mehr als ein Viewer

Risiko: Das Backend wird unnötig übernommen.

Gegenmaßnahme: Zunächst nur `vis/` bzw. die minimal benötigten
Client-Komponenten evaluieren.

## R2 --- Datenformat nicht direkt kompatibel

Risiko: Head Start erwartet ein eigenes Map-Datenmodell.

Gegenmaßnahme: Ein dünner Adapter zwischen Discovery API und Head Start.

## R3 --- Clustering/Projection nicht ausreichend steuerbar

Risiko: Bestehende pgvector-Daten können nicht direkt verwendet werden.

Gegenmaßnahme: Projection/Clustering zunächst separat erzeugen und
prüfen, ob Head Start die resultierenden Koordinaten übernehmen kann.

## R4 --- Graphrelationen passen nicht zum semantischen Modell

Gegenmaßnahme: Map und Graph als getrennte Visualisierungsebenen
behandeln.

## R5 --- Performance

Risiko: Sehr viele Dokumentpunkte.

Gegenmaßnahme: Map zunächst nur für die aktuelle Retrieval-Menge
erzeugen, z.B. Top 50--500 Dokumente.

## R6 --- Security

Risiko: Dokumentlinks oder Map-Daten umgehen bestehende ACLs.

Gegenmaßnahme: Discovery API muss vor der Map-Erzeugung bereits alle
Benutzer-/ACL-Filter anwenden.

**Ganz wichtig: Die Map darf niemals Dokumente enthalten, die der
aktuelle Benutzer nicht sehen darf.**

---

# 18. Konkrete nächste Code-Level-Untersuchung

Ein neuer KI-Chat soll als erstes das Head-Start-Repository selbst
analysieren.

Aufgaben:

1. Repository klonen bzw. aktuelle Dateien untersuchen.
2. `vis/` vollständig kartieren.
3. `server/` kartieren.
4. `examples/` untersuchen.
5. Datenmodell für eine Knowledge Map identifizieren.
6. API-Endpunkte identifizieren.
7. Input-/Output-JSON bestimmen.
8. Stelle identifizieren, an der Dokumente/Nodes entstehen.
9. Stelle identifizieren, an der Cluster entstehen.
10. Stelle identifizieren, an der 2D-Koordinaten entstehen.
11. Prüfen, ob Koordinaten extern vorgegeben werden können.
12. Prüfen, ob bestehende Embeddings verwendet werden können.
13. Prüfen, ob Head Start nur als Frontend genutzt werden kann.
14. Minimalen Adapter definieren.
15. Aufwand in Personentagen abschätzen.
16. Lizenz-/Dependency-Risiken dokumentieren.
17. Sicherheitsmodell für interne Dokumente definieren.
18. Einen minimalen PoC implementierbar beschreiben.

---

# 19. Gewünschtes Ergebnis des neuen KI-Chats

Der neue Chat soll **nicht einfach erklären, was Head Start ist**.

Er soll eine technische Entscheidung vorbereiten:

> **Kann Head Start als Open-Source-Discovery-Frontend über eine
> bestehende OKF + YAML Relations + PostgreSQL/pgvector
> Hybrid-Search-Lösung eingesetzt werden, und wenn ja, mit welchem
> minimalen Integrationsaufwand?**

Das Ergebnis soll enthalten:

### A. Architektur

```text
OKF
+
relations.yaml
+
PostgreSQL
+
pgvector
+
FTS
+
Hybrid Search
+
Head Start
```

### B. Konkrete Head-Start-Komponenten

Für jede relevante Datei/Komponente:

```text
Pfad
Zweck
Input
Output
Reuse?
Fork?
Anpassung?
```

### C. Datenadapter

Konkretes Beispiel:

```json
{
  "id": "doc-123",
  "title": "Thermal Management",
  "description": "...",
  "url": "/documents/doc-123",
  "cluster": 2,
  "x": 0.42,
  "y": -0.17
}
```

Das tatsächliche Head-Start-Format muss aus dem Code ermittelt werden;
dieses JSON ist nur ein Platzhalter.

### D. Aufwand

Schätzung getrennt nach:

* PoC
* Integration
* Production Hardening
* Graph-Overlay

### E. Entscheidung

Am Ende eine klare Empfehlung:

```text
[ ] Head Start direkt verwenden
[ ] Head Start forken
[ ] nur Head-Start-Visualisierung übernehmen
[ ] Head Start nicht geeignet
```

mit Begründung.

---

# 20. Leitidee

Die zentrale Architekturentscheidung lautet:

> **OKF ist die portable Wissensrepräsentation.**
>
> **YAML Relations ist die explizite Graphrepräsentation.**
>
> **PostgreSQL + pgvector ist die operative Such-/Speicherschicht.**
>
> **Hybrid Search ist die Retrieval-Schicht.**
>
> **Head Start ist die visuelle semantische Discovery-Schicht.**
>
> **Eine eigene Graphansicht bleibt die Visualisierung expliziter
> Relationen.**

Damit wird Head Start nicht zum Kern des Knowledge-Management-Systems,
sondern zu einer austauschbaren **Discovery UI**.

---

# 21. Quellen

* Head Start Repository:
  https://github.com/OpenKnowledgeMaps/Headstart
* Head Start MIT-Lizenz und Repository-Dokumentation:
  https://github.com/OpenKnowledgeMaps/Headstart
* Head Start `search-flow`:
  https://github.com/OpenKnowledgeMaps/search-flow
* Open Knowledge Format Specification v0.2:
  https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md

## Stand

Erste technische Einschätzung auf Basis des öffentlich sichtbaren
Repository-Stands und der OKF-Spezifikation. Vor einer
Implementierungsentscheidung muss die konkrete Daten-/API-Schnittstelle
von `vis/` und `server/` anhand des aktuellen Quellcodes verifiziert
werden.
