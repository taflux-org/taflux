# Entwurf: Vorrang zwischen widersprüchlichen Regeln

Stand 2026-11-09: **entschieden und gebaut** (Abschnitt 11 sagt, wie und wo
abgewichen wurde). Anlass: «Intern gilt erste Klasse, sonst
die Grundregel» ist eine Rangordnung zwischen zwei Abschnitten. Dieser
Entwurf klärt, was davon schon existiert, was fehlt und wie es gebaut werden
könnte. Zusammenhang: `demo-szenarien-kanten.md` (Grundsatz «kein bekannter
Widerspruch im bestätigten Wissen»).

<a id="tfx-dd9c232"></a>
## 1. Was es schon gibt — und was davon wirkt

*Nachgeführt 2026-11-18:* Die Rangordnung zwischen Bundles unten ist mit
den Includes entfallen (ADR 0017); es gibt keinen Vorschlag mehr, wer
gewinnt, und `resolvePrecedence` ist entfernt. Was folgt, ist der Stand vom
2026-11-09.

**Im Konzept** (Abschnitt «Vorrang bei widersprüchlichen Regeln») stand eine
Rangordnung zwischen Bundles:

- **Wer einschliesst, gewinnt.** Schliesst Bundle A Bundle B ein, ist A der
  nähere Zusammenhang und B das mitgebrachte Allgemeine. Bei Abweichung gilt
  A.
- **Ist die allgemeine Regel verbindlich (`tier: binding`), darf sie nicht
  überstimmt werden.** Die Abweichung ist dann kein Vorrang, sondern ein
  Konflikt, den ein Mensch klärt.
- **Zwei Bundles, die sich nicht einschliessen, haben keine Rangfolge.**
  Widersprechen sie sich, werden beide ausgeliefert und als widersprüchlich
  markiert. Eine feste Reihenfolge wurde ausdrücklich verworfen, weil sie
  still einen Gewinner wählen würde.

**Im Code** gibt es dazu die Funktion `resolvePrecedence`
(`knowledge-store/src/precedence.ts`, mit Tests). **Aufgerufen wird sie
nirgends.** Weder die Suche noch der Editor verwenden sie.

**Die Kante «ausnahme_von»** sagt heute schon, welche Regel gewinnt: Der
Abschnitt, der die Kante besitzt, ist die Ausnahme und hat Vorrang vor dem
Ziel. Auch das wird nirgends ausgewertet. Der Agent erfährt es nicht.

**Befund:** Die Rangordnung ist gedacht und zur Hälfte programmiert, aber
nicht angeschlossen.

## 2. Warum die Rangordnung nicht einfach über alle Treffer laufen kann

Die naheliegende Idee wäre: Bei jeder Suche alle Treffer nach Bundle ordnen
und den allgemeineren als «überstimmt» kennzeichnen. Das geht schief. Zwei
Treffer aus verschiedenen Bundles handeln meist von verschiedenen Dingen:
eine Bahnregel und eine Hotelregel. Die Hotelregel wäre dann «überstimmt»,
obwohl ihr nichts widerspricht.

Vorrang braucht zuerst die Feststellung, dass zwei Abschnitte **dieselbe
Frage verschieden beantworten**. Das kann das System nicht selbst erkennen.
Es erfährt es nur über eine Kante: «widerspricht» (Frage offen) oder
«ausnahme_von» (Frage entschieden).

**Folgerung: Vorrang gilt zwischen zwei Abschnitten, die durch eine solche
Kante verbunden sind, nicht zwischen Bundles allgemein.** Die
Bundle-Struktur liefert für so ein Paar nur den *Vorschlag*, wer gewinnen
sollte. Entscheiden tut ein Mensch.

## 3. Das Modell: drei Zustände eines Paares

| Zustand | Kante | Bedeutung für Leser und Agent |
|---|---|---|
| **offen** | `widerspricht` | Beide Seiten gelten als unbestätigt (siehe Entscheid 1 unten). Beide werden ausgeliefert, mit Hinweis «widerspricht X, Klärung offen» und der Notiz. *Seit 2026-11-27 ([ADR 0049](../adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)):* Gilt die eine Regel übergreifend (`shared`) und die andere nur in einem anderen Bundle (`local`), ist nur diese blockiert; die übergreifende trägt den Hinweis «gilt hier; offen nur im Bundle von X». |
| **entschieden: Ausnahme** | `ausnahme_von` (Besitzer → Ziel) | Der Besitzer hat Vorrang, wo er gilt. Beide dürfen bestätigt sein. Ausgeliefert mit «Ausnahme zu X, hat Vorrang» bzw. «Ausnahme dazu: Y, hat dort Vorrang». |
| **entschieden: abgelöst** | `ersetzt` + `superseded_by` | Eine Seite ist Archiv. Gibt es schon. |
| **entschieden: beide gelten** *(seit 2026-11-23, ADR 0036)* | `anders_geregelt_in` (Rolle `parallel`) | Beide Regeln gelten, jede in ihrem eigenen Bereich; kein Vorrang. Beide dürfen bestätigt sein. Ausgeliefert mit «anders geregelt in X». Entsteht nur beim Auflösen. |

**Wann gilt die Ausnahme?** Das «sonst» in «intern erste Klasse, sonst
Grundregel» hat zwei Teile:

- **Wer die Ausnahme überhaupt sieht**, regelt die Bundle-Struktur. Wer nur
  `foundation` liest, sieht die interne Regel nie. Für ihn gilt die
  Grundregel, und er erfährt auch nichts von der Ausnahme (sie ist
  vertraulich).
- **Unter welchen Bedingungen** sie gilt («wenn unterwegs gearbeitet wird»),
  steht im Text der Ausnahme. Diese Bedingungen bilden wir nicht formal ab:
  Der Agent liest den Text. Die Struktur sagt *wer gewinnt*, der Text sagt
  *wann*.

**Geltungsbereich** *(seit 2026-11-23, ADR 0036):* Gelten beide Regeln nur
in ihrem eigenen Bundle (`scope: local`) und liegen sie in verschiedenen
Bundles, ist eine Kante «widerspricht» zwischen ihnen kein offener
Widerspruch: Sie blockiert nichts und wird als «anders geregelt in»
ausgeliefert. Beispiel: zwei Projekte mit je eigenem, verbindlichem
Styleguide. Eine neue solche Kante wird abgewiesen.

**Ketten:** C ist Ausnahme zu B, B ist Ausnahme zu A ergibt C vor B vor A.
Das ist erlaubt.

**Kreise** (A ist Ausnahme zu B und B zu A) sind sinnlos und werden beim
Speichern abgewiesen. Ebenso eine gleichzeitige «widerspricht»- und
«ausnahme_von»-Kante zwischen demselben Paar.

**Richtung über Bundle-Grenzen** *(geändert 2026-11-18, ADR 0017):* Die
Kante selbst sagt, welche Regel die Ausnahme ist; sie darf in beide
Richtungen zeigen. *Bis 2026-11-18* durfte eine Kante nur in ein
eingeschlossenes Bundle zeigen, eine Ausnahme also nur vom Spezielleren zum
Allgemeineren (intern → Grundlage); sollte die Grundregel gewinnen, wurde
die interne Regel abgelöst. Mit den Includes entfallen.

**Wie eine Ausnahme entsteht** *(seit 2026-11-18, ADR 0018):* nur beim
Auflösen eines Widerspruchs. Direkt lässt sich «ausnahme_von» nicht setzen.
Sagt eine Regel dasselbe wie eine andere nur genauer und gelten beide, ist
das eine Verfeinerung (Kante «verfeinert», Rolle `refinement`): kein
Vorrang, beide werden ausgeliefert. *(Seit 2026-11-26,
[ADR 0047](../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md):
Über Bundle-Grenzen entsteht eine Ausnahme mit Antrag im Bundle der
Ausnahme und Genehmigung bei den Verantwortlichen der Regel, gebunden an
den Hash beider Texte; Einzelheiten in
[`kanten-ueber-bundle-grenzen.md`](kanten-ueber-bundle-grenzen.md#tfx-6c8d63f).)*

**Verbindliche Regeln:** Eine Ausnahme zu einer verbindlichen Regel ist
erlaubt, aber nur als bestätigte Entscheidung eines Menschen. Ein Agent darf
sie vorschlagen, nicht setzen. Der Editor weist beim Auflösen darauf hin,
dass hier eine verbindliche Regel durchbrochen wird.

<a id="tfx-c0e7128"></a>
## 4. Das Auflösen eines Widerspruchs

Ein neues Werkzeug `resolve_contradiction`, nur für Menschen, ersetzt in
einem Schritt die «widerspricht»-Kante durch das Ergebnis:

| Ergebnis | Was geschieht |
|---|---|
| **Ausnahme** | `widerspricht` wird entfernt, `ausnahme_von` vom Gewinner zum anderen gesetzt. Nur möglich, wenn der Gewinner auf den anderen zeigen darf (gleiches Bundle oder er schliesst das andere ein). |
| **Eine Seite ablösen** | Die Verliererseite wird `superseded` mit Nachfolger, `ersetzt`-Kante. Die «widerspricht»-Kante fällt weg. |
| **Kante war falsch** | Die «widerspricht»-Kante wird entfernt. |
| **Beide gelten, je für sich** *(seit 2026-11-23, ADR 0036)* | Die «widerspricht»-Kante wird zu `anders_geregelt_in` (Rolle `parallel`), beim selben Besitzer, mit der Notiz. Kein Gewinner, kein Vorrang. |

Die Notiz geht mit, zum Beispiel «Entscheid GL vom 12.11.2026». Beide Seiten
öffnen sich zur Prüfung, wie bei jeder Kantenänderung. Wer aufgelöst hat,
kann sie danach gleich bestätigen, weil kein offener Widerspruch mehr
besteht.

**Vorschlag aus der Struktur:** Beim Auflösen zeigt der Editor, was die
Bundle-Regel empfiehlt. Hier wird `resolvePrecedence` endlich angeschlossen.
Im Demo: «`internal` schliesst `foundation` ein, die Grundregel ist nur eine
Empfehlung. Vorschlag: Die interne Regel hat Vorrang.» Ist die Grundregel
verbindlich: «Die Grundregel ist verbindlich. Eine Ausnahme durchbricht sie;
das sollte die zuständige Person entscheiden.»

<a id="tfx-b0d34e4"></a>
## 5. Was der Agent erfährt (Entscheid 3 aus der Liste unten)

Jeder Suchtreffer, der an einem offenen Widerspruch oder an einer Ausnahme
beteiligt ist, bekommt eine kurze Angabe dazu:

```json
"precedence": [
  { "kind": "exception_to", "other": "bnd_f0a001:sec-85877d",
    "title": "Lange Strecken", "wins": "this",
    "note": "Entscheid GL vom 12.11.2026" },
  { "kind": "contradicts", "other": "…", "title": "…", "wins": "open",
    "note": "Klärung mit der Geschäftsleitung offen." }
]
```

- **Nur Titelzeile und Adresse der anderen Seite, nicht ihr Text.** Das
  entspricht der bestehenden Regel «Breite ist billig, Tiefe ist teuer». Der
  Agent kann die andere Seite gezielt nachlesen.
- **Nur, was der Leser sehen darf.** Wer nur `foundation` liest, erfährt
  nichts von der internen Ausnahme, auch nicht ihre Existenz. Dasselbe gilt
  für den Vertrauensraum: Im Demo ist die interne Regel vertraulich. Das
  Cloud-Modell darf nur bis «intern» sehen und bekommt daher bei der
  Grundregel keinen Hinweis darauf. Dafür ist in der Offenlegungstabelle der
  Grund `contradiction` schon vorgesehen. Er wird hier verwendet, nicht neu
  erfunden.
- **Die Werkzeugbeschreibung sagt dem Agenten, was zu tun ist:** Bei
  `wins: this` gilt der Treffer, bei `wins: other` die andere Seite, bei
  `open` beide nennen und auf die offene Klärung hinweisen, nicht wählen.

<a id="tfx-5aeddbd"></a>
## 6. Woran der Code die Bedeutung der Kantentypen erkennt

Bisher erkennt der Editor einen Widerspruch am Synonym `contradicts`. Mit
Vorrang braucht der Code drei Bedeutungen: Widerspruch, Ausnahme, Ablösung.
Drei Synonyme als Erkennungszeichen wären verwirrend. Vorschlag: ein eigenes
Feld im Vokabular.

```yaml
relations:
  - term: widerspricht
    role: contradiction
  - term: ausnahme_von
    role: exception
  - term: ersetzt
    role: supersedes
```

Höchstens ein Begriff je Rolle; das prüft die Speicherkontrolle. Seit
2026-11-18 gibt es eine vierte Rolle, `refinement` (Kante «verfeinert»,
ADR 0018). Die Namen
bleiben frei wählbar. Das Synonym `contradicts` bleibt als zweiter Weg
erhalten, bis bestehende Vokabulare umgestellt sind.

Seit 2026-11-25 hat jede Relation zudem das Pflichtfeld `reverse`: wie die
Kante vom Ziel aus heisst («gilt mit Ausnahme von» zu `ausnahme_von`). Der
Name am Ziel hängt am Begriff, nicht an der Rolle
([ADR 0044](../adr/0044-jede-relation-hat-eine-gegenrichtung.md)).

<a id="tfx-1e284a9"></a>
## 7. Oberfläche

- **An der Kante «widerspricht»:** Knopf «Auflösen…» mit den drei Ergebnissen
  aus Abschnitt 4 und dem Vorschlag aus der Struktur.
- **An einer Ausnahme:** Beim Besitzer steht «hat Vorrang vor: Lange
  Strecken», beim Ziel «Ausnahme dazu: Bahn erste Klasse, hat dort Vorrang».
  In der Ergebnisliste eine ruhige Markierung «Ausnahme», nicht rot.
- **Bestätigen bei offenem Widerspruch** wird verweigert. Die Meldung nennt
  die andere Seite und bietet «Auflösen…» an. *Seit 2026-11-27 (ADR 0049)*
  nicht bei einer übergreifenden Regel, der eine Regel eines anderen
  Bundles widerspricht, die nur dort gilt.
- **Prüfliste:** eine eigene Kategorie «Widerspruch klären», zuoberst, beide
  Seiten nebeneinander.
- **Übersicht:** ein Suchfilter für offene Widersprüche.

## 8. Demo

- **Offener Fall:** Die Bahnregeln (intern ↔ Grundlage) bleiben
  widersprüchlich und unbestätigt.
- **Aufgelöster Fall:** Die Alpha-Regel «Anreise» ist schon heute
  `ausnahme_von` der Grundregel. Sie bekommt eine Notiz und zeigt im Editor
  und in der Suche, wer Vorrang hat.
- **Optional ein dritter Fall:** Ein Widerspruch im Februar wird im Juni zur
  Ausnahme aufgelöst. So sieht man auch das Auflösen selbst in der
  Geschichte.

## 9. Aufwand (grob)

| Teil | Umfang |
|---|---|
| Bibliothek: Rollen im Vokabular, Kreisprüfung, Paar-Urteil aus `resolvePrecedence`, Bestätigungssperre | ~1 Tag |
| Server: `resolve_contradiction`, Angaben in Suchtreffern samt Sichtbarkeitsprüfung | ~2 Tage |
| Editor: Auflösen, Anzeige Vorrang, Prüfliste, Filter, vier Sprachen | ~2 Tage |
| Demo, Beispiel-Repo, Tests, Doku | ~1 Tag |

## 10. Entscheidungen (alle vier am 2026-11-09 so angenommen)

1. **Vorrang nur paarweise über Kanten**, die Bundle-Regel nur als
   Vorschlag beim Auflösen (Abschnitt 2)? *Empfehlung:* ja.
2. **Ausnahme zu einer verbindlichen Regel:** erlaubt als bestätigte
   Entscheidung eines Menschen, mit Hinweis? *Empfehlung:* ja.
3. **Rollen im Vokabular (`role:`)** statt Erkennung am Synonym?
   *Empfehlung:* ja.
4. **Bedingungen bleiben Text**, keine formale Abbildung von «wann»?
   *Empfehlung:* ja. Eine Bedingungssprache wäre ein eigenes Projekt, und der
   Agent liest den Text ohnehin.

## 11. Umsetzung (2026-11-09)

**Gebaut wie beschrieben:**

- Rollen im Vokabular (`role: contradiction | exception | supersedes`); die
  Speicherkontrolle verweigert jede Änderung, solange zwei Begriffe dieselbe
  Rolle beanspruchen. Ohne Rolle gilt weiter das Synonym `contradicts` als
  Widerspruch.
- Bestätigen bei offenem Widerspruch zu einem gültigen Abschnitt wird
  verweigert, an beiden Enden, auch bei «Speichern + geprüft» und auch, wenn
  der Widerspruch nur der Vorschlag eines Agenten ist.
- `resolve_contradiction` mit den drei Ergebnissen. Bei «Ablösen» bekommt
  der Gewinner die Kante «ersetzt» nur, wo er auf den Verlierer zeigen darf;
  `superseded_by` beim Verlierer steht immer.
- `list_relations` liefert bei einem Widerspruch den Vorschlag aus der
  Bundle-Struktur (über `resolvePrecedence`) und welche Ergebnisse die
  Bundle-Regeln erlauben. Der Editor zeigt die übrigen ausgegraut, mit Grund.
- Suchtreffer tragen `precedence` (Abschnitt 5), aus dem Index des eigenen
  Vertrauensraums.
- Editor: «Auflösen…», Anzeige «hat Vorrang, wo sie gilt» bzw. «Ausnahme
  dazu, hat dort Vorrang», ruhige Markierung «Ausnahme» in der Liste,
  Kategorie «Widerspruch klären» zuoberst in der Prüfliste.
- Demo: Die Bahnregeln bleiben ein offener Widerspruch, beide unbestätigt.
  Die Alpha-Regel «Anreise» wird im Februar als Widerspruch erfasst und im
  Mai zur Ausnahme aufgelöst (der optionale dritte Fall aus Abschnitt 8,
  zusammen mit dem zweiten).

**Abweichungen und Ergänzungen:**

- **Verborgene andere Seite:** Liegt die andere Seite einer Ausnahme oder
  eines Widerspruchs ausserhalb des Vertrauensraums, erfährt das Modell
  nichts, auch nicht, dass es sie gibt. Der Fall steht nur im Audit-Log
  (Grund `contradiction`, mit den Kennungen). Die Offenlegungstabelle würde
  für das Modell je nach Raum mehr erlauben; ich habe die vorsichtigste
  Stufe gewählt, weil schon «es gibt eine Ausnahme» eine vertrauliche Regel
  verrät.
- **Übersicht** über offene Widersprüche: kein neuer Filter, sondern der
  bestehende Prüfgrund: `prüfgrund:widerspruch` findet sie in jeder Ansicht.
- **Zusätzlich:** Auch `set_relation` prüft das Paar über Dateigrenzen. Eine
  Ausnahme darf keinen Kreis schliessen, und zwischen zwei Abschnitten steht
  nie zugleich ein Widerspruch und eine Ausnahme (Meldung «Auflösen…
  verwenden»). Die Speicherkontrolle sieht nur eine Datei; ohne diese Prüfung
  liesse sich die Regel aus Abschnitt 3 über zwei Dateien umgehen.
- **Leserkreise:** Die Suche filtert heute nach Vertrauensraum, noch nicht
  nach den Lesern eines Bundles (Meilenstein 5). Die Vorrang-Hinweise folgen
  derselben Grenze wie die Treffer selbst.
