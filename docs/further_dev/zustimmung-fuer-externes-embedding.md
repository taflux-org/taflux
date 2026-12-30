# Zustimmung für ein Embedding-Modell bei einem Anbieter

Stand: **gebaut** (29.12.2026), entschieden in
[ADR 0120](../adr/0120-embedding-model-at-a-provider-needs-a-consent-and-local-refuses-the-internet.md).
Was unten steht, beschreibt den Stand davor. Aufgefallen beim Schreiben von
[Models](../technical/crosscutting/models.md).

| | |
| --- | --- |
| **Aufwand** | klein bis mittel: das Muster besteht zweimal; mehr Stellen, weil jeder Dienst mit Suche betroffen ist, dazu Tests und ein ADR |
| **Bester Zeitpunkt** | bevor zum ersten Mal ein Embedding-Modell bei einem Anbieter läuft; ohne diesen Plan nicht dringend |
| **Zu entscheiden** | was bei einer bestehenden Einstellung nach dem Update gilt |

## Was heute gilt

Das Embedding-Modell liest **jeden Abschnitt**, auch `secret`, und jede
Suchanfrage. Trotzdem ist es das einzige der drei Modelle ohne Zustimmung in
der Wissensbasis:

| Modell | Schalter | Zustimmung in `schema/trust-spaces.md` |
| --- | --- | --- |
| Reranker | `TAFLUX_RERANKER=external` | `reranker: external` |
| Sprachmodell | `TAFLUX_LLM=external` | `llm: external` |
| Embedding | keiner, nur `TAFLUX_EMBED_URL` | **keine** |

**Wer es merkt:** niemand. Wer `TAFLUX_EMBED_URL` auf einen Anbieter
stellt, schickt beim nächsten Einlesen den ganzen Bestand hinaus. In git
steht nicht, wer das entschieden hat.

**Was heute schützt:** In Docker Compose haben die Dienste keinen Weg ins
Internet. Die Lücke betrifft also Server, die von Hand oder anders
gestartet werden, und jeden, der das Netz bewusst öffnet.

## Vorschlag

Wie beim Sprachmodell (ADR 0111):

- **Schalter** `TAFLUX_EMBED_LOCATION=local|external`, Vorgabe `local`.
- **Zustimmung** `embedder: external`, nur beim Vertrauensraum, der `secret`
  zulässt. Das Modell liest alles, eine kleinere Zustimmung wäre ein
  Versprechen, das niemand einhält.
- Fehlt sie, startet der Dienst nicht und nennt den Grund.

## Grenze des Vorschlags

taflux erkennt an einer Adresse nicht, ob das Modell im Haus läuft. Wer
`local` sagt und einen Anbieter einträgt, umgeht die Prüfung. Zusätzlich
könnte taflux `local` mit einer `https://`-Adresse im Internet ablehnen. Das
träfe aber auch den eigenen Server in einer privaten Cloud. Darum bleibt es
eine Erklärung, wie beim Reranker.

## Was zu tun wäre

1. ADR schreiben, mit dem Entscheid zum Update.
2. Zustimmung lesen (`packages/knowledge-store/src/trust-spaces.ts`), an
   einer Stelle prüfen (`buildEmbedder` in
   `packages/mcp-server/src/operations/search-index.ts`). Betroffen sind
   Indexdienst, alle Endpunkte mit Suche und der Dienst für
   Kantenvorschläge.
3. Leck-Test: Ohne Zustimmung geht kein einziger Text hinaus.
4. Für Docker Compose eine Datei wie `compose.llm-external.yaml`, erst wenn
   jemand sie braucht.
