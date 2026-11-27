# Entscheidungsprotokoll — Vorbereitung Meilenstein 5

Hält die Entscheidungen fest, die bei der Abarbeitung von
*«Was VOR Meilenstein 5 erledigt sein muss»* (`taflux-ms4c-uebergabe.md` §3)
getroffen werden. Zweck wie in [`arbeitsweise.md`, «Nachfragen statt raten»](arbeitsweise.md#tfx-937a6aa) und [`arbeitsweise.md`, «Kommentare im Code»](arbeitsweise.md#tfx-4917fc7): Eine Entwurfs­ent­scheidung
gehört vorgelegt und begründet, nicht im Nebenbei gebaut — und wenn sie fällt,
gehört festgehalten, **was** entschieden wurde und **warum die verworfene
Alternative verworfen wurde**, damit sie nicht in einem halben Jahr erneut
vorgeschlagen wird.

Legende: **VORGELEGT** = wartet auf Entscheidung des Betreibers · **ENTSCHIEDEN**
= gefallen, mit Datum · **UMGESETZT** = im Code, mit Testbeleg.

Ausgangsstand gemessen (Sandbox): 606 Tests grün (`knowledge-store` 231,
`retrieval` 42, `editor` 83, `mcp-server` 250), `test:leak` 92, build/typecheck/
lint sauber. Stimmt mit `taflux-ms4c-uebergabe.md` §1 überein.

---

## E1 — Wer darf einen Stapellauf fahren? (Übergabe §3.1 Punkt 1, `todo.md` §B.1)

**Status: ENTSCHIEDEN (2026-09-09) — Variante (b), eigener `bin/`-Einstiegspunkt.**

Betreiberentscheidung: (b) gewählt. Zusätzliche Vorgabe: Es wird **jetzt ein
allgemeines Script** gebaut; kundenspezifische Anforderungen werden später
kundenspezifisch angepasst.

Antworten des Betreibers auf die Unterfragen zum Migrationsmodus:

- **(i) Welche Abschnitte?** Der Stichtag ist **nicht** der Entstehungs-/Quell­
  zeitpunkt eines Dokuments (den gibt es beim Import oft gar nicht — Input hat
  vielleicht keine Abschnitte und kein Datum), sondern das **Laufdatum** als
  protokollierte Zeitgrenze zwischen Alt und Neu (Betriebshandbuch §5.2:
  «bestätigt gilt nur, was **vor** dem Stichtag existierte»). Der Lauf fasst
  daher **alle beim Lauf vorhandenen Abschnitte** an — kein Datumsfilter auf dem
  Input. *Offen bis Bau (siehe E2):* ob «alle» auch bereits von einem Menschen
  bestätigte einschliesst oder nur die ohne `classification_confirmed_at`.
  **Entschieden (2026-09-09):** Der Lauf fasst **nur Abschnitte ohne
  `classification_confirmed_at`** an — genau die, die heute aus jedem
  filternden Raum fallen. Bereits von einem Menschen bestätigte Abschnitte
  (echtes `human:`-`verified` + Anker) bleiben **unberührt**; sie mit
  `process:migration` zu überschreiben wäre ein Rückschritt von einer starken
  auf eine schwächere Vertrauensstufe.

  *Präzisierung beim Bau (2026-09-09):* Der Selektor überspringt einen Abschnitt,
  wenn **entweder** `classification_confirmed_at` gesetzt ist **oder** er bereits
  `trust: confirmed` trägt. Grund: Ein vor 4b von einem Menschen bestätigter
  Abschnitt kann `trust: confirmed` tragen, aber (weil das Feld neu ist) **kein**
  `classification_confirmed_at`. Ihn allein am fehlenden Stempel zu erkennen und
  seine `confirmed_by`-Zuschreibung auf `process:migration` zu überschreiben wäre
  genau die Herabstufung, die diese Entscheidung ausschliesst. Migriert wird nur,
  was **weder** bestätigt **noch** stufen-bestätigt ist.
- **(ii) `classification_confirmed_at`** auf den Stichtag setzen: **JA.**
- **(iii) `verified`** als `process:migration-<datum>` zuschreiben: **JA.**
- **(iv) Anker `reviewed_body_hash`** im selben Lauf auf den heutigen Text
  setzen (= Übergabe §3.2 Punkt 7, Alt-Bestände ohne Anker): **JA.**

Damit sind Übergabe-Punkt 1 (Migrationsmodus) und Punkt 7 (Bestätigungsanker
für Alt-Bestände) **im selben `bin/`-Lauf** zu erledigen, wie in Übergabe §3.2
Punkt 7 vorgesehen.

Bau-Details, die beim Schreiben noch fallen und dann hier als E2 ff. ergänzt
werden: Modus-Auswertung (`classification_migration:` none/assume_confirmed/rule,
Betriebshandbuch §5.2), wo der Stichtag protokolliert wird, Umgang mit bereits
bestätigten Abschnitten, Testschuld `todo.md` §G «Migration eines bestehenden
Bestands in zwei Räume».

---

### Ursprüngliche Vorlage (zur Nachvollziehbarkeit belassen)

**Status vor Entscheid: VORGELEGT** — Entscheidung des Betreibers nötig, bevor der
Migrationsmodus (B.2, Übergabe-Punkt 1 zweiter Teil) gebaut werden kann.

### Warum das eine Entscheidung ist und kein Bau

`assertStateTransition` (`transitions.ts:65`) ist **ein** Engpass mit **zwei**
Akteurswerten: `Actor = "agent" | "human"` (`types.ts:268`). Der ganze
Sicherheitskern von USP 1/2 ruht darauf, dass genau diese zwei Werte existieren
und der Client seinen Akteur **nie** wählt — er wird serverseitig gesetzt
(MCP-Prozess ⇒ `agent`, Editor-Backend ⇒ `human`).

Ein Migrationslauf ist keiner von beiden: Er ist eine Maschine, die eine
*einzelne* menschliche Entscheidung vertausendfacht. Er braucht aber einen
legitimen Schreibpfad in `classification_confirmed_at` — das Feld, das ein
Agent nach den Wächtern in `transitions.ts:188` und `guards.ts` gerade **nicht**
setzen oder leeren darf. Solange nicht entschieden ist, wie dieser Pfad
aussieht, hat der Migrationsmodus keinen legitimen Weg an dieses Feld.

### Die zwei Varianten (aus `todo.md` §B.1)

**(a) Dritter Akteur `script`.** `Actor` bekommt einen dritten Wert; für `script`
ist alles setzbar (`classification`, `trust`, `classification_confirmed_at`).

- *Dafür:* direkt, leicht zu erklären.
- *Dagegen — der teure Teil:* Die Sicherheitsaussage ruht darauf, dass
  `assertStateTransition` **ein** Engpass mit **zwei** Spalten ist. Eine dritte
  Spalte heisst, **jede** bestehende Regel braucht eine dritte Antwort, und
  «`script` darf alles» ist die Antwort, die den Engpass aufhört, einer zu sein
  — eine Umgehung mit Namen. Dazu die Frage, woher der Server weiss, dass er
  `script` ist: Wäre es ein weiterer Wert von `TAFLUX_ACTOR`, hätte **jeder mit
  Prozessstart** volle Schreibmacht. Der Akteur ist heute eine serverseitige
  Grenze gerade deshalb, weil ihn niemand von aussen wählen kann; ein dritter,
  allmächtiger Wert höhlt das aus.

**(b) Kein neuer Akteur, sondern ein eigener Einstiegspunkt.** Der
Migrationslauf ist kein MCP-Werkzeug, sondern ein `bin/`-Programm neben dem
vorhandenen `export-okf.ts`, das der Betreiber bewusst startet.

- Das Gefährliche am Stapellauf ist nicht die *Berechtigung*, sondern die
  *Zuschreibung*: Der Bestand darf hinterher nicht behaupten, ein Mensch habe
  4'000 Abschnitte einzeln geprüft.
- Dafür gibt es die Konvention bereits: OKF §7 kennt `process:<id>` als Aktor
  **neben** `human:<id>`, und §5.3 leitet aus dem Präfix selbstständig eine
  niedrigere Vertrauensstufe ab. Der Lauf schriebe mit
  `process:migration-<datum>`, der Export gibt es weiter, und **niemand lügt**.

### Was der Code heute schon hergibt (gemessen, nicht vermutet)

- `assertActor` (`bundles.ts:326`) akzeptiert `process:<id>` **bereits** als
  gültigen OKF-Aktor — Regex `^(human|process):[^\s:]+$`. Variante (b) braucht
  hier nichts Neues.
- Der OKF-Export (`okf-export.ts`) schreibt `verified[].by` aus dem `operator`
  und leitet die Stufe aus dem `human:`-Präfix ab; ein `process:`-Eintrag bekäme
  automatisch die niedrigere Stufe (`okf-export.ts:22,28,110–174`).
- `export-okf.ts` (`packages/mcp-server/src/bin/`) ist ein fertiges Vorbild für
  ein `bin/`-Programm, das den Baum liest und ausserhalb des Schreibpfads wirkt.
- Der Kommentar in `repo-config.ts:31` nennt noch `migrate_bundle`, obwohl das
  Tool in 4c entfernt wurde (Doku-Rest im Kommentar, kein Code) → siehe
  Nebenbefund NB1.

### Empfehlung

**(b).** Die Bulk-Macht wohnt dann in einem Programm, das jemand startet, statt
in einer Vollmacht, die ein langlebiger Dienst dauerhaft trägt. Sie lässt den
Zwei-Spalten-Engpass unangetastet — die Eigenschaft, auf der die ganze
Sicherheitsargumentation ruht — und nutzt eine Zuschreibungs-Konvention
(`process:<id>`), die Code und Format schon kennen. Der Preis von (a) ist nicht
Bauaufwand, sondern der Verlust genau der Eigenschaft, die verkauft wird.

Das deckt sich mit der Empfehlung in `todo.md` §B.1 und mit [`arbeitsweise.md`, «Sicherheitskritische Stellen»](arbeitsweise.md#tfx-4f13e81)
(«eine dritte Spalte einzuziehen ist eine Entwurfsentscheidung, keine
Erweiterung»).

**Offene Unterfrage für den Betreiber**, falls (b): Der Migrationsmodus
(Betriebshandbuch §5.2) sieht `assume_confirmed` **mit Stichtag** vor. Zu
bestätigen ist, dass der `bin/`-Lauf (i) nur Abschnitte **vor** dem Stichtag
anfasst, (ii) `classification_confirmed_at` auf den Stichtag setzt, (iii) für
`verified` `process:migration-<datum>` zuschreibt statt des `human:`-Operators,
und (iv) den Anker (`reviewed_body_hash`, Übergabe §3.2 Punkt 7) im selben Lauf
auf den heutigen Text setzt.

---

## E2 — Wie wird die Migration im OKF-Export zugeschrieben? (Bau von E1, Punkt 1+7)

**Status: ENTSCHIEDEN (2026-09-09) — Weg (E2-b).** Betreiber bestätigt: (1) Weg
(b), (2) Feldname `confirmed_by`, (3) migrierte Abschnitte stehen auf
`trust: confirmed` mit `process:`-Zuschreibung (ehrliche Entsprechung von
`assume_confirmed`, Betriebshandbuch §5.2).

Bauumfang daraus:
1. Neues optionales Sidecar-Feld `confirmed_by` (OKF-Aktor-String), Parser +
   Serializer + Typ.
2. `rollUpForExport`: nimmt `confirmed_by` je Abschnitt als `verified[].by`,
   Default = Repo-`operator`. Bei gemischten Zuschreibungen: je Aktor getrennt,
   die konservative Faltung (ältestes Datum, alle confirmed) bleibt.
3. Commit-Tor / `computeAggregate`: `confirmed_by` verändert die
   Frontmatter-Rolle nicht (es ist eine Export-Zuschreibung), aber die
   Signatur-/Aggregat-Prüfung darf nicht brechen — verifizieren.
4. `bin/`-Stapellauf-Script (Variante E1-b): `process:migration-<datum>`.

**Status vorher: VORGELEGT** — echte Weiche, gemessen im Code.

### Der Befund (gemessen)

Der Konzepttext (Übergabe §3.1, `todo.md` §B.1) sagt: Der Migrationslauf schreibt
`verified` als `process:migration-<datum>`, damit «niemand lügt». Im Code steht
`verified[].by` aber **nicht** in der Sidecar — es wird zur **Exportzeit** von
`rollUpForExport(states, operator, bodies)` erzeugt, und `operator` ist der
**eine** Repo-Operator aus `schema/repo.md` (immer der `human:<id>`).
`verified` wird zudem nur geschrieben, wenn **jeder** Abschnitt der Datei
`trust: confirmed` ist (`okf-export.ts:158–176`).

Folge: Setzt die Migration einfach `trust: confirmed` (+ `classification_confirmed_at`
+ `last_reviewed` + Anker) wie der menschliche Pfad, dann schreibt der Export das
`verified` dem **menschlichen** Operator zu — also genau die Behauptung «ein
Mensch hat 4'000 Abschnitte geprüft», die der Migrationsakteur vermeiden soll. Es
gibt heute **keinen** Ort, an dem ein Abschnitt eine `process:`-Zuschreibung
trägt, und keinen Export-Zweig, der sie beachtet.

### Was daraus für die Migration folgt — drei Wege

**(E2-a) Migration setzt `trust: confirmed` wie der Mensch, ohne neue Export-Mechanik.**
Einfachster Bau. *Aber* der Export schriebe die Bulk-Bestätigung dem
`human:`-Operator zu — die verbotene Lüge. **Verworfen**, widerspricht der
Begründung von E1(b) direkt.

**(E2-b) Neue, kleine Mechanik: per-Abschnitt-Zuschreibung.** Ein neues,
optionales Sidecar-Feld (Arbeitsname `confirmed_by`, OKF-Aktor-String, default
= Repo-`operator`). `rollUpForExport` nimmt es je Abschnitt statt des pauschalen
`operator`; fehlt es, gilt weiter der `operator`. Die Migration schreibt
`confirmed_by: process:migration-<datum>`. §5.3 des Formats leitet aus dem
`process:`-Präfix automatisch die niedrigere Stufe ab — kein Sonder-Export-Zweig
nötig, nur die Quelle des `by`. *Kosten:* ein neues Feld + geänderte
`rollUpForExport`-Signatur (durch `assertAggregateMatches` am Commit-Tor, vgl.
`todo.md` §C1 «Signaturänderung»). *Nutzen:* die Zuschreibung ist ehrlich und
portabel, genau wie der Konzepttext sie beschreibt; zugleich Vorarbeit für
Meilenstein 6 (`process:taflux-renewal` **neben** `human:` — Konzept
«`verified`: nur die oberste Stufe», §675ff.).

**(E2-c) Migration lässt `trust: unconfirmed` und setzt nur
`classification_confirmed_at` + Anker.** Dann entsteht **kein** `verified`
(ehrlich: niemand hat bestätigt), aber der Abschnitt erfüllt Fail-closed-
Bedingung 2 (Stufe menschlich/prozessual gesehen) — **nicht** aber Bedingung 3
(`trust: confirmed` oder `ai_review.status: validated`). Ergebnis: Der Abschnitt
käme **trotzdem nicht** in den Cloud-Index, weil Bedingung 3 fehlt. Das
verfehlt den Zweck der Migration (Cloud-Index am ersten Tag füllen). **Verworfen.**

### Empfehlung

**(E2-b).** Sie ist die einzige, die (i) den Cloud-Index tatsächlich füllt, (ii)
nicht lügt und (iii) den Zwei-Spalten-Engpass nicht anfasst (die Zuschreibung
ist ein Datenfeld, kein dritter Akteur). Der Mehraufwand ist ein optionales Feld
plus eine Zeile in `rollUpForExport`; die Richtung deckt sich mit der bereits im
Konzept vorgesehenen `process:`-neben-`human:`-Führung für Meilenstein 6.

*Zu bestätigen vom Betreiber:* (1) Weg (b)? (2) Feldname `confirmed_by`
akzeptabel? (3) Soll `trust` bei migrierten Abschnitten auf `confirmed` stehen
(nötig für Bedingung 3 / Cloud-Index) — mit der Lesart «bestätigt durch einen
protokollierten Prozess, nicht durch einen Menschen», sichtbar am
`process:`-Präfix im Export? Das ist die ehrliche Entsprechung von
`assume_confirmed` aus Betriebshandbuch §5.2.

---

## E3 — Migrationsmodus als CLI-Argument, nicht (noch) als Manifest-Feld

**Status: ENTSCHIEDEN beim Bau (2026-09-09), im Sinne der Betreiber-Vorgabe
«allgemeines Script jetzt, kundenspezifisch später».**

Das Konzept/Betriebshandbuch §5.2 sieht `classification_migration:` **im
`.taflux.yaml`** vor (`none`/`assume_confirmed`/`rule`). Der Manifest-Parser
kennt das Feld heute nicht (`todo.md` §B.2: «nichts gebaut»), und 4c hat das
Manifest gerade **verschlankt** (`operator`, `omission_disclosure` raus, nach
`schema/repo.md`). Ein neues Pflicht-/Optionsfeld im Manifest jetzt einzuführen
wäre mehr Schema-Bau als die erste allgemeine Fassung braucht.

**Gewählt:** Der Modus ist ein **CLI-Argument** des `bin/`-Laufs
(`--mode assume_confirmed`, Default `none` = nichts tun ausser Bericht). Das
hält die erste Fassung allgemein und ohne Manifest-Schemaänderung; ein Kunde,
der die Policy dauerhaft je Bundle im Manifest halten will, bekommt das
`classification_migration:`-Feld dann kundenspezifisch — die CLI kann es später
lesen, ohne dass sich ihr Verhalten ändert. `rule` ist bewusst **nicht** in der
allgemeinen Fassung (kundenspezifisches, deterministisches Regelwerk je §5.2);
die CLI lehnt `--mode rule` mit Hinweis ab, statt eine halbe Regel-Engine zu
bauen.

*Konsequenz für `todo.md` §B.2:* Richtung umgesetzt (`assume_confirmed` mit
Stichtag), Manifest-Feld bleibt offen und ist als solches vermerkt.

---

## E5 — Schreibender Cloud-Endpunkt: Integrität (Übergabe §3.1 Punkt 2)

**Status: ENTSCHIEDEN (2026-09-09) — Variante (E5-a), Vollausbau, als eigener
Meilenstein geplant.** Betreiber wählte (a) gegen (b) Riegel-jetzt und (c)
Nur-Doku.

*Der Befund:* Ein Schreiber in einem gefilterten Raum kann einen Abschnitt
überschreiben, den er nicht sieht — die Vertraulichkeit hält, die Integrität
nicht. Ein blind geschriebener `unconfirmed`-Abschnitt mit Prompt-Injektion
erreicht den vertrauenswürdigen Leser über die Wissensbasis als Transportweg
(Konzept §«Der eigentliche Angriff»).

*Die Lösung (Konzept, entschieden):* Nur-Schreib-Endpunkt + Quarantäne als
Vorgabezustand des Blind-Schreibens; drei Editor-Ausgänge (Befreien/Commit/
Verfall), Frist, Kontingent.

*Warum (a):* Der Übergabe-Auftrag «nicht in Betrieb nehmen, bevor geklärt» wird
im Sinne des Systems erfüllt, wenn der gefährliche Zustand **nicht erreichbar**
ist statt nur verboten (Schutz durch Abwesenheit, wie beim gefilterten Index).
(b) und (c) verworfen: (c) verlässt sich auf eine Betriebsregel statt auf einen
Mechanismus (überall sonst abgelehnt); (b) ist der empfohlene *Zwischenzustand*,
falls in Etappen geliefert wird, aber nicht das Ziel.

*Messbefund beim Planen:* Die **Endpunkt-Profil-Hälfte ist schon gebaut** —
`PROFILES.write_only`, der Profil-Gate `write_only && reads → false`
(`tool-registry.ts:320`) und die CI-Zusicherung «reading tools under the writing
profile is empty» (`m4b-profiles.test.ts:54`). E5-a ist im Kern die
**Quarantäne-Mechanik** (Zustand, Editor-Übergang, Frist, Kontingent), nicht das
Profil. Der Quarantäne-*Zustand* fehlt (`Trust` hat nur
`unconfirmed|confirmed|blocked`), ebenso Token/Editor-URL, Frist und Kontingent.
Auch die PII-Quarantäne ist nur in Kommentaren erwähnt, nicht gebaut — der Name
«quarantine» ist frei, aber gegen `blocked` und PII-Quarantäne abzugrenzen.

*Vollständiger Plan:* `taflux-ms5-e5-uebergabe.md` (Bauplan §3, offene
Entwurfsentscheidungen §4 — insbesondere E5.1: Quarantäne als `trust`-Wert vs.
orthogonales Feld; Planer-Empfehlung: orthogonales Feld, damit `trust` nicht die
«eine Spalte mehr»-Falle aus E1 wiederholt). Die Implementierung startet im neuen
Chat.

---

## Nebenbefunde (nicht Teil der Aufgabenliste, aber notiert nach [`arbeitsweise.md`, «Erst im Code nachsehen, dann behaupten»](arbeitsweise.md#tfx-271c6e8))

- **E4 — `create_bundle` und der Zielordner mit Bestand (Übergabe §3.1 Punkt 5).
  Status: ENTSCHIEDEN (5-a) + Messbefund: die Prüfung existiert bereits.**

  Betreiberentscheidung: **(5-a) ablehnen mit Hinweis auf `git mv`**, nicht (5-b)
  Kanten mitziehen (ein Werkzeug, das fremde Sidecars umschreibt, wurde bewusst
  verworfen).

  *Messbefund beim Bau ([`arbeitsweise.md`, «Erst im Code nachsehen, dann behaupten»](arbeitsweise.md#tfx-271c6e8) und [`arbeitsweise.md`, «Umgang mit Tests»](arbeitsweise.md#tfx-277dd97)):* Der Fall, den Punkt 5
  beschreibt — ein Ordner mit Notizen, die schon eine `bundle_id` tragen, wird
  zum Bundle und verwaist die Kanten auf die alte Id — ist **bereits
  vollständig abgefangen**, nur unter anderem Namen. Eine Notiz «gehört» einem
  Bundle genau dann, wenn dieses ein **umschliessendes** Verzeichnis ist
  (`bundlePathOf` = nächster Vorfahre mit Manifest). Ein `create_bundle` an oder
  um eine solche Notiz herum erzeugt deshalb immer einen `nestingConflicts`-
  Treffer (die Wurzel/der Vorfahre umschliesst den Kandidaten, oder der Kandidat
  den Vorfahren) und wird von der «bundles do not nest»-Prüfung verweigert,
  **bevor** ein neues Manifest geschrieben wird. Der einzige nicht genestete
  Fall ist ein Ordner mit **bundle-losen** Notizen — und das ist die
  *beabsichtigte* Kernoperation («a folder holding notes becomes a bundle»,
  getestet), die gerade **nicht** abgelehnt werden darf, weil bundle-lose
  Abschnitte keine alte Id haben, die verwaisen könnte.

  Ein erster, breiter Guard (jede Notiz im Ziel ablehnen) brach 20 Tests, ein
  zweiter, verengter (nur Notizen mit bestehendem Bundle) war exakt vom
  Nesting-Guard verdeckt — dieselbe Redundanz wie bei NB1. Er wurde deshalb
  **wieder entfernt**. Was Punkt 5 verlangt, leistet der Nesting-Guard; was
  fehlte, war der **richtige Hinweis** in seiner Meldung, und der ist da: die
  nesting-Meldung des Root-Falls nennt jetzt `git mv` → `create_bundle` (NB1).

  *Konsequenz:* Kein neuer Code für Punkt 5. Ein Test hält die Ablehnung samt
  `git mv`-Hinweis und die Abwesenheit von `migrate_bundle` fest, damit die
  Deckung nicht unbemerkt verschwindet (das ist die «es gibt keine Prüfung
  dafür»-Falle aus Übergabe §4, hier in umgekehrter Richtung: die Prüfung heisst
  nur anders).



- **NB1: Toter Verweis auf `migrate_bundle`. Status: VORGELEGT (Vorschlag steht).**

  *Befund.* `repoRootBundleWarning` (`bundles.ts:715`) feuert, wenn die
  Repo-Wurzel ein `.taflux.yaml` trägt (der verbotene «Repo ist selbst Bundle»-
  Zustand). Der Funktionstext selbst nennt `migrate_bundle` **nicht**. Aber der
  Schreibpfad `createBundleOp` (`operations.ts:2914`) umschliesst den Warntext
  mit einem Zusatz, der als **ersten** Ausweg `migrate_bundle` empfiehlt — ein
  Tool, das es seit 4c nicht mehr gibt. Der Lesepfad `list_bundles`
  (`operations.ts:2836`) nutzt nur den sauberen Funktionstext.

  *Bedeutung des Entfernens.* Rein Text, kein Kontrollfluss. Der Betreiber im
  Fehlerfall bekommt heute als ersten Rat ein nicht existierendes Kommando; der
  **zweite** genannte Weg («move the root manifest into a folder of its own»)
  ist genau der, den README §«Taking an existing tree into use» als einzigen
  dokumentiert (`git mv`, dann `create_bundle`). Der Fehler ist nicht kaputt,
  sondern veraltet.

  *Vorschlag.* Den toten ersten Ausweg streichen, den verbliebenen konkret auf
  den dokumentierten Weg zeigen lassen, README-konform:

      ${rootBundle} Move the root manifest into a folder of its own with
      `git mv`, then run `create_bundle` to name it. (See the README,
      "Taking an existing tree into use".)

  Plus: Kommentar-Rest `repo-config.ts:31` («`migrate_bundle` derives a folder
  name from this») auf `create_bundle` umschreiben. Kein Verhaltenswechsel, aber
  ein Test, der den neuen Wortlaut bzw. die Abwesenheit von «migrate_bundle»
  festhält, damit der tote Verweis nicht zurückkehrt.

  *Status: FREIGEGEBEN (2026-09-09), umzusetzen.* Als eigener, abgeschlossener
  Schritt vor dem Stapellauf-Script.

  *Messbefund beim Bau (Wegwerf-Test, [`arbeitsweise.md`, «Erst im Code nachsehen, dann behaupten»](arbeitsweise.md#tfx-271c6e8)):* Die
  `repoRootBundleWarning`-Prüfung in `createBundleOp` (`operations.ts:2911`) ist
  **unerreichbar**. Ein Root-Manifest (`""`) erzeugt für **jeden** gültigen
  Kandidaten einen `nestingConflicts`-Treffer (die Wurzel enthält alles), der
  vorher in Zeile 2900–2909 mit der «do not nest»-Meldung wirft; `ns === ""`
  wird noch früher abgefangen. Die `migrate_bundle`-Meldung konnte also im
  `create_bundle`-Pfad nie erscheinen. Gemessen für `bundles/neu`, `a`,
  `x/y/z` — je 1 Nesting-Konflikt.

  *UMGESETZT (2026-09-09).* `operations.ts`: `create_bundle`-Meldungen
  korrigiert (nesting-Meldung fallgerecht mit `git mv`-Rat für den Root-Fall;
  der unerreichbare `repoRootBundleWarning`-Rückfall behält korrigierten Rat +
  Kommentar zur Unerreichbarkeit). `repo-config.ts`-Kommentar auf `create_bundle`
  umgeschrieben. Test in `m4-namespaces.test.ts` erweitert: weist `git mv` +
  `create_bundle` nach und `migrate_bundle`-Abwesenheit. Suite grün (42/42).

  *Gewählter Weg: (A) statt Löschen.* [`arbeitsweise.md`, «Umgang mit Tests»](arbeitsweise.md#tfx-277dd97) warnt ausdrücklich
  davor, tote Wächter zu löschen — sie fangen den Tag, an dem jemand einen Pfad
  hinzufügt, und «ein untesteter toter Wächter verschwindet beim nächsten
  Aufräumen». Deshalb: (1) den falschen Rat (`migrate_bundle`) durch die
  README-konforme `git mv` → `create_bundle`-Anleitung ersetzen, (2) per
  Kommentar festhalten, dass die Prüfung heute hinter `nestingConflicts` liegt
  und der Rückfall für einen künftigen Umbau ist, (3) einen Test, der den neuen
  Wortlaut über den **erreichbaren** Pfad (die `nestingConflicts`-Meldung, die
  bei Root-Manifest real feuert) sowie die Abwesenheit von «migrate_bundle»
  festhält. Die `nestingConflicts`-Meldung nennt bisher keinen `git mv`-Weg für
  den Root-Fall; da sie der real erreichte Pfad ist, bekommt sie den Hinweis.
