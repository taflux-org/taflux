# Entwurf: Kantenvorschläge durch die KI des Nutzers, nachts

*Entwurf vom 2026-12-12, aus einem Gespräch mit dem Nutzer. Nichts ist
gebaut. Abschnitt 4 hält fest, was schon entschieden ist; Abschnitt 5
listet die offenen Fragen. Ein Entscheid kommt in einen neuen ADR. Er
berührt [ADR 0048](../adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md)
(eine Kante ist zuerst ein Vorschlag, nur ein Mensch urteilt),
[ADR 0079](../adr/0079-staleness-search-after-the-answer-for-people.md)
(die Suche nach veralteten Abschnitten läuft nach der Antwort) und
[ADR 0080](../adr/0080-list-recently-created-and-maybe-outdated.md)
(die Liste «kürzlich erstellt und vielleicht veraltet»).*

<a id="tfx-7d63176"></a>
## 1. Ausgangslage

Eine Kante verbindet zwei Abschnitte, mit einer Art: «ersetzt»,
«verfeinert», «betrifft», «widerspricht» und weitere aus dem Vokabular.
Heute entstehen Kantenvorschläge auf zwei Wegen:

- **Von Hand:** Ein Mensch oder ein Agent setzt eine Kante mit
  `set_relation`. Sie ist danach ein Vorschlag (Zustand `proposed`); erst
  ein Mensch mit dem Recht dazu bestätigt oder verwirft sie mit
  `settle_relation` (ADR 0048).
- **Durch die Suche nach veralteten Abschnitten:** Nach einem neuen
  Abschnitt sucht der Server einen älteren Abschnitt mit ähnlichem Text
  (Vector Search, semantische Suche über Embeddings). Für Menschen läuft
  das nach der Antwort, im Hintergrund (ADR 0079). Der Vorschlag kommt in
  ein Protokoll unter `.taflux/staleness/` und erscheint in der Liste
  «kürzlich erstellt und vielleicht veraltet» und als Hinweis beim älteren
  Abschnitt (ADR 0080).

Die Grenze des zweiten Wegs: Ähnlichkeit sagt nur, dass zwei Texte nahe
beieinander liegen, nicht in welcher Beziehung sie stehen. Der Server
schlägt darum immer «ersetzt» vor (ADR 0080, Punkt 1). Ob ein neuer Text
einen alten ersetzt, ihn verfeinert, ihm widerspricht oder ihn nur
betrifft, kann die Ähnlichkeitssuche nicht unterscheiden.

<a id="tfx-bc8abbc"></a>
## 2. Die Idee

Ein Large Language Model (LLM, Sprachmodell) übernimmt die Kantenvorschläge:

1. Es sucht zu neuen und geänderten Abschnitten ähnliche Abschnitte.
2. Es folgt von dort den bestehenden Kanten bis zu einer Tiefe von etwa 2,
   um den Zusammenhang zu sehen.
3. Es schlägt Kanten vor, mit der Art, die es für passend hält, und mit
   einer kurzen Begründung.

Das geschieht **nachts**, damit tagsüber niemand darauf wartet. Den
**Umfang** (welche Bundles, welche Abschnitte), die **Tiefe** und die
**Entscheidungsgrenzen** gibt der Nutzer in natürlicher Sprache vor.

Vorteil: Ein LLM kann unterscheiden, ob es sich um eine Ablösung, eine
Verfeinerung, einen Widerspruch oder nur einen Bezug handelt. Die
Ähnlichkeitssuche bleibt dabei nützlich: Sie liefert dem LLM die
Kandidaten.

<a id="tfx-a36f4c7"></a>
## 3. Wer was wann tut

- **Wer:** der KI-Client des Nutzers (zum Beispiel LibreChat), mit dem
  Modell, das der Nutzer dort gewählt hat. taflux betreibt dafür kein
  eigenes Sprachmodell.
- **Was liest der Client:** über die MCP-Werkzeuge des Endpunkts, mit dem
  er verbunden ist, nur das, was die Person, für die er handelt, lesen
  darf. Bestehende Werkzeuge reichen für einen ersten Versuch:
  `search_knowledge` (Suche), `list_relations` (Kanten eines Abschnitts),
  `note_context` (Zusammenhang einer Notiz), `read_section`.
- **Wohin schreibt er:** Vorschläge, nie Urteile (Abschnitt 4, Punkt 2).
  Wohin genau, ist offen (Abschnitt 5, Frage 2).
- **Wann:** nachts, als geplante Aufgabe im Client.
- **Was taflux beiträgt:** eine Vorlage für den Prompt (die Anweisung an
  das LLM) oder ein kleines RAG (Retrieval-Augmented Generation: das LLM
  bekommt zur Frage passende Texte aus taflux mitgeliefert) für LibreChat
  oder einen anderen Client. Dazu die Regeln, die der Code durchsetzt
  (Abschnitt 5, Frage 1).

<a id="tfx-1108d55"></a>
## 4. Schon entschieden

1. **Kein Sprachmodell im Betrieb von taflux.** Der Nutzer wählt seinen
   Client und dessen Modell und lässt die Aufgabe nachts laufen. Damit
   gilt für das Modell, was für jeden Client gilt: Welche Texte zum Modell
   gelangen, bestimmt der Endpunkt, mit dem der Client verbunden ist, und
   damit dessen Trust Space (Vertrauensraum). Wer vertrauliche Abschnitte
   so prüfen lassen will, verbindet einen Client mit lokalem Modell mit
   dem lokalen Endpunkt.
2. **Die Maschine schlägt vor, ein Mensch urteilt.** Das gilt unverändert
   (ADR 0048): Das LLM setzt höchstens Vorschläge; bestätigen oder
   verwerfen kann nur ein Mensch mit dem Recht dazu. «Entscheidungsgrenzen»
   in natürlicher Sprache können das nicht aufheben.

<a id="tfx-50f5b6f"></a>
## 5. Offene Fragen

<a id="tfx-a931265"></a>
### 5.1 Welche Regeln setzt der Code durch?

Eine Vorgabe in natürlicher Sprache befolgt ein LLM meistens, aber nicht
sicher. Dazu kommt: Der Text einer Notiz kann selbst Anweisungen
enthalten, absichtlich oder zufällig (Prompt Injection: Text, den das LLM
als Anweisung statt als Inhalt liest). Was sicher gelten muss, gehört
darum in Policies (Regeln, die der Server prüft und im Zweifel ablehnt).
Zu entscheiden ist, entlang welcher Achsen:

- je **Bundle** (in welchen Bundles darf die KI Kanten vorschlagen, und
  über welche Bundle-Grenzen hinweg);
- je **Klassifizierung** (zum Beispiel keine Vorschläge zwischen einem
  geheimen und einem öffentlichen Abschnitt, weil schon der Titel des
  einen beim anderen erschiene);
- je **Art der Kante** (darf die KI «widerspricht» vorschlagen, das eine
  Bestätigung blockieren kann?);
- je **Benutzergruppe** (für wen darf eine nächtliche Aufgabe laufen,
  wer sieht ihre Vorschläge);
- je **Menge** (höchstens so viele Vorschläge je Nacht und Bundle, damit
  der Prüfbestand nicht überläuft; davor warnt das Konzept unter
  «Link-Pflege»).

Die natürliche Sprache beschreibt dann nur noch, worauf das LLM
**innerhalb** dieser Regeln achten soll.

<a id="tfx-190f405"></a>
### 5.2 Wohin gehen die Vorschläge?

Zu analysieren, zu entwerfen und zu entscheiden. Mögliche Orte:

- **Als vorgeschlagene Kante im Dateikopf** (`set_relation`, wie heute ein
  Vorschlag von Hand): sichtbar überall, wo Kanten erscheinen, und mit dem
  bestehenden Weg zum Urteil (`settle_relation`). Kosten: viele Commits
  in einer Nacht; die Vorschläge stehen im Repository, auch die
  verworfenen in der Historie.
- **Im Protokoll unter `.taflux/`**, wie die Vorschläge der Suche nach
  veralteten Abschnitten, und in der Liste aus ADR 0080, erweitert um alle
  Arten von Kanten. Diese Liste zeigt einen Vorschlag heute schon nur
  Personen, die beide Abschnitte lesen dürfen. Kosten: ein Werkzeug zum
  Schreiben ins Protokoll, das ein Agent aufrufen darf; heute schreibt
  nur der Server selbst hinein.
- **Nur als Bericht an den Nutzer** (der Client schreibt nichts in
  taflux, der Mensch setzt die Kanten selbst): am wenigsten Code, aber
  viel Handarbeit.

Dazu gehört die Frage, wann die heutige Suche nach veralteten Abschnitten
(ADR 0079, 0080) wegfällt. Den Hinweis «vielleicht veraltet» im Editor
wegzunehmen ist eine eigene Entscheidung, erst wenn der neue Weg läuft
und sich bewährt hat.

### 5.3 Wie bleibt die Tiefe beherrschbar?

Hat jeder Abschnitt zehn Kanten, ergibt Tiefe 2 schon 100 Abschnitte je
neuem Abschnitt. Mögliche Wege:

- **Sub-Agenten** (Teilaufgaben an weitere Agenten, je einer für einen
  Kandidaten), damit kein einzelner Aufruf alles lesen muss;
- **die Regeln aus Frage 5.1 für das LLM sichtbar machen**, etwa ein
  Werkzeug, das sagt, welche Vorschläge der Server annehmen würde, damit
  das LLM nicht liest, was es ohnehin nicht vorschlagen darf;
- **ein Werkzeug für die Nachbarschaft** eines Abschnitts (ähnliche
  Abschnitte und ihre Kanten bis Tiefe n, in einem Aufruf, mit
  Obergrenze), statt vieler einzelner Aufrufe.

### 5.4 Wer ist die Person einer nächtlichen Aufgabe?

Der Client handelt für eine Person und sieht nur, was sie lesen darf.
Nachts ist niemand angemeldet. Zu klären: wie der Client ein gültiges
Token bekommt (Anmeldung beim Identity Provider ohne Menschen), und ob
eine Aufgabe für eine Person oder für eine eigene Rolle läuft.

### 5.5 Wie wird die Qualität gemessen?

Wie viele Vorschläge bestätigt, wie viele verworfen werden, je Art der
Kante. Ohne diese Zahl lässt sich nicht sagen, ob der neue Weg den
alten ersetzen kann.
