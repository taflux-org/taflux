# Entwurf: Kantenvorschläge überarbeiten — weniger Einstellungen, richtige Richtung, schneller bestätigen

*Entwurf vom 2026-12-14, aus einem Gespräch mit dem Nutzer über die
Einstellungen «Kantenvorschläge durch ein Sprachmodell». Alle Punkte sind
entschieden. Baut auf
[ADR 0085](../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md)
und [`kantenvorschlaege-durch-ki.md`](kantenvorschlaege-durch-ki.md) auf.
Beim Bau entstehen zwei ADRs: einer für die Regel zwischen zwei Bundles mit
`scope: local` und die geschützten Begriffe (löst ADR 0036 und ADR 0046 in
diesem Punkt ab), einer für die Änderungen an den Kantenvorschlägen
(ergänzt ADR 0085). Ideen, die nicht gebaut werden, stehen in
[`further_dev/kantenvorschlaege-laerm-und-gewichte.md`](../further_dev/kantenvorschlaege-laerm-und-gewichte.md).*

<a id="tfx-f7571fe"></a>
## 1. Begriffe, wie sie in diesem Entwurf gebraucht werden

- **Abschnitt:** ein Textstück in einer Notiz, mit Titel und Text. Eine
  Regel ist ein Abschnitt, dessen Inhalt eine Regel ist.
- **Kante:** eine Verbindung zwischen zwei Abschnitten mit einer Art aus
  dem Vokabular, zum Beispiel «verfeinert».
- **Ausgangsabschnitt und Zielabschnitt:** Eine Kante wird nur bei einem
  der zwei Abschnitte gespeichert, im Dateikopf seiner Notiz, in seiner
  Zeile: `edges: [{type: verfeinert, to: <Zielabschnitt>}]`. Diesen
  Abschnitt nennt der Entwurf Ausgangsabschnitt, den anderen
  Zielabschnitt. Beim Zielabschnitt steht nichts; der Editor zeigt dort
  beim Lesen den Namen der Gegenrichtung an («verfeinert durch»), den er
  aus dem Vokabular nimmt (Feld `reverse`,
  [ADR 0044](../adr/0044-jede-relation-hat-eine-gegenrichtung.md), dort
  «Halter» genannt).
- **Wer eine Kante bestätigen darf**
  ([ADR 0046](../adr/0046-kanten-ueber-bundle-grenzen-nennen-schreiben-bestaetigen.md)):
  eine Person mit der Rolle `confirmer` im Bundle des Ausgangsabschnitts,
  die beide Abschnitte lesen darf.
- **Rolle einer Art:** ein Feld im Vokabular, an dem der Code die
  Bedeutung erkennt, gleich wie die Firma die Art nennt. Arten mit Rolle
  bestimmen, welcher Text gilt oder Vorrang hat («widerspricht»,
  «ausnahme_von», «ersetzt», «verfeinert», «anders_geregelt_in»). Arten
  ohne Rolle ändern daran nichts; sie zeigen einen Hinweis an und
  erweitern die Suche.
- **Suggester:** der Prozess `taflux-suggester`. Er findet Abschnitte mit
  neuem oder geändertem Text, gibt sie mit inhaltlich ähnlichen Abschnitten
  (den Kandidaten) dem Sprachmodell und schreibt dessen Vorschläge in das
  Protokoll.
- **Protokoll:** die Dateien `.taflux/edge-suggestions/<jahr-monat>.jsonl`,
  nicht in git. Ein **Vorschlag** steht nur dort. Er wird erst zur Kante,
  wenn eine Person ihn annimmt.
- **Policy:** die Datei `schema/edge-suggestions.md` in git. Sie legt fest,
  was der Suggester darf.
- **`scope: local`:** am Manifest eines Bundles; die Regeln des Bundles
  gelten nur dort
  ([ADR 0036](../adr/0036-widersprueche-ueber-bundle-grenzen.md),
  [ADR 0049](../adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)).

<a id="tfx-1d7b621"></a>
## 2. Ausgangslage: was heute nicht stimmt

Befunde im Code, Stand dieses Entwurfs:

1. **Der Admin muss Arten von Kanten wählen, ohne Zahlen zu haben**: eine
   Liste für alle Bundles und je Bundle «eigene Arten». Ob eine Art vor
   allem abgelehnt wird, zeigen erst die Entscheide.
2. **Vorschläge, die beim Annehmen mit Sicherheit scheitern.** Bevor der
   Suggester einen Vorschlag ins Protokoll schreibt, prüft er Format,
   Kandidat, Art, Grund und Grenzen (`suggester/run.ts:208`, `admitAnswer`).
   Er prüft nicht, ob `set_relation` die Kante annehmen würde. Beim Klick
   auf «Annehmen» ruft der Editor genau dieses Werkzeug auf. Zwei Fälle:
   - «anders_geregelt_in» lehnt `set_relation` immer ab; die Kante entsteht
     nur beim Auflösen eines Widerspruchs (`relations.ts:207`,
     `parallel_by_resolving`). Die Policy filtert sie nicht heraus.
   - Zwischen zwei Bundles mit `scope: local` lehnt `set_relation` Arten
     mit Rolle ab (`relation-guards.ts`, `assertScopeAdmits`;
     `relations.ts:301`).

   Wer es merkt: die Person, die «Annehmen» klickt. Sie sieht eine
   Fehlermeldung, und der Vorschlag bleibt bis zu 30 Tage in der Liste
   (`EdgeSuggestions.tsx:98–101`).
3. **Die Richtung ist fest.** Das Modell darf nur Kanten vom geänderten
   Abschnitt zu einem Kandidaten vorschlagen, und nur mit den Namen der
   Arten, nie mit den Namen der Gegenrichtung (`run.ts:286` und
   `answerSchema`). Ändert sich die allgemeine Firmenregel «Ab 2 m
   Absturzhöhe Seitenschutz», kann das Modell nicht vorschlagen, dass die
   Projektregel «Am Shed-Dach immer Auffangsicherung» die Firmenregel
   verfeinert.
4. **Bei 5 offenen Vorschlägen fragt der Suggester gar nicht mehr**
   (`run.ts`, Abbruch bei `openForFrom >= max_open_per_section`). Ein
   besserer sechster Vorschlag kommt nicht zustande.
5. **«ausnahme_von» darf das Modell nicht vorschlagen**
   (`relationsFor` in `edge-suggestion-policy.ts`), weil «Annehmen»
   `set_relation` aufruft und `set_relation` eine Ausnahme ablehnt
   ([ADR 0018](../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md)).
6. **Die Einstellungen zeigen die Kennung eines eigenen Bereichs**
   (`bereiche/baoopv1azg1i6xfutsg98rax`), obwohl
   [ADR 0078](../adr/0078-my-area-a-bundle-read-by-one-person.md), Punkt 9,
   keine Kennungen im Editor erlaubt. Ein Admin kann pro Bereich nichts
   sinnvoll entscheiden.
7. **Der Einstellungsdialog verliert Änderungen ohne Warnung.** Ein Klick
   neben den Dialog oder Escape schliesst ihn (`SettingsModal.tsx`,
   `Dialog.Root` mit `onOpenChange`), und der Entwurf der Policy, der nur
   im Zustand des Formulars liegt, ist weg. Der einzige Knopf «Speichern»
   steht am Ende eines langen Formulars, in der Kategorie «Prüfrhythmus»,
   unter einem zweiten Formular mit eigenem Knopf.
8. **Der Dialog nutzt den Platz schlecht.** Er ist höchstens 1000 × 680
   Pixel gross (`styles.css`, `.modal`). Die Beschreibung belegt die linke
   Hälfte jeder Einstellung, darunter bleibt alles leer; jedes Bundle
   bricht in zwei Zeilen um.
9. **Kanten und Abschnitt werden an verschiedenen Stellen bestätigt**, und
   unter «Zusammenhang» stehen die Struktur-Kanten (Teil von, Geschwister)
   gleich gewichtet neben den Kanten, die Menschen gesetzt oder
   vorgeschlagen haben.

<a id="tfx-7810a23"></a>
## 3. Kanten zwischen zwei Bundles mit `scope: local`

Gemeint sind zwei Abschnitte in zwei **verschiedenen** Bundles, die
**beide** `scope: local` haben. Innerhalb eines Bundles ändert sich nichts:
Dort sind wie bisher alle Arten erlaubt, gleich ob das Bundle `local` oder
`shared` ist.

<a id="tfx-3857a98"></a>
### 3.1 Die Regel

Zwischen zwei solchen Abschnitten erlaubt `set_relation` nur noch die Art
mit der neuen Rolle `related` (in der Demo «betrifft»). Abgelehnt werden
dort neu auch Arten ohne Rolle wie «beruht_auf» und «gilt_nur_mit».

Begründung: `scope: local` heisst, dass jede der zwei Regeln nur in ihrem
Bundle gilt und nach aussen nichts bewirkt. Eine Aussage wie «gilt nur mit»
oder «beruht auf» über die Grenze hinweg setzt voraus, dass der andere Text
hier etwas gilt. «betrifft» sagt nur, dass die zwei Texte vom selben
handeln. Das reicht für den Austausch zwischen Projekten: Wer im einen
Projekt eine Lösung sucht, findet die des anderen.

Die Ablehnung ist ein eigener Schritt vor dem Schreiben, wie
`assertScopeAdmits` heute, mit Kennung und einem Satz, was stattdessen zu
tun ist («Verbinde die zwei Abschnitte mit ‹betrifft› oder lass sie
unverbunden.»).

Verweise im Text (ein Link im Text eines Abschnitts, beim Lesen als Kante
«mentions» berechnet) bleiben erlaubt. Sie setzt niemand als Kante.

<a id="tfx-ab159ea"></a>
### 3.2 Die neue Rolle `related`

- Der Code erkennt die Art an der Rolle, nie am Namen, weil jede Firma
  die Namen selbst festlegt.
- Ein Begriff mit der Rolle `related` muss als Gegenrichtung sich selbst
  haben (`reverse` gleich dem Begriff). Sonst lädt das Vokabular nicht,
  wie bei einem fehlenden `reverse` (ADR 0044).
- Wie jede Rolle darf sie nur ein Begriff tragen (`gate.ts:440`,
  `vocab_role_claimed`).
- Kanten mit der Rolle `related` gehören zur Klasse ohne Rolle aus
  [ADR 0048](../adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md),
  Punkt 3: Wer einen Abschnitt bestätigt, bestätigt solche Kanten, die
  schon in der Notiz stehen, mit.

<a id="tfx-2ed15f6"></a>
### 3.3 Begriffe mit einer Rolle sind geschützt

Heute löscht `remove_vocabulary_term` jeden unbenutzten Begriff, auch
«widerspricht» und «ausnahme_von» (`vocabulary.ts`, ab Zeile 477). Danach
kann niemand mehr einen Widerspruch als Ausnahme auflösen, und niemand
erfährt es.

Neu gilt für **jeden** Begriff mit einer Rolle:

- Er lässt sich nicht löschen (`remove_vocabulary_term`).
- Er lässt sich nicht in einen anderen Begriff aufgehen lassen
  (`merge_vocabulary_terms` mit ihm als `from`). Als Ziel einer
  Zusammenlegung (`into`) bleibt er erlaubt.
- Umbenennen bleibt erlaubt (`rename_vocabulary_term`): Der Name ist
  Sache der Firma.

Beide Ablehnungen bekommen eine Kennung in `reasons.ts` und einen Text in
den vier Sprachen des Editors. Der Editor bietet «Löschen» und
«Zusammenlegen» bei einem solchen Begriff nicht an und sagt, warum.

<a id="tfx-6be04dd"></a>
### 3.4 Wenn der Begriff mit der Rolle `related` fehlt

Der Server legt ihn nicht selbst an: Das wäre ein Commit, um den niemand
gebeten hat. Stattdessen (fail-closed, im Zweifel ablehnen):

- Zwischen zwei Abschnitten in zwei `local`-Bundles ist dann keine Kante
  möglich. `set_relation` lehnt mit eigener Kennung ab und sagt, was
  fehlt.
- Der Server legt eine Betriebsmeldung an
  ([ADR 0065](../adr/0065-betriebsmeldungen-mit-bericht.md)): «Im
  Vokabular fehlt ein Begriff mit der Rolle ‹related›; zwischen Bundles mit
  ‹scope: local› ist darum keine Kante möglich.»

<a id="tfx-3f36df6"></a>
### 3.5 Bestehende Kanten

In der Demo entstehen sie neu aus der Beschreibung (Abschnitt
[Demo](#tfx-a1d7bc2)).

In anderen Repositories bleiben bestehende Kanten «beruht_auf» und
«gilt_nur_mit» zwischen zwei `local`-Bundles gültig. Die neue Regel gilt
nur beim Anlegen einer Kante, wie bei ADR 0018, Punkt 4: Die Prüfung beim
Commit kann nicht wissen, wie eine Kante entstanden ist. Ausser den Demos
gibt es heute keine solchen Repositories.

<a id="tfx-708d09e"></a>
## 4. Was der Suggester vorschlagen darf

<a id="tfx-89b2e57"></a>
### 4.1 Keine Einstellung der Arten mehr

Die Liste «Arten von Kanten für alle Bundles» und «eigene Arten» je Bundle
fallen weg, in der Oberfläche und in der Policy (Schlüssel `relations` und
`bundles[].relations`). Der Suggester bietet dem Modell jede Art aus dem
Vokabular an, ausser den berechneten Arten (Struktur, «mentions»). Welche
davon er tatsächlich ins Protokoll schreibt, entscheidet allein
[4.2](#tfx-8d2c6cd).

Ob es später eine Einstellung braucht (etwa verschiedene Arten innerhalb
eines Bundles und über Bundle-Grenzen), entscheiden die Zahlen der
angenommenen und abgelehnten Vorschläge; siehe `further_dev`.

<a id="tfx-8d2c6cd"></a>
### 4.2 Nur vorschlagen, was angenommen werden kann

Bevor der Suggester einen Vorschlag ins Protokoll schreibt, prüft er
zusätzlich dieselben Regeln, die `set_relation` beim Annehmen prüft, als
eigener Schritt vor `admitAnswer` (damit ein Test ihn einzeln erreicht):

- die Regel zwischen zwei `local`-Bundles ([3.1](#tfx-3857a98));
- die Regeln für Ausnahmen über Bundle-Grenzen und zwischen zwei
  `local`-Bundles (ADR 0046, Punkt 4);
- «ausnahme_von» und «anders_geregelt_in» nur über das Auflösen
  ([4.3](#tfx-a973598)).

Dafür ruft der Suggester dieselben Funktionen auf wie `set_relation`
(`scopeAdmits` und die neue Prüfung aus 3.1), keine Kopie davon. Was
abgelehnt wird, zählt wie heute als verworfen (`dropped`) im Bericht des
Laufs.

<a id="tfx-a973598"></a>
### 4.3 «ausnahme_von» und «anders_geregelt_in» über das Auflösen

Beide Arten entstehen nur, wenn eine Person einen Widerspruch auflöst
(ADR 0018, ADR 0036). Das Modell darf sie trotzdem vorschlagen; so geht
eine richtige Beobachtung des Modells nicht verloren.

- **Im Protokoll** steht der Vorschlag als «widerspricht» mit einem
  empfohlenen Ergebnis: «Ausnahme» oder «beide gelten je für sich».
- **In der Liste** zeigt der Editor die Art, die das Modell vorgeschlagen
  hat («ausnahme_von», «anders_geregelt_in»), und statt «Annehmen» den
  Knopf «Auflösen…».
- **«Auflösen…» innerhalb eines Bundles** öffnet das Formular zum
  Auflösen mit dem empfohlenen Ergebnis schon ausgewählt. Der Editor
  setzt zuerst «widerspricht» und löst dann auf, wie heute beim Kästchen
  «Gleich als Ausnahme auflösen». Die Person kann ein anderes Ergebnis
  wählen.
- **«Auflösen…» über Bundle-Grenzen** bei einer Ausnahme öffnet den
  Antrag nach
  [ADR 0047](../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md);
  genehmigen kann nur jemand im Bundle der Regel.
- **Zwischen zwei `local`-Bundles** schlägt das Modell beides nicht vor
  ([3.1](#tfx-3857a98)).

<a id="tfx-dafc4cd"></a>
### 4.4 Die Richtung: Namen der Gegenrichtung

- Das Modell darf neben den Namen der Arten auch die Namen ihrer
  Gegenrichtung wählen, zum Beispiel «verfeinert durch» oder «abgelöst
  durch». Das Antwortformat (`answerSchema`) bekommt sie als erlaubte
  Werte; der Auftrag an das Modell erklärt beide Richtungen.
- Wählt das Modell einen Namen der Gegenrichtung, schreibt der Suggester
  den Vorschlag umgekehrt ins Protokoll: Ausgangsabschnitt ist der
  Kandidat, Zielabschnitt der geänderte Abschnitt, die Art ist der Begriff
  selbst. Im Beispiel: «Projektregel verfeinert Firmenregel».
- Ausgangsabschnitt ist damit der Abschnitt, zu dem die Kante der
  Bedeutung nach gehört, nicht der, der sich zuletzt geändert hat.
- Alle Prüfungen ([4.2](#tfx-8d2c6cd)) gelten für die umgekehrte Kante,
  also mit dem Bundle des neuen Ausgangsabschnitts.
- Arten, deren Gegenrichtung gleich heisst («betrifft», «widerspricht»),
  erscheinen nur einmal. Es entsteht immer eine Kante, nie zwei.
- Ist ein Name der Gegenrichtung zugleich der Name eines anderen Begriffs
  oder einer anderen Gegenrichtung, bietet der Suggester ihn nicht an
  (fail-closed): Er könnte nicht entscheiden, welche Kante gemeint ist.

<a id="tfx-ad303ed"></a>
## 5. Welche Bundles teilnehmen

Die Liste aller Bundles mit «nimmt teil» und «eigene Arten» fällt weg.
An ihre Stelle treten ein Schalter und zwei kurze Listen.

<a id="tfx-785f77f"></a>
### 5.1 Schalter «Auch über Bundle-Grenzen»

Wie heute, aber neu standardmässig **ein** (`across_bundles: true`).

<a id="tfx-0eb65a6"></a>
### 5.2 Liste «Ganz ausgenommen»

Ein Bundle in dieser Liste nimmt nicht teil: Seine Abschnitte lösen keinen
Vorschlag aus, sind keine Kandidaten, und ihre Texte gehen nie zum Modell.
Gedacht für Bundles wie `personal` (Texte sollen nicht zum Modell) oder
`vorlagen` (jede Vorlage «betrifft» fast alles).

<a id="tfx-382db70"></a>
### 5.3 Liste «Nur innerhalb des eigenen Bundles»

Für ein Bundle in dieser Liste schlägt das Modell Kanten zu Abschnitten im
selben Bundle vor, aber keine zu anderen Bundles, in keiner Richtung. Steht
ein Bundle in beiden Listen, gilt «Ganz ausgenommen»; der Editor lässt es
nicht zu.

<a id="tfx-d32bd6e"></a>
### 5.4 Bedienung der Listen

- Jede Liste zeigt ihre Bundles mit «−» je Zeile und darunter «+». «+»
  öffnet eine Auswahl der Bundles, die noch in keiner Liste stehen.
  Eigene Bereiche erscheinen dort nie ([5.6](#tfx-bc87db1)).
- Ändern darf beide Listen nur ein Admin, wie die ganze Policy. Jede
  Änderung ist ein Commit.
- **Audit-Log:** Jedes Hinzufügen und jedes Entfernen, in beiden Listen,
  schreibt eine Zeile in `.taflux/audit/<datum>.jsonl`: Liste, Bundle,
  hinzugefügt oder entfernt, Commit. Wer es war, steht wie bei anderen
  Änderungen im Protokoll der Person, wenn `audit_person` eingeschaltet
  ist. Das Entfernen aus «Ganz ausgenommen» ist der wichtigere Fall:
  Danach gehen Texte zum Modell. Mit beiden Richtungen zeigt das
  Audit-Log, seit wann ein Bundle ausgenommen war.

<a id="tfx-825330f"></a>
### 5.5 Schalter beim Anlegen eines Bundles

Im Formular «Bundle anlegen» (`BundleTree.tsx`, Werkzeug `create_bundle`)
steht der Schalter «Kantenvorschläge durch ein Sprachmodell»,
standardmässig ein. Er erscheint nur, wenn es eine Policy gibt; ohne
Policy schlägt der Suggester ohnehin nichts vor. Ist er aus, kommt das neue
Bundle auf die Liste «Ganz ausgenommen», mit Zeile im Audit-Log.

- `create_bundle` bekommt dafür ein neues Feld. Das Werkzeug schreibt das
  Bundle und den Eintrag in «Ganz ausgenommen» in **einem** Commit. Es gibt
  keinen Zustand dazwischen, in dem das neue Bundle schon teilnimmt.
- Wer ein Bundle anlegen darf, darf es damit auch ausnehmen, aber nicht
  wieder aufnehmen: «−» in der Liste bleibt Sache des Admins. Ausnehmen
  ist die sichere Richtung.
- Verworfen: Der Editor ruft nach `create_bundle` zusätzlich
  `set_edge_suggestion_policy` auf. Das ginge nur für Admins, und
  scheitert der zweite Aufruf, nimmt das Bundle teil.
- Ein neues Feld im Eingabeschema ist eine Zusage an jeden Aufrufer
  (`arbeitsweise.md`, «Sicherheitskritische Stellen»); der Nutzer hat es
  ausdrücklich so entschieden.

<a id="tfx-bc87db1"></a>
### 5.6 Eigene Bereiche

- Eine Zeile für alle eigenen Bereiche zusammen: «Eigene Bereiche nehmen
  teil» (Schlüssel `my_areas`). Kein Bereich erscheint einzeln, keine
  Kennung im Editor (ADR 0078, Punkt 9).
- Nur der Admin entscheidet. Dass eine Person es für ihren Bereich selbst
  abschalten darf, steht in `further_dev`.
- Voreinstellung: ein (`my_areas: true`), wie bei neuen Bundles. Das
  Modell ist nur intern erreichbar (ADR 0085), und Vorschläge aus einem
  Bereich sieht nur dessen Person, weil nur sie dort bestätigen darf.

<a id="tfx-1ffcd54"></a>
### 5.7 Das neue Format der Policy

```yaml
---
type: schema
edge_suggestions:
  list_days: 30                 # so lange bleibt ein offener Vorschlag in der Liste
  quiet_minutes: 5              # Ruhezeit nach der letzten Änderung
  candidates: 5                 # so viele ähnliche Abschnitte gehen zum Modell
  across_bundles: true          # Vorschläge über Bundle-Grenzen
  max_per_run_per_bundle: 20
  max_open_per_section: 5
  visible_to_groups: []         # leer: wer bestätigen darf
  my_areas: true                # eigene Bereiche nehmen teil
  excluded_bundles:             # ganz ausgenommen
    - bundle_id: bnd_…
      path: personal
  within_bundle_only:           # nur innerhalb des eigenen Bundles
    - bundle_id: bnd_…
      path: vorlagen
---

Der Auftrag an das Sprachmodell, in natürlicher Sprache.
```

- Die Listen nennen ein Bundle mit seiner Kennung (`bundle_id`) und, zum
  Lesen, mit seinem Pfad. Massgebend ist die Kennung. Grund: Wird der
  Ordner eines ausgenommenen Bundles umbenannt, darf es nicht still wieder
  teilnehmen. Heute nennt die Policy Bundles nur mit dem Pfad.
- Ein unbekannter Schlüssel lässt wie heute die ganze Policy ablehnen
  (fail-closed). Die alten Schlüssel `relations` und `bundles` gehören
  dazu; die Meldung nennt das Skript zur Migration.

<a id="tfx-949c06f"></a>
### 5.8 Skript zur Migration der Policy

Ein Skript unter `scripts/` liest `schema/edge-suggestions.md` eines
Repositories und schreibt das neue Format, in einem Commit:

- `bundles[]` mit `enabled: false` wird zu `excluded_bundles`, mit der
  Kennung aus dem Manifest des Bundles;
- `relations` und `bundles[].relations` fallen weg;
- alle übrigen Werte und der Auftrag an das Modell bleiben;
- `across_bundles` und `my_areas` bleiben, wie sie sind, bzw. kommen mit
  der neuen Voreinstellung dazu.

Im Projektordner gibt es heute eine Policy-Datei
(`daten/mini/bundle/schema/edge-suggestions.md`), dazu wahrscheinlich eine
im Repository der Docker-Demo. Die erzeugten Demos haben keine.

<a id="tfx-1983a54"></a>
## 6. Die besten 5 gewinnen

Heute fragt der Suggester für einen Abschnitt mit 5 offenen Vorschlägen
das Modell nicht mehr. Neu:

- **Wann:** Ergeben die offenen und die neuen Vorschläge zusammen mehr als
  `max_open_per_section`, gibt der Suggester dem Modell neben den neuen
  Kandidaten auch die anderen Enden der offenen Vorschläge mit. Er liest
  deren Texte selbst aus dem Repository; im Protokoll stehen Datei und
  Abschnitt. Das Modell gibt höchstens `max_open_per_section` Vorschläge
  insgesamt zurück. Sonst bleibt der Auftrag wie heute. Jeder Text wird
  wie heute gekürzt (`TEXT_MAX`).
- **Welche Vorschläge zählen:** jeder offene Vorschlag, bei dem der
  geänderte Abschnitt eines der beiden Enden ist, als Ausgangs- oder als
  Zielabschnitt ([4.4](#tfx-dafc4cd)).
- **Wo die Grenze geprüft wird:** nur beim geänderten Abschnitt, nicht beim
  anderen Ende des neuen Vorschlags. Hat das andere Ende schon 5 offene
  Vorschläge, fällt der neue trotzdem nicht weg. Verworfen, weil sonst ein
  Abschnitt mit vielen Vorschlägen die Vorschläge für alle seine Nachbarn
  sperrte, ohne dass eine Rangfolge gebildet wird.
- **Was herausfällt,** bekommt im Protokoll eine Zeile `withdrawn`
  («zurückgezogen»): Zeit, Paar, Art. Das ist keine Ablehnung; ein
  zurückgezogener Vorschlag darf später wiederkommen.
- **Klick auf einen zurückgezogenen Vorschlag:** Der Server antwortet mit
  der Kennung `suggestion_withdrawn`. Der Editor zeigt «Dieser Vorschlag
  ist nicht mehr offen» und lädt die Liste neu.
- **Was bewusst in Kauf genommen ist:** Ein Vorschlag kann verschwinden,
  während jemand ihn ansieht, und er kann bei späteren Läufen wieder
  erscheinen. Ob das Modell gut rangiert, zeigen die Entscheide; wer zu
  viel Lärm sieht, nimmt ein Bundle in eine der Listen aus
  [5](#tfx-ad303ed) auf.

<a id="tfx-a1d7bc2"></a>
## 7. Demo

Die Beschreibungen der Demos werden angepasst, und die Demos werden neu
erzeugt (`arbeitsweise.md`, «Die Demo ‹Ingenieurbüro› wird erzeugt, nie
von Hand geändert»):

- `fixture-ingenieurbuero.ts` und `fixture-gross.ts`: «betrifft» bekommt
  die Rolle `related`.
- Kanten «beruht_auf» und «gilt_nur_mit» zwischen zwei Bundles mit
  `scope: local` werden zu «betrifft», mit derselben Notiz. Nach einer
  ersten Durchsicht hat nur `fixture-gross.ts` Bundles mit
  `scope: local`. Beim Bau werden die betroffenen Kanten gezählt und
  aufgelistet, bevor sie umgeschrieben werden (`arbeitsweise.md`, «Daten
  ersetzen heisst vergleichen»), auch in
  [`../demo-szenarien-kanten.md`](../demo-szenarien-kanten.md).
- Die Vektoren müssen nicht neu berechnet werden, soweit sich Texte nicht
  ändern: Der Embedding Cache (`cache.embeddings` in `taflux_closed`)
  findet sie über den Hash des Texts.

<a id="tfx-ed8ea88"></a>
## 8. Annehmen und bestätigen

<a id="tfx-eed6ec9"></a>
### 8.1 Weniger Nacharbeit je Vorschlag

Ein Vorschlag erscheint dort, wo die Person ohnehin arbeitet: beim
Abschnitt (wie heute) und in der Liste beim Bestätigen des Abschnitts
([8.4](#tfx-e669334)).

<a id="tfx-f40112f"></a>
### 8.2 Die Liste der Vorschläge, nach Bundle gruppiert

Die Liste, die der Editor heute auf der Startseite öffnet, wird nach dem
Bundle des Ausgangsabschnitts gruppiert. Jede Gruppe lässt sich aufklappen
und zeigt ihre Anzahl. Eine zweite Liste je Bundle an anderer Stelle gibt
es nicht.

<a id="tfx-f3d49b2"></a>
### 8.3 Viele auf einmal annehmen

- Je Gruppe ein Knopf, der alle Vorschläge **ohne Rolle** dieser Gruppe
  annimmt (in der Demo «betrifft», «beruht_auf», «gilt_nur_mit»), mit
  ihrer Anzahl im Text. Je Zeile bleibt «Verwerfen», damit man vorher
  einzelne aussortieren kann.
- Vorschläge **mit Rolle** («ersetzt», «verfeinert», «widerspricht»,
  «ausnahme_von», «anders_geregelt_in») bleiben einzeln: Sie bestimmen,
  was gilt (ADR 0048, Punkt 7, «Gegen das Abhaken»).
- Heute schreibt jede Annahme zwei Commits (`set_relation`, dann
  `settle_relation`), bei 20 Vorschlägen 40. Darum ein neues Werkzeug
  `accept_edge_suggestions`:
  - nur für Menschen, wie `settle_edge_suggestion`;
  - Eingabe: die Vorschläge, je Ausgangsabschnitt, Zielabschnitt und Art.
    Wer annimmt und wann, setzt der Server selbst; es steht in keinem
    Eingabeschema;
  - nur Arten ohne Rolle; eine Art mit Rolle lehnt es ab;
  - prüft jede Kante so wie `set_relation` und `settle_relation`
    (Rechte, Leserkreis, [3.1](#tfx-3857a98)), mit denselben Funktionen;
  - schreibt alle Kanten, bestätigt, in **einem** Commit, und danach je
    Vorschlag eine Zeile «angenommen» ins Protokoll;
  - **alles oder nichts:** Das Werkzeug prüft zuerst alle Kanten.
    Scheitert eine, schreibt es keine und nennt jede, die scheitern würde,
    mit Grund; der Editor markiert diese Zeilen. Ein Klick tut damit
    entweder, was er sagt, oder nichts, wie
    [ADR 0026](../adr/0026-alles-oder-nichts-nicht-committete-aenderungen-bleiben-unberuehrt.md).
    Verworfen: die übrigen schreiben und die gescheiterten nennen.

<a id="tfx-e669334"></a>
### 8.4 Kanten beim Bestätigen eines Abschnitts

Im Block «Bestätigen» eines Abschnitts steht eine Liste (`ul`) der Kanten,
die noch eine Entscheidung brauchen:

- je Zeile: die Art und der Titel des anderen Abschnitts als Link,
  darunter die Notiz der Kante bzw. der Grund des Modells;
- rechts in der Zeile (mit Flexbox rechts ausgerichtet) die Aktionen, die
  **sofort** wirken:
  - «Bestätigen» und ✕ «Verwerfen». Verwerfen ist `settle_relation` mit
    `reject` bzw. die Ablehnung eines Vorschlags des Modells: Die
    Ablehnung wird für genau diese zwei Texte gemerkt, damit niemand
    dasselbe wieder vorschlägt. Löschen ohne Spur
    (`delete_relation`) bietet die Liste nicht an;
  - bei «widerspricht», «ausnahme_von» und «anders_geregelt_in» statt
    «Bestätigen» der Knopf «Auflösen…» ([4.3](#tfx-a973598)). Grund: Ein
    bestätigter offener Widerspruch sperrt die Bestätigung des Abschnitts
    (`assertNoOpenContradiction`). Genauer: «Auflösen…» bekommen ein
    Widerspruch und ein Vorschlag des Modells, der eine Ausnahme oder
    «beide gelten» nennt. Eine Kante «ausnahme_von» oder
    «anders_geregelt_in», die schon in der Notiz steht, ist kein
    Widerspruch mehr und bekommt «Bestätigen» und ✕
    ([12](#tfx-6fe9daf));
- die Liste enthält beides: Vorschläge, die schon in der Notiz stehen
  (etwa von einem Agenten), und Vorschläge des Modells aus dem Protokoll;
- Kanten ohne Rolle, die schon in der Notiz stehen, bestätigt
  `confirm_section` ohnehin mit (ADR 0048). Sie stehen in der Liste nur
  als Hinweis «wird mitbestätigt», ohne Knöpfe;
- darunter der Knopf «Abschnitt bestätigen». Er bestätigt nur den
  Abschnitt; offene Kanten in der Liste hindern ihn nicht, ausser einem
  offenen Widerspruch, wie heute.

<a id="tfx-2523691"></a>
### 8.5 «Zusammenhang»: Struktur-Kanten zugeklappt

Unter «Zusammenhang» stehen zuerst die Kanten, die Menschen oder Agenten
gesetzt haben, und die Vorschläge. Die Struktur-Kanten (berechnet aus der
Lage der Abschnitte: Teil von, Geschwister und andere aus
`isStructuralRelation`) erscheinen erst nach einem Klick auf «Struktur
anzeigen (n)». Verweise im Text («mentions») bleiben sichtbar, weil ein
Mensch sie geschrieben hat. Hinweise auf eine Sperre (etwa ein Widerspruch
in einem unlesbaren Bundle, ADR 0036) bleiben immer sichtbar.

<a id="tfx-7e823eb"></a>
## 9. Der Einstellungsdialog

<a id="tfx-0487660"></a>
### 9.1 Eigene Kategorie

Die Kantenvorschläge bekommen eine eigene Kategorie
«Betrieb › Kantenvorschläge», getrennt vom «Prüfrhythmus». Unten bleibt
die Übersicht «Entscheide der letzten 30 Tage» je Art.

<a id="tfx-b587e4e"></a>
### 9.2 Ungespeicherte Änderungen gehen nicht mehr verloren

Für jedes Formular im Einstellungsdialog, das einen Entwurf hält (die
Policy, der Prüfrhythmus, die Kontoeinstellungen):

- Solange etwas geändert und nicht gespeichert ist, schliesst ein Klick
  neben den Dialog ihn nicht.
- Escape und ✕ fragen «Änderungen verwerfen?», mit «Verwerfen» und
  «Weiter bearbeiten».
- Wer die Kategorie wechselt, bekommt dieselbe Frage.
- Unten im rechten Teil des Dialogs steht eine feste Leiste mit
  «Speichern» und «Verwerfen» und dem Hinweis «Nicht gespeichert». Sie
  scrollt nicht mit.

<a id="tfx-55cb2a7"></a>
### 9.3 Grösse und Aufteilung

- Der Dialog wird höchstens `min(1400px, 94vw)` breit und `90vh` hoch.
- Bei grossen Formularen steht die Beschreibung über dem Formular, nicht
  daneben; das Formular nutzt die volle Breite.
- Die zwei Listen aus [5](#tfx-ad303ed) ersetzen die lange Liste aller
  Bundles. Damit entfällt der grösste Teil des Scrollens.

<a id="tfx-e07b22e"></a>
## 10. Was nicht gebaut wird, und warum

- **Gewichte je Art, innerhalb und über Bundle-Grenzen, und Schwellwerte
  aus der Sicherheit, die das Modell selbst angibt:** Es gibt noch keine
  Zahlen, an denen man sie einstellen könnte. Nach `further_dev`.
- **Ähnlichkeit und Sicherheit im Protokoll speichern:** jetzt nicht.
  `further_dev` hält fest, dass man sie vor einer Entscheidung über einen
  Schwellwert zuerst einige Wochen sammelt.
- **Aus den Ablehnungen lernen** (eine Art in einem Bundle nicht mehr
  vorschlagen, wenn sie nur abgelehnt wird): Die Sperre höbe sich nie auf,
  weil es ohne Vorschläge auch keine angenommenen mehr gibt. Wird nicht
  weiterverfolgt.
- **Vorschläge des Modells ohne menschlichen Schritt in die Suche
  aufnehmen:** Die Maschine schlägt vor, ein Mensch urteilt (ADR 0048,
  0085). Stattdessen [8.3](#tfx-f3d49b2).
- **Eine zweite Kante in der Gegenrichtung:** Der Editor zeigt eine Kante
  an beiden Enden an. Eine zweite gespeicherte Kante brächte zwei
  Bestätigungen, könnte auseinanderlaufen und müsste in eine Datei des
  anderen Bundles schreiben, wo die Person meist keine Rolle `maintainer`
  hat (ADR 0046).
- **Den Ausgangsabschnitt einer Kante über Bundle-Grenzen nach dem Leserkreis
  wählen:** ersetzt durch [4.4](#tfx-dafc4cd).
- **Der Begriff mit der Rolle `related` wird beim Start nicht angelegt:**
  [3.4](#tfx-6be04dd).

<a id="tfx-4135aaf"></a>
## 11. Reihenfolge beim Bau

Ein Block auf einmal (`arbeitsweise.md`, «Ablauf eines Auftrags»):

1. **Bibliothek** (`knowledge-store`): Rolle `related` und ihre Prüfung im
   Vokabular; Schutz der Begriffe mit Rolle; neues Format der Policy.
2. **Server** (`mcp-server`): Regel zwischen zwei `local`-Bundles in
   `set_relation`; Betriebsmeldung; Suggester (4.2 bis 4.4, 6); Werkzeug
   `accept_edge_suggestions`; Kennung `suggestion_withdrawn`; Audit-Log der
   Listen; Schalter in `create_bundle`; Skript zur Migration; Demos.
3. **Editor:** Einstellungsdialog (9), Listen (5), Liste der Vorschläge
   (8.2, 8.3), Bestätigen (8.4), «Zusammenhang» (8.5); alle Texte in vier
   Sprachen.
4. **Dokumentation:** die zwei ADRs; Statuszeilen von ADR 0036, 0046 und
   0085 ergänzen; [`kantenvorschlaege-durch-ki.md`](kantenvorschlaege-durch-ki.md),
   Abschnitt «Die Policy», verweist auf das neue Format.

Tests, deren Entscheidung sich ändert, werden umgeschrieben, nicht
abgeschwächt: unter anderem `edge-suggestion-policy.test.ts`,
`edge-suggestions.test.ts`, `edge-suggestions-ui.test.tsx` und die Tests
der Regel zwischen zwei `local`-Bundles. Die verworfenen Lösungen stehen
mit Grund in den ADRs.

<a id="tfx-6fe9daf"></a>
## 12. Entscheide beim Bau

Vom Nutzer beim Bau entschieden:

1. **Umbenennen eines Begriffs mit Rolle:** Die Rolle geht auf den neuen
   Namen über, im selben Commit, der den alten Namen entfernt. Vorher ging
   sie beim Umbenennen verloren (`renameVocabularyTermOp` legte den neuen
   Namen ohne Rolle an). Hiess die Gegenrichtung gleich wie der Begriff,
   heisst sie danach gleich wie der neue Name; die Rolle `related`
   verlangt das ([3.2](#tfx-ab159ea)).
2. **Die Liste der Kanten beim Bestätigen** ([8.4](#tfx-e669334)) steht an
   beiden Stellen, an denen der Editor «Bestätigen» zeigt: im Prüfblock der
   Leseansicht und beim Abschnitt in Bearbeitung, als ein gemeinsames Teil
   (`EdgesToDecide.tsx`).
3. **Schutz vor Verlust** ([9.2](#tfx-b587e4e)) für jedes Formular mit
   Entwurf: die Policy, der Prüfrhythmus und «Nachvollziehbarkeit»
   (git-Autor, Protokoll der Person). Die Einstellungen der Gruppe «Konto»
   speichern sofort und brauchen ihn nicht.
4. **Skript zur Migration** ([5.8](#tfx-949c06f)): ein Node-Skript,
   `scripts/kantenvorschlaege-policy-migrieren.mjs`. Es läuft nach
   `pnpm build`, zeigt ohne `--schreiben` nur, was es täte, und schreibt
   mit `--schreiben` einen Commit.
5. **«ausnahme_von» und «anders_geregelt_in», die schon in der Notiz
   stehen,** bekommen in der Liste beim Bestätigen ([8.4](#tfx-e669334))
   «Bestätigen» und ✕, nicht «Auflösen…»: Auflösen lässt sich nur ein
   Widerspruch.
6. **Der Knopf heisst «Bestätigen»**, nicht «Abschnitt bestätigen», wie
   bisher. Viele Tests und Gewohnheiten hängen an diesem Text.
7. **«Speichern» und «Verwerfen» der Formulare im Einstellungsdialog**
   ([9.2](#tfx-b587e4e)): Die Formulare der Policy, des Prüfrhythmus und
   der «Nachvollziehbarkeit» haben keinen eigenen Knopf «Speichern» mehr;
   sie speichern über die Leiste unten. Beim Prüfrhythmus zeigt das erste
   «Speichern» der Leiste, wie viele Abschnitte sofort überfällig würden,
   erst das zweite schreibt. Die
   Frage «Änderungen verwerfen?» bietet neben «Weiter bearbeiten» und
   «Verwerfen» auch «Speichern» an, mit dem Fokus darauf: gespeichert, geht
   der Dialog dorthin, wohin die Person wollte; abgelehnt, bleibt er offen
   mit dem Entwurf und der Meldung.
8. **«Kein Widerspruch, die Kante war falsch» bei einem Vorschlag des
   Modells** schreibt nichts in die Notiz und zählt den Vorschlag als
   abgelehnt, genau wie ✕ ([12.1](#tfx-48b33f0)).
9. **«Auflösen…» im Fenster der Vorschläge** zeigt das Formular in der
   Zeile selbst, nicht in einem zweiten Fenster ([12.2](#tfx-5c0e9d1)).
   Beim Öffnen geht der Fokus auf die gewählte Auswahl, bei «Abbrechen»
   zurück auf «Auflösen…».
10. **Die Betriebsmeldung «kein Begriff mit der Rolle `related`»** gilt
    als Fehler in der Wissensbasis, nicht als Hinweis: taflux kann einen
    Begriff mit Rolle nicht entfernen, er fehlte also von Anfang an oder
    wurde von Hand gelöscht.
11. **«Kein Widerspruch, die Kante war falsch»** zeigt kein Feld «Notiz»:
    Der Server speichert dafür keine, bei einem Vorschlag wie bei einem
    Widerspruch in der Notiz. Wer die Kante entfernt hat, zeigt git.

Beim Bau so umgesetzt, ohne dass der Entwurf es genauer sagte; beides hat
der Nutzer bestätigt:

- **Die Rangfolge der besten 5** ([6](#tfx-1983a54)) ist ein zweiter Aufruf
  des Modells, nur wenn die Grenze überschritten ist: Der Suggester fragt
  zuerst wie bisher nach neuen Vorschlägen und prüft sie. Ergeben die
  offenen und die neuen zusammen mehr als `max_open_per_section`, gibt er
  dem Modell alle mit den Texten der anderen Enden und lässt höchstens so
  viele behalten. Eine Antwort, die er nicht lesen kann, ändert nichts an
  den offenen und schreibt keinen neuen.
- **Ein Bundle, das die Bundle-Karte nicht kennt**, lehnt das Speichern der
  Policy ab, statt es still wegzulassen: Sonst nähme das gemeinte Bundle
  teil. Eigene Bereiche lassen sich nicht einzeln in eine Liste setzen.

<a id="tfx-48b33f0"></a>
### 12.1 «Die Kante war falsch» bei einem Vorschlag des Modells

Ein Vorschlag des Modells hat noch keine Kante in der Notiz. Wählt die
Person beim Auflösen «Kein Widerspruch, die Kante war falsch», schreibt
der Editor darum nichts in die Notiz und meldet den Vorschlag als
abgelehnt (`settle_edge_suggestion` mit `reject`), genau wie ✕.

Verworfen, weil fehlerhaft gebaut: Der Editor setzte zuerst den
Widerspruch (`set_relation`), löste ihn mit «drop» auf und meldete den
Vorschlag als angenommen. Das hatte drei Auswirkungen:

- In git standen zwei Commits, in denen eine Person einen Widerspruch
  setzt und wieder entfernt, obwohl sie gesagt hat, es gebe keinen.
- In der Übersicht «Entscheide der letzten 30 Tage» zählte der Vorschlag
  als angenommen.
- Der Suggester sperrt nur abgelehnte Vorschläge für dieselben zwei Texte
  (`wasRejected`); ein angenommener ohne Kante war nicht gesperrt.

Die Notiz, die man im Formular eintippen kann, speichert «drop» nirgends:
weder bei einem Vorschlag noch bei einem Widerspruch, der schon in der
Notiz steht.

<a id="tfx-5c0e9d1"></a>
### 12.2 «Auflösen…» im Fenster der Vorschläge: kein zweites Fenster

Im Fenster «Kantenvorschläge» erscheint das Formular «Auflösen» in der
Zeile des Vorschlags, an der Stelle der Knöpfe. Die Zeile mit den zwei
Abschnitten und dem Grund des Modells bleibt darüber stehen. So arbeiten
auch die anderen Fenster des Editors, etwa die Kantenvorschläge von
Agenten und die Ausnahmeanträge. Im Kasten unter einem Abschnitt und im
Block «Bestätigen» öffnet «Auflösen…» weiterhin ein eigenes Fenster: Dort
ist es das einzige.

Verworfen, weil fehlerhaft gebaut: ein zweites Fenster über dem Fenster der
Vorschläge. Jedes Fenster von Ark UI hält den Tastaturfokus mit einer Focus
Trap in sich fest. Bei zwei Fenstern übereinander gaben die beiden Focus
Traps den Fokus endlos hin und her, bis das Programm mit «Maximum call
stack size exceeded» abbrach; danach war die ganze Seite für Screenreader
verborgen. Bemerkt hat es ein Test des Editors.

Ebenfalls verworfen:

- Das Fenster der Vorschläge schliessen und das Formular allein öffnen: Die
  Person verliert die Liste aus dem Blick und muss sie danach wieder
  öffnen.
- Das gemeinsame Fenster (`ActionModal`) für zwei Fenster übereinander
  umbauen: Der Editor benutzt es an 17 Stellen in 12 Dateien, der Umbau
  wäre für einen einzigen Fall.
