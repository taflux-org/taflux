# Entwurf: Suche nach Bedeutung im Editor

**Stand:** Vorgelegt und vom Nutzer freigegeben 2026-11-23 (alle fünf
Punkte in §4 nach Empfehlung; Hauptbedingung: Filter auf Ordner und andere
Merkmale wirken weiter). Gebaut am selben Tag, Entscheid in
[ADR 0040](../adr/0040-suche-nach-bedeutung-im-editor.md), dort auch die
zwei Abweichungen von diesem Entwurf. Messen vor dem Bau (§5): vom Nutzer
gestrichen, «wenn zu langsam, optimieren wir später».
Anlass: Der Nutzer will, dass das Suchfeld des Editors wieder nach
Bedeutung sucht (Volltext, Vektoren, Reranker), nicht nur nach
Buchstabenfolgen. Offener Punkt in `docs/uebergabe/todo.md`, Abschnitt I:
«Die Suche im Editor ist wörtlich, nicht semantisch. Folge aus E-UX1.
Korrigieren!»

<a id="tfx-0acd320"></a>
## 1. Wie es heute ist

- **Das Suchfeld des Editors sucht wörtlich.** Es fragt `find_sections`
  mit `words` (`editor/src/lib/use-found-rows.ts`). Der Server sucht im
  Abschnittsverzeichnis nach Buchstabenfolgen: Spalte `catalog.sections.words`
  mit Trigramm-Index (pg_trgm), Vergleich mit `ILIKE`
  (`retrieval/src/catalog.ts`). «brand» findet «Brandschutz», aber
  «Fluchtweg» findet nicht «Rettungsweg».
- **Die Suche nach Bedeutung gibt es.** `PostgresVecIndex.query`
  (`retrieval/src/postgres-index.ts`): BM25 über `pg_search` und Vektoren,
  zusammengeführt (`fuseAndRank`), danach auf Wunsch der Reranker
  (`rerankHead`), mit der Einwilligung des Trust Space
  (`rerankSettingsFor`). Sie filtert vor der Rangfolge auf die lesbaren
  Bundles (`QueryOptions.bundles`, Pflicht). Agenten erreichen sie über
  `search_knowledge`; im Editor nutzt sie nur «Ähnlich (Index)» im
  Zusammenhang einer Notiz (`editor/src/panels/RelationsPanel.tsx`).
- **Warum das Suchfeld sie nicht nutzt** (Entscheid E-UX1, Variante A, im
  «editor-ux-konzept-18», nicht mehr im Repository; die Begründung steht in
  `editor/src/lib/corpus.ts`):
  1. `search_knowledge` liefert nur gültige Abschnitte
     (`validity = 'current'`, fest in beiden Armen und in der Schleife von
     `query`). Die Ansicht «Alle» zeigt auch abgelöste.
  2. Jeder Aufruf von `search_knowledge` schreibt eine Zeile `delivery` ins
     Audit-Log. Eine Suche beim Tippen hätte die Ansicht «Auslieferungen»
     überflutet.
  Mit ADR 0024 kamen die Listen vom Server (`find_sections`); die wörtliche
  Suche wurde dabei übernommen, nicht neu entschieden.

<a id="tfx-ebd2045"></a>
## 2. Ziel

Wer im Editor sucht, findet einen Abschnitt auch über ein Wort, das nicht
darin steht, aber dasselbe meint. Wörtliche Treffer gehen dabei nicht
verloren. Leserkreis, Ansichten (alle, gültig, Prüfung, Quarantäne) und
Filter (`key:value`) wirken wie heute.

<a id="tfx-3e7d3fd"></a>
## 3. Vorschlag

**3.1 Ein Weg, kein neues Werkzeug.** `find_sections` bekommt ein Argument
`ranking: "meaning"` (ohne Angabe: wie heute). Es ist schon nur für
Menschen (`human_only`) und nur im geschlossenen Bereich
(`tool-registry.ts`); Leserkreis, Ansichten, Filter, Seiten und das
Zeilenformat bleiben die bestehenden. Der Editor ändert nur, was er schickt.

**3.2 Ablauf bei `ranking: "meaning"`:**

1. Aus dem Abschnittsverzeichnis, wie heute: alle Abschnitte, die Ansicht,
   Filter und Leserkreis zulassen (ohne `words`). Daraus die erlaubte
   Menge.
2. Rangfolge nach Bedeutung: `PostgresVecIndex.query` mit den Wörtern, den
   lesbaren Bundles, der erlaubten Menge aus Schritt 1 (`only`, in beiden
   Armen vor der Rangfolge) und einer neuen Option, die auch abgelöste
   Abschnitte zulässt (für die Ansicht «Alle»). Ohne diese Option bleibt `query` wie
   heute (`validity = 'current'`); `search_knowledge` ändert sich nicht.
3. Wörtliche Treffer aus dem Verzeichnis (heutige Suche mit `words`) als
   dritte Liste in dieselbe Zusammenführung (`fuseAndRank`). So findet
   «brand» weiter «Brandschutz», auch wo BM25 zusammengesetzte Wörter nicht
   trennt (offener Punkt in `todo.md`, Abschnitt R).
4. Nur Abschnitte aus der erlaubten Menge (Schritt 1); Reihenfolge nach der
   Zusammenführung, danach der Reranker, wenn der Space ihn erlaubt.
5. Antwort im heutigen Zeilenformat von `find_sections`, eine Seite
   (höchstens 100). Mehr Seiten nach Bedeutung gibt es nicht: Eine
   Rangfolge nach Bedeutung hat nach den ersten Treffern wenig Wert.

**3.3 Keine Zeile `delivery`.** Der Weg schreibt nichts ins Audit-Log. Eine
Auslieferung ist, was ein Modell erreicht; ein Mensch, der in seinem Editor
liest, ist keine. Das entscheidet zugleich die offene Frage «Editor-
Lesezugriffe zählen als Auslieferung» (`todo.md`, Abschnitt I) für das
Suchfeld.

**3.4 Wann gesucht wird.** Nicht bei jedem Tastendruck: Jede Anfrage
berechnet einen Vektor und lässt auf Wunsch den Reranker laufen. Die
wörtliche Liste erscheint sofort beim Tippen wie heute; die Rangfolge nach
Bedeutung nach Enter oder 400 ms nach dem letzten Tastendruck, und ersetzt
sie dann. Eine Anfrage, die von einer neueren überholt ist, wird
verworfen.

**3.5 Was nicht dabei ist.** Abschnitte in Quarantäne stehen nicht im
Suchindex (Test `quarantine-fullindex.test.ts`); in der Ansicht
«Quarantäne» sucht das Feld darum weiter nur wörtlich. Der Reranker läuft
nur mit Einwilligung des Space, wie bei `search_knowledge`.

<a id="tfx-19978c9"></a>
## 4. Zu entscheiden

1. **Ein Argument an `find_sections` statt eines neuen Werkzeugs?**
   Empfehlung: ja (3.1). Ein Weg für alle Listen, kein zweiter
   Leserkreis-Filter, der auseinanderlaufen kann.
2. **Wörtliche Treffer in die Rangfolge einmischen?** Empfehlung: ja (3.2,
   Schritt 3). Sonst wird die Suche für zusammengesetzte Wörter schlechter
   als heute.
3. **Keine Zeile `delivery` für das Suchfeld?** Empfehlung: ja (3.3).
4. **Wann suchen?** Empfehlung: wörtlich sofort, nach Bedeutung nach Enter
   oder 400 ms Pause (3.4).
5. **Nach Bedeutung immer an, oder ein Schalter im Suchfeld?** Empfehlung:
   immer an, wenn Wörter da sind; ein Schalter «wörtlich» nur, wenn sich
   herausstellt, dass er gebraucht wird.

<a id="tfx-436c8c4"></a>
## 5. Kosten und Risiken

- **Zeit:** Ein Vektor je Anfrage, auf Wunsch der Reranker. Nicht
  gemessen; das Ziel «jeder Schritt unter 100 ms» (ADR 0029) gilt für die
  wörtliche Liste weiter, für die Rangfolge nach Bedeutung nicht. Vor dem
  Bau messen: Zeit für Vektor und Reranker bei 200 und 2 000 Notizen.
- **Ohne Embedding-Dienst:** fällt auf die wörtliche Suche zurück und sagt
  es in einer Zeile über der Liste. Nie eine leere Liste ohne Grund.
- **Leserkreis:** unverändert an zwei Stellen, die es schon gibt (lesbare
  Bundles in `query`, Ansicht und Filter im Verzeichnis); Schritt 4 nimmt
  nur Abschnitte, die beide zulassen. Neuer Test: ein Treffer nach
  Bedeutung aus einem unlesbaren Bundle erscheint nie.
- **Umfang:** `retrieval` (Option für abgelöste Abschnitte, Einmischen
  einer dritten Liste), `mcp-server` (`find_sections`), `editor` (Anfrage,
  Verzögerung, Hinweiszeile in vier Sprachen), Tests. Geschätzt ein bis
  zwei Tage. Für die Veröffentlichung am 2026-11-30 nicht nötig.

<a id="tfx-dbad1a2"></a>
## 6. Tests (geplant)

- Ein Abschnitt wird über ein Wort gefunden, das nicht darin steht (mit
  dem Embedder `hashing` der Tests nur eingeschränkt prüfbar: er ist nicht
  semantisch; geprüft wird darum der Weg, nicht die Qualität).
- Wörtliche Treffer erscheinen weiter, auch bei zusammengesetzten Wörtern.
- Ansicht «Alle» findet abgelöste Abschnitte, «Gültig» nicht.
- Kein Treffer aus einem unlesbaren Bundle; keine Zeile `delivery`.
- Ohne Embedding-Dienst: wörtliche Liste und Hinweis.
- Browser-Test: Tippen zeigt sofort die wörtliche Liste, nach der Pause
  die Rangfolge nach Bedeutung.

<a id="tfx-9b94837"></a>
## 7. Stufe 2: schneller, nur nach Enter, Reranker nur bei Uneinigkeit

**Stand:** gebaut 2026-11-24, mit den Entscheiden des Nutzers vom selben
Tag ([ADR 0041](../adr/0041-reranker-kopf-aus-beiden-armen.md)).
Abweichungen vom Plan: §7.10.

<a id="tfx-7b9b00e"></a>
### 7.1 Anlass: gemessen

Die Suche nach Bedeutung (Stufe 1, `c27`) dauerte im Editor im Mittel rund
7 s. Gemessen 2026-11-24 auf dem Mac des Nutzers, direkt an den
Modell-Servern, warm, je 1 Lauf:

| Schritt | Zeit |
| --- | --- |
| Vektor für eine Anfrage (Qwen3-Embedding-4B, 8081) | 0,12 s |
| Reranker, 30 Sätze à rund 15 Wörter (Qwen3-Reranker-4B, 8082) | 4,07 s |
| Reranker, 10 solche Sätze | 1,37 s |

Der Reranker braucht rund 0,14 s **je Text**, einen nach dem anderen; die
Zeit wächst mit der Zahl der Texte. Dazu staute Stufe 1 Anfragen: Jede
Pause von 400 ms beim Tippen löste eine Suche nach Bedeutung aus, und eine
laufende wurde nicht abgebrochen. Ziel des Nutzers: mindestens Faktor 10
schneller.

<a id="tfx-d8e30c2"></a>
### 7.2 Entscheide (Nutzer, 2026-11-24)

1. **Nach Bedeutung erst nach Enter. Kein Schalter** dafür: Eine Suche
   nach Bedeutung beim Tippen trifft selten, was der Nutzer erwartet.
2. **Begriffe:** Das **Suchpanel** (aufgeklappt unter dem Suchfeld, «Beste
   Treffer») zeigt beim Tippen **nur wörtliche Treffer** (Volltext). Grund:
   Zu «Urlaub» findet der Volltext nichts; die Vektoren liefern dann die
   eine Notiz zu «Ferien» und dazu weitere mit sehr tiefem Wert, die
   nichts mit der Anfrage zu tun haben. Die **Ergebnisliste** dahinter
   bleibt beim Tippen stehen, aber **verschwommen**; bei Enter kommt ein
   animierter Spinner («bitte warten»), dann steht die Rangfolge nach
   Bedeutung da.
3. **Reranker-Modell Qwen3-Reranker-0.6B** statt 4B, ohne vorherige
   Messung. Ist es zu schlecht oder zu langsam, nimmt man ein anderes; das
   hängt stark von den Texten ab, und dafür fehlt Testmaterial.
4. **Weniger Texte für den Reranker** (alle Verbesserungen aus der
   Diskussion übernommen):
   - Er liest die besten N des Volltexts und die besten M der Vektoren,
     nicht die besten der zusammengeführten Liste. Einstellbar in `.env`,
     Vorgabe N = 3, M = 5.
   - **Wann er läuft, ist einstellbar** (`TAFLUX_RERANK_WHEN`, §7.4):
     immer; nur bei verschiedenen Treffern; oder auch bei gleichen
     Treffern in anderer Reihenfolge.
   - Nach den neu geordneten folgt der Rest der **zusammengeführten**
     Liste (nicht nur der Vektoren: sonst fielen wörtliche Treffer weg).
5. **Ein Schalter: Reranker in der Suche des Editors an oder aus** (in
   `.env`, Dienst `taflux-editor`), Vorgabe **an**.
6. **Zwischenspeicher im Editor** für die Suche nach Bedeutung.
7. **Mehrere Texte gleichzeitig** (`llama-server --parallel`): nur im
   Betriebshandbuch beschreiben, **nicht** die Vorgabe (zu wenig Speicher
   auf lokalen Systemen).
8. **`TAFLUX_RERANK_TOP_N` fällt ersatzlos weg.** Ist es noch gesetzt,
   wird es nicht beachtet (es gibt noch keine Systeme im Betrieb). Es
   verschwindet aus Code, `compose.yaml`, Tests und Dokumentation.
9. **Die Demo wird grösser und realistischer**, bevor man Prüf-Suchen
   anlegt (eigenes Vorhaben, §7.8).

<a id="tfx-341cf45"></a>
### 7.3 Verhalten im Editor

| Wann | Suchpanel | Ergebnisliste |
| --- | --- | --- |
| Tippen (Text anders als beim letzten Enter) | wörtliche Treffer (bis 5), sofort | Stand des letzten Enter, **verschwommen**, nicht anklickbar |
| Text wieder wie beim letzten Enter; Feld leer (etwa nach Esc); ein Befehl («/…») oder die Hilfe («?») | – | wieder scharf, Stand des letzten Enter |
| Enter | schliesst | verschwommen, Spinner «Suche nach Bedeutung …»; dann die Rangfolge nach Bedeutung, scharf |
| Enter, Antwort im Zwischenspeicher | schliesst | sofort scharf, ohne Spinner |
| Enter ohne Wörter (nur Filter) | schliesst | wörtlich, ohne Spinner |
| Ansichten «Prüfung», «Quarantäne» | wörtlich | bei Enter wörtlich, ohne Spinner |
| Suche nach Bedeutung nicht verfügbar | – | wörtliche Treffer und der Hinweis aus Stufe 1 |

**Ein Treffer öffnet die Notiz: entschieden A** (Nutzer, 2026-11-24).
Bisher öffnete Enter bei genau einem Treffer die Notiz. Der Nutzer will
auch bei einem einzigen wörtlichen Treffer die Suche nach Bedeutung
auslösen können. Zwei Wege, die beides erlauben:

- **A (Empfehlung): Enter sucht immer, Pfeil + Enter öffnet.** Enter im
  Suchfeld startet immer die Suche nach Bedeutung, auch bei einem
  Treffer. Einen Treffer öffnet man, indem man ihn im Suchpanel wählt
  (↓, dann Enter) oder anklickt; das geht schon heute so. Die Fusszeile
  des Suchpanels sagt es: «↵ suchen · ↓ ↵ öffnen». Eine Regel, keine
  Ausnahme; kostet beim Öffnen eines einzigen Treffers einen Tastendruck
  mehr.
- **B: Ausnahme bleibt, zweite Taste sucht.** Bei genau einem wörtlichen
  Treffer öffnet Enter ihn wie heute; ⌘/Strg + Enter sucht immer nach
  Bedeutung. Schneller für den einen Fall, aber die Taste muss man
  kennen, und Enter tut je nach Zahl der Treffer etwas anderes.

<a id="tfx-2585362"></a>
### 7.4 Änderungen am Code

**`packages/editor`**

- `src/App.tsx`: Die Ergebnisliste fragt mit dem **abgeschickten** Text
  (`submittedQ`, gesetzt in `start()`), nicht mehr mit dem getippten `q`.
  Ist `q` anders als `submittedQ`, ist die Liste verschwommen (`stale`).
  Das Suchpanel bekommt seine Vorschau aus einer eigenen, wörtlichen
  Anfrage mit dem getippten Text (zweiter Aufruf von `useFoundRows` mit
  `limit` 5, ohne `ranking`), nicht mehr aus den Zeilen der Ergebnisliste.
  Die Regel «ein Treffer öffnet» (Effekt um `handledSubmit`) nach dem
  Entscheid zu §7.3.
- `src/lib/use-found-rows.ts`:
  - Der Wecker von 400 ms (`MEANING_PAUSE_MS`) fällt weg. Neue Eingabe
    `rank: "meaning" | "words"`: mit `meaning` fragt der Haken einmal mit
    `ranking: "meaning"` und meldet `searching: true`, bis die Antwort da
    ist; die bisherigen Zeilen bleiben so lange stehen.
  - Option `limit` für die Vorschau des Suchpanels.
  - **Zwischenspeicher:** Schlüssel aus Ansicht, Wörtern, Filtern,
    `cutoff` und `indexed_commit` der letzten Antwort; höchstens 20
    Einträge, älteste fallen weg; leer nach einem eigenen Schreiben
    (`ownWrite`) und bei `reload`. Ein Treffer im Zwischenspeicher zeigt
    sofort; eine Antwort mit anderem `indexed_commit` ersetzt den Eintrag.
  - Eine Antwort auf eine überholte Anfrage wird verworfen (wie heute).
    Abbrechen beim Server gibt es nicht; mit «nur nach Enter» gibt es
    keinen Stau mehr.
- `src/panels/ResultList.tsx`: Eigenschaften `stale` und `searching`:
  beide verschwommen (CSS `filter: blur`, nicht anklickbar,
  `aria-hidden` für die Zeilen); bei `searching` darüber ein animierter
  Spinner mit Text, `role="status"`, `aria-busy`. Bei
  `prefers-reduced-motion` ohne Animation und mit schwächerer Unschärfe.
- `src/panels/SearchField.tsx`: Fusszeile nach dem Entscheid zu §7.3; die
  Vorschau kommt aus der eigenen Anfrage (`preview` wie heute).
- `src/locales/*.json` (alle vier, Du-Form): `list.searchingMeaning`
  («Suche nach Bedeutung …»), ggf. neuer Text der Fusszeile; danach
  `node scripts/gen-i18n-types.mjs`.

**`packages/retrieval`**

- `src/reranker.ts`, `RerankSettings`: `topN` fällt weg; neu `ftsTop`
  (Vorgabe 3), `vecTop` (Vorgabe 5) und `when`. `rerankHead` bekommt
  neben der zusammengeführten Liste die zwei Ranglisten der Arme:
  - **Kopf** = Vereinigung der besten `ftsTop` des Volltexts und der
    besten `vecTop` der Vektoren, in der Reihenfolge der Zusammenführung;
    nur Kandidaten, die nach allen Filtern noch da sind.
  - **`when`**, mit F = die besten `ftsTop` des Volltexts, V = die besten
    `vecTop` der Vektoren:

    | Wert | Reranker läuft, wenn … |
    | --- | --- |
    | `always` | immer (sobald der Kopf mehr als einen Kandidaten hat) |
    | `different-hits` (Vorgabe) | nicht jeder aus F unter V steht, oder nur einer der beiden Arme Treffer hat |
    | `different-order` | wie `different-hits`, **oder** alle aus F stehen unter V, aber in anderer Reihenfolge als in F |

  - Sonst bleibt der Kopf in der Reihenfolge der Zusammenführung.
  - Danach der Rest der zusammengeführten Liste in ihrer Reihenfolge.
  - Hat nur ein Arm Treffer (etwa keine wörtlichen), läuft der Reranker
    über den Kopf dieses Arms, bei jedem Wert von `when` (§7.10). Nie ein
    Fehler deswegen.
- `src/postgres-index.ts`, `query`: reicht die Schlüssel der beiden Arme
  an `rerankHead`. Neue Option in `QueryOptions` (Paket
  `knowledge-store`): `rerank?: boolean`, Vorgabe `true`; `false`
  überspringt den Reranker.

**`packages/mcp-server`**

- `src/operations/search-index.ts`, `rerankSettingsFor`: liest
  `TAFLUX_RERANK_FTS_TOP`, `TAFLUX_RERANK_VEC_TOP` und
  `TAFLUX_RERANK_WHEN`; ein unbekannter Wert für `WHEN` verweigert den
  Start (wie ein unbekannter `TAFLUX_EMBEDDER`). `TAFLUX_RERANK_TOP_N`
  wird nicht mehr gelesen.
- Neu `TAFLUX_EDITOR_SEARCH_RERANK` (`on`, Vorgabe, oder `off`): gilt nur
  für `find_sections` mit `ranking: "meaning"`; `tools/lists.ts` gibt
  `rerank: false` an `index.query`, wenn `off`. `search_knowledge` und
  «Ähnlich (Index)» nutzen dieselben Werte N, M und `when`, aber keinen
  Schalter.

**Betrieb und Dokumentation**

- `compose.yaml`: `TAFLUX_RERANK_MODEL: qwen3-reranker-0.6b`,
  `TAFLUX_RERANK_FTS_TOP: "3"`, `TAFLUX_RERANK_VEC_TOP: "5"`,
  `TAFLUX_RERANK_WHEN: different-hits`; `TAFLUX_RERANK_TOP_N` entfällt;
  Kommentar oben nachführen.
- `.env.example`: die drei Werte und `TAFLUX_EDITOR_SEARCH_RERANK`, je mit
  Erklärung.
- `docs/betrieb-container.md` §1 und §2a: 0.6B laden, umwandeln, starten
  (die Befehle wie für 4B, anderer Name); 4B als Möglichkeit für mehr
  Genauigkeit; **neu:** mehrere Texte gleichzeitig (`--parallel`, mehr
  `-c`), mit Speicherbedarf, ausdrücklich nicht Vorgabe.
- `docs/betriebshandbuch.md`: dasselbe kurz, mit Verweis.
- `TAFLUX_RERANK_TOP_N` aus der ganzen Dokumentation nehmen. Einzige
  Stelle ausser diesem Entwurf: ADR 0005, Zeile 51. ADRs ändert man sonst
  nicht; dort steht danach der Verweis auf ADR 0041 statt des alten
  Namens.
- ADR 0041 (Kopf aus beiden Armen, `when`, 0.6B, Suche nach Bedeutung nur
  nach Enter, Wegfall von `TAFLUX_RERANK_TOP_N`); ADR 0040 bekommt einen
  Verweis darauf.

<a id="tfx-753bca5"></a>
### 7.5 Tests

- `retrieval`: Kopf aus beiden Armen (3 + 5, doppelte nur einmal); je ein
  Fall für `always`, `different-hits`, `different-order` (gleiche
  Treffer gleiche Reihenfolge, gleiche Treffer andere Reihenfolge,
  verschiedene Treffer); der Rest folgt in der Reihenfolge der
  Zusammenführung; ein wörtlicher Treffer jenseits des Kopfs bleibt in der
  Liste; ein fehlender Arm; `rerank: false`. Mit einem Reranker, der die
  Aufrufe zählt.
- `mcp-server`: `TAFLUX_RERANK_WHEN` unbekannt → Start verweigert;
  `TAFLUX_RERANK_TOP_N` gesetzt → ohne Wirkung;
  `TAFLUX_EDITOR_SEARCH_RERANK=off` → `find_sections` ruft keinen
  Reranker, `search_knowledge` schon. Die Tests aus Stufe 1 bleiben;
  `m4b-reranker.test.ts` wird auf die neuen Werte umgestellt.
- `editor` (Haken): Tippen fragt nie mit `ranking`; Tippen macht die Liste
  `stale`; Enter fragt einmal, meldet `searching`, ersetzt dann;
  Zwischenspeicher trifft und wird nach eigenem Schreiben geleert; das
  Verhalten bei einem Treffer nach dem Entscheid zu §7.3.
- Browser-Test (`e2e`): Tippen lässt die Ergebnisliste stehen und macht
  sie unscharf; Enter zeigt den Spinner und danach die scharfe Liste.

<a id="tfx-d63ac34"></a>
### 7.6 Erwartete Zeit

Ohne Messung (Entscheid 3), aus den Zahlen in §7.1 geschätzt:
- Reranker läuft nicht: Vektor + Datenbank, etwa 0,2–0,4 s;
- Reranker läuft, mit 4B: Kopf 3–8 Texte, 0,4–1,1 s für den Reranker;
- mit 0.6B: der Reranker deutlich schneller; um wie viel, zeigt erst der
  Betrieb.

Gegenüber rund 7 s ist Faktor 10 ohne Reranker sicher, mit 0.6B
wahrscheinlich. `always` ist am langsamsten, aber nie mehr als 8 Texte.

<a id="tfx-0e0e9a4"></a>
### 7.7 Nicht in Stufe 2

- Keine Suche nach Bedeutung beim Tippen, auch nicht als Schalter.
- Kein Abbrechen laufender Anfragen beim Server.

### 7.8 Demo ausbauen (eigenes Vorhaben, danach)

Weitergeführt in [demo-ausbau.md](demo-ausbau.md) (2026-11-24, mit den
korrigierten Zahlen: 30–400 Dateien, mehr Inhalt je Datei).

Der Nutzer will die Demo «Ingenieurbüro» realistischer machen, damit man
sie zeigen kann: Heute sind es rund 40 kurze Notizen mit je ein bis zwei
Absätzen; das wirkt nicht wie ein brauchbares Produkt. Ziel:

- **30 bis 400 Dateien**, 400 ist die obere Grenze. Nicht mehr Dateien,
  sondern **mehr Inhalt je Datei**.
- Je Datei **1–10 Abschnitte**, die meisten mit **3**; je Abschnitt 2–10
  Sätze, meist rund 4.
- Themen, Bundles und Rollen bleiben, sie passen.

Offen für den eigenen Entwurf (vor dem Bau): wie viele Dateien genau;
ob die heutigen Dateien ausgebaut werden oder neue dazukommen; ob die
Tests weiter eine kleine Demo bauen (viele Tests hängen an den heutigen
Dateien, und eine grosse Demo macht jeden Testlauf länger). Der Text wird
als feste Dateien geschrieben (deterministisch, wie heute), nicht beim Bau
erzeugt.

Danach die Prüf-Suchen: 15–20 Anfragen mit dem erwarteten ersten Treffer,
als Test gegen die Demo mit echtem Modell (nicht in der normalen
Testreihe, ohne Modell nicht lauffähig).

### 7.9 Entschieden (Nutzer, 2026-11-24)

1. **Ein Treffer öffnet** (§7.3): A, Enter sucht immer, Pfeil + Enter
   öffnet.
2. **`TAFLUX_RERANK_WHEN`**: Vorgabe `different-hits` (Empfehlung; vom
   Nutzer nicht anders bestimmt).

### 7.10 Abweichungen vom Plan (beim Bau, 2026-11-24)

- **Zwischenspeicher ohne Stand des Suchindex im Schlüssel.** Den Stand
  (`indexed_commit`) erführe der Editor erst mit einer neuen Anfrage, und
  dann wäre nichts gespart. Stattdessen (Nutzer, 2026-11-24): eine Dauer,
  einstellbar unter Einstellungen › Suche (Vorgabe 60 Minuten, 0 schaltet
  ihn aus, gespeichert je Browser), dort auch «Jetzt leeren» mit
  Erklärung; dazu leert jedes `reload` den Speicher (nach jedem eigenen
  Schreiben und jedem Neuladen). Er liegt nur im Arbeitsspeicher des Tabs
  (`editor/src/lib/search-cache.ts`). Änderungen anderer sieht eine
  wiederholte Suche erst nach einem davon.
- **Die Vorschau des Suchpanels fragt eine ganze Seite** (100), nicht 5:
  Aus ihr kommen beim Öffnen eines Treffers auch die übrigen Treffer
  derselben Notiz (die Leiste «Treffer in dieser Notiz»). Das ist dieselbe
  Anfrage, die bisher die Liste bei jedem Tastendruck stellte.
- **Ein Treffer, im Suchpanel gewählt, gibt seinen Text an die Liste.**
  Sonst führte «Zurück» aus der Notiz zu einer Liste, die nicht zum
  Suchfeld passt.
- **Auch die Auswahlfelder im Suchpanel** (Achsen, Ordner, «Bestätigt
  vor») wirken erst mit Enter oder «Jetzt suchen», wie getippter Text.
  Andere Wege, den Text zu ändern (Filter in der Liste entfernen, Zurück,
  Sprache wechseln), wirken sofort.
- **Fusszeile des Suchpanels:** Sie sagt schon «↑↓ wählen» und «⏎
  übernehmen» (öffnet den gewählten Treffer); nur der letzte Teil ändert
  sich, von «Bei einem Treffer: öffnen, der Filter bleibt» zu «⏎ ohne
  Auswahl: suchen».
- **Enter fragt die Liste nur nach Bedeutung**, nicht zuerst wörtlich und
  dann nach Bedeutung: eine Anfrage statt zwei. Fällt die Suche nach
  Bedeutung aus, antwortet der Server mit der wörtlichen Liste und dem
  Hinweis (wie in Stufe 1).

<a id="tfx-62415f1"></a>
## 8. Stufe 3: Untergrenze für Treffer nach Bedeutung

**Stand:** Plan, 2026-11-24, vom Nutzer freigegeben (alle Empfehlungen
übernommen). Nicht gebaut. Die Zahlen (Grenze, Kappe) erst mit der grossen
Demo und den Prüf-Suchen festlegen (§7.8,
[demo-ausbau.md](demo-ausbau.md)). Hohe Wichtigkeit: Die Suche ist das
Erste, was man im Editor zeigt. Vorrang (Nutzer, 2026-11-24): kommt nach
Demo und Prüf-Suchen als Nächstes, vor den übrigen Punkten der
Veröffentlichung.

<a id="tfx-e0c726c"></a>
### 8.1 Anlass

Bei «Urlaub» zeigte die Liste 28 Treffer, darunter «Länge der
Fluchtwege» und «Qualitätsziele» vor «Ferien». Die Wortsuche fand nichts.
Die Vektoren liefern immer ihre nächsten Nachbarn, bis zu 100, auch wenn
keiner passt; eine Untergrenze gibt es nicht. Der Reranker ordnet nur, er
streicht nichts (ADR 0005 Punkt 4).

<a id="tfx-7223724"></a>
### 8.2 Warum keine feste Grenze auf den Vektorwert

Die Werte der Vektoren (Kosinus) liegen oft eng beieinander, und wo sie
liegen, hängt von Modell, Sprache und Textlänge ab. Eine feste Grenze, die
heute passt, ist mit dem nächsten Modell falsch. Auch «höchstens x % unter
dem Besten» versagt gerade dann, wenn nichts passt: dann ist schon der
Beste Rauschen.

<a id="tfx-a866f80"></a>
### 8.3 Entscheid (Nutzer, 2026-11-24)

1. **Anzeige statt Wegwerfen (immer).** Wörtliche Treffer stehen immer in
   der Liste. Treffer nur nach Bedeutung stehen darunter, unter einem
   eigenen Strich «ähnlich nach Bedeutung», höchstens K, und zählen nicht
   als «Treffer»: «3 Treffer, dazu 5 ähnliche» statt «28 Treffer».
2. **Reranker an: sein Wert ist die Grenze.** Der Reranker beantwortet
   eine Ja/Nein-Frage («passt dieser Text?»); seine Werte liegen weit
   auseinander (Messung 2026-11-24 mit 0.6B: 0,99994 für den passenden
   Text, rund 0,00005 für die anderen). Ein Treffer nur nach Bedeutung
   bleibt, wenn er im Kopf steht und sein Wert über einer Grenze liegt
   (in `.env` einstellbar). Ausserhalb des Kopfs kommen keine reinen
   Treffer nach Bedeutung.
3. **Reranker aus: Knick und Kappe.** Die Werte der Vektoren dieser
   Anfrage, absteigend: geschnitten vor der grössten Lücke («Knick») unter
   den ersten K, höchstens K. Liegt alles dicht, ragt nichts heraus, und
   es bleiben wenige oder keine; das ist ehrlich.
4. **Zahlen erst nach Messung:** Grenze des Rerankers, K und die Regel für
   den Knick werden mit den Prüf-Suchen gegen die grosse Demo bestimmt,
   nicht geraten.

<a id="tfx-5d3e8b1"></a>
### 8.3a Entscheid nach der Messung (Nutzer, 2026-11-26)

Ersetzt in §8.3 die Punkte 2 und 3; Punkt 1 (Anzeige statt Wegwerfen)
bleibt. Gemessen mit den Prüf-Suchen (§8.6) gegen die grosse Demo, 25
Anfragen, je ohne Reranker, mit Qwen3-Reranker-0.6B und mit
Qwen3-Reranker-4B.

**Was die Messung zeigte:**

- **Punkt 2 («Reranker an: sein Wert ist die Grenze») trug nicht.** Seine
  Begründung war eine Messung mit einer ganzen Frage. Bei einzelnen Wörtern
  bewertete der 0.6B den richtigen Abschnitt schlechter als Anfragen, zu
  denen nichts passt: «Urlaub» → «Ferienanspruch» 0,031, «Aktienkurs» bis
  0,039. Der 4B trennt besser (richtig ab 0,011, Rauschen bis 0,0013),
  braucht aber 1–2 s je Suche. Im Editor liest der Reranker darum nicht
  mehr ([ADR 0045](../adr/0045-reranker-4b-nur-fuer-agenten.md)), und es
  gibt dort keinen Wert des Rerankers für eine Grenze.
- **Punkt 3 (Knick) taugt nicht.** Die grösste Lücke zwischen
  benachbarten Kosinuswerten unter den ersten 10 lag fast immer nach
  Platz 1 oder 2 und war klein (0,01–0,28). Die Regel liesse meist nur
  einen Treffer übrig.
- **Der Kosinuswert trennt, aber knapp.** Richtige Treffer nur nach
  Bedeutung (der Abschnitt enthält das gesuchte Wort nicht) lagen ab 0,415
  («Kündigung» → «Austritt»), das Rauschen bis 0,388 («Ferien in Italien
  buchen»). Der Kosinus ist der Wert aus der Vektorsuche: wie ähnlich der
  Vektor der Anfrage und der des Abschnitts sind, 1 heisst gleich.

**Entschieden:**

1. Die Suche im Editor läuft ohne Reranker (ADR 0045).
2. **Die Untergrenze ist ein Kosinuswert.** Ein Treffer nur nach Bedeutung
   erscheint unter «ähnlich nach Bedeutung», wenn sein Kosinus über der
   Grenze liegt, höchstens K. Die Grenze ist in `.env` einstellbar.
   Vorläufig 0,40.
3. **Die Zahl gilt erst nach weiteren Messungen.** Vorher kommen fünf
   Anfragen dazu, die nach einem Thema der Demo klingen, aber etwas anderes
   fragen (in `packages/mcp-server/test/quality/queries.ts` die Nummern
   26–30). Liegt das Rauschen dann höher, wird die Grenze neu vorgelegt.
4. Die Regel mit dem Knick entfällt.

<a id="tfx-b41c7e2"></a>
### 8.3b Entscheid nach Lauf 5 (Nutzer, 2026-11-26)

Ersetzt §8.3a Punkt 2 (Grenze 0,40). Die fünf Anfragen 26–30 zeigten:
Was nur nach einem Thema klingt, bekommt einen höheren Kosinus (bis
0,519) als manche richtigen Treffer nur nach Bedeutung (ab 0,415); auch
der Reranker 4B trennt das nicht (bis 0,829). Gut getrennt ist nur das
völlig Unpassende: «Pizza bestellen», «Aktienkurs», «Kaffeemaschine
entkalken», «Wetter morgen» bis 0,316.

1. **Untergrenze 0,35 auf den Kosinus.** Sie nimmt nur das völlig
   Unpassende heraus. Einstellbar in `.env`, mit einem Kommentar, auf
   welche Messung sich der Wert stützt. Sie kommt mit dem Bau der
   Untergrenze (Stufe 3); vorher stünde in `.env` ein Wert ohne Wirkung.
2. **Höchstens K = 5 Treffer nur nach Bedeutung**, ein Entscheid der
   Anzeige (Platz in der Liste), nicht aus der Messung abgeleitet; die
   Datenbasis reicht dafür nicht. Einstellbar in `.env`.
3. **Ein Mass, bereinigt um die Anfrage, wird zuerst nur gemessen:** der
   Kosinus minus die Nähe der Anfrage zu allen Abschnitten, und minus die
   zu ihren 10 nächsten (der Teil der Anfrage im Verfahren Cross-domain
   Similarity Local Scaling, CSLS). Die Messhilfe liefert dafür
   `meanCosine`, das Prüfskript eine eigene Tabelle. Zeigt die Messung,
   dass es trennt, wird es in `.env` wählbar, mit eigener Grenze; die
   Vorgabe bleibt der Kosinus.
   **Gemessen am 2026-11-26 (Lauf 6): Es trennt nicht besser.** Die
   richtigen Treffer nur nach Bedeutung lagen beim Kosinus minus Mittel
   aller bei 0,230–0,309, «nichts passt» bis 0,182, «ähnlich, falsch» bis
   0,268. Gegen das völlig Unpassende ist der Abstand etwa so gross wie beim
   einfachen Kosinus (0,415 gegen 0,316); gegen «ähnlich, falsch» trennt
   keines der Masse. Minus Mittel der 10 nächsten lagen die richtigen
   Treffer unter dem Rauschen (0,046–0,079 gegen bis 0,117). Entschieden
   (Nutzer, 2026-11-26): beim einfachen Kosinus bleiben, das bereinigte
   Mass nicht wählbar machen; die Spalten im Prüfskript bleiben für spätere
   Messungen mit echten Anfragen. Fragen in ganzen Sätzen sind allen
   Abschnitten ähnlicher (Mittel aller 0,20–0,33 gegen 0,15–0,19 bei
   einzelnen Wörtern), ihr richtiger Treffer sticht aber stärker heraus.
   Was man daraus machen könnte, steht in
   [`further_dev/fragen-je-abschnitt-doc2query.md`](../further_dev/fragen-je-abschnitt-doc2query.md).
4. **Die Anfragen 28 und 30 gelten als «mehrdeutig»**, nicht als falsch:
   Ihre Wörter tragen die Bedeutung des Treffers («Rechnung … aufteilen» →
   Teilzahlungen; «Notausgang im Kino» → Fluchtwege in Hallen).
5. **So viel wie möglich einstellbar.** Echte Anfragen aus dem Editor gibt
   es noch nicht, und sie werden je nach Anwender verschieden sein.

<a id="tfx-96b59f4"></a>
### 8.3c Gemischte Anzeige und Füllwörter (Nutzer, 2026-11-26)

Ersetzt §8.3 Punkt 1 («ein Strich in einer Liste») und in §8.3b Punkt 2
die Höchstzahl K. Anlass: Bei einem häufigen Wort («Projekt», 171
Abschnitte in der grossen Demo) stünden die Treffer nach Bedeutung erst
nach vielen Seiten; bei einer Frage verlangt die Filterliste des Editors
jedes Wort («wie», «ein», «sein?») und findet nichts.

**Entschieden:**

1. **Gemischte Anzeige** (Vorschlag des Nutzers): je 6 Abschnitte aus
   Wortsuche (BM25) und Vektorsuche holen. Block 1: die 3 besten
   Worttreffer immer, dazu jeder Abschnitt, den beide Suchen unter ihren 6
   fanden; geordnet nach Rang in der Wortsuche plus Rang in der
   Vektorsuche (7, wenn die Vektorsuche ihn nicht hat). Block 2: die 3
   besten übrigen der Vektorsuche mit Kosinus ab 0,35. Nichts doppelt.
   «Alles laden»: alle Worttreffer nach Rang, dann alle übrigen nach
   Bedeutung über 0,35.
2. **Füllwörter (stopwords) im Index der Wortsuche**, für Deutsch,
   Englisch, Italienisch und Französisch zugleich, nicht nach der Sprache
   der Oberfläche: Die Texte mischen die Sprachen, und wer den Editor auf
   Englisch bedient, sucht vielleicht deutsch. Dazu eigene Füllwörter, die
   nur aus der Anfrage fallen; pg_search bietet in Fassung 0.26 keine eigene
   Liste, und seine deutsche behält «wer».
3. **Stamm (stemmer) vorerst nicht**; einstellbar für einen Betreiber mit
   Texten in nur einer Sprache.
4. **Erst messen, dann zur Vorgabe machen.** Bis dahin zählt jedes Wort.
   Das Prüfskript zeigt die gemischte Anzeige je Anfrage, mit und ohne
   Füllwörter (eigene Datenbank je Einstellung).
5. **Die Filterliste ohne Suche nach Bedeutung** (alle Wörter müssen
   vorkommen) bleibt, wie sie ist.

Einstellungen in `.env`: `TAFLUX_FTS_STOPWORDS`, `TAFLUX_FTS_STEMMER`,
`TAFLUX_FTS_EXTRA_STOPWORDS`; für die Anzeige (zuerst nur im Prüfskript)
`TAFLUX_MEANING_FETCH` (6), `TAFLUX_MEANING_SHOWN` (3),
`TAFLUX_MEANING_MIN_COSINE` (0,35).

**Gemessen (Läufe 7–9, 2026-11-26, Tabelle «Anzeige im Editor»):** Ohne
Füllwörter standen bei Fragen in Block 1 Abschnitte, die nur über
Füllwörter kamen («Wer prüft» bei «Wer bezahlt meine Weiterbildung?»);
die Antwort stand bei 1 von 6 Fragen ganz oben. Mit Füllwörtern und Stamm
Deutsch (Vorschlag des Nutzers) bei 5 von 6; kein richtiger Abschnitt
rutschte nach unten. Dabei gefunden: pg_search kürzt den Stamm, bevor es
Füllwörter weglässt («für» → «fur», «allen» → «all»); von den 231 Wörtern
der deutschen Liste blieben 80 Stämme stehen. Behoben, indem die Anfrage
zuerst nur mit den Füllwörtern gekürzt wird
(`PostgresVecIndex.searchWords`). Die deutsche Liste von pg_search enthält
keine Fragewörter («wer», «wann»), keine Zusammenziehungen («beim»,
«aufs») und «daß» statt «dass»; diese stehen in den eigenen Füllwörtern.
**Entschieden (Nutzer, 2026-11-26):** Vorgabe im Betrieb Füllwörter und
Stamm Deutsch, mit diesen eigenen Füllwörtern (`compose.yaml`); für Texte
in mehreren Sprachen Füllwörter aller Sprachen ohne Stamm
(`.env.example`). Offen zur Diskussion: eine vollständigere Liste und ein
Stamm je Sprache des Textes.

**Gebaut am 2026-11-26:** Der Server holt die beiden Suchen getrennt
(`IndexPort.meaningArms`), ordnet sie nach der Regel oben (`mixedOrder`,
`packages/mcp-server/src/operations/find-sections.ts`) und sagt in der
Antwort von `find_sections`, welche Zeilen nur nach Bedeutung kamen
(`meaning_rows`) und wie viele die erste Ansicht bilden (`compact`). Der
Editor zeigt die erste Ansicht in zwei Blöcken mit der Überschrift
«Ähnlich nach Bedeutung», zählt beide getrennt («12 Treffer · 3 ähnliche
nach Bedeutung») und zeigt auf «Alle anzeigen» den Rest, Wörter bei
Wörtern, Bedeutung bei Bedeutung. Mit `TAFLUX_EDITOR_SEARCH_RERANK=on`
bleibt die bisherige, nach Bedeutung geordnete Liste mit Reranker
(ADR 0045). Abschnitte, die alle Wörter enthalten, aber nicht unter den
besten der Wortsuche sind, erscheinen in der gemischten Liste nicht; die
Liste ohne Suche nach Bedeutung (Suchpanel) findet sie weiterhin.

Verworfen: «nur Abschnitte mit allen Wörtern sind Worttreffer» (scheitert
an einem einzigen anderen Wort, «von» statt «vom»); die Sprache der
Oberfläche für die Füllwörter (siehe Punkt 2).

<a id="tfx-3573444"></a>
### 8.4 Was es schon gibt

Die Suche der Agenten meldet einen schwachen Treffer
(`trust_signal: "weak_match"`), wenn der beste zusammengeführte Wert unter
0,02 liegt (`weakMatchThreshold`, `retrieval/src/postgres-index.ts`). Der
Editor nutzt das nicht. Zu prüfen beim Bau: ob die Agenten dieselbe
Untergrenze bekommen sollen (eigene Frage, nicht ungefragt ändern: die
Auslieferung an Agenten hat eigene Regeln zu Auslassungen).

<a id="tfx-5c0d770"></a>
### 8.5 Offen für den Bau

- Wo die Grenze sitzt: in `rankedByMeaning`
  (`mcp-server/src/operations/find-sections.ts`) oder in `query` mit einer
  neuen Option. Der Kosinuswert muss dafür bis zur Antwort durchgereicht
  werden (heute geht nur die Reihenfolge weiter; bis 2026-11-26 stand hier
  der Wert des Rerankers, §8.3a).
- Ein reiner Treffer nach Bedeutung muss als solcher erkennbar sein (Feld
  in der Antwort von `find_sections`), damit der Editor den Strich setzen
  kann.
- Zählweise in der Kopfzeile der Liste und in «Mehr laden».
- Tests: wörtliche Treffer bleiben immer; ein reiner Treffer unter der
  Grenze fällt weg; Reranker aus → Knick und Kappe; die Filter wirken
  weiter (Hauptbedingung aus Stufe 1).

<a id="tfx-763abe9"></a>
### 8.6 Prüf-Suchen: wie die Zahlen gemessen werden (Nutzer, 2026-11-26)

Gebaut am 2026-11-26. Entschieden vom Nutzer, alle Empfehlungen
übernommen:

1. **Messhilfe im Suchindex.** `PostgresVecIndex.explainQuery`
   (`packages/retrieval/src/postgres-index.ts`) führt dieselbe Suche aus
   wie `query` und liefert daneben je Kandidat: den Rang in der Wortsuche
   (BM25), den Rang und den Kosinuswert in der Vektorsuche, den
   zusammengeführten Wert (Reciprocal Rank Fusion, RRF) und den Wert des
   Rerankers, dazu die Zeiten (Einbetten der Anfrage, Wortsuche,
   Vektorsuche, Reranker). Die Methode steht nicht in der Schnittstelle
   `IndexPort`, über die Server und Werkzeuge suchen. Darum kann kein
   Aufrufer eines Werkzeugs diese Zahlen anfordern; nur das Prüfskript
   ruft sie auf.
2. **Prüfskript** `pnpm --filter @taflux/mcp-server test:search-quality`
   (`packages/mcp-server/test/quality/`), ausserhalb von `pnpm test`. Es
   baut die grosse Demo in einen Ordner unter `/tmp`, liest sie mit den
   echten Modellen in eine eigene Datenbank `taflux_quality` ein und stellt
   jede Anfrage ohne und mit Reranker, über alle Bundles. Ausgabe: eine
   Tabelle im Terminal und dieselbe Tabelle mit Einzelheiten je Anfrage in
   `/tmp/suchqualitaet.md`. Noch nicht rot/grün.
3. **Mehrere richtige Abschnitte je Anfrage.** Bei manchen Anfragen
   beantworten mehrere Abschnitte der Demo die Frage (etwa «Kündigung»:
   der Austritt in `it/` und in `personal/`). Die Tabelle zeigt den Rang
   des besten davon. Die Liste steht in
   `packages/mcp-server/test/quality/queries.ts`.
4. **Der Reranker liest in der Messung bei jeder Anfrage.** Im Betrieb
   liest er nur, wenn Wortsuche und Vektorsuche verschiedene Abschnitte
   vorne haben (`TAFLUX_RERANK_WHEN=different-hits`). Für die Grenze
   braucht es aber seine Werte gerade auch für wörtliche Treffer und für
   Anfragen, zu denen nichts passt. Eine Spalte «Betrieb liest» zeigt, ob
   die Einstellung des Betriebs ihn aufgerufen hätte.
5. **Die Datenbank `taflux_quality` bleibt zwischen den Läufen.** Sie
   enthält die schon berechneten Vektoren (Embedding Cache); ein zweiter
   Lauf fragt das Modell nur nach geänderten Abschnitten.
   `TAFLUX_QUALITY_FRESH=1` löscht sie vor dem Lauf.
