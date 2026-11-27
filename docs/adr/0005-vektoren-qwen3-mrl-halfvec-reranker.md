# ADR 0005 — Embeddings mit Qwen3-Embedding-4B, Two-Pass Retrieval (MRL, halfvec), Reranking mit Qwen3-Reranker-4B

## Status

Accepted, 2026-11-15.

## Context

Die Vector Search (ADR 0004) braucht ein Embedding-Modell, das Texte in
Vektoren verwandelt. Optional ordnet ein zweites Modell, ein Reranker
(Cross-Encoder: liest Anfrage und Treffer gemeinsam), die besten Treffer
nochmals neu. Bis 2026-11-15 lief nomic-embed-text über Ollama, ohne
Reranker.

Rahmen: Mac mit M4 Pro und 48 GB, davon 24 bis 32 GB frei. Container auf
dem Mac (auch unter OrbStack) haben keinen Zugriff auf die Grafikeinheit
(Metal); ein Modell im Container rechnet nur auf dem Prozessor.

### Out of Scope

- Die Full-Text Search und die Zusammenführung mit Reciprocal Rank Fusion
  (RRF): ADR 0004.
- Wer die Vektoren berechnet und speichert (Index-Service, Embedding
  Cache): ADR 0007.
- Ein bestimmter externer Reranker-Anbieter: Dieser Entscheid baut nur den
  Schalter, der einen erlaubt.

## Decision

1. **Embedding-Modell: Qwen3-Embedding-4B**, 2560 Zahlen je Vektor.
   Suchanfragen bekommen eine Anweisung vorweg (`Instruct: …\nQuery:…`),
   Abschnitte nicht — so ist das Modell trainiert.
2. **Two-Pass Retrieval im Vektor-Zweig.** Das Modell ist mit Matryoshka
   Representation Learning (MRL) trainiert: Schon die ersten Zahlen eines
   Vektors ergeben einen brauchbaren, kürzeren Vektor.
   - Durchgang 1 (coarse): Der HNSW-Index enthält nur die **ersten 256
     Zahlen** (`subvector`). Er liefert viermal so viele Kandidaten wie
     gebraucht (Oversampling, Vorgabe 4).
   - Durchgang 2 (rescoring): Diese Kandidaten werden nach dem **vollen
     Vektor** (2560 Zahlen) neu geordnet; die besten bleiben.
   - Beide Durchgänge laufen bei jeder Suche, auch bei `classify` und bei
     der Zählung zurückgehaltener Abschnitte. «Berührt» beruht so auf dem
     vollen Vektor.
   - Einstellbar über `TAFLUX_VECTOR_COARSE_DIMENSION` (256) und
     `TAFLUX_VECTOR_OVERSAMPLE` (4). Ein Modell ohne MRL mit verkürztem
     Index bricht ab, statt still schlechter zu suchen.
3. **Weniger Bits je Zahl: `halfvec`.** Gespeichert werden 16-Bit-Zahlen
   (half precision) statt 32-Bit: halber Platz für Tabelle und Index. Für
   Cosine Distance reicht diese Genauigkeit.
4. **Reranker: Qwen3-Reranker-4B** liest die besten 30 Treffer zusammen mit
   der Anfrage nochmals und ordnet sie neu (seit
   [ADR 0041](0041-reranker-kopf-aus-beiden-armen.md): Modell 0.6B, ein
   kleiner Kopf aus beiden Armen, nur wenn nötig). Er
   ändert **nur die Reihenfolge der ausgelieferten Treffer**. Ob ein
   Abschnitt als «berührt» gilt und ob ein Treffer als schwach markiert
   wird, entscheidet weiterhin das Ranking aus RRF (ADR 0004); der Reranker
   hat keinen Einfluss auf die Disclosure.
5. **Ein externer Reranker ist nur erlaubt, wo der Trust Space es
   ausdrücklich sagt** (`reranker: external` in `schema/trust-spaces.md`).
   Fehlt die Angabe oder ist sie unlesbar, gilt «lokal» (fail closed): Ein
   externer Reranker liest den vollen Text jedes Treffers.
6. **Beide Modelle laufen auf dem Mac**, je ein `llama-server`, nur an
   `127.0.0.1` (Port 8081 Embedding, 8082 Reranker), mit API-Schlüssel. Die
   Container erreichen sie nur über die Modell-Brücke `models` (rpxy), die
   genau zwei Pfade weiterreicht (`/v1/embeddings`, `/v1/rerank`).

## Considered Options

**nomic-embed-text behalten.** Kleiner und schneller, aber vor allem auf
Englisch trainiert; Qwen3-Embedding ist mehrsprachig, und der Bestand ist
deutsch.

**Alle 2560 Zahlen im HNSW-Index.** Rund zehnmal mehr Speicher je Abschnitt
im Index und langsamere Suche; bei 1,5 Mio. Abschnitten ein Vielfaches an
Arbeitsspeicher. Der verkürzte Index ist ausdrücklich gewollt
(Skalierbarkeit).

**Nur der grobe Durchgang, ohne Rescoring.** Ein gröberes Ranking ginge in
RRF und damit in «berührt» ein.

**Noch weniger Bits: Binary Quantization (1 Bit je Zahl).** Spart nochmals
den Faktor 16 an Platz, kostet aber deutlich Genauigkeit. Wäre als
zusätzliche Stufe vor dem groben Durchgang möglich.

**Modelle im Container.** Ohne Grafikeinheit zu langsam.

## Consequences

- Fällt der Embedding-Server auf dem Mac aus, kann weder der Index-Service
  einlesen noch ein Endpunkt suchen; die Modell-Brücke meldet dann HTTP 502
  (beobachtet 2026-11-16).
- Die Modelle laufen ausserhalb von Compose und müssen von Hand gestartet
  werden; zusammen brauchen sie rund 10 GB Arbeitsspeicher.
- Ein Wechsel von Modell oder Vektor-Aufbau verwirft den Index
  (`taflux_meta.layout`). Der Embedding Cache (ADR 0007) gilt je Modell.
- Two-Pass Retrieval macht die Suche robust gegen die Ungenauigkeit des
  verkürzten Index, kostet aber einen zweiten Vergleich je Kandidat.

## References

- Code: `packages/retrieval/src/vectors.ts`, `embedder.ts`,
  `postgres-index.ts` (`vecRankList`, `rerankHead`);
  `packages/knowledge-store/src/trust-spaces.ts` (`reranker`);
  `compose.yaml` (`x-search-env`, Dienst `models`); `docker/rpxy/models.toml`
- Betrieb: [`betrieb-container.md`](../betrieb-container.md) §2a (Modelle auf dem Mac)
- Entwurf: [`entwurf/datenbank-und-skalierung.md`](../entwurf/datenbank-und-skalierung.md) §10b
