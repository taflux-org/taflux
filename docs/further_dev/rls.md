# Row-Level Security (RLS) in PostgreSQL — zurückgestellt

*Stand 2026-11-19: zurückgestellt, nicht gebaut (ADR 0022). Bis
2026-11-19 lag dieses Dokument als Entwurf (`entwurf-rls.md`) zur Besprechung.
Die Abwägung ergab: viel Umbau für eine schmale Lücke. Stattdessen gibt es
einen Test, der eine Abfrage ohne Filter auf die Bundles meldet, Kommentare
an der Stelle und engere Rechte der Leserollen (§4.1 unten ist damit
gebaut). Das Dokument bleibt, weil seine Befunde wieder gelten, sobald RLS
kommt: neu zu entscheiden, wenn ein Endpunkt Notizen aus der Datenbank
liest (`todo.md` §R) oder ein Kunde RLS verlangt.*

*Grundlage beim Schreiben: [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md)
§4.4, §7.1 Punkt 4, §7.3, §10; ADR 0003, 0007, 0008, 0009; der Code-Stand
nach ADR 0021.*

## 1. Worum es geht

Die Suche liefert nur Abschnitte aus Bundles, die die fragende Person lesen
darf. Heute sorgt allein taflux dafür: Jede Suche nennt die Liste der
lesbaren Bundles (`ReadableBundles`), und die Abfrage filtert danach
(`bundle_id = ANY(…)`, ADR 0009). Vergisst eine künftige Abfrage diesen
Filter, liefert die Datenbank alles.

Row-Level Security (RLS) ist eine Regel in PostgreSQL selbst: Eine Policy
auf einer Tabelle legt fest, welche Zeilen eine Datenbankrolle überhaupt
sieht. Entschieden ist schon (ADR 0009, Punkt 6; M5-Entwurf §8, Frage 15,
Möglichkeit A):

- taflux gibt der Datenbank **je Transaktion** die Liste der lesbaren
  Bundles mit (`set_config('taflux.bundles', …, true)`, gleichbedeutend mit
  `SET LOCAL`). Die Angabe gilt nur bis zum Ende dieser Transaktion. Sie
  bleibt darum nicht an einer Verbindung im Connection Pool hängen.
- Die Policy lässt nur Zeilen dieser Bundles durch. **Ohne Liste liefert
  die Datenbank nichts.** Ein vergessener Filter wird so zu einem leeren
  Ergebnis, nicht zu einem Leck.
- RLS fängt einen **vergessenen** Filter ab, keine **falsch berechnete**
  Liste. Die Liste berechnet weiter nur `readableBundlesFor`.

Dieser Entwurf zeigt, was dabei heute im Weg steht, und schlägt vor, wie es
gebaut wird.

## 2. Wer heute was in der Datenbank liest

Es gibt zwei Datenbanken, eine je Trust Space (`taflux_closed`,
`taflux_cloud`, ADR 0003). Darin:

- Der **Indexdienst** (`taflux-indexer`) schreibt alles und ist Besitzer
  der Tabellen (ADR 0007). RLS wirkt nicht auf den Besitzer. Das ist
  gewollt: Er muss alles sehen, um zu zählen und einzulesen.
- Die **Endpunkte** (Editor, Agenten) lesen mit den Rollen `taflux_closed`
  bzw. `taflux_cloud`. Nur auf sie soll RLS wirken.

Die Tabellen:

| Tabelle | Inhalt | Enthält Text aus dem Wissen? |
|---|---|---|
| `docs`, partitioniert nach `bundle_id` (ADR 0008) | ein Abschnitt je Zeile: Titel, Text, Achsen, Vektor | ja |
| `edges` | Kanten: Quelle, Ziel, Art, Zustand, **Notiz zur Kante** | die Notiz ja; sonst nur Namen |
| `taflux_meta` | Version, «eingelesen bis Commit» | nein |
| `embeddings` | Embedding Cache (Vektor-Zwischenspeicher): Hash des Texts und Vektor | Vektoren, kein Text |

Was ein Endpunkt aus `docs` liest
(`packages/retrieval/src/postgres-index.ts`):

| Lesen | Zeilen | Kennt die Liste? |
|---|---|---|
| Suche (`query`, mit `ftsRankList`, `vecRankList`, `rowByKey`, `stage`) | 738–990 | ja |
| Abschnitt nach ID finden (`lookupSection`, für Verweise in `ref-resolver.ts`, Zeile 106) | 622–648 | **nein** |
| Kanten zu einem Abschnitt (`backlinks`, `outlinks`) und die Angaben zum anderen Ende (`resolveEdges`), für Vorrang in der Suche (`operations/precedence.ts`) und `list_relations` (`operations/relations.ts`, Zeile 661) | 650–700 | **nein** |
| Kanten, deren anderes Ende in diesem Trust Space fehlt, ausblenden (`HELD_FAR_END`, nur im Raum `cloud`) | 1174 | **nein** |
| Zählung «aus Vertrauensgründen zurückgehalten» (`countWithheld` auf dem eigenen Index, `tools/context.ts`, Zeile 420) | 1071 | **nein**, mit Absicht: zählt je Trust Space |

## 3. Was eine einfache Policy kaputt machen würde

Würde man nur die Policy auf `docs` legen, gingen drei Dinge still kaputt.
Jedes davon ist ein Befund, kein Gedankenspiel. Ich habe den Code gelesen,
aber nichts gegen eine echte Datenbank ausprobiert.

1. **Die Zahl der Kanten in nicht lesbare Bundles verschwindet.**
   - **Was passiert:** Für das andere Ende einer Kante liest `resolveEdges`
     die Zeile aus `docs`. Unter RLS fehlt sie für ein nicht lesbares
     Bundle, und die Kante gilt als «hängend» (`dangling`). Die
     Vorrang-Angaben zählen hängende Kanten nicht (`live` in
     `precedence.ts`, Zeile 51).
   - **Wer merkt es:** Eine Person sucht und sieht nicht mehr «1 weitere
     Ausnahme in einem Bundle, das du nicht lesen darfst» (ADR 0017,
     entschieden mit dir). Niemand bemerkt das Fehlen.
2. **Die Zahl «aus Vertrauensgründen zurückgehalten» fällt auf null.**
   - **Was passiert:** Der Endpunkt zählt im eigenen Index über den ganzen
     Trust Space. Unter RLS sieht er dort nur noch seine lesbaren Bundles,
     beim Zählen ohne Liste gar nichts. Er meldet dann «0, geprüft», statt
     «nicht geprüft».
   - **Was das verletzt:** ADR 0007, Punkt 8 («nie als nichts gefunden»).
3. **Verweise auf Abschnitte in nicht lesbaren Bundles** findet
   `lookupSection` nicht mehr. Das schadet nicht: Der Verweis wird danach im
   Ordner des Bundles gesucht (`ref-resolver.ts`, Zeilen 117–126), und der
   Leserkreis prüft ihn ohnehin an der Werkzeuggrenze. Es ist aber eine
   Änderung, die ein Test festhalten muss.

Und eine Lücke, die RLS allein nicht schliesst:

4. **Die Leserollen dürfen heute jede Partition direkt lesen.**
   - **Was ist so:** `docker/postgres/roles.sh` gibt ihnen `SELECT` auf
     alle Tabellen, auch auf künftige (`ALTER DEFAULT PRIVILEGES … GRANT
     SELECT ON TABLES`). Das schliesst jede Partition `docs_b_…` ein und die
     Tabelle `embeddings`.
   - **Warum das zählt:** Eine Policy auf `docs` gilt nur für Abfragen über
     `docs`. Wer eine Partition direkt abfragt, umgeht sie. PostgreSQL
     prüft bei einer Abfrage über `docs` nur die Rechte an `docs`; die
     Rechte an den Partitionen braucht es dafür nicht.
5. **Die Notiz zu einer Kante ist Text** aus dem Bundle, in dem die Kante
   steht. Die Tabelle `edges` hat heute keine Bundle-Spalte, eine Policy
   könnte sie also nicht filtern.

## 4. Vorschlag

### 4.1 Rechte der Leserollen

*Gebaut 2026-11-19 (ADR 0022, Punkt 4).*

- `taflux_closed` und `taflux_cloud` bekommen `SELECT` nur auf die
  Haupttabellen `docs`, `edges`, `edge_notes` (neu, siehe 4.3) und
  `taflux_meta`.
- **Keine** Rechte auf Partitionen und auf `embeddings`. Die Endpunkte
  lesen den Embedding Cache nie; das tut nur der Indexdienst
  (`indexer.ts`, Zeile 130).
- `ALTER DEFAULT PRIVILEGES` wird zurückgenommen. Eine neue Partition ist
  dann für die Leserollen nur über `docs` lesbar.

### 4.2 Policy auf `docs`

```sql
ALTER TABLE docs ENABLE ROW LEVEL SECURITY;
CREATE POLICY docs_readable ON docs FOR SELECT TO taflux_closed, taflux_cloud
  USING (bundle_id = ANY (string_to_array(
           current_setting('taflux.bundles', true), ',')));
```

- `current_setting(…, true)` gibt ohne Angabe `NULL` zurück. Dann ist die
  Bedingung nie wahr, und es kommt keine Zeile.
- Bundle-IDs haben die Form `bnd_…` und enthalten kein Komma.
- Der Indexdienst ist Besitzer; die Policy gilt nicht für ihn.

### 4.3 Kanten

- `edges` bekommt zwei Spalten: `src_bundle_id` und `dst_bundle_id`. Der
  Indexdienst füllt sie, er kennt die Bundles.
- Policy auf `edges`: Eine Zeile ist sichtbar, wenn **eines** der beiden
  Enden in einem lesbaren Bundle liegt. So bleibt die Zahl der Kanten in
  nicht lesbare Bundles erhalten (ADR 0017).
- Die **Notiz** zieht in eine eigene Tabelle `edge_notes`, mit Policy auf
  das Bundle der Quelle. Eine Notiz aus einem nicht lesbaren Bundle kommt
  so auch dann nicht aus der Datenbank, wenn die Kante sichtbar ist.
- `resolveEdges` liest das andere Ende nur noch, wenn dessen Bundle in der
  Liste steht. Sonst markiert es die Kante als **nicht lesbar** (neues Feld
  `unreadable` an `EdgeHit`), nicht als hängend. `precedence.ts` und
  `relations.ts` zählen diese Kanten wie heute.
- Für den Raum `cloud` speichert der Indexdienst je Datenbank, ob das
  andere Ende in diesem Trust Space liegt (`dst_in_space`, `src_in_space`).
  `HELD_FAR_END` fragt dann diese Spalten statt `docs`. Bisher galt: Eine
  Kante, deren anderes Ende der Raum nicht aufnimmt, wird ausgeblendet,
  nicht gezählt. Das bleibt so, auch wenn das Ende zugleich nicht lesbar
  ist.

### 4.4 Die Liste an einer Stelle setzen

- In `PostgresVecIndex` gibt es eine Hülle `withBundles(bundles, fn)`:
  Verbindung holen, `BEGIN`, `set_config('taflux.bundles', $1, true)`,
  `fn`, `COMMIT`. Die Liste geht als Parameter hinein, nie als Text in die
  SQL-Anweisung.
- Jede Lesemethode für Endpunkte läuft durch sie. Ein `pool.query` ausserhalb
  der Hülle liefert unter RLS nichts.
- `lookupSection`, `backlinks` und `outlinks` bekommen die Liste als
  Pflichtangabe (`bundles: ReadableBundles`), wie `query` seit ADR 0009.
  Das betrifft die Schnittstelle `IndexPort`. Auch der SQLite-Index filtert
  dann danach, damit beide gleich antworten.

### 4.5 Zählungen über den ganzen Trust Space

- Die Zählung «aus Vertrauensgründen zurückgehalten» läuft wie die Zählung
  «aus Vertraulichkeit zurückgehalten» über den Indexdienst
  (`/withheld`, ADR 0007, Punkt 7). Er ist Besitzer und sieht alles.
- Zurück kommt nur die Zahl. Die Abschnitts-IDs schreibt der Indexdienst
  selbst ins Audit-Log.
- Ohne Indexdienst (eine Person allein, SQLite, Entwicklung) bleibt es wie
  heute. Dort gibt es keine Leserolle und keine RLS.

### 4.6 Was RLS nicht abdeckt

- **PostgreSQL ohne Indexdienst:** Der Endpunkt schreibt dann selbst und ist
  Besitzer der Tabellen. RLS wirkt nicht. Das wird im
  Betriebshandbuch genannt. Der Compose-Betrieb hat immer einen
  Indexdienst.
- **Eine falsch berechnete Liste:** Sie fangen die Tabellentests von
  `readableBundlesFor` und von `authorize()` (ADR 0021) ab, nicht RLS.
- **Das Lesen von Notizen aus Dateien:** Werkzeuge wie `read_note` lesen
  den Arbeitsordner, nicht die Datenbank (`todo.md` §R). Für sie gilt die
  Prüfung an der Werkzeuggrenze (ADR 0010, 0021).

## 5. Tests

Gegen eine echte PostgreSQL-Datenbank, mit `TAFLUX_TEST_PG_URL`. Ohne sie
werden die Tests sichtbar übersprungen, wie die übrigen Tests für
PostgreSQL. **Wichtig:** Die Tests verbinden heute als Benutzer
`postgres`. Das ist ein Superuser, und auf ihn wirkt RLS nie. Die neuen
Tests legen darum eine eigene Leserolle an und prüfen mit ihr.

Jeder Test prüft beide Seiten zugleich:

1. Ohne Liste: 0 Zeilen aus `docs`. Mit Liste: genau die Zeilen dieser
   Bundles.
2. Zwei gleichzeitige Verbindungen mit verschiedenen Listen sehen nur ihre
   eigenen Bundles. Nach `COMMIT` ist die Liste an der Verbindung weg.
3. Eine Partition direkt abfragen: abgewiesen (keine Rechte).
4. Kante in ein nicht lesbares Bundle: wird gezählt, ohne Titel und ohne
   Notiz.
5. Zählung «zurückgehalten» über den Indexdienst: gleiche Zahl wie heute.
6. Gegenprobe für jeden Test: Sicherung entfernen, dann rot.
7. Lasttest: Lesen nicht mehr als 20 % langsamer (§7.4).

## 6. Vorgehen

1. Rechte (`roles.sh`) und Policy auf `docs`. Hülle `withBundles`. Test 1
   bis 3.
2. Kanten: Bundle-Spalten, `edge_notes`, Spalten «in diesem Trust Space»,
   `unreadable` an `EdgeHit`. Test 4.
3. `IndexPort`: Liste als Pflichtangabe für `lookupSection`, `backlinks`,
   `outlinks`; SQLite gleich.
4. Zählung über den Indexdienst. Test 5.
5. Alle fünf Prüfungen grün, auch gegen PostgreSQL; Lasttest; ADR.

Nachrüsten einer bestehenden Installation: Der Suchindex ist abgeleitet. Der
Indexdienst baut ihn mit dem neuen Schema neu (Version der Tabellen steigt);
`roles.sh` setzt die Rechte neu (wie bei der Umstellung am 2026-11-16).

## 7. Fragen, wenn RLS kommt (Empfehlungen von 2026-11-19)

1. **Kanten:** zwei Bundle-Spalten, Sichtbarkeit «ein Ende lesbar», Notizen
   in eine eigene Tabelle mit Policy auf die Quelle. *Empfehlung: ja.*
   Sonst verschwindet unter RLS die Zahl der Kanten in nicht lesbare
   Bundles (ADR 0017), oder die Notizen bleiben ungeschützt.
2. **Schnittstelle:** `lookupSection`, `backlinks` und `outlinks` verlangen
   die Liste der lesbaren Bundles, auch im SQLite-Index. *Empfehlung: ja.*
3. **Zählung «aus Vertrauensgründen zurückgehalten»** über den Indexdienst,
   wie die andere Zählung. *Empfehlung: ja.* Sonst meldet sie unter RLS «0,
   geprüft».
4. **Rechte der Leserollen** nur auf die Haupttabellen, keine Partitionen,
   kein Embedding Cache. *Empfehlung: ja.*
5. **PostgreSQL ohne Indexdienst:** keine RLS, im Betriebshandbuch genannt,
   statt `FORCE ROW LEVEL SECURITY` auch für den Besitzer. *Empfehlung:
   ja.* Mit `FORCE` müsste der schreibende Endpunkt beim Einlesen selbst
   eine Liste aller Bundles setzen; das nähme der Regel den Sinn.
