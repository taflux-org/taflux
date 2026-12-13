# Entwurf: Kantenvorschläge durch ein LLM

*Entwurf vom 2026-12-12, aus einem Gespräch mit dem Nutzer. Entschieden in
[ADR 0085](../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md);
er löst [ADR 0080](../adr/0080-list-recently-created-and-maybe-outdated.md)
ab und für Menschen auch
[ADR 0079](../adr/0079-staleness-search-after-the-answer-for-people.md).
Ein Sprachmodell ausserhalb des internen Netzes ist ein eigener Entwurf:
[`further_dev/kantenvorschlaege-llm-ausserhalb.md`](../further_dev/kantenvorschlaege-llm-ausserhalb.md).*

<a id="tfx-7d63176"></a>
## 1. Ausgangslage

Eine Kante verbindet zwei Abschnitte mit einer Art: «ersetzt»,
«verfeinert», «betrifft», «widerspricht» und weitere aus dem Vokabular.
Bisher schlug taflux Kanten auf einem eigenen Weg vor: Nach einem neuen
Abschnitt einer Person suchte der Server einen älteren Abschnitt mit
ähnlichem Text und schlug «ersetzt» vor (ADR 0079, 0080). Ähnlichkeit sagt
nur, dass zwei Texte nahe beieinander liegen, nicht in welcher Beziehung
sie stehen.

<a id="tfx-bc8abbc"></a>
## 2. Die Idee

Ein Large Language Model (LLM, Sprachmodell) bekommt den neuen oder
geänderten Abschnitt und die ähnlichsten Abschnitte und schlägt Kanten
vor, mit der passenden Art und einem Grund in einer Zeile. Ein Mensch
nimmt einen Vorschlag an oder lehnt ihn ab.

<a id="tfx-a36f4c7"></a>
## 3. Wer was wann tut

1. **Ein Mensch oder ein Agent** schreibt einen Abschnitt; der Server
   committet ihn wie immer.
2. **Der Prozess `taflux-suggester`** fragt alle 30 Sekunden git nach
   neuen Commits. Für jede geänderte Datei vergleicht er die
   Fingerabdrücke der Abschnittstexte mit dem zuletzt bearbeiteten
   Commit. Ein neuer Abschnitt oder ein neuer Text kommt in eine
   Warteschlange; eine Änderung nur im Dateikopf nicht.
3. **Nach der Ruhezeit** (Voreinstellung 5 Minuten seit der letzten
   Änderung dieses Abschnitts) sucht er in der geschlossenen Datenbank die
   ähnlichsten Abschnitte (Suche nach Bedeutung), nur aus den Bundles, die
   laut Policy teilnehmen.
4. **Er fragt das LLM** über die LLM-Brücke, mit dem Auftrag aus der
   Policy, den erlaubten Arten von Kanten und den Texten.
5. **Er prüft die Antwort** (festes JSON-Format, Abschnitte unter den
   Kandidaten, erlaubte Art, Grund, Grenzen) und schreibt die angenommenen
   Vorschläge in sein Protokoll unter `.taflux/edge-suggestions/`.
   Scheitert Schritt 3 oder 4, zum Beispiel weil ein Modell nicht
   erreichbar ist, kommt der Abschnitt nach der Ruhezeit wieder an die
   Reihe; nach 5 Fehlschlägen gibt der Prozess ihn auf und meldet es.
6. **Der Server des Editors** liest das Protokoll und zeigt einen
   Vorschlag nur Personen, die beim Abschnitt, dem die Kante gehören würde,
   bestätigen und beide Abschnitte lesen dürfen.
7. **Eine Person** nimmt an (der Editor setzt die Kante mit `set_relation`
   und bestätigt sie mit `settle_relation`) oder lehnt ab (eine Zeile im
   Protokoll).

<a id="tfx-1108d55"></a>
## 4. Entschieden

- **Eigener Prozess**, nicht der Index-Dienst und nicht der KI-Client des
  Nutzers: Der Index-Dienst schreibt alle Datenbanken und soll mit keinem
  Modell sprechen; ein geplanter Lauf in LibreChat darf nicht schreiben.
- **Die Maschine schlägt vor, ein Mensch urteilt** (ADR 0048).
- **Protokoll statt Dateikopf:** Eine Ablehnung ist eine Zeile; im
  Dateikopf bliebe sie stehen (`rejected_edges`), offene Vorschläge gingen
  mit dem OKF-Export hinaus, und jeder Vorschlag wäre ein Commit.
- **Ausgelöst durch einen neuen Text**, mit Ruhezeit; Abschnitte in
  Quarantäne weder als Auslöser noch als Kandidaten.
- **LLM nur über die Modell-Brücke** (Variante A).
- **Policy an drei Stellen**, festgelegt in `schema/edge-suggestions.md`.
- **«widerspricht»** ist eine normale Art, je Bundle erlaubt oder nicht.
  Ein Vorschlag blockiert nichts; erst eine angenommene Kante kann es,
  wie heute nach Geltungsbereich (ADR 0036, 0049).
- **Die Suche nach veralteten Abschnitten für Menschen ist ausgebaut.**
  Agenten bekommen weiter den Hinweis «POSSIBLE DUPLICATE».

<a id="tfx-09f24ae"></a>
## 5. Die Policy

`schema/edge-suggestions.md`; ohne die Datei wird nichts vorgeschlagen.
Admins ändern sie unter Einstellungen im Editor; jede Änderung ist ein
Commit.

```yaml
---
type: schema
edge_suggestions:
  list_days: 30                 # so lange bleibt ein offener Vorschlag
  quiet_minutes: 5              # Ruhezeit nach der letzten Änderung
  candidates: 5                 # so viele ähnliche Abschnitte gehen zum LLM
  across_bundles: false         # Vorschläge über Bundle-Grenzen
  max_per_run_per_bundle: 20
  max_open_per_section: 5
  visible_to_groups: []         # leer: wer bestätigen darf
  relations: [ersetzt, verfeinert, betrifft]   # für alle Bundles
  bundles:                      # Abweichungen je Bundle
    - path: brandschutz
      relations: [ersetzt, verfeinert, betrifft, widerspricht]
    - path: personal
      enabled: false
---

Der Auftrag an das Sprachmodell, in natürlicher Sprache.
```

Ein unbekannter Schlüssel oder ein unlesbarer Wert lässt den Prozess nicht
starten und die Liste leer (fail-closed). Eine Art, die nicht im
Vokabular steht, gilt als nicht erlaubt.

<a id="tfx-f0445b1"></a>
## 6. Die drei Prüfstellen

| Stelle | Was geprüft wird |
| --- | --- |
| Vor dem LLM | nur Abschnitte aus teilnehmenden Bundles; über Bundle-Grenzen nur, wenn erlaubt |
| Vor dem Protokoll | festes JSON-Format; beide Abschnitte unter den mitgegebenen Kandidaten; Art für das Bundle des Abschnitts erlaubt; Grund höchstens 200 Zeichen; keine Kante und kein offener Vorschlag für das Paar; nicht abgelehnt für diese zwei Texte; Grenzen je Lauf und je Abschnitt |
| Vor der Anzeige | wer beim Abschnitt, dem die Kante gehören würde, bestätigen darf und beide lesen darf; nennt die Policy Gruppen, nur Mitglieder |

<a id="tfx-d9c1af3"></a>
## 7. Das Protokoll

`.taflux/edge-suggestions/<yyyy-mm>.jsonl`, eine Zeile je Ereignis, nie in
git:

- `suggested`: Zeitpunkt, beide Abschnitte (Datei, Kennung, Fingerabdruck
  des Texts), Art, Grund;
- `settled`: Zeitpunkt, Paar und Art, `accepted` oder `rejected`, wer.

Der Stand des Prozesses (zuletzt bearbeiteter Commit, Warteschlange) liegt
in `.taflux/edge-suggestions/state.json`.

<a id="tfx-50f5b6f"></a>
## 8. Offen

- **Ein LLM ausserhalb des internen Netzes:**
  [`further_dev/kantenvorschlaege-llm-ausserhalb.md`](../further_dev/kantenvorschlaege-llm-ausserhalb.md).
- **Betrieb bei Infomaniak** (ADR 0084). Lokal laufen `taflux-suggester`
  und die eigene LLM-Brücke `llm-bridge` in Docker Compose; die Brücke
  hängt nicht im Netz `dmz`, damit der Cloud-Endpunkt das Sprachmodell
  nicht erreicht.
- **Tiefe 2** (Kanten der Kandidaten weiterverfolgen): erst, wenn die
  angenommenen und abgelehnten Vorschläge zeigen, dass Tiefe 1 zu wenig
  findet.
