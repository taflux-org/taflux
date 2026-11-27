# ADR 0045 — Der Reranker ist Qwen3-Reranker-4B und liest nur in der Suche der Agenten; die Suche im Editor läuft ohne ihn

## Status

Accepted, 2026-11-26. Ersetzt in
[ADR 0041](0041-reranker-kopf-aus-beiden-armen.md) Punkt 6 (Modell
Qwen3-Reranker-0.6B) und die Vorgabe `on` in Punkt 7 (Schalter für den
Editor). Messung und Begründung:
[`entwurf/suche-nach-bedeutung-im-editor.md`](../entwurf/suche-nach-bedeutung-im-editor.md#tfx-5d3e8b1)
(§8.3a).

## Context

Ein Reranker liest nach der Suche die besten Abschnitte zusammen mit der
Anfrage nochmals und ordnet sie neu. In taflux liest er die besten 3 der
Wortsuche (Full-Text Search, BM25) und die besten 5 der Vektorsuche
(semantische Suche). Neues findet er nie; er ordnet nur diese höchstens 8
Abschnitte. Laut ADR 0041 war das Modell Qwen3-Reranker-0.6B, gewählt ohne
Messung, und er las auch in der Suche des Editors.

Am 2026-11-26 liefen zum ersten Mal die Prüf-Suchen
(`pnpm --filter @taflux/mcp-server test:search-quality`): 25 Anfragen
gegen die grosse Demo, mit den echten Modellen, je ohne Reranker, mit dem
0.6B und mit dem 4B. Gezählt sind die 18 Anfragen, zu denen es einen
richtigen Abschnitt gibt:

| | ohne Reranker | 0.6B | 4B |
|---|---|---|---|
| richtiger Abschnitt auf Rang 1 | 12 | 15 | 15 |
| schlechtester Rang | 7 | 4 | 2 |
| durch den Reranker schlechter | – | 1 («Gehalt»: 1 → 4) | 0 |
| höchster Wert bei Anfragen, zu denen nichts passt | – | 0,040 | 0,0013 |
| tiefster Wert eines richtigen Treffers nur nach Bedeutung | – | 0,011 | 0,011 |
| Zeit je Suche | 150–300 ms | 320–550 ms | 1 200–2 100 ms |

Bei einzelnen Wörtern bewertet der 0.6B vor allem, ob das Wort im Text
steht: Bei «Urlaub» gab er dem Abschnitt «Ferienanspruch» 0,031, weniger
als der Anfrage «Aktienkurs», zu der nichts passt. Der 4B gab ihm 0,544.

Ein Mensch im Editor überfliegt eine Liste von etwa zehn Treffern; ob der
richtige Abschnitt auf Rang 1 oder 3 steht, zählt für ihn wenig. Ein Agent
liest oft nur die ersten Treffer.

Der 4B braucht zusammen mit dem Embedding-Modell rund 10 GB Arbeitsspeicher
auf dem Mac statt rund 6 GB.

### Out of Scope

- Die Untergrenze für Treffer nur nach Bedeutung im Editor regelt dieser
  Entscheid nicht (Entwurf §8.3a).
- Welche Abschnitte der Reranker liest und wann (`TAFLUX_RERANK_FTS_TOP`,
  `TAFLUX_RERANK_VEC_TOP`, `TAFLUX_RERANK_WHEN`), bleibt wie in ADR 0041.
- Ein Reranker ausserhalb des Rechners (`external`) ist nicht Gegenstand.

## Decision

1. **Modell: Qwen3-Reranker-4B** statt 0.6B. Er verschlechterte in der
   Messung keinen Treffer und trennt richtige Treffer nach Bedeutung vom
   Rauschen; der 0.6B tat beides nicht.
2. **Die Suche im Editor läuft ohne Reranker.** Die Vorgabe von
   `TAFLUX_EDITOR_SEARCH_RERANK` ist `off`, im Code wie in `compose.yaml`.
   Mit `on` liest er wieder. Ein unbekannter Wert verhindert den Start,
   wie bisher.
3. **Die Suche der Agenten behält den Reranker.**
4. **Der Reranker lässt sich in `.env` ganz abschalten:**
   `TAFLUX_RERANKER=none`. Vorgabe in `compose.yaml` bleibt `local`.

## Considered Options

- **0.6B behalten:** schnell, aber er macht einen der 18 Fälle schlechter
  und taugt nicht als Grenze (richtige Treffer unter dem Rauschen).
- **4B auch im Editor:** 1–2 s je Suche für einen kleinen Gewinn: Bei 3 der
  18 Anfragen rückte der richtige Abschnitt von Rang 3–7 auf Rang 1.
- **Ein Knopf im Editor, der den Reranker auf Wunsch liest:** verworfen,
  weil er nur neu ordnet und der Gewinn klein ist (Diskussion 2026-11-26).
- **Der Reranker je nach Zahl der Wörter einer Anfrage:** verworfen. Der 4B
  hilft auch bei einzelnen Wörtern («Gehalt»: Rang 4 mit dem 0.6B, 1 mit dem
  4B), und eine Liste, die sich beim dritten Wort neu ordnet, wirkt wie ein
  Fehler.
- **Kein Reranker, auch nicht für Agenten:** möglich (der richtige Abschnitt
  stand ohne ihn immer unter den ersten 7) und mit `TAFLUX_RERANKER=none`
  einstellbar; als Vorgabe verworfen, weil Agenten von Rang 1 mehr haben.

## Consequences

- Die Suche im Editor antwortet ohne die Zeit des Rerankers.
- Jede Suche eines Agenten, bei der der Reranker liest, dauert mit dem 4B
  rund 1–2 s.
- Der Mac braucht für beide Modelle rund 10 GB Arbeitsspeicher. Wer ihn
  nicht hat, stellt `TAFLUX_RERANKER=none` oder startet den 0.6B auf dem
  Port des Rerankers.
- Neu zu entscheiden: wenn ein anderes Modell in den Prüf-Suchen besser
  abschneidet, wenn die Prüf-Suchen mit echten Daten statt der Demo ein
  anderes Bild zeigen, oder wenn der Arbeitsspeicher nicht reicht.

## References

- Messungen: Tabellen der Prüf-Suchen vom 2026-11-26 (Lauf 2 mit 0.6B,
  Lauf 4 mit 4B; in den Übergaben, nicht im Repository).
- Prüfskript: `packages/mcp-server/test/quality/`.
- Schalter: `packages/mcp-server/src/operations/search-index.ts`
  (`editorSearchRerank`, `rerankSettingsFor`); Test:
  `packages/mcp-server/test/find-sections-meaning.test.ts`.
- Betrieb: [`betrieb-container.md`](../betrieb-container.md), §2a «Modelle
  auf dem Mac».
