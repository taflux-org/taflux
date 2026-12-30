# Export einer gefilterten Wissensbasis (verworfen)

**ACHTUNG: Verworfen.** Der Code ist gelöscht. Er lag unter `parked/space-export/` und steht noch in der
Git-Historie:
[Commit `d44ddf69`](https://github.com/taflux-org/taflux/tree/d44ddf69/parked/space-export).

## Was der Code tat

Ein Vertrauensraum legt fest, welche Abschnitte ein Endpunkt finden darf. Der Code kopierte die Wissensbasis
und entfernte dabei alle Abschnitte, die ein bestimmter Vertrauensraum nicht zulässt. Das Ergebnis war ein
neues Git-Repository mit einem einzigen Commit.

Gedacht war es für einen zweiten, getrennten taflux-Server für fremde KI-Modelle. Wer dort einbricht, hätte nur
die gefilterte Kopie gefunden.

## Warum verworfen

- Der zweite Server hätte **nur lesen** können: Jeder neue Export hätte überschrieben, was dort geschrieben wurde.
- taflux soll aber Wissen entgegennehmen, auch von einer öffentlichen KI.
- Niemand hatte dieses Betriebsmodell beauftragt.

Der Code läuft auch nicht mehr. Er liest den Zustand der Abschnitte aus eigenen Dateien neben den Notizen
(`.meta.yaml`). Heute steht dieser Zustand im Kopf der Notiz
([ADR 0068](../adr/0068-okf-header-einzige-wahrheit.md)).

## Was bei einem neuen Versuch zu beachten ist

1. **Neues Repository mit einem einzigen Commit.** Eine mitkopierte Git-Historie enthielte jede frühere Fassung
   jedes entfernten Abschnitts, ohne dass es auffällt.
2. **Kanten auf entfernte Abschnitte ebenfalls entfernen**, auch aus anderen Dateien. Sonst verraten sie die ID
   eines vertraulichen Abschnitts.
3. **Eine Notiz ohne verbleibende Abschnitte ganz weglassen.** Schon ihr Dateiname kann etwas verraten.
4. **Im Zweifel entfernen:** Ein Abschnitt ohne gespeicherten Zustand kommt nicht in die Kopie.

## Nicht verwechseln

Der [Export eines Bundles als OKF-Dateien](../technical/interfaces/export.md) ist etwas anderes. Er ist Teil von
taflux und dient der Weitergabe an andere.
