# ADR 0037 — Verborgene Widersprüche: nicht in der Trefferliste, sondern in der geöffneten Notiz und in einer Liste für den Admin

## Status

Accepted, 2026-11-23. Ergänzt ADR 0036 (Widersprüche über
Bundle-Grenzen) und ADR 0017 (Kanten in Bundles, die man nicht lesen
darf).

## Context

Nach ADR 0036 wird ein Abschnitt mit einem offenen Widerspruch zu einem
Abschnitt, den die Person nicht lesen darf, weiter nicht bestätigt. Die
Verweigerung nennt nichts von der anderen Seite. Der Nutzer fand beim
Ausprobieren drei Dinge, die nicht passten:

1. **Die Trefferliste** zeigte unter einem Treffer «… 1 weitere Kante in
   einem Bundle, das du nicht lesen darfst», für jede Art von Kante. In
   der Liste nützt das wenig: Man kann dort nichts damit tun.
2. **Die geöffnete Notiz** sagte nichts davon, auch nicht im Prüfblock.
   Den Hinweis aus ADR 0036 gab es nur in der Seitenleiste «Zusammenhang».
   Man merkte den Widerspruch erst, wenn «Bestätigen und weiter»
   abgewiesen wurde.
3. **Niemand hatte den Überblick.** Ob irgendwo Widersprüche stehen, die
   heute niemand auflösen kann, sah auch der Admin nicht.

## Decision

1. **Die Trefferliste nennt keine verborgenen Kanten mehr**, auch keine
   Widersprüche (Entscheid des Nutzers vom 2026-11-23, gegen meine
   Empfehlung, wenigstens die Widersprüche zu nennen). `find_sections`
   zählt sie nicht mehr. Der Text `prec.hidden` ist weg.

   Dabei behoben: Die Trefferliste zeigte die Zeile «Anders geregelt in»
   aus ADR 0036 nicht, obwohl der Editor einen Text dafür hatte. Der
   Server lieferte keine solche Zeile. Jetzt liefert er sie: für eine
   Kante der Rolle `parallel` und für einen Widerspruch zwischen zwei
   lokalen Regeln verschiedener Bundles, der nicht gilt.

2. **Die geöffnete Notiz sagt es vor dem Knopf.** `note_context` gibt
   `contradicted_hidden` zurück: die Abschnitte dieser Notiz, die ein
   solcher Widerspruch blockiert. Der Server rechnet es mit derselben
   Funktion wie die Verweigerung (`openContradictions`), so können Anzeige
   und Verweigerung nicht auseinanderlaufen.
   - Über «Bestätigen» steht in Orange: «Offener Widerspruch: Dieser
     Abschnitt widerspricht einem Abschnitt, den du nicht lesen darfst …»
   - «Bestätigen» ist ausgegraut, mit dem Grund als Erklärung. Das gilt
     auch beim Bearbeiten, ebenso für «Speichern und bestätigen».
   - Unter «Details» steht eine graue Zeile: wie viele Kanten zu
     Abschnitten führen, die man nicht lesen darf, und welcher Art.
   - **Ansprechpartner ist die Gruppe der Admins** (`admin_groups`, aus
     `admins` in `schema/repo.md`). Nicht genannt wird, wer die andere
     Seite lesen darf: Das verriete, welche Gruppen ein Bundle lesen, das
     die Person nicht sehen darf. In einer kleinen Firma lässt sich daraus
     oft erraten, um welches Bundle es geht.

3. **Eine Liste «Widersprüche» für den Admin**, in den Einstellungen
   unter «Import und Index» → «?», unter «Auf einen früheren Stand
   zurückgehen». Darunter liegt der neue Aufruf `list_open_contradictions`
   (nur Admins, nur Menschen).
   - Gezählt wird je Paar von Bundles. Ein Widerspruch innerhalb eines
     Bundles zählt bei diesem einen Bundle.
   - **Auflösbar:** Es gibt eine Gruppe, die beide Bundles lesen darf und
     in beiden ändern und bestätigen darf (das braucht
     `resolve_contradiction`). Die Liste nennt diese Gruppen.
   - **Heute nicht auflösbar:** Es gibt keine solche Gruppe. Die Liste
     nennt Vorschläge:
     - für eine Gruppe, die auf einer Seite schon alles darf, was ihr auf
       der anderen fehlt (lesend, ändernd, bestätigend);
     - für ein Paar verschiedener Bundles: beide Seiten auf «gilt nur in
       diesem Bundle» setzen (ADR 0036), wenn die Regeln wirklich nur dort
       gelten.
   - Die Vorschläge sind nur Text, mit einem Link zu «Rollen je Bundle».
     Rechte ändert die Liste nicht; das bleibt ein bewusster Schritt des
     Admins.
   - Von jeder Seite eines Widerspruchs sieht der Admin Datei, Titel und
     Abschnitts-ID nur, wenn er sie lesen darf. Sonst sieht er nur das
     Bundle (das sieht er unter «Rollen je Bundle» ohnehin). Ein Admin
     verwaltet die Bundles; lesen darf er nicht automatisch alle (ADR 0010).

## Abweichungen vom Plan, den der Nutzer bestätigt hat

- **Gruppen statt Personen.** Geplant war, Personen zu nennen («Melde dich
  bei Anna Keller»). taflux kennt eine Person aber nur aus ihrer Anmeldung.
  Die Rollen der Bundles und die Admins sind Gruppen ohne Mitglieder
  (ADR 0011, `RoleRegistry`). Deshalb nennen Ansicht und Liste Gruppen.
  Weil eine Person in mehreren Gruppen sein kann, sagt die Liste bei
  «heute nicht auflösbar» ausdrücklich: Eine Person in mehreren Gruppen
  kann es trotzdem können.
- **Nicht für Agenten.** Geplant war, dass auch ein Agent des Admins die
  Liste lesen kann. Sie nennt aber Bundles und Gruppen des ganzen
  Repositorys. Ein Agent soll nie erfahren, welche Bundles etwas enthalten,
  das er nicht lesen darf. Darum ist `list_open_contradictions` nur für
  Menschen (`human_only`), wie `check_consistency`.
- **Die Begründung «schneller» stimmte nur zum Teil.** Ich hatte gesagt,
  der Editor lese beim Start jede Notiz und frage dabei die verborgenen
  Kanten ab. Das ist seit Schritt 10 (2026-11-21) nicht mehr so. Die Zeile
  kostete zuletzt eine Abfrage pro Seite der Liste und ein zusätzliches
  Lesen der Manifeste. Gemessen siehe unten.

## Verworfen

- **Verborgene Widersprüche in der Liste weiter nennen, andere Kanten
  nicht** (meine erste Empfehlung). Verworfen vom Nutzer: Die Liste ist
  zum Finden da; was man mit einem Treffer nicht tun kann, gehört in die
  geöffnete Notiz.
- **Erst beim Klick abweisen, wie bisher.** Wer nicht bestätigen kann,
  soll das sehen, bevor er klickt.
- **Die Personen oder Gruppen nennen, die beide Seiten lesen dürfen**
  (Variante a). Verrät den Leserkreis eines Bundles, das die Person nicht
  sehen darf.

## Consequences

- `find_sections` liefert `precedence[id].hidden` nicht mehr; die Zeilen
  kennen die Art `parallel`. `CatalogEdgeRow` hat Bundle und
  Geltungsbereich beider Enden.
- `note_context` liefert `contradicted_hidden` und `admin_groups`, nur wenn
  ein Abschnitt blockiert ist. Geprüft werden nur Abschnitte, für die das
  Abschnittsverzeichnis einen verborgenen Widerspruch zählt (eine Abfrage),
  oder alle aktuellen Abschnitte, wenn es nicht zählen konnte. Hinkt das
  Verzeichnis einem neuen Widerspruch hinterher, fehlt die Warnung kurz.
  Die Verweigerung beim Bestätigen gilt trotzdem.
- `search_knowledge` für Agenten bleibt, wie es war: Das Modell erfährt
  weiter, dass es einen offenen Widerspruch gibt, den es nicht sehen kann.
- Neuer Aufruf `list_open_contradictions`: 52 Werkzeuge, davon 51 für
  Menschen.
- Gemessen 2026-11-23 im Container bei 20 000 Notizen (60 018 Abschnitte),
  je dreimal, vorher und nachher: Die weggefallene Abfrage kostete rund
  15 ms je Seite der Liste (eine Abfrage weniger, auf der Startseite 15
  statt 16). Das liegt im Rauschen der Messung (Startseite vorher 240–283
  ms, nachher 255–303 ms; Wortsuche 101–141 ms und 131–168 ms). Schneller
  wird die Liste dadurch nicht spürbar; der Gewinn ist, dass sie einfacher
  ist.
- Nebenbefund derselben Messung: Die Prüf-Ansicht brauchte 445–929 ms,
  fast ganz in der Abfrage der Liste (`WITH live …`, 536 ms). Am
  2026-11-22 waren es 307–330 ms (ADR 0035). Die Ursache ist nicht
  bekannt. Die Bedingung zum Geltungsbereich aus ADR 0036 erklärt es
  wahrscheinlich nicht: Sie wird nur bei `scope = 'local'` geprüft, und im
  Testbestand ist kein Abschnitt lokal. Zwei Läufe mit gleichem Code
  streuten stärker (445–489 und 647–929 ms). In `todo.md` eingetragen.

## References

- ADR 0036, ADR 0017, ADR 0010, ADR 0011.
- `packages/mcp-server/src/operations/open-contradictions.ts`,
  `operations/contradictions.ts` (`sectionsBlockedByHidden`),
  `operations/find-sections.ts` (`precedenceOf`), `tools/notes.ts`
  (`note_context`).
- `packages/editor/src/panels/ContradictionsPanel.tsx`,
  `panels/NotePanel.tsx` (`BlockedHiddenNote`, `HiddenEdgesLine`).
- Tests: `mcp-server/test/contradictions-visible.test.ts`,
  `scope-parallel.test.ts`; `editor/test/review-block.test.tsx`,
  `contradictions-panel.test.tsx`, `precedence-lines.test.tsx`.
