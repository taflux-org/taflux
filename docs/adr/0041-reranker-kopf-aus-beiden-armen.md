# ADR 0041 — Suche nach Bedeutung im Editor erst nach Enter; der Reranker liest einen kleinen Kopf aus beiden Armen, und nur wenn nötig

## Status

Accepted, 2026-11-24. Punkt 6 (Modell) und die Vorgabe `on` in Punkt 7:
Superseded by [ADR 0045](0045-reranker-4b-nur-fuer-agenten.md)
(2026-11-26). Ändert ADR 0040 Punkt 5 (wann die Rangfolge nach
Bedeutung kommt) und ADR 0005 Punkt 4 (welche Treffer der Reranker liest,
welches Modell). Entwurf und Begründung:
[`entwurf/suche-nach-bedeutung-im-editor.md`](../graveyard/entwurf/suche-nach-bedeutung-im-editor.md#tfx-9b94837)
(§7, «Stufe 2»).

## Context

Die Suche nach Bedeutung im Editor (ADR 0040) dauerte im Mittel rund 7 s.
Gemessen am 2026-11-24 direkt an den Modell-Servern: der Vektor einer
Anfrage 0,12 s, der Reranker Qwen3-Reranker-4B rund 0,14 s je Text, die
Texte nacheinander; 30 Texte 4,07 s. Dazu löste jede Pause von 400 ms beim
Tippen eine Suche aus, und laufende wurden nicht abgebrochen. Ziel des
Nutzers: mindestens zehnmal schneller.

## Decision

1. **Nach Bedeutung erst nach Enter, ohne Schalter.** Beim Tippen zeigt
   das Suchpanel nur wörtliche Treffer. Die Ergebnisliste bleibt stehen,
   verschwommen und nicht bedienbar, bis Enter (oder «Jetzt suchen»); dann
   zeigt sie einen Spinner, bis die Rangfolge nach Bedeutung da ist. Ein
   Filter aus dem Suchpanel wirkt ebenso erst mit Enter.
2. **Enter sucht immer**, auch bei genau einem Treffer. Einen Treffer
   öffnet man, indem man ihn im Suchpanel wählt (↓ dann Enter) oder
   anklickt; die Liste übernimmt dann den Text des Suchfelds. Das löst die
   Regel «ein Treffer, gesendet, öffnet» (§10.2, 2026-10-03) ab.
3. **Zwischenspeicher im Editor:** die letzten 20 Antworten nach
   Bedeutung, je Ansicht, Wörter, Filter und Stichtag, nur im Arbeitsspeicher
   des Browser-Tabs. Verworfen nach einer Dauer (Einstellung «Suche»,
   Vorgabe 60 Minuten, 0 schaltet ihn aus, gespeichert je Browser), nach
   jedem eigenen Schreiben, beim Neuladen und mit «Jetzt leeren» in den
   Einstellungen. Eine Antwort, die auf die wörtliche Liste zurückfiel,
   wird nicht behalten.
4. **Kopf aus beiden Armen.** Der Reranker liest die besten
   `TAFLUX_RERANK_FTS_TOP` (3) der Wortsuche und die besten
   `TAFLUX_RERANK_VEC_TOP` (5) der Vektoren, jeden Abschnitt einmal, in der
   Reihenfolge der Zusammenführung, nur was nach allen Filtern noch da ist.
   Nach dem neu geordneten Kopf folgt der Rest der zusammengeführten Liste,
   so bleiben wörtliche Treffer jenseits des Kopfs in der Liste.
5. **Wann der Reranker liest:** `TAFLUX_RERANK_WHEN`, mit F den besten der
   Wortsuche und V den besten der Vektoren:
   `always` immer; `different-hits` (Vorgabe) nur wenn ein Abschnitt aus F
   nicht unter V steht; `different-order` auch, wenn alle aus F unter V
   stehen, aber in anderer Reihenfolge. Hat nur ein Arm Treffer, gilt das
   als verschiedene Treffer, und er liest bei jedem Wert (korrigiert am
   selben Tag: Bei «Urlaub» findet die Wortsuche nichts, und die Vektoren
   allein setzten «Fluchtwege» vor «Ferien»). Ein unbekannter Wert
   verhindert den Start.
6. **Modell: Qwen3-Reranker-0.6B** statt 4B, ohne vorherige Messung (vom
   Nutzer so entschieden: ist es zu schlecht oder zu langsam, nimmt man ein
   anderes; das hängt stark von den Texten ab).
7. **Ein Schalter für den Editor:** `TAFLUX_EDITOR_SEARCH_RERANK` (`on`,
   Vorgabe, oder `off`) gilt nur für `find_sections` mit
   `ranking: "meaning"` (`QueryOptions.rerank: false`). Die Suche der
   Agenten behält den Reranker wie eingestellt. Ein unbekannter Wert
   verhindert den Start.
8. **`TAFLUX_RERANK_TOP_N` fällt weg** und wird nicht mehr gelesen. Es gibt
   noch keine Systeme im Betrieb; ein gesetzter Wert wirkt nicht.
9. **Mehrere Texte gleichzeitig** (`llama-server --parallel`) ist im
   Betrieb beschrieben ([betrieb-container.md](../betrieb-container.md)
   §2a), aber nicht die Vorgabe: zu viel Speicher für lokale Rechner.

## Consequences

- Der Reranker liest höchstens 8 Texte statt 30, und bei
  `different-hits` oft gar keine. Erwartet (nicht gemessen): ohne
  Reranker 0,2–0,4 s, mit dem 4B 0,4–1,1 s für den Reranker, mit dem 0.6B
  weniger.
- Was als gefunden gilt, ändert der Reranker weiterhin nicht (ADR 0005
  Punkt 4): Er ordnet nur.
- Beim Tippen fragt der Editor einmal je Tastendruck wörtlich (wie
  bisher die Liste), die Liste selbst nur bei Enter.
- Der Zwischenspeicher kennt Änderungen anderer nicht, bis die Dauer
  abläuft oder er geleert wird; der Schlüssel enthält keinen Stand des
  Suchindex, weil ihn der Editor erst mit einer neuen Anfrage erführe.
- Stolperdrähte: `retrieval/test/search-stages.test.ts` (Kopf, `when`,
  `rerank: false`), `mcp-server/test/m4b-reranker.test.ts` (Einstellungen),
  `mcp-server/test/find-sections-meaning.test.ts` (Schalter des Editors),
  `editor/test/use-found-rows-meaning.test.ts` (eine Anfrage, `searching`,
  Zwischenspeicher), `editor/test/hits-and-keys.test.tsx` (Enter sucht,
  Wahl im Suchpanel öffnet).
