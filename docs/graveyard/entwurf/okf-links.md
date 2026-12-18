# Entwurf: Links nach OKF v0.3 und Adressen `taflux://`

*Stand 2026-12-18. Die Entscheide stehen in §2 und in
[ADR 0098](../../adr/0098-links-follow-okf-v0-3-taflux-uri-unique-section-ids-export-for-in-house-use.md),
der [ADR 0096](../../adr/0096-taflux-writes-okf-v0-3-and-reads-what-others-write-in-it.md)
bei den Links ergänzt. Herkunft:
[`okf-v0.3.md`](../../entwurf/okf-v0.3.md#tfx-a1f6978), E7. Spezifikation:
[`../okf/okf-v0.3.md`](../../okf/okf-v0.3.md), §6 und §11.2.*

<a id="tfx-f1143fb"></a>
## 1. Ziel

taflux verweist an drei Orten auf Abschnitte: in **Links im Text**
(`[Text](ziel)`, für OKF gewöhnliche Markdown-Links), in **gespeicherten
Kanten** im Block `x-taflux-state` (ADR 0097; `edges[].to`, `rejected_edges[].to`,
`superseded_by`) und in **Ein- und Ausgaben der Werkzeuge**.

Zwei Mängel werden behoben:

- **taflux liest nicht nach OKF v0.3.** Ein Pfad ohne `/` gilt nach v0.3
  ab dem Ordner der Datei, taflux liest ihn ab der Wurzel des Repositorys
  (`parseRef` in `packages/knowledge-store/src/relations.ts`). Ein Leser
  muss beide Formen auflösen (§11.2).
- **Ein Verweis in ein anderes Bundle ist kein gültiger URI.**
  `bnd_7f3a91:sec-b1e8d4` verstösst gegen RFC 3986 (`_` im Schema); ein
  OKF-Leser hält ihn für einen Pfad, der nicht existiert.

Es gibt keine Daten im Betrieb. Demo und Testdaten erzeugt der Generator
neu; die alte Form verschwindet ohne Übergang.

**Begriff Vertrauensraum** (Trust Space): Er legt fest, welche Abschnitte
ein Modell zu sehen bekommt (`schema/trust-spaces.md`). Ein
**uneingeschränkter** Vertrauensraum lässt jede Einstufung zu, bis
`secret`; in der Demo heisst er `local` und dient einem lokalen Modell. Ein
**eingeschränkter** lässt nur Abschnitte bis zu einer Höchststufe zu, etwa
`internal`, und nur bestätigte; in der Demo heisst er `cloud` und dient
einem Modell in der Cloud.

<a id="tfx-0c5e7a3"></a>
## 2. Entscheide

**E-L1. Die Adresse heisst `taflux://bnd_7f3a91/sec-b1e8d4`.** Die Kennung
des Bundles steht als Host (der Teil nach `//`), die des Abschnitts als
Pfad. Node (`new URL`)
und Python (`urlsplit`) lesen sie so. Regeln:

- taflux schreibt nur Kleinbuchstaben, ohne Query (`?…`) und ohne
  Fragment (`#…`).
- Beim Lesen spielt die Schreibweise im Bundle-Teil keine Rolle (RFC 3986
  §3.2.2), im Teil des Abschnitts schon.
- Alles andere ist keine taflux-Adresse: im Text ein kaputter Link, in
  einer gespeicherten Kante ein Fehler des Commit-Gates (der Prüfung vor
  jedem Commit).
- Das Schema ist nicht bei der IANA registriert (RFC 7595). Neu zu
  entscheiden, sobald ein Programm ausserhalb von taflux die Adresse
  auflösen soll.

Für andere Programme ist die Adresse ein gültiger URI, der auf nichts
zeigt.

**E-L2. Eine Form überall.** Gespeicherte Kanten in eine andere Datei
schreibt `formatTo` als `taflux://…`, auch im selben Bundle (eine
gespeicherte Kante nennt nie einen Pfad). Ebenso Antworten, Audit,
Ausnahmen und das Referrer-Register (`.taflux-referrers.yaml`, die Liste
der Verweise eines Bundles in andere Bundles). Links im Text
schreibt `linkHref` so: `#sec-…` in derselben Datei, `/pfad.md#sec-…` im
selben Bundle, `taflux://…` in einem anderen.

**E-L3. Die alte Form `bnd_…:sec-…` wird nirgends mehr gelesen.** Ein
Werkzeug antwortet darauf mit `reference_invalid` und nennt die gültigen
Formen; das Commit-Gate lehnt sie in Dateien ab; im Text ist sie ein kaputter
Link. Als Eingabe der Werkzeuge gelten: `sec-…`, `#sec-…`,
`pfad.md#sec-…` (ab der Wurzel des Repositorys, wie die Werkzeuge Pfade
nennen), `/pfad.md#sec-…` und `taflux://…`.

**E-L4. Links werden beim Schreiben eindeutig gemacht, danach nach v0.3
gelesen** (§3.2, §3.3). Die Antwort nennt umgeschriebene Links in
`rewritten_links`. `base_body` wird ohne die Adressen der Links verglichen,
nach derselben Regel wie `anchorHash`; sonst scheiterte ein Agent, der
seinen eigenen Text als `base_body` schickt, an einem Link, den taflux
umgeschrieben hat.

**E-L5. Export** (`taflux export`, nur als Kommandozeile). Der Export ist
eine **Kopie für den Gebrauch im Haus**: für den Wechsel zu einem anderen
OKF-System oder für ein Skript, das die Dateien weiterverarbeitet. Wer ihn
startet, braucht Zugang zum Repository und sieht damit ohnehin alles; das
Werkzeug kann nichts schützen, nur bequemer sein und warnen. Eine Kopie mit
Geschichte (Archiv) entsteht mit `git bundle create`, ein Umzug eines
Bundles mit git oder dem Verschieben durch Admins (ADR 0088).

- **Nur aus dem uneingeschränkten Vertrauensraum.** Ein eingeschränkter
  wird abgelehnt, in der Kommandozeile mit Meldung und in
  `exportBundleToOkf` selbst, damit kein künftiger Aufrufer die Regel
  umgeht. Der Code, der nur dem Export für einen eingeschränkten
  Vertrauensraum diente, fällt weg (Filtern nach Einstufung und Vertrauen,
  Grund `space` in `x-taflux-state.omitted`, `exportsTarget`).
- **`secret` geht mit.** Kein Ablehnen, kein Platzhalter.
- **Links auf Abschnitte, die nicht mitgehen** (stillgelegt, also
  `retired`; in Quarantäne; in der Inbox; in einem anderen Bundle):
  `--links keep` (Vorgabe) lässt sie stehen, `--links remove` entfernt den
  Link und lässt seinen Text stehen. Ein anderer Wert bricht den Lauf ab.
  Für `remove` lockert der neue ADR ADR 0068, Punkt 12 («Der Export
  übersetzt nicht»). Die Bestätigung des Abschnitts bleibt gültig, weil die
  Adresse eines Links nicht als Inhalt zählt; die Datei nennt die Zahl in
  `x-taflux-state.links_removed`.
- **Meldung am Ende jedes Laufs:**
  - die Zahl der Links, die auf nicht Exportiertes zeigen, je Grund, mit
    «Der Export ist nicht vollständig», oder «Keine Links auf Abschnitte
    ausserhalb des Exports gefunden»;
  - die Zahl der Abschnitte mit Einstufung `secret`, mit der Warnung:
    «Diese Kopie enthält N Abschnitte mit Einstufung `secret`. Sie ist für
    den Gebrauch im Haus bestimmt und darf es nicht verlassen.»
- **Audit:** Die Zeile des Exports nennt zusätzlich `--links`.
- Mit `--links keep` und ohne Stillgelegtes bleibt der Export byte-gleich
  mit dem Repository.

Eine **Lieferung nach aussen** (Partner, Kunde, Prüfer, öffentliche
Website, fremdes KI-Werkzeug) gehört nicht zu diesem Entscheid. Sie setzt
voraus, dass der Export im Server läuft, nach Einstufung filtert und von
mindestens zwei Personen freigegeben wird; so steht es im Konzept,
Abschnitt «Der Bundle-Export ist eine Kopie für den Gebrauch im Haus».

**E-L6. Die Kennung des Bundles darf nach aussen.** Sie steht in jeder
Adresse.

**E-L7. Kennungen werden im ganzen Bestand eindeutig vergeben.** Heute
prüfen `normalizeIds` und `insertSection`
(`packages/knowledge-store/src/markdown.ts`, Zeilen 220 und 432) eine neue
Kennung nur gegen ihre Datei. Gemeint ist der ganze Bestand: Der Editor
öffnet einen Abschnitt allein über die Kennung (`fileOfSection` in
`packages/mcp-server/src/operations/note-context.ts`), und
`supersede_note` vergibt schon heute bestandsweit eindeutig. Bei 6
Hex-Zeichen hat ein Bundle der Planungsgrösse (4000 Abschnitte, ADR 0070)
zu 38 % zwei gleiche Kennungen, der ganze Bestand sicher. Eine Kante zeigt
dann still auf den falschen Abschnitt.

<a id="tfx-6bf93e3"></a>
## 3. Umsetzung

<a id="tfx-5b12136"></a>
### 3.1 Bibliothek (`relations.ts`)

- `bundleAddress(bundleId, sectionId)` schreibt, `parseBundleAddress(s)`
  liest die Adresse. Sonst baut oder zerlegt kein Code sie.
- `parseRef` liest Eingaben der Werkzeuge und gespeicherte Kanten
  (Pfad ohne `/` ab der Wurzel des Repositorys).
- `parseLinkTarget` (neu) liest Links im Text nach v0.3 (§3.3);
  `extractMentions` und `rewriteLinks` nutzen sie.

Die beiden Lesarten sind getrennt, weil `ordner/notiz.md#sec-…` als
Eingabe eines Werkzeugs etwas anderes bedeutet als in einem Text.

Diese Stellen bauen oder zerlegen die Adresse heute von Hand und brechen
sonst still:

| Datei | Zeile |
| --- | --- |
| `packages/mcp-server/src/operations/section-state.ts` | 259–265, 379–380 |
| `packages/mcp-server/src/operations/contradictions.ts` | 179–180 |
| `packages/mcp-server/src/operations/exceptions.ts` | 385, 387 |
| `packages/knowledge-store/src/okf-export.ts` | 285, 313 |
| `packages/editor/src/lib/corpus.ts` (`targetId`) | 221 |
| `packages/knowledge-store/src/gate.ts`, `guards.ts` | 232, 100 |
| `packages/mcp-server/src/demo/fachwissen.ts`, `generate.ts` | 349, 200 |

Die Schlüssel `` `${bundle_id}:${section_id}` `` in `search-index.ts` und
`indexer.ts` bleiben: Sie entstehen aus einem gelesenen `Ref` und werden
nie mit einer gespeicherten Adresse verglichen.

<a id="tfx-3503b19"></a>
### 3.2 Schreiben: Links eindeutig machen

Jeder Weg, der Text schreibt (`write_section`, `create_section`,
`promote_heading`, `import_note`, Übernahme aus der Quarantäne, Editor),
ruft `normalizeLinks` im Schreibweg (`write-path.ts`) auf. Für jeden Link,
dessen Ziel auf `sec-…` endet:

1. Das Ziel wird wie eine Eingabe gelesen (`parseRef`).
2. `resolveRef` sucht den Ort: zuerst den Pfad ab der Wurzel des
   Repositorys, dann ab dem Ordner der Datei, dann über die Kennung.
3. Gefunden: `linkHref` schreibt den Link neu, der Text bleibt.
   Nicht gefunden: Der Link bleibt, wie er ist (OKF §6.1).

`anchorHash` (`derive.ts`, Zeile 63) erkennt die neue Form schon; ein
umgeschriebener Link hebt keine Bestätigung auf.

<a id="tfx-1d0e2a4"></a>
### 3.3 Lesen nach v0.3 (`parseLinkTarget`)

1. `#sec-…`: dieselbe Datei.
2. `taflux://…`: über `parseBundleAddress`. Jedes andere Schema ist extern.
3. `/…`: ab der Wurzel des Bundles.
4. Jeder andere Pfad: ab dem Ordner der Datei; `./` und `../` werden
   aufgelöst, `%20` und Ähnliches dekodiert.
5. Liegt das Ergebnis ausserhalb des Bundles, ist der Link extern: keine
   Kante, keine Datei gelesen.

`EDGE_CACHE_FORMAT` (`packages/retrieval/src/edge-cache.ts`) steigt auf
`2`. Sonst behielte der Cache der Kanten für unveränderte Dateien die alte
Lesart.

<a id="tfx-e75b9c0"></a>
### 3.4 Verschieben und Editor

- `inbox.ts`, `supersede-note.ts` und `move-notes.ts`
  (`retargetIncoming`) erkennen `/…` und `taflux://…`. Einen Link ohne
  `/` schreibt taflux nach §3.2 nicht mehr; steht doch einer da, bleibt er
  beim Verschieben, wie er ist.
- Editor: `SECTION_TARGET` (`Prose.tsx`, Zeile 31) erkennt `/sec-…` am
  Ende; ein Klick auf `taflux://…` öffnet den Abschnitt. `targetId` nutzt
  `parseBundleAddress`. `LINK_TARGET` (`corpus.ts`, Zeile 592) passt schon.
  Kein neuer Text in der Oberfläche.

<a id="tfx-c48a0f2"></a>
### 3.5 Kennungen

Jeder Schreibweg, der Kennungen vergibt, fragt nur nach den **neuen**
Kennungen. Das Gate kann es nicht prüfen, weil es nur die geänderten
Dateien sieht. Beim Bauen entschieden und in
[ADR 0099](../../adr/0099-section-ids-start-with-four-hex-digits-and-are-checked-against-the-whole-base.md)
festgehalten:

- Eine Kennung beginnt mit 4 Hex-Ziffern. Ist sie vergeben, wird
  abwechselnd ein Schritt von 1 bis 15 addiert (aus einer Ziffer des Hashs)
  und eine Ziffer des Hashs angehängt.
- Welche Kennungen vergeben sind, beantwortet die Datenbank; antwortet sie
  nicht, ein `git grep` über alle Dateien in git; scheitert auch das, wird
  nichts geschrieben (`section_lookup_unavailable`).
- Der Indexdienst meldet keine doppelten Kennungen: Jeder Schreibvorgang
  läuft unter der Schreibsperre des Repositorys, zwei gleichzeitige
  können keine doppelte Kennung erzeugen.

<a id="tfx-2a9d4f6"></a>
## 4. Tests

Jeder Test prüft beide Seiten seiner Regel:

1. `bundleAddress`/`parseBundleAddress`: hin und zurück gleich; abgelehnt
   werden Query, Fragment, zweiter Pfadteil, Form ohne `//`.
2. `parseLinkTarget` liest einen Pfad ohne `/` ab dem Ordner, `parseRef`
   denselben ab der Wurzel des Repositorys; `../` aus dem Bundle hinaus ist
   extern; die alte Form ist ein kaputter Link.
3. Schreibweg (`m3-relations.test.ts`, Zeilen 71 und 270, umgeschrieben):
   Ein Link ab der Wurzel des Repositorys wird umgeschrieben, die Kante
   steht im Index, `rewritten_links` nennt ihn, die Bestätigung bleibt.
4. Ein Link auf ein unbekanntes Ziel bleibt unverändert.
5. `base_body` mit dem eigenen Text gelingt, mit anderem Wortlaut nicht.
6. Gate und `set_relation`: die alte Form wird abgelehnt, die neue
   gespeichert.
7. Prüf-Leser `packages/knowledge-store/test/okf-consumer.ts`: Pfad ohne
   `/` ab dem Ordner; `taflux://…` ist ein gültiger URI ohne Ziel.
8. Editor: `targetId` und `SECTION_TARGET` mit der neuen Form.
9. Export: Ein eingeschränkter Vertrauensraum wird abgelehnt
   (Kommandozeile und Bibliothek); `--links keep` und `remove`; Meldung mit
   und ohne solche Links; Warnung mit der Zahl der `secret`-Abschnitte, und
   ohne solche Abschnitte keine Warnung. Die bisherigen Tests des Exports für einen
   eingeschränkten Vertrauensraum (`okf-export.test.ts`,
   `okf-native.test.ts`) prüfen neu die Ablehnung.
10. Kennungen: Eine schon vergebene wird verlängert, eine freie bleibt 6
    Zeichen; der Indexdienst meldet doppelte.

Die übrigen Tests mit der alten Form (23 Dateien) werden auf die neue
umgeschrieben; ihre Aussage bleibt.

<a id="tfx-7b2e5d8"></a>
## 5. Nicht weiter verfolgt

- Adresse ohne `//` (`taflux:bnd_…/sec-…`).
- Die alte Form als Eingabe weiter annehmen.
- Export für einen eingeschränkten Vertrauensraum, mit Zurückhalten von
  Abschnitten oder entfernten Links.
- Beim Export `secret` ablehnen, weglassen oder durch Platzhalter ersetzen
  (`--withhold-secret`): Wer exportiert, hat Zugang zum Repository; eine
  Sperre im Werkzeug täuschte Schutz nur vor.
- Export im Namen einer Person.
- Kennungen nur länger machen statt eindeutig vergeben.

<a id="tfx-5f8b1e9"></a>
## 6. Reihenfolge

1. Bibliothek: `relations.ts`, `gate.ts`, `guards.ts`, `okf-export.ts`,
   `referrers.ts`, `markdown.ts`/`ids.ts` (Kennungen).
2. Index: `entries.ts`, `edge-cache.ts`, Meldung doppelter Kennungen.
3. Server: `write-path.ts`, die Stellen aus §3.1, Verschieben,
   Beschreibungen der Werkzeuge, `export-okf.ts`, Demo-Generator.
4. Editor: `Prose.tsx`, `corpus.ts`.
5. Dokumentation: README (EN, DE) und Glossar, wo die alte Form steht.

<a id="tfx-9bef76f"></a>
## 7. Ergänzungen beim Bauen

Entschieden mit dem Nutzer oder aus einer Sicherheitsaussage gefolgt, als
der Entwurf gebaut wurde.

- **E-L1, Schema:** Auch das Schema `taflux:` wird ohne Rücksicht auf
  Gross- und Kleinschreibung gelesen (RFC 3986 §3.1); taflux schreibt es
  klein.
- **§3.2, Suche über die Kennung:** zuerst der Index; ohne Index
  `git grep` über alle Dateien; scheitert auch das, wird nichts geschrieben
  (wie §3.5).
- **§3.2, nur Lesbares:** Ein Ort wird nur übernommen, wenn die
  schreibende Person die Zieldatei lesen darf. Sonst nennte die
  umgeschriebene Adresse (und `rewritten_links`) den Ort eines Abschnitts,
  den sie nicht sehen darf; der Link bleibt, wie er geschrieben wurde.
- **§3.2, Quarantäne:** Beim blinden Schreiben (`create_section` in
  Quarantäne) werden keine Links umgeschrieben; der schreibende Client
  erfährt nur seine Quittung. Die Übernahme aus der Quarantäne
  (`free_section`) macht die Links eindeutig, im Namen der Person, die
  freigibt.
- **E-L5, Gründe:** Zu den vier Gründen kommt `invalid_link` (ein Ziel, das
  es nicht gibt, auch die alte Form `bnd_…:sec-…`). Ein Link auf einen
  Abschnitt, der wegfällt, weil sein Nachfolger in derselben Datei
  wegfällt, zählt mit dem Grund `successor`, wie in
  `x-taflux-state.omitted`.
- **E-L5, Meldung:** Die Kommandozeile meldet auf Englisch, wie alle ihre
  Ausgaben: «The export is not complete: …», «No links to sections outside
  the export found.», «This copy contains N section(s) classified secret.
  It is meant for in-house use and must not leave the house.»
- **§3.4, Editor:** `targetId` liest die Adresse mit einer Kopie der Regel
  von `parseBundleAddress`, nicht mit einem Import: ein Import aus
  `@taflux/knowledge-store` zöge Module für Node in den Browser. Ein Test
  hält beide gleich.
