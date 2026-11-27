# Erweiterung: Fragen je Abschnitt beim Einlesen erzeugen (doc2query)

*Notiz 2026-11-26, nicht eingeplant. Entstanden aus den Prüf-Suchen gegen die
grosse Demo ([`entwurf/suche-nach-bedeutung-im-editor.md`](../entwurf/suche-nach-bedeutung-im-editor.md#tfx-b41c7e2),
§8.3b). Vom Nutzer als spätere Möglichkeit festgehalten; verworfen wurden am
selben Tag zwei andere Wege (unten).*

## Was heute gilt

Die Suche nach Bedeutung vergleicht den Vektor der Anfrage mit dem Vektor
jedes Abschnitts. Bei einzelnen Wörtern trennt das schlecht: «Urlaub» findet
«Ferienanspruch» mit einem Kosinus von 0,466, aber «Ruhezeiten für
Berufschauffeure» findet «Arbeitszeit» mit 0,456, obwohl dieser Abschnitt die
Frage nicht beantwortet. Ganze Fragen trennen deutlich besser: Ihr richtiger
Treffer liegt bei 0,58–0,87, und der Reranker 4B gibt ihm meist 0,98–1,00.

## Was damit gemeint wäre

doc2query (Fragen aus dem Dokument): Beim Einlesen erzeugt ein lokales
Sprachmodell (Large Language Model, LLM) zu jedem Abschnitt zwei oder drei
Fragen, die der Abschnitt beantwortet. Beispiel zu «Ferienguthaben»: «Wie
viele Ferientage kann ich ins nächste Jahr übernehmen?».

Wer was wann tut:

- **Beim Einlesen** liest der Indexdienst einen neuen oder geänderten
  Abschnitt. Er schickt den Text an das Sprachmodell und bekommt die Fragen
  zurück. Er berechnet für jede Frage einen Vektor und schreibt Fragen und
  Vektoren in die Suchdatenbank, neben den Abschnitt, aus dem sie stammen.
- **Bei der Suche** vergleicht der Server den Vektor der Anfrage auch mit den
  Vektoren der Fragen. Eine passende Frage erscheint im Editor unter
  «Meintest du …» (eine Frage, nicht ein Titel); ein Klick führt zum
  Abschnitt, aus dem sie stammt.
- **Im Repository** steht nichts davon: Die Fragen sind abgeleitete Daten
  wie die Vektoren und entstehen beim Einlesen neu.

## Vorteile

- Ein einzelnes Wort trifft auf ganze Fragen, also auf die Art Text, bei der
  die Suche gut trennt.
- Keine Wartezeit bei der Suche: Alles ist beim Einlesen berechnet.
- Die Vorschläge sind echte Fragen, nicht nur Titel von Abschnitten.

## Nachteile

- Der Indexdienst braucht ein weiteres Modell auf dem Mac, mit mehr
  Arbeitsspeicher, und jeder neue oder geänderte Abschnitt einen Aufruf mehr
  beim Einlesen.
- Die Fragen erzeugt die KI. Nach dem Grundsatz von taflux sind sie nur
  Vorschläge, nie bestätigtes Wissen; der Editor muss sie als solche zeigen.
- Eine falsche Frage führt auf einen Abschnitt, der sie nicht beantwortet.

## Sicherheit: das Wichtigste

Eine erzeugte Frage verrät den Inhalt ihres Abschnitts. Darum gilt für sie
dasselbe wie für den Abschnitt selbst:

- dasselbe Bundle: Wer den Abschnitt nicht lesen darf, sieht auch die Frage
  nicht;
- dieselbe Klassifizierung und dieselbe Zulassung in die Trust Spaces
  (Vertrauensräume): Eine Frage zu einem geheimen Abschnitt kommt nie in den
  Index eines Raums, in den der Abschnitt nicht darf, etwa den des
  Cloud-Endpunkts;
- dasselbe Modell wie beim Einlesen des Abschnitts: Ein Sprachmodell
  ausserhalb des Rechners würde den Text nach draussen schicken.

Ob die heutige Zulassung (`admissionInputFor`, `spaceAdmits`) sich dafür
ohne Änderung nutzen lässt, ist ungeprüft. Die Offenlegung gehört zu den
sicherheitskritischen Stellen (`docs/arbeitsweise.md`, «Sicherheitskritische
Stellen»); eine Änderung dort nur nach Rückfrage.

## Wie es zuerst gemessen würde

Vor jedem Bau ein Versuch mit dem Prüfskript
(`pnpm --filter @taflux/mcp-server test:search-quality`): die Fragen zur
grossen Demo einmal erzeugen, mit einlesen und messen, ob einzelne Wörter
wie «Urlaub», «Gehalt», «Kündigung» damit klarer zum richtigen Abschnitt
finden und die Anfragen «ähnlich, falsch» nicht.

## Verworfen am 2026-11-26

- **Zu ganzen Fragen ermuntern** (Hinweis im Suchfeld): bringt nach Ansicht
  des Nutzers nichts.
- **Die Frage bei jeder Suche erzeugen** (Hypothetical Document Embeddings,
  HyDE: das Sprachmodell macht aus der Anfrage eine Frage oder eine erfundene
  Antwort, gesucht wird mit deren Vektor): kostet wie der Reranker bei jeder
  Suche 1–3 s.

## Anlass zum Bauen

- Die Suche nach Bedeutung findet bei einzelnen Wörtern zu oft das
  Falsche, und Block 2 «Ähnliche Abschnitte» der gemischten Anzeige reicht
  nicht («Meintest du …» aus den Titeln der Treffer wurde am 2026-11-26
  verworfen, weil Block 2 dieselben Titel zeigt).

## Offen

- Welches Sprachmodell, und ob es auf dem Mac neben Embedding-Modell und
  Reranker Platz hat.
- Wie viele Fragen je Abschnitt, und ob sie nach einer Änderung des
  Abschnitts neu entstehen (vermutlich ja, wie die Vektoren).
- Die Zulassung der Fragen in die Trust Spaces (oben).
