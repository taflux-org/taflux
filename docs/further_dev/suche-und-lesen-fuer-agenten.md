# Suchen und Lesen für Agenten: weniger Runden, kleinere Antworten

Stand: Alles ist gebaut und mit zwei lokalen Modellen gemessen. Die Messung hat einen
Entscheid geändert: taflux folgt den Kanten der ersten Treffer jetzt selbst.

| Was | Entscheid |
| --- | --- |
| `read_sections`: mehrere Abschnitte mit Kanten in einem Aufruf | [ADR 0130](../adr/0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md) |
| Die Suche folgt den Kanten ihrer ersten Treffer und nennt Wörter, die nirgends vorkommen | [ADR 0134](../adr/0134-a-search-follows-the-edges-of-its-first-hits-itself.md) |
| Suche mit Auszügen, Anleitung für den Agenten; ohne Inhaltsverzeichnis | [ADR 0131](../adr/0131-a-search-returns-excerpts-and-at-most-one-whole-text.md) |
| Prüfsumme beim Ändern | [ADR 0132](../adr/0132-an-agent-changes-a-section-only-with-the-checksum-of-the-text-it-read.md) |
| `read_note`, `list_notes`, `list_relations` aus der Datenbank | [ADR 0133](../adr/0133-agents-learn-about-notes-and-edges-from-the-database.md) |

Der Text unten ist der Entwurf, wie er vor dem Bauen war. Zwei Punkte gelten so nicht
mehr: «Höchstens ein Treffer kommt mit ganzem Text» und das Verworfene «taflux folgt den
Kanten selbst».

## Das Problem

Ein Mensch bittet einen Agenten (z. B. Claude, Qwen, Gemma oder Mistral) um eine
Zusammenfassung zu einem Thema. Das dauert oft sehr lange.

Die einzelne Suche ist nicht der Hauptgrund. Mit dem Reranker (einem Modell, das die
besten Treffer nachliest und neu ordnet) dauert sie 1,2–2,1 Sekunden, ohne ihn
0,15–0,3 Sekunden ([ADR 0045](../adr/0045-reranker-4b-nur-fuer-agenten.md)). Die Zeit
geht vermutlich vor allem danach verloren. Belegt ist der Ablauf im Code; ein ganzer
Lauf eines Agenten ist noch nicht gemessen.

| Was der Agent tun will | Was heute geschieht |
| --- | --- |
| entscheiden, welche Treffer er braucht | Nur die ersten drei Treffer haben den ganzen Text. Ab dem vierten sieht er höchstens die ersten 15 Wörter. |
| mehrere Abschnitte lesen | `read_section` liest genau einen. Für sieben Abschnitte braucht es sieben Aufrufe. |
| Kanten folgen | `list_relations` zeigt die Kanten eines einzigen Abschnitts, ohne die Texte am anderen Ende. |
| am Endpunkt `taflux-cloud` nachlesen | Das geht nicht: Dort gibt es weder `read_section` noch `read_note` noch `list_relations`. Er kann nur nochmals suchen. |
| wissen, wie er am besten vorgeht | taflux gibt ihm keine Anleitung. |

Stellt ein Agent die Aufrufe nacheinander, muss das Modell nach jeder Antwort neu
entscheiden. Das kostet jedes Mal Zeit, bei einem lokalen Modell besonders viel.

Dazu kommen grosse Antworten. `read_note` liefert die ganze Notiz und den Zustand jedes
Abschnitts doppelt: einmal im Dateikopf und einmal beim Abschnitt.

## Ziel

1. Der Agent sucht **einmal** und erhält Treffer, die er beurteilen kann.
2. Er holt die passenden Abschnitte **in einem Aufruf**.
3. Reicht das nicht, folgt er den passenden Kanten und holt deren Ziele, **wieder in
   einem Aufruf**.
4. Er schreibt die Zusammenfassung.

Der Ablauf ist für alle Modelle und an allen Endpunkten gleich, die lesen dürfen. Nur
die Grösse der Antworten ist einstellbar.

## Vorschlag

### 1. Die Suche liefert Auszüge

`search_knowledge` sucht weiterhin nach Wörtern und nach Bedeutung und führt beide Listen
zusammen. Die Antwort enthält etwa 10 Treffer, jeder mit:

- Datei, Nummer und Titel des Abschnitts,
- Zustand: gültig oder nicht, wie verbindlich, von einem Menschen bestätigt oder nicht,
- Länge des ganzen Texts in Zeichen,
- einem Auszug von rund 300 Zeichen,
- Ausnahmen, Widersprüchen und Verfeinerungen, wie bisher.

**Woher der Auszug kommt:**

| Der Treffer kam | Auszug |
| --- | --- |
| über ein Wort | die Stelle, an der das Wort steht |
| nur über die Bedeutung | der Anfang des Abschnitts |

Bei der Suche nach Bedeutung hat jeder Abschnitt nur einen Vektor für den ganzen Text.
taflux weiss, dass der Abschnitt passt, aber nicht, welche Stelle. Die Antwort nennt
darum, welcher der beiden Fälle gilt.

**Höchstens ein Treffer kommt mit ganzem Text:** der erste der gemeinsamen Rangliste.
Dafür müssen alle drei Bedingungen erfüllt sein:

1. Der Reranker hat die Treffer geordnet, **oder** die Suche nach Wörtern und die Suche
   nach Bedeutung haben denselben Abschnitt zuoberst.
2. Die Suche meldet nicht, dass die Treffer schlecht passen (`weak_match`).
3. Der Text ist kurz, z. B. höchstens 1500 Zeichen.

So braucht eine einfache Frage oft keinen zweiten Aufruf.

**Warum die erste Bedingung?** Finden die beiden Suchen lauter verschiedene Abschnitte,
haben ihre ersten Treffer gleich viele Punkte. Ohne Reranker entscheidet dann die
Verbindlichkeit und bei Gleichstand das Alphabet. Auf den ersten Platz ist in diesem Fall
kein Verlass.

### 2. `read_sections` liest mehrere Abschnitte

Neues Werkzeug, an allen Endpunkten, die lesen dürfen. Der Agent nennt bis zu etwa 20
Abschnitte, je mit Datei und Nummer. Für jeden erhält er:

- Titel und ganzen Text,
- den Zustand in Kurzform,
- eine kurze Prüfsumme ([Punkt 4](#4-die-prüfsumme-ist-beim-ändern-pflicht)),
- die Kanten ([Punkt 3](#3-kanten-kommen-gleich-mit)).

**Die Antwort hat eine Obergrenze in Zeichen.** taflux liefert ganze Abschnitte in der
Reihenfolge, in der der Agent sie genannt hat. Was nicht mehr hineinpasst, führt die
Antwort mit Länge auf, damit er es mit dem nächsten Aufruf holen kann. taflux kürzt nie
stillschweigend.

Ist schon der erste Abschnitt länger als die Obergrenze, kommt sein Anfang, deutlich als
unvollständig bezeichnet und **ohne Prüfsumme**. Sonst könnte ein Agent einen Abschnitt
überschreiben, den er nur halb gelesen hat.

**Ein Fehler bei einem Abschnitt hält die anderen nicht auf.** Fehlt einer, steht das bei
diesem Eintrag.

`read_section` entfällt. `read_sections` mit einem einzigen Eintrag ersetzt es. Der
Editor ruft `read_section` nicht auf, nur Tests tun es.

### 3. Kanten kommen gleich mit

Zu jedem gelesenen Abschnitt nennt `read_sections` die gespeicherten Kanten in beiden
Richtungen und die Verweise im Text. Jede Kante enthält:

- ihre Art, z. B. «verfeinert», und die Richtung,
- die Bemerkung, falls es eine gibt,
- Titel, Datei und Nummer des Abschnitts am anderen Ende.

Der Agent wählt an Art, Bemerkung und Titel, welchen Kanten er folgt. Die Ziele holt er
mit einem weiteren Aufruf von `read_sections`.

- **Ausnahmen und Widersprüche kommen immer mit.** Ohne sie sieht eine Regel vollständig
  aus, die es nicht ist.
- **Die übrigen Kanten haben eine Obergrenze je Abschnitt.** Die Antwort nennt, wie viele
  von welcher Art fehlen.
- **Die Nachbarn in derselben Notiz** (davor, danach, darüber, darunter) sind keine
  gespeicherten Kanten und kommen nicht mit. Dafür gibt es das Inhaltsverzeichnis.

### 4. Die Prüfsumme ist beim Ändern Pflicht

**Heute:** Will ein Agent sicher sein, dass niemand den Abschnitt inzwischen geändert
hat, schickt er `write_section` den **ganzen alten Text** mit (`base_body`). Das ist
freiwillig. Ein Modell muss dafür den alten Text Wort für Wort nochmals schreiben. Das ist
langsam, und jeder Abschreibfehler führt zu einer Ablehnung.

**Neu:**

1. `read_sections` gibt zu jedem vollständig gelieferten Abschnitt eine kurze Prüfsumme
   mit, z. B. 12 Zeichen. Eine lange mit 64 Zeichen schreibt ein kleines Modell eher
   falsch ab. Auch der Treffer mit ganzem Text enthält sie, ein Auszug nie.
2. Wer einen Abschnitt ändert, schickt sie zurück. Für Agenten ist sie **Pflicht**.
3. taflux berechnet sie aus dem gespeicherten Stand neu. Fehlt sie oder weicht sie ab,
   schreibt taflux nichts. Der Agent liest den Abschnitt nochmals und wiederholt seine
   Änderung.
4. Nach dem Schreiben enthält die Antwort die neue Prüfsumme. So kann der Agent gleich
   weiterarbeiten.

**Was zählt:** Titel und Text. Aus «Höchstlänge» kann «Mindestlänge» werden, ohne dass
sich der Text ändert. Dafür gibt es schon eine Berechnung (`seenHash`); der Editor
verwendet sie beim [Bestätigen](bestaetigen-was-man-gesehen-hat.md).

Die Prüfsummen früherer Bestätigungen und Änderungen braucht ein Agent nicht. Sie fallen
in seinen Antworten weg.

Für den Editor ändert sich nichts. Er schickt weiterhin den alten Text.

### 5. `read_note` zeigt Agenten den Aufbau

Agenten erhalten mit `read_note` nur noch:

- das Inhaltsverzeichnis: Nummer, Titel, Ebene und Textlänge jedes Abschnitts,
- die Quellen der Notiz,
- die Prüfsumme der Notiz. `set_source` verwendet sie, um eine Quelle zu ändern.

Die Texte holen sie mit `read_sections`. Sonst könnte ein Agent mit einem Aufruf eine
sehr lange Notiz laden und jede Obergrenze umgehen. Der Editor erhält weiterhin alles.

### 6. Die Grösse der Antworten ist einstellbar

taflux weiss nicht zuverlässig, welches Modell fragt. Darum sind zwei Dinge getrennt:

- **Was ein Agent sehen darf,** bestimmt wie bisher der Endpunkt.
- **Wie viel er auf einmal erhält,** bestimmen Einstellungen je Endpunkt.

| Einstellung | Startwert, noch zu messen |
| --- | --- |
| Zahl der Treffer | 10 |
| Länge eines Auszugs | 300 Zeichen |
| längster Text, der beim ersten Treffer ganz mitkommt | 1500 Zeichen |
| Abschnitte je Aufruf von `read_sections` | 20 |
| Zeichen je Antwort von `read_sections`: Standard und Obergrenze | offen |
| Kanten je Abschnitt | offen |

Der Client kann je Aufruf mehr oder weniger Zeichen verlangen, aber nie mehr als die
Obergrenze. So können ein grosses und ein kleines Modell denselben Endpunkt verwenden.

### 7. taflux sagt dem Agenten, wie er vorgeht

Beim Verbinden schickt der Server eine kurze Anleitung mit, sinngemäss:

> Suche einmal. Wähle anhand der Auszüge aus und lies die passenden Abschnitte in einem
> Aufruf. Folge Kanten nur, wenn noch etwas fehlt, und lies ihre Ziele wieder in einem
> Aufruf. Dann antworte.

Dasselbe steht in den Beschreibungen von `search_knowledge` und `read_sections`, weil
nicht jeder Client die Anleitung des Servers an das Modell weitergibt.

## Was für den Schutz gelten muss

- **Jede Datei einzeln prüfen.** Die Prüfung vor jedem Werkzeug kennt heute Eingaben mit
  einer Datei, nicht mit einer Liste von Dateien
  ([ADR 0010](../adr/0010-leserkreis-an-der-werkzeuggrenze.md)). `read_sections` darf
  keinen Abschnitt liefern, dessen Bundle die Person nicht lesen darf.
- **Kanten ebenso.** Liegt das andere Ende in einem solchen Bundle, nennt die Antwort nur
  Art und Anzahl, wie `list_relations` heute.
- **An `taflux-cloud` nur aus der gefilterten Datenbank lesen, nie aus den Dateien.** Die
  Dateien enthalten auch, was dieser Endpunkt nicht haben darf. Aus diesem Grund fehlt
  `read_section` dort heute, und zwei Tests halten das fest.
- **Nicht zugelassen und nicht vorhanden sehen an `taflux-cloud` gleich aus.** Sonst
  liesse sich durch Probieren herausfinden, welche geheimen Abschnitte es gibt. Was die
  Antwort über Fehlendes sagt, richtet sich nach der
  [Offenlegungsstufe](../technical/glossary/disclosure-level.md). Der Hinweis auf eine
  Ausnahme, die dieser Endpunkt nicht hat
  ([ADR 0114](../adr/0114-the-cloud-agent-learns-that-a-rule-has-an-exception-it-cannot-see.md)),
  gehört auch in `read_sections`.
- **Das verschlüsselte Protokoll nennt jeden gelieferten Abschnitt**
  ([ADR 0113](../adr/0113-encrypted-log-of-the-sections-an-agent-received.md)). Ein Auszug
  zählt als Text, die Titel an den Kanten zählen als Titel.

Die Werkzeugschnittstelle gehört zu den sicherheitskritischen Stellen. Sie wird nur nach
ausdrücklicher Zustimmung geändert ([Arbeitsweise](../arbeitsweise.md#tfx-4f13e81)).

## Was sich für bestehende Clients ändert

- `read_section` gibt es nicht mehr.
- `read_note` liefert Agenten keine Texte mehr.
- Ändern ohne Prüfsumme wird abgelehnt.
- Die Suche liefert höchstens einen ganzen Text statt drei.

Clients fragen die Liste der Werkzeuge beim Verbinden ab. Anpassen muss man eigene
Programme und Anleitungen, die diese Namen fest enthalten.

## Verworfen

- **Alle 10 Treffer mit ganzem Text:** eine Runde weniger, aber für lokale Modelle zu viel
  Text, von dem oft nur ein Teil gebraucht wird.
- **Gar kein ganzer Text in der Suche:** Dann braucht auch die einfachste Frage zwei
  Aufrufe.
- **Je der beste Treffer beider Suchen mit ganzem Text:** Sind sie verschieden, passt oft
  einer nicht. Das kostet doppelt so viel Text.
- **Nur der beste der Wortsuche oder nur der beste der Suche nach Bedeutung:** Die
  Wortsuche findet «Ferien» nicht, wenn jemand «Urlaub» sucht. Die Suche nach Bedeutung
  kann bei Namen und Nummern danebenliegen.
- **taflux folgt den Kanten selbst und liefert die Nachbarn mit:** taflux weiss nicht,
  welche Richtung für die Frage zählt. Der Agent kann es an Art und Bemerkung erkennen.
- **Keine Prüfsumme für Agenten:** Dann könnte ein Agent unbemerkt überschreiben, was
  jemand inzwischen geändert hat.

**Zurückgestellt: Vektoren je Absatz.** Damit fände taflux die passende Stelle auch bei der
Suche nach Bedeutung. Der Suchindex würde aber grösser, und alle Notizen müssten neu
eingelesen werden. Erst prüfen, wenn die Auszüge nachweislich nicht reichen.

## Offene Fragen

1. **Braucht es `list_relations` für Agenten noch?** Zum Lesen genügt `read_sections`. Vor
   dem Ändern einer Kante könnte ein Agent aber alle sehen müssen, auch über der
   Obergrenze. Empfehlung: vorerst behalten.
2. **Bleibt das Inhaltsverzeichnis in der Suche?** Heute enthält die Antwort alle
   Abschnittstitel jeder Notiz mit einem Treffer. Bei langen Notizen ist das viel.
   Empfehlung: weglassen. An `taflux-cloud` fehlt dann der Aufbau der Notiz, weil es dort
   kein `read_note` gibt.
3. **Welche Werkzeuge verlangen die Prüfsumme?** Empfehlung: alle, mit denen ein Agent Text
   oder Titel eines Abschnitts ändert oder ihn löscht (`write_section`,
   `promote_heading`, `set_heading`, `delete_section`).
4. **Was gilt für `propose_change` an `taflux-cloud`?** Es verlangt heute den alten Text und
   hält davon eine Prüfsumme fest, damit ein Mensch sieht, ob sich der Abschnitt seither
   geändert hat. Die kurze Prüfsumme wäre auch hier einfacher. Zu klären ist, womit der
   Endpunkt sie vergleicht, wenn seine Datenbank noch nicht auf dem neuesten Stand ist.
5. **Welche Obergrenzen passen?** Das zeigt erst eine Messung mit den wirklich verwendeten
   Modellen.

## Messen

**Vor dem Bauen** den heutigen Stand festhalten, mit einem lokalen und einem Cloud-Modell
und immer denselben Fragen. Eine Demo reicht für die Geschwindigkeit. Ob die Kanten helfen,
zeigt nur ein echter Bestand.

`TAFLUX_TIMING=all` schreibt für jeden Aufruf eine Zeile mit der Dauer ins Log. Daraus
ergeben sich Zahl und Dauer der Aufrufe. Zusätzlich festhalten:

- die Zeit von der Frage bis zur fertigen Antwort,
- die Grösse der Antworten von taflux,
- ob die Zusammenfassung die wichtigen Abschnitte enthält, auch Ausnahmen und
  Widersprüche.

Ist die Summe der Aufrufe viel kleiner als die ganze Zeit, liegt die übrige Zeit beim
Modell und beim Client. Dann helfen weniger Runden und kürzere Antworten.

**Nach dem Bauen** dieselben Fragen nochmals stellen. Schneller allein genügt nicht: Die
Zusammenfassungen dürfen nicht schlechter werden.

## Reihenfolge

1. Den heutigen Stand messen.
2. `read_sections` mit Kanten und Prüfsumme bauen, dann `read_section` entfernen.
3. Die Suche auf Auszüge umstellen und die Anleitung ergänzen.
4. Die Prüfsumme beim Ändern verlangen und `read_note` für Agenten verkleinern.
5. Nochmals messen und die Obergrenzen festlegen.

Schritt 3 darf nicht vor Schritt 2 kommen: Sonst sähe ein Agent an `taflux-cloud` weniger
Text als heute und könnte ihn nicht nachladen.
