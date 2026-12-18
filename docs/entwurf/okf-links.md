# Entwurf: Links nach OKF v0.3 und Adressen `taflux://` über Bundle-Grenzen

*Entwurf vom 2026-12-18, aus einem Auftrag des Nutzers. Er setzt Entscheid
E7 aus [`okf-v0.3.md`](okf-v0.3.md#tfx-a1f6978) um. Die Entscheide stehen
in §7, je mit Empfehlung. Stand 2026-12-18, vom Nutzer entschieden: E-L1,
E-L2, E-L4 und E-L6 nach Empfehlung; E-L3 gegen die Empfehlung (die
Werkzeuge nehmen die alte Form nicht mehr an). Offen: E-L5 und E-L7.
Was entschieden ist, kommt in einen neuen ADR nach ADR 0097. Dieser ergänzt
[ADR 0096](../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md)
bei den Links. Die Spezifikation liegt unter
[`../okf/okf-v0.3.md`](../okf/okf-v0.3.md).*

<a id="tfx-f1143fb"></a>
## 1. Worum es geht

taflux schreibt drei Arten von Verweisen auf einen Abschnitt:

- einen **Link im Text** eines Abschnitts (`[Text](ziel)`): Für OKF ist er
  ein gewöhnlicher Markdown-Link;
- eine **gespeicherte Kante** im taflux-Block des Headers (`edges[].to`,
  `rejected_edges[].to`, `superseded_by`): Das ist taflux-eigen, ein
  OKF-Leser liest es nicht als Link;
- **Adressen in Antworten und Eingaben der Werkzeuge** (zum Beispiel das
  Ziel einer Kante oder eine Ausnahme).

Zwei Ziele:

1. **taflux ist als Leser OKF-v0.3-konform.** OKF v0.3 verlangt von einem
   Leser, dass er beide Formen eines Pfads im Bundle auflöst (§11.2): mit
   `/` ab der Wurzel des Bundles, ohne `/` ab dem Ordner der Datei (§6).
   taflux liest einen Pfad ohne `/` heute ab der Wurzel des Repositorys.
2. **Ein Verweis in ein anderes Bundle ist ein gültiger URI.** Heute
   schreibt taflux `bnd_7f3a91:sec-b1e8d4`. Das ist nach RFC 3986 (der Norm
   für URIs) kein gültiger URI: Ein Schema darf keinen `_` enthalten. Ein
   OKF-Leser hält die Form darum für einen Pfad, der nicht existiert. Neu
   wird es eine Adresse im Schema `taflux:`.

**Schon entschieden** (Nutzer, 2026-12-18): taflux steigt auf OKF v0.3 um.
Verweise über Bundle-Grenzen werden URIs im Schema `taflux:`. Es gibt keine
Daten im Betrieb. Demo und Testdaten erzeugt der Generator neu
(`taflux demo`). Es gibt kein Werkzeug, das bestehende Repositories
umschreibt.

**Out of scope:** Fussnoten
([`fussnoten-je-abschnitt.md`](../further_dev/fussnoten-je-abschnitt.md)).
Der Name des taflux-Blocks im Header ([`okf-v0.3.md`](okf-v0.3.md#tfx-260657c),
E3). Hier heisst er «der taflux-Block». Pfad-Felder auf Ebene der Datei
(`resource`, `superseded_by` nach OKF §6.2). taflux schreibt keine davon
mit Pfad zu einem Abschnitt.

<a id="tfx-a7c2538"></a>
## 2. Das Wichtigste in Kürze

1. **Die Adresse heisst `taflux://bnd_7f3a91/sec-b1e8d4`.** Die Kennung
   des Bundles steht als «Authority» (der Teil nach `//`) vorn, die Kennung
   des Abschnitts als Pfad. RFC 3986 und der URL-Parser von Node lesen sie
   gleich (geprüft, §3.4).
2. **Eine Schreibweise an jedem Ort.** Die gespeicherten Kanten bekommen
   dieselbe Form wie die Links im Text. Die alte Form `bnd_…:sec-…`
   verschwindet ganz: Kein Werkzeug nimmt sie mehr an, keine Datei enthält
   sie mehr.
3. **Links werden beim Schreiben eindeutig gemacht.** Schreibt jemand einen
   Abschnitt, ersetzt taflux jeden Link mit Pfad auf einen Abschnitt durch
   die eindeutige Form. Erst danach kann taflux einen Pfad ohne `/` nach
   v0.3 lesen, ohne die Links der Agenten zu verlieren.
4. **Lesen und Eingabe trennen.** Heute liest eine Funktion (`parseRef`)
   sowohl die Eingaben der Werkzeuge als auch die Links im Text. Die beiden
   brauchen verschiedene Regeln. Die Eingabe liest einen Pfad ohne `/` ab
   der Wurzel des Repositorys, so wie die Werkzeuge Pfade nennen. Der Text
   liest ihn ab dem Ordner der Datei, so wie OKF es verlangt.
5. **Vier Befunde, die die Übergabe nicht nennt** (§3.5): An acht Stellen
   wird die Adresse von Hand zerlegt oder zusammengesetzt, statt über eine
   Funktion. Der Cache der Kanten muss eine neue Formatnummer bekommen. Die
   Kennung eines Abschnitts ist nur in ihrer Datei eindeutig, nicht im
   Bundle. Und das Feld `base_body` schlägt nach einem umgeschriebenen Link
   fehl.

<a id="tfx-26cccbb"></a>
## 3. Heute (geprüft im Code am 2026-12-18)

<a id="tfx-d9d8620"></a>
### 3.1 Schreiben

`linkHref` (`packages/knowledge-store/src/relations.ts`, Zeile 521)
schreibt einen Link im Text so:

| Ziel | Form | gültiger URI? |
| --- | --- | --- |
| dieselbe Datei | `#sec-b1e8d4` | ja |
| dasselbe Bundle | `/pfad/notiz.md#sec-b1e8d4` | ja |
| anderes Bundle | `bnd_7f3a91:sec-b1e8d4` | nein |

`formatTo` (Zeile 70) schreibt eine gespeicherte Kante: `sec-…` in derselben
Datei, sonst `bnd_…:sec-…`, **auch im selben Bundle**. Eine gespeicherte
Kante nennt nie einen Pfad, weil Dateien verschoben werden, Kennungen aber
bleiben.

<a id="tfx-aed1357"></a>
### 3.2 Lesen

`parseRef` (Zeile 97) liest alle Formen, für Text **und** für Eingaben der
Werkzeuge:

- `sec-…` und `#sec-…`: dieselbe Datei;
- `/pfad.md#sec-…`: ab der Wurzel des Bundles. Das entspricht OKF;
- `bnd_…:sec-…`: über die Kennung des Bundles;
- `pfad.md#sec-…` ohne `/`: der Pfad wird **unverändert** als Pfad ab der
  Wurzel des Repositorys genommen. `./` und `../` werden nicht aufgelöst,
  Prozent-Kodierung (`%20`) wird nicht dekodiert.

Agenten schreiben Links ohne `/` ab der Wurzel des Repositorys, weil die
Werkzeuge ihnen solche Pfade nennen. Der Test
`packages/mcp-server/test/m3-relations.test.ts` (Zeilen 71 und 270)
schreibt einen Link `${AUTH}#sec-a01f22` mit `AUTH` als Pfad ab der Wurzel
und erwartet eine Kante.

<a id="tfx-d440328"></a>
### 3.3 Wer den Ort des Ziels sucht

- **Suchindex:** `resolveEdges` (`packages/retrieval/src/entries.ts`) nimmt
  den Pfad aus dem Link unbesehen als Ort des Ziels. Nur ohne Pfad sucht er
  über die Kennung (`locate`). Der Locator des Indexdienstes
  (`packages/mcp-server/src/indexer/indexer.ts`, Zeilen 1325 bis 1356)
  findet eine Kennung nur zusammen mit der Kennung des Bundles. Ein falsch
  gelesener Pfad heisst darum: Die Kante fehlt im Index.
- **Werkzeuge:** `resolveRef` (`packages/mcp-server/src/ref-resolver.ts`)
  prüft zuerst den genannten Pfad. Danach fragt es den Index nach der
  Kennung, zuletzt durchsucht es die Dateien des genannten Bundles.

<a id="tfx-edfce78"></a>
### 3.4 Die neue Form im Parser

Probe mit `new URL()` in Node und `urlsplit` in Python:

| Wert | Node | Python |
| --- | --- | --- |
| `taflux://bnd_7f3a91/sec-b1e8d4` | Schema `taflux:`, Host `bnd_7f3a91`, Pfad `/sec-b1e8d4` | ebenso |
| `taflux:bnd_7f3a91/sec-b1e8d4` | Schema `taflux:`, kein Host, Pfad `bnd_7f3a91/sec-b1e8d4` | ebenso |
| `bnd_7f3a91:sec-b1e8d4` | Fehler `ERR_INVALID_URL` | kein Schema, alles Pfad |

Den Unterstrich im Host lassen beide zu. RFC 3986 erlaubt ihn in einem
«reg-name» (einem Namen, der keine IP-Adresse ist). Node lässt die Gross-
und Kleinschreibung des Hosts unverändert. RFC 3986 sagt dagegen: Der Host
unterscheidet Gross- und Kleinschreibung nicht (§3.2.2).

<a id="tfx-5968929"></a>
### 3.5 Befunde, die die Übergabe nicht nennt

**a. Die Adresse wird an acht Stellen von Hand zerlegt oder
zusammengesetzt.** Diese Stellen gehen nicht über `parseRef` und
`formatTo`. Sie brechen still, sobald die Form wechselt:

| Datei | Zeile | was |
| --- | --- | --- |
| `packages/mcp-server/src/operations/section-state.ts` | 259–265 | zerlegt `e.to` am ersten `:`; mit `taflux://…` wäre die Kennung des Bundles `taflux` |
| ebenda | 379–380 | vergleicht `to` mit `` `${bundleId}:${sectionId}` `` |
| `packages/mcp-server/src/operations/contradictions.ts` | 179–180 | ebenso |
| `packages/mcp-server/src/operations/exceptions.ts` | 385, 387 | setzt die Adressen für Ausnahme und Regel zusammen |
| `packages/knowledge-store/src/okf-export.ts` | 285, 313 | erkennt eine Kante in eine andere Datei an `:` und setzt den Schlüssel zusammen |
| `packages/editor/src/lib/corpus.ts` | 221 | `targetId` schneidet nach dem letzten `:` ab; mit `taflux://…` bliebe `//bnd_…/sec-…` |
| `packages/knowledge-store/src/gate.ts` und `guards.ts` | 232, 100 | regulärer Ausdruck nur für `bnd_…:sec-…` |
| `packages/mcp-server/src/demo/fachwissen.ts`, `generate.ts` | 349, 200 | Generator der Demo setzt die Form zusammen |

Keine Stelle in dieser Liste: die Schlüssel
`` `${bundle_id}:${section_id}` `` in `search-index.ts` (Zeilen 98, 101) und
`indexer.ts` (Zeilen 1325 bis 1356). Sie werden aus einem schon gelesenen
`Ref` gebildet und nur im Speicher verwendet, nie mit einer gespeicherten
Adresse verglichen.

**b. Der Cache der Kanten muss eine neue Formatnummer bekommen.** Der
Indexdienst speichert für jede Notiz ihre Kanten, noch ohne aufgelösten
Ort (`packages/retrieval/src/edge-cache.ts`, ADR 0053). Der Schlüssel ist
der Blob in git (der Inhalt der Datei), nicht die Fassung des Codes. Liest
taflux einen Link neu anders, bleibt bei einer unveränderten Datei die alte
Lesart im Cache. Dagegen gibt es `EDGE_CACHE_FORMAT` (Zeile 24, heute `1`):
Steigt die Zahl, verwirft der Indexdienst die alten Einträge.

**c. Die Kennung eines Abschnitts ist nur in ihrer Datei eindeutig.**
`normalizeIds` und `insertSection` (`packages/knowledge-store/src/markdown.ts`,
Zeilen 220 und 432) prüfen eine neue Kennung nur gegen die Kennungen
derselben Datei. Das Gate prüft dasselbe (`gate.ts`, Zeile 186). Der
Kommentar in `fachwissen.ts` (Zeile 319) sagt es ausdrücklich. Der
Kommentar in `corpus.ts` (Zeile 589) behauptet dagegen «unique across the
base». Die Adresse `bnd_…:sec-…`, und damit auch `taflux://bnd_…/sec-…`,
setzt aber eine im Bundle eindeutige Kennung voraus. Eine Kennung hat
24 Bit (6 Zeichen hex, 16,7 Millionen Werte). Bei n Abschnitten in einem
Bundle erwartet man etwa n² / 33,5 Millionen Paare mit gleicher Kennung:
bei 1000 Abschnitten 0,03, bei 10 000 drei, bei 100 000 rund 300. Haben zwei
Abschnitte dieselbe Kennung, nimmt `resolveRef` den ersten in der
alphabetischen Reihenfolge der Dateien. Die Kante zeigt dann still auf den
falschen Abschnitt. Das ist ein bestehender Fehler. Die neue Form macht ihn
nicht schlimmer (§7, E-L7).

**d. `base_body` schlägt nach einem umgeschriebenen Link fehl.**
`write_section` nimmt `base_body` an, den Text, den der Agent gelesen hat.
Weicht der gespeicherte Text davon ab, schreibt taflux nichts und meldet
`section_changed` (`packages/mcp-server/src/tools/notes.ts`, Zeile 317;
Vergleich mit `sameSectionText` in `markdown.ts`, Zeile 360). Ersetzt
taflux beim Schreiben einen Link (§4.5), weicht der gespeicherte Text vom
gesendeten ab. Schickt der Agent beim nächsten Mal seinen eigenen Text als
`base_body`, scheitert der Aufruf. Die Antwort von `write_section` enthält
den gespeicherten Text schon heute («New body:»). Ein Agent, der ihn
verwendet, merkt also nichts.

**Kleiner Befund zur Übergabe:** `packages/mcp-server/SKILL.md` nennt die
Form `bnd_…:sec-…` nicht. Dort ist nichts zu ändern.

<a id="tfx-6bf93e3"></a>
## 4. Entwurf

<a id="tfx-a7c3931"></a>
### 4.1 Die Form der Adresse

```
taflux://<kennung des bundles>/<kennung des abschnitts>
taflux://bnd_7f3a91/sec-b1e8d4
```

- taflux schreibt die Adresse nur in Kleinbuchstaben, ohne Query (`?…`)
  und ohne Fragment (`#…`).
- Beim Lesen unterscheidet taflux im Bundle-Teil Gross- und
  Kleinschreibung nicht (RFC 3986 §3.2.2). Im Teil des Abschnitts
  unterscheidet es sie: Pfade unterscheiden Gross- und Kleinschreibung.
- Eine Adresse mit Query, Fragment, weiteren Pfadteilen oder einer
  ungültigen Kennung ist keine taflux-Adresse. Im Text gilt sie dann als
  kaputter Link (OKF §6.1 erlaubt das), in einer gespeicherten Kante lehnt
  das Gate sie ab.
- Das Schema `taflux:` ist nicht bei der IANA registriert (RFC 7595 regelt
  die Registrierung). Für einen privaten Gebrauch genügt das. Der ADR hält
  fest, unter welcher Bedingung neu zu entscheiden ist: Die Adresse soll
  ausserhalb von taflux aufgelöst werden, zum Beispiel durch einen Handler
  im Betriebssystem.

Wofür die Form steht: Die Adresse eines Abschnitts in einem Bundle. taflux
löst sie auf, ein anderes Programm nicht. Für ein anderes Programm ist sie
ein gültiger URI, der auf nichts zeigt, wie ein Link auf eine Seite, die es
nicht gibt.

<a id="tfx-5b12136"></a>
### 4.2 Eine Stelle zum Schreiben, zwei zum Lesen

In `packages/knowledge-store/src/relations.ts`:

- **`bundleAddress(bundleId, sectionId)`** schreibt die Adresse,
  **`parseBundleAddress(s)`** liest sie und gibt `{ bundleId, sectionId }`
  oder `null` zurück. Sonst setzt kein Code die Adresse zusammen und
  zerlegt sie auch nicht. Die acht Stellen aus §3.5 a nutzen diese
  Funktionen, `formatTo` oder `parseRef`.
- **`parseRef`** liest weiter **Eingaben der Werkzeuge** und gespeicherte
  Kanten. Ein Pfad ohne `/` gilt hier weiter ab der Wurzel des
  Repositorys, so wie die Werkzeuge Pfade nennen.
- **`parseLinkTarget`** (neu) liest einen **Link im Text** nach OKF v0.3
  (§4.6). `extractMentions` und `rewriteLinks` nutzen sie statt
  `parseRef`.

Grund für die Trennung: Dieselbe Zeichenfolge `ordner/notiz.md#sec-…`
bedeutet als Eingabe eines Werkzeugs etwas anderes als in einem Text. Mit
einer gemeinsamen Funktion kann nur eine der beiden Lesarten richtig sein.

<a id="tfx-4fe0124"></a>
### 4.3 Gespeicherte Kanten (E-L2)

`formatTo` schreibt `taflux://bnd_…/sec-…` für jede Kante in eine andere
Datei, wie heute die alte Form, auch im selben Bundle. Das gilt für
`edges[].to`, `rejected_edges[].to` und `superseded_by` im taflux-Block.
Ebenso für die Adressen von Ausnahme und Regel in den Antworten und im
Audit (`exceptions.ts`, `audit.ts`) und für das Referrer-Register
(`.taflux-referrers.yaml`). Das Gate (`assertSectionLine`, `gate.ts`) und
`guards.ts` lassen nur noch `sec-…` und die neue Form zu. Die alte Form
in einer Datei lehnt das Gate ab. Es gibt keine Daten, die sie noch
enthalten.

<a id="tfx-1ad3471"></a>
### 4.4 Eingabe der Werkzeuge (E-L3)

Die Werkzeuge nehmen als Ziel an: `sec-…`, `#sec-…`, `pfad.md#sec-…`
(ab der Wurzel des Repositorys, so wie die Werkzeuge Pfade nennen),
`/pfad.md#sec-…` (ab der Wurzel des Bundles) und **`taflux://bnd_…/sec-…`**.
Die alte Form `bnd_…:sec-…` nehmen sie **nicht** mehr an. Sie antworten
darauf mit `reference_invalid`, und die Meldung nennt die gültigen Formen.
Grund: Es gibt keine Daten und keine Antworten von früher, aus denen ein
Agent die alte Form kennen könnte. Ein Agent lernt die Form aus den
Beschreibungen der Werkzeuge. Eine zweite Form zu lesen hiesse, sie zu
pflegen und zu testen, ohne dass jemand sie braucht. Antworten und
Beschreibungen der Werkzeuge nennen die neue Form, mit einem Satz Erklärung. Betroffen sind
`tools/administration.ts` (Zeile 874), `tools/exceptions.ts` (Zeile 32),
`tools/sections.ts` (Zeile 334) und die Fehlermeldung in
`operations/relations.ts` (Zeile 266). Der Satz lautet:

> `taflux://bnd_…/sec-…` is the address of a section in another bundle;
> taflux resolves it, other programs do not.

Die Eingabeschemata (zod) ändern sich nicht. Das Feld bleibt ein `string`.

<a id="tfx-3503b19"></a>
### 4.5 Links beim Schreiben eindeutig machen (E-L4)

**Wann:** Jeder Weg, der den Text eines Abschnitts schreibt, also
`write_section`, `create_section`, `promote_heading`, `import_note`, die
Übernahme eines Vorschlags aus der Quarantäne und das Speichern im Editor.
Gebaut als eine Funktion `normalizeLinks(body, …)` im Schreibweg
(`write-path.ts`), damit kein Weg sie auslässt.

**Was:** Für jeden Link, dessen Ziel auf `sec-…` endet:

1. Das Ziel wird gelesen wie eine **Eingabe** (`parseRef`, §4.4). Diese
   Lesart nimmt auch einen Pfad ab der Wurzel des Repositorys. Die alte
   Form `bnd_…:sec-…` nimmt sie nicht: Ein solcher Link bleibt, wie er ist,
   und gilt als kaputter Link (Schritt 4).
2. `resolveRef` sucht den Ort. Zuerst prüft es den genannten Pfad, dann
   fragt es den Index nach der Kennung, dann durchsucht es das genannte
   Bundle (§3.3).
3. Ist der Ort gefunden, schreibt `linkHref` den Link neu: `#sec-…`,
   `/pfad.md#sec-…` oder `taflux://bnd_…/sec-…`. Der Text des Links bleibt.
4. Ist der Ort nicht gefunden, bleibt der Link, wie er ist. Ein Link auf
   etwas, das noch niemand geschrieben hat, ist nach OKF §6.1 erlaubt.

Ein Pfad ohne `/` wird hier zuerst ab der Wurzel des Repositorys geprüft,
so wie Agenten ihn schreiben. Wird dort nichts gefunden, prüft taflux ihn
zusätzlich ab dem Ordner der Datei. Erst dann folgt die Suche über die
Kennung. So findet taflux auch einen Link, den jemand nach OKF geschrieben
hat.

**Hash der Bestätigung:** `anchorHash` (`derive.ts`, Zeile 63) entfernt
die Adresse vor dem Rechnen: Aus `](…sec-…)` wird `](sec-…)`. Er erkennt
die neue Form schon (geprüft: `taflux://bnd_7f3a91/sec-b1e8d4` wird zu
`sec-b1e8d4`). Ein umgeschriebener Link hebt eine Bestätigung darum nicht
auf. Ein Test hält das fest.

**Antwort an den Agenten:** Die Antwort nennt die umgeschriebenen Links in
einem neuen Feld `rewritten_links` (`[{ from, to }]`). Sie zeigt wie heute
den gespeicherten Text.

**`base_body`** (Befund §3.5 d): taflux vergleicht `base_body` mit dem
gespeicherten Text ohne die Adressen der Links, mit derselben Regel wie
`anchorHash`. Ein Agent, der seinen eigenen Text als `base_body` schickt,
scheitert dann nicht an einem Link, den taflux umgeschrieben hat (E-L4,
Teil b).

<a id="tfx-1d0e2a4"></a>
### 4.6 Lesen nach OKF v0.3

`parseLinkTarget(ziel, datei, wurzelDesBundles)`:

1. `#sec-…`: dieselbe Datei.
2. Ein Wert mit Schema: `taflux://…` liest `parseBundleAddress`. Jedes
   andere Schema (`https:` und andere) ist extern und ergibt keine Kante.
3. Ein Wert mit `/` am Anfang gilt ab der Wurzel des Bundles (wie heute).
4. Jeder andere Pfad gilt ab dem **Ordner der Datei**. `./` und `../`
   werden aufgelöst, Prozent-Kodierung wird dekodiert (OKF §6,
   «Identifiers»).
5. Liegt das Ergebnis von 3 oder 4 ausserhalb der Wurzel des Bundles, ist
   der Link extern (OKF §6). Er ergibt keine Kante, und taflux liest die
   Datei nicht.
6. Die alte Form `bnd_…:sec-…` im Text liest `parseLinkTarget` **nicht**.
   Sie gilt als kaputter Link, wie für jeden OKF-Leser. Seit §4.5 schreibt
   taflux sie nicht mehr in einen Text.

Damit erfüllt taflux §11.2: beide Formen im Bundle werden aufgelöst.
`EDGE_CACHE_FORMAT` steigt auf `2` (Befund §3.5 b).

Ein Pfad ohne `/`, den
ein anderes OKF-Programm geschrieben hat, zeigt nach dem Import auf das
richtige Ziel. Das gilt, sofern das Ziel im selben Bundle liegt.

<a id="tfx-e75b9c0"></a>
### 4.7 Verschieben

`inbox.ts` (um Zeile 300 und 517), `supersede-note.ts` (um Zeile 275) und
`move-notes.ts` (über `retargetIncoming`) schreiben Links um. Sie
erkennen heute einen Link mit `/` und einen in der alten Form. Neu
erkennen sie `taflux://…` statt der alten Form. Nach §4.5 steht im
Repository kein Link ohne `/` auf einen Abschnitt mehr. Ein solcher Link
müsste sonst beim Verschieben der Notiz innerhalb des Bundles umgeschrieben
werden, weil er ab dem Ordner gilt. Kommt doch einer vor (von Hand in git
geschrieben), bleibt er beim Verschieben, wie er ist. Danach zeigt er ins
Leere. Das ist erlaubt (OKF §6.1).

<a id="tfx-9f3c61d"></a>
### 4.8 Editor

- `Prose.tsx`, Zeile 31 (`SECTION_TARGET`): erkennt zusätzlich `/sec-…`
  am Ende. Ein Klick auf einen Link `taflux://…` öffnet den Abschnitt in
  taflux, wie heute einer in der alten Form.
- `corpus.ts`, Zeile 221 (`targetId`): nutzt `parseBundleAddress`.
- `corpus.ts`, Zeile 592 (`LINK_TARGET`): erkennt die neue Form schon
  (dasselbe Muster wie `anchorHash`). Keine Änderung, ein Test hält es
  fest.
- Kommentare, die die alte Form nennen (`Prose.tsx`, `EdgeForms.tsx`,
  `use-open-note.ts`, `adapter.ts`): nachführen. Keine Änderung an der
  Oberfläche, kein neuer Text für `t()`.

<a id="tfx-c48a0f2"></a>
### 4.9 Export (E-L5, E-L6)

Der filternde Export (`okf-export.ts`) entfernt heute eine gespeicherte
Kante, deren Ziel nicht mitgeht (`withoutEdgesInto`, Zeile 279). Grund laut
Kommentar (Zeile 178): Die Kante nennt eine Kennung, die der Empfänger
nicht erfahren darf. Für Links im **Text** gibt es keine solche Regel,
**für keine der drei Formen**. Ein Link `#sec-…` auf einen geheimen
Abschnitt derselben Datei geht heute mit hinaus. Die neue Form ändert daran
nichts. Sie fügt nur die Kennung des Bundles hinzu, und die steht heute
schon in `bnd_…:sec-…`.

Drei Möglichkeiten, Buchstaben wie in E-L5 (§7):

- **A. Nichts ändern.** Die Kennung geht mit hinaus.
- **B. Link entfernen, Abschnitt ausliefern.** Das wäre eine Übersetzung
  beim Export und widerspricht ADR 0068, Punkt 12 («Der Export filtert und
  übersetzt nicht»).
- **C. Den Abschnitt zurückhalten**, wenn sein Text auf einen Abschnitt
  zeigt, der nicht mitgeht. Er zählt dann in `taflux.omitted` mit einem
  neuen Grund `link_target_withheld`. Der Export sagt dann weniger, aber
  nichts Falsches und keine Kennung.

Der offene Export (ohne Filter) bleibt Byte für Byte gleich. Er ändert sich
in keiner der Möglichkeiten.

Die Kennung des Bundles nach aussen (E-L6): Sie steht in jeder Adresse.
Ein Empfänger eines offenen Exports erfährt sie, wie heute.

<a id="tfx-7b2e5d8"></a>
## 5. Was nicht geändert wird, und warum

- **Links im selben Bundle** bleiben `/pfad.md#sec-…`. Diese Form lesen
  alle OKF-Fassungen gleich, und sie bleibt gültig, wenn die verweisende
  Notiz im Bundle verschoben wird (ADR 0096, Punkt 2).
- **Gespeicherte Kanten nennen keinen Pfad**, auch im selben Bundle nicht.
  Eine gespeicherte Kante muss ein Verschieben von Dateien ohne
  Umschreiben überstehen.
- **Die Eingabeschemata der Werkzeuge** bleiben. Nur ihre Beschreibungen
  ändern sich.
- **Die Schlüssel im Speicher** (`search-index.ts`, `indexer.ts`, §3.5 a)
  bleiben. Sie sind nie gespeicherte Adressen.
- **ADRs, die die alte Form nennen** (0010, 0028, 0053, 0054, 0055, 0074,
  0088), werden nicht nachgeführt. Ein ADR hält einen Entscheid fest, wie
  er gefallen ist. Der neue ADR nennt die Ablösung der Form.

<a id="tfx-2a9d4f6"></a>
## 6. Tests (Stolperdraht)

Neue oder umgeschriebene Tests. Jeder hält eine Entscheidung fest:

1. `bundleAddress` und `parseBundleAddress`: Hin und zurück gleich. Gross
   geschriebene Bundle-Kennung wird gelesen. Query, Fragment, zweiter
   Pfadteil und `taflux:bnd_…/sec-…` (ohne `//`) werden abgelehnt.
2. `parseLinkTarget`: Pfad ohne `/` ab dem Ordner. `../` aus dem Bundle
   hinaus ist extern. `%20` wird dekodiert. Die alte Form ist ein kaputter
   Link. **Im selben Test:** `parseRef` liest denselben Pfad ohne `/` ab der
   Wurzel des Repositorys (beide Seiten der Trennung, §4.2).
3. Schreibweg (`m3-relations.test.ts`, Zeilen 71 und 270, umgeschrieben):
   Ein Agent schreibt einen Link ab der Wurzel des Repositorys. Gespeichert
   steht `/…` oder `taflux://…`. Die Kante steht im Index. `rewritten_links`
   nennt den Link. **Im selben Test:** Eine Bestätigung bleibt gültig.
4. Ein Link auf ein unbekanntes Ziel bleibt unverändert und ergibt keine
   Kante.
5. `base_body` mit dem eigenen, nicht umgeschriebenen Text: Der Aufruf
   gelingt. **Im selben Test:** Ein `base_body` mit anderem Wortlaut
   scheitert weiter mit `section_changed`.
6. Gate: Eine Kante `taflux://…` wird angenommen, eine in der alten Form
   abgelehnt.
7. `set_relation` mit der alten Form `bnd_…:sec-…` als Ziel: Der Aufruf
   scheitert mit `reference_invalid`, nichts wird geschrieben. **Im selben
   Test:** Mit `taflux://…` gelingt er, und gespeichert steht die neue
   Form. Der Test hält fest, dass die alte Form bewusst nicht gelesen wird
   (E-L3); sonst sähe ihr Wiedereinbau wie eine harmlose Erleichterung aus.
8. Der Prüf-Leser `packages/knowledge-store/test/okf-consumer.ts` (aus der
   Spezifikation geschrieben) löst einen Link ohne `/` ab dem Ordner auf
   und hält `taflux://…` für einen gültigen URI ohne Ziel im Bundle.
9. Editor: `targetId` und `SECTION_TARGET` mit der neuen Form.
10. Export nach E-L5.

Die übrigen Tests mit der alten Form (23 Dateien, 61 Stellen) werden auf
die neue Form umgeschrieben. Ihre Aussage bleibt gleich.

<a id="tfx-0c5e7a3"></a>
## 7. Entscheide

**E-L1. Form der Adresse.** `taflux://bnd_…/sec-…` (Kennung des Bundles als
Authority) oder `taflux:bnd_…/sec-…` (ohne `//`)? Beide sind gültige URIs
(§3.4). Mit `//` erkennt ein Parser die Kennung des Bundles als eigenen
Teil (Host). Ohne `//` steht alles im Pfad, und jeder Leser müsste ihn
selbst zerlegen.
**Empfehlung: `taflux://bnd_…/sec-…`**, mit den Regeln aus §4.1.
**Entschieden (Nutzer, 2026-12-18): nach Empfehlung.**

**E-L2. Auch die gespeicherten Kanten?** Ja heisst: eine Schreibweise im
Text, im taflux-Block, in den Antworten und im Audit. Nein heisst: Die
gespeicherten Kanten behalten `bnd_…:sec-…`. Dann sehen Agenten zwei
Formen für dieselbe Sache, und die acht Stellen aus §3.5 a bleiben.
**Empfehlung: ja** (§4.3). Die Daten entstehen ohnehin neu.
**Entschieden (Nutzer, 2026-12-18): nach Empfehlung.**

**E-L3. Nehmen die Werkzeuge die alte Form weiter an?** Ja heisst: Ein
Agent, der `bnd_…:sec-…` aus Gewohnheit oder aus einer alten Antwort
schreibt, hat Erfolg. Gespeichert wird die neue Form. Nein heisst: Er
bekommt `reference_invalid`.
**Empfehlung im ersten Entwurf: ja, nur als Eingabe.**
**Entschieden (Nutzer, 2026-12-18): nein.** Die alte Form verschwindet
ganz, als Eingabe wie in Dateien (§4.4). Die Empfehlung beruhte auf
Agenten, die die alte Form kennen. Solche gibt es nicht: Es gibt keine
Daten im Betrieb, die Demo entsteht neu, und ein Agent lernt die Form aus
den Beschreibungen der Werkzeuge. Eine zweite Lesart wäre Code und Test
ohne Nutzen.

**E-L4. Links beim Schreiben eindeutig machen, danach nach v0.3 lesen.**
Ohne diesen Schritt verlöre jeder Link, den ein Agent ab der Wurzel des
Repositorys schreibt, seine Kante im Index (§3.3).
**Empfehlung: so bauen, wie §4.5 und §4.6 es beschreiben.** Dazu:
(a) Die Antwort nennt umgeschriebene Links in `rewritten_links`.
(b) `base_body` wird ohne die Adressen der Links verglichen (Befund
§3.5 d). Das ist eine Änderung an der Prüfung von `write_section`. Sie
macht die Prüfung in genau einem Fall nachsichtiger: Zwei Texte, die sich
nur in den Adressen ihrer Links unterscheiden, gelten als gleich. Das ist
dieselbe Regel, nach der eine Bestätigung gültig bleibt.
**Entschieden (Nutzer, 2026-12-18): nach Empfehlung, mit (a) und (b).**

**E-L5. Export: Links im Text auf einen Abschnitt, der nicht mitgeht.**
Das betrifft alle drei Formen, nicht erst die neue (§4.9). Der Export ist
sicherheitskritisch (`arbeitsweise.md`, «Sicherheitskritische Stellen»).
Der Nutzer fragt, ob die Wahl einstellbar sein kann, mit drei Werten:
(A) Kennung hinausgeben, Abschnitt ausliefern; (B) Links entfernen,
Abschnitt ausliefern; (C) Abschnitt zurückhalten. **In Diskussion.**

*Wo eine Einstellung stünde.* Nicht in der `.env`. Die `.env` gilt für
einen Prozess, egal wohin er liefert. Der Export dagegen läuft je Empfänger:
`taflux export --space <name>` (`packages/mcp-server/src/bin/export-okf.ts`,
Zeile 40). Das Konzept legt die einzige einstellbare Regel über
Auslassungen an genau einen Ort, je Vertrauensraum in
`schema/trust-spaces.md`
([`../taflux-konzept_verbessert.md`](../taflux-konzept_verbessert.md),
Abschnitt «Die Offenlegungsmatrix»). Eine Einstellung wäre dort ein neues
Feld je Raum, nach dem Muster von `disclosure`: Ein fehlender oder
unlesbarer Wert gilt als die verschwiegenste Wahl (C).

*Was jeder Wert bedeutet.*

- **A** gibt dem Empfänger die Kennung eines Abschnitts, den er nicht
  bekommt. Das Konzept erlaubt in einem Raum mit Filter für den Grund
  «Vertraulichkeit» höchstens L2 (Existenz, Anzahl, Grund), nie L3
  (Kennung). Im Code steht dazu: «L3 (ids) is not representable here»
  (`packages/knowledge-store/src/trust-spaces.ts`, Kommentar zu
  `ModelDisclosure`). A setzt eine Änderung am Konzept voraus.
- **B** ändert den Text beim Export. Das ist eine Übersetzung (ADR 0068,
  Punkt 12). Und die Datei nennt weiter die Bestätigung einer Person für
  einen Text, den diese so nicht gesehen hat. B bräuchte dazu eine Regel:
  entweder die Bestätigung für solche Abschnitte weglassen (dann zählt der
  Abschnitt als ungeprüft und fällt bei einem Raum, der nur bestätigtes
  Wissen nimmt, ohnehin weg) oder die Behauptung hinnehmen.
- **C** sagt nichts Falsches und gibt keine Kennung hinaus. Dafür fehlt
  dem Empfänger der ganze Abschnitt.

*Welche Ziele überhaupt zählen.* Nach der Offenlegungsmatrix des Konzepts
darf eine Auslassung wegen Vertrauensgrad (ungeprüft) oder Gültigkeit
(abgelöst) überall mit Kennung gemeldet werden (L3). Geschützt werden muss
die Kennung nur, wenn das Ziel **wegen Vertraulichkeit** zurückgehalten
wird oder **in einem anderen Bundle** liegt (der Export liest nur ein
Bundle und kennt dessen Einstufung nicht). Die Regel kann sich auf diese
zwei Fälle beschränken. Das hält die Zahl der betroffenen Abschnitte klein.

**Empfehlung: C fest, ohne Einstellung, beschränkt auf die zwei Fälle.**
Danach zählt taflux auf der Demo, wie viele Abschnitte ein filternder
Export so zurückhält. Ist der Verlust gross, kommt B als Wert eines neuen
Feldes in `schema/trust-spaces.md` dazu, mit C als Vorgabe. A nur nach
einer Änderung am Konzept.

**E-L6. Darf ein Empfänger eines Exports die Kennung des Bundles
erfahren?** Sie steht heute schon in `bnd_…:sec-…`.
**Empfehlung: ja, unverändert.**
**Entschieden (Nutzer, 2026-12-18): nach Empfehlung.**

**E-L7. Kennungen, die nur in ihrer Datei eindeutig sind** (Befund
§3.5 c). Eine Adresse `taflux://bnd_…/sec-…` nennt nur Bundle und
Kennung, keine Datei. Sie trifft nur dann sicher, wenn die Kennung im
Bundle eindeutig ist. taflux prüft das heute nicht. Haben zwei Abschnitte
eines Bundles dieselbe Kennung, zeigt eine Kante still auf den Abschnitt in
der alphabetisch ersten Datei. Wer es merkt: niemand, bis ein Mensch einer
Kante folgt und am falschen Ort landet. Wie wahrscheinlich: bei 6
Hex-Zeichen und n Abschnitten in einem Bundle etwa n² / 33,5 Millionen
Paare, also 3 Paare bei 10 000 Abschnitten. Der bestehende Fehler gilt
heute schon für `bnd_…:sec-…`.

- **a. Neue Kennungen länger machen.** `IdMinter`
  (`packages/knowledge-store/src/ids.ts`, Zeile 45) beginnt bei 12 statt
  6 Hex-Zeichen (48 statt 24 Bit). Bei einer Million Abschnitten in einem
  Bundle erwartet man dann 0,002 Paare. Bestehende Kennungen mit 6
  Zeichen bleiben gültig, `isSectionId` nimmt beide Längen an. Kosten:
  Überschriften im Rohtext werden 6 Zeichen länger
  (`{#sec-1a2b3c4d5e6f}`), ebenso jede Adresse, die ein Agent liest oder
  schreibt. Aufwand S. Die Demo entsteht ohnehin neu.
- **b. Kennungen im Bundle eindeutig vergeben.** Wer eine Kennung vergibt,
  fragt den Index nach allen Kennungen des Bundles. Jeder Schreibweg
  hinge dann davon ab, dass der Index erreichbar und aktuell ist. Das Gate
  könnte es nicht prüfen, weil es nur die geänderten Dateien sieht. Aufwand
  M.
- **c. Nichts tun in diesem Auftrag**, später ein eigener.

**Empfehlung: a, in diesem Auftrag.** Jetzt ist es am billigsten, weil
alle Daten neu entstehen. a schliesst das Risiko praktisch aus, ohne die
Schreibwege an den Index zu binden.

<a id="tfx-5f8b1e9"></a>
## 8. Aufwand und Reihenfolge

Die Reihenfolge folgt der Arbeitsweise: Bibliothek, Server, Editor,
Dokumentation.

| Block | Code | Grösse |
| --- | --- | --- |
| 1. Bibliothek | `relations.ts` (`bundleAddress`, `parseBundleAddress`, `parseLinkTarget`, `formatTo`, `linkHref`, `extractMentions`, `rewriteLinks`), `gate.ts`, `guards.ts`, `okf-export.ts`, `referrers.ts`, `types.ts` (Kommentare) | M |
| 2. Index | `entries.ts` (nimmt `parseLinkTarget` über `edgesOfSection`), `edge-cache.ts` (`EDGE_CACHE_FORMAT = 2`) | S |
| 3. Server | `write-path.ts` (`normalizeLinks`, `base_body`), die Stellen aus §3.5 a, Verschieben (§4.7), Beschreibungen der Werkzeuge, Demo-Generator | M |
| 4. Editor | `Prose.tsx`, `corpus.ts`, Kommentare | S |
| 5. Export | E-L5, nach der Zählung auf der Demo | S |
| 6. Dokumentation | neuer ADR, Konzept (Abschnitt zur OKF-Abbildung), README (EN, DE) wo die Form steht | S |
| Tests | §6, dazu 23 Dateien mit der alten Form | M |

<a id="tfx-8e4a2c7"></a>
## 9. Bezüge

- [`okf-v0.3.md`](okf-v0.3.md#tfx-a1f6978), E7 (Herkunft dieses Entwurfs)
- [`okf-weitere-moeglichkeiten.md`](../further_dev/okf-weitere-moeglichkeiten.md),
  Punkt 6 (Vorlage für §4.5)
- ADR 0053 (Cache der Kanten), ADR 0068 (der OKF-Header ist die einzige
  Wahrheit, Punkt 12: der Export übersetzt nicht), ADR 0096 (OKF v0.3
  schreiben und lesen)
- Spezifikation: [`../okf/okf-v0.3.md`](../okf/okf-v0.3.md), §6, §6.1, §6.4,
  §11.2
- RFC 3986 (URI, §3.2.2 zum Host), RFC 7595 (Registrierung von Schemata)
