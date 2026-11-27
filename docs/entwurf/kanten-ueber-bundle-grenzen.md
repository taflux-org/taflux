# Entwurf: Kanten und Ausnahmen über Bundle-Grenzen

**Stand:** Vorgelegt 2026-11-26. Alle Punkte entschieden: Teile A und B
im Gespräch, die 15 Punkte in §10 am selben Tag nach Empfehlung. Entscheide
in [ADR 0046](../adr/0046-kanten-ueber-bundle-grenzen-nennen-schreiben-bestaetigen.md)
(Teile A bis D) und
[ADR 0047](../adr/0047-ausnahme-ueber-bundle-grenzen-antrag-und-genehmigung.md)
(Teil E). Gebaut am 2026-11-26: Teile A, B, C1 bis C4, D1 bis D3. Offen:
C5 und Teil E (§13). Anlass: `docs/uebergabe/todo.md`,
«Top 10 dringend», Punkte 2 und 3, und Abschnitt X. Im Gespräch kam eine
grössere Frage dazu: Wie entsteht eine Ausnahme von einer Regel, wenn
niemand beide Seiten lesen darf?

<a id="tfx-c424b70"></a>
## Eingänge aus anderen Entscheiden

- [ADR 0010](../adr/0010-leserkreis-an-der-werkzeuggrenze.md): Der
  Leserkreis wird an der Werkzeuggrenze geprüft. Teil E schafft die
  einzige gewollte Stelle, an der der Server einer Person Text aus einem
  Bundle zeigt, das sie nicht lesen darf (§8.2).
- [ADR 0014](../adr/0014-rollen-je-bundle.md): Rollen je Bundle
  (`readers`, `maintainers`, `confirmers`). Ohne Anmeldung prüft der
  Server keine Rollen (Punkt 7).
- [ADR 0017](../adr/0017-keine-includes-kanten-ueber-bundle-grenzen.md):
  Kanten dürfen in jedes Bundle zeigen; eine unlesbare Seite wird gezählt,
  nicht genannt.
- [ADR 0018](../adr/0018-kante-verfeinert-ausnahme-nur-aus-widerspruch.md):
  «ausnahme_von» entsteht nur beim Auflösen eines Widerspruchs. Teil E fügt
  einen zweiten Weg hinzu (§8).
- [ADR 0019](../adr/0019-schreiben-im-team-direkt-auf-main.md), Punkt 6
  (Schalter `four_eyes` je Bundle), und
  [ADR 0020](../adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md)
  (`last_change`, `sectionFingerprint`).
- [ADR 0036](../adr/0036-widersprueche-ueber-bundle-grenzen.md): Eine
  Verweigerung nennt nichts aus einem unlesbaren Bundle; `scope`
  (`local`, `shared`). Die beiden Punkte unter «Out of Scope» sind die
  Teile A bis C hier.
- [ADR 0044](../adr/0044-jede-relation-hat-eine-gegenrichtung.md): Die
  Gegenrichtung einer Kante ist nur ein Name. Gespeichert wird die Kante
  einmal, beim Besitzer.
- [`vorrang.md`](vorrang.md): §3 (Zustände eines Paares, «Verbindliche
  Regeln»), [§5](vorrang.md#tfx-b0d34e4) (was der Agent erfährt: wer die
  Ausnahme nicht lesen darf, erfährt nichts von ihr, auch nicht ihre
  Existenz).

<a id="tfx-9b6c74a"></a>
## 1. Worum es geht

Drei Probleme, die zusammenhängen:

1. **Ein Leck beim Nennen.** Verschieben und Ablösen einer Notiz nennen
   Pfade von Dateien, die die Person nicht lesen darf.
2. **Schreiben ohne Recht.** Bestätigt eine Person einen Abschnitt,
   schreibt der Server in andere Dateien, auch in solche, die sie nicht
   lesen darf. Verschiebt sie eine Notiz, schreibt der Server Links in
   solchen Dateien um und beendet dort Bestätigungen.
3. **«Bestätigt» ohne Prüfung.** Eine Kante gilt heute als bestätigt,
   sobald beide Abschnitte bestätigt sind. Die zwei Bestätigungen können
   von zwei Personen stammen, die je nur ein Ende gesehen haben. Und eine
   Ausnahme von einer Regel über Leserkreise hinweg kommt in der Praxis
   nicht zustande (§8).

<a id="tfx-de5d2b6"></a>
## 2. Begriffe in diesem Entwurf

- **Besitzer** einer Kante: der Abschnitt, in dessen Zeile im Kopf der
  Datei die Kante gespeichert ist. **Ziel**: der Abschnitt, auf den sie
  zeigt. Die **Gegenrichtung** (ADR 0044) ist nur der Name, unter dem die
  Kante am Ziel angezeigt wird; am Ziel wird nichts gespeichert.
- **P**: die Person, die handelt. **R**: eine Datei, die P nicht lesen
  darf. **S**: ein Abschnitt im Projekt, **T**: eine Regel in einem
  anderen Bundle.
- **Guard**: eine Prüfung vor dem Schreiben, die einen Aufruf ablehnt. Sie
  steht als eigener Schritt vor der Funktion, die schreibt
  ([`arbeitsweise.md`](../arbeitsweise.md#tfx-277dd97), Umgang mit Tests).
- **Fail-closed**: im Zweifel ablehnen, oder: im Zweifel gilt die Regel.

<a id="tfx-06efa36"></a>
## 3. Grundsätze

1. **Nennen.** Eine Meldung oder ein Ergebnis nennt nichts aus einem
   Bundle, das die fragende Person nicht lesen darf. Solche Stellen werden
   gezählt (wie ADR 0017 und ADR 0036).
2. **Schreiben.** Eine Handlung schreibt nur in Dateien, in denen die
   Person die Rolle `maintainer` hat. Ohne Anmeldung gibt es keine Rollen;
   dann gilt nur der Leserkreis. Die einzige Ausnahme ist die Genehmigung
   einer Ausnahme (§8.3): Sie wird beim Besitzer gespeichert.
3. **Bestätigen.** «Bestätigt» an einer Kante heisst: Ein Mensch, der
   beide Enden lesen darf und beim Besitzer `confirmer` ist, hat sie
   bestätigt.
4. **Ablehnen statt still entfernen.** Ein Guard lehnt mit einer Kennung
   (für den Editor) und einem Satz ab, der sagt, was stattdessen zu tun
   ist. Er entfernt nie still etwas, das der Aufrufer schreiben wollte.

<a id="tfx-db682d2"></a>
## 4. Teil A: Unlesbare Stellen zählen statt nennen (entschieden)

Entschieden 2026-11-26: Lesbare Stellen werden genannt, unlesbare
gezählt.

**Heute.**

- `file_note` lehnt das Verschieben mit `file_referenced` ab und nennt bis
  zu drei verweisende Stellen als `pfad#abschnitts-id`, ohne Prüfung des
  Leserkreises (`packages/mcp-server/src/operations/inbox.ts`, Zeilen
  287–304). Der Editor zeigt die Meldung an
  (`packages/editor/src/panels/MoveNote.tsx`, Zeile 167).
- `supersede_note` gibt `kept` und `reopened` mit vollen Pfaden zurück
  (`operations/supersede-note.ts`, Zeilen 430–433), `file_note` gibt
  `reopened` zurück (`inbox.ts`, Zeile 408). Der Editor zeigt nur die
  Zahl, ein Agent bekommt die Pfade.

**Neu.**

- Eine Hilfsfunktion teilt eine Liste von Stellen in lesbare und
  unlesbare, mit `mayReadForRefusal`
  (`operations/contradictions.ts`, Zeile 74).
- Die Ablehnung bekommt drei Kennungen, je nachdem, was die Person sehen
  darf. Jede hat ihren eigenen Text in allen vier Sprachen, ohne
  Verzweigung im Text ([`arbeitsweise.md`](../arbeitsweise.md#tfx-ddfffe9)):
  - `file_referenced`: alle Stellen lesbar (wie heute);
  - `file_referenced_partly_hidden`: lesbare Stellen genannt, dazu die
    Zahl der übrigen (`hidden`);
  - `file_referenced_hidden`: nur die Zahl.
- `supersede_note` gibt in `kept` nur lesbare Stellen zurück, dazu neu
  `kept_hidden` (Zahl). Nach Teil B entsteht `reopened` nur noch in
  Dateien, die die Person ändern darf; ein Feld `reopened_hidden` braucht
  es darum nicht.
- Der Editor zeigt die Summe aus genannten und gezählten Stellen.

<a id="tfx-a031d5c"></a>
## 5. Teil B: Verschieben und Ablösen schreiben nicht in fremde Dateien (entschieden)

Entschieden 2026-11-26.

**Heute.** Beim Verschieben schreibt der Server Links und Kanten in allen
verweisenden Dateien auf die neue Adresse um (`retargetIncoming`,
`inbox.ts` ab Zeile 425). Er prüft nur, ob die Leser dieser Dateien dem
neuen Ort folgen können (`everyReaderCanFollow`), nicht, ob P die Datei
ändern darf. Weil eine Bestätigung am genauen Text hängt, endet dadurch
die Bestätigung der umgeschriebenen Abschnitte (`inbox.ts`, Zeilen
538–545). P schickt so Abschnitte zurück in die Prüfung, die P nicht
lesen darf.

**Neu.**

- `retargetIncoming` behandelt eine verweisende Datei, die P nicht ändern
  darf, wie eine Datei, deren Leser nicht folgen können: Sie wird nicht
  geschrieben, die Stelle kommt in `blocked`.
- «Nicht ändern darf» heisst: P hat dort nicht die Rolle `maintainer`
  (Grundsatz 2; offen als Entscheid 1 in §10). Ohne Anmeldung: P darf die
  Datei nicht lesen.
- `file_note` lehnt dann ab (Teil A) und schlägt das Ablösen vor.
  `supersede_note` lässt diese Verweise auf der alten Notiz (`kept`). Die
  alte Notiz bleibt stehen, abgelöst oder als Platzhalter, die Verweise
  bleiben gültig.
- Der Text der Ablehnung nennt beide Gründe in einem Satz: «… Stellen,
  die dieses Verschieben nicht umschreiben kann (ihre Leser könnten nicht
  folgen, oder du darfst sie nicht ändern)».

<a id="tfx-cb5d03b"></a>
## 6. Teil C: Wer eine Kante bestätigt

**Heute.**

- Setzt ein Mensch eine Kante, ist sie sofort `confirmed`; setzt sie ein
  Agent, ist sie `proposed` (`operations/relations.ts`, Zeile 292). Dafür
  braucht es die Rolle `maintainer` beim Besitzer
  (`mcp-server/src/roles.ts`, Zeile 158), nicht `confirmer`.
- Bestätigt jemand einen Abschnitt, werden seine vorgeschlagenen Kanten
  bestätigt, wenn das Ziel bestätigt ist (`settleEdgesOnReview`,
  `knowledge-store/src/relations.ts`, Zeilen 304–325). Dafür liest der
  Server den Zustand des Ziels, auch in Bundles, die die Person nicht
  lesen darf (`operations/section-state.ts`, Zeilen 290–307).
- Umgekehrt werden vorgeschlagene Kanten anderer Abschnitte, die auf den
  bestätigten Abschnitt zeigen, bestätigt und deren Dateien geschrieben,
  ohne Prüfung von Leserkreis und Rolle (`settleIncomingProposals`,
  `section-state.ts`, Aufruf Zeile 331, Funktion ab Zeile 382).
- Ein bestätigter Abschnitt mit vorgeschlagener Kante erscheint nicht in
  der Prüfliste (`reviewItemOf`, `review-queue.ts`, Zeilen 170–172).

**Neu.**

- **C1, eigene Kanten.** Beim Bestätigen von T werden nur die Kanten von T
  bestätigt, deren Ziel P lesen darf und bestätigt ist. Den Zustand eines
  unlesbaren Ziels liest der Server nicht mehr.
- **C2, eingehende Kanten.** `settleIncomingProposals` bestätigt nur
  Kanten in Dateien, in denen P `confirmer` ist und die P lesen darf. In
  andere Dateien schreibt der Server nichts.
- **C3, Kante setzen.** Setzt ein Mensch eine Kante, ist sie nur dann
  sofort `confirmed`, wenn er beim Besitzer `confirmer` ist. Sonst
  entsteht sie als Vorschlag. Ohne Anmeldung: wie heute.
- **C4, Kante bestätigen.** Ein Vorschlag wird bestätigt, indem ein Mensch
  dieselbe Kante mit `set_relation` setzt; das geht schon heute
  (`knowledge-store/src/relations.ts`, Zeilen 188–189). Neu verlangt der
  Server dafür C3. Im Editor bekommt eine vorgeschlagene Kante unter
  «Zusammenhang» den Knopf «Verknüpfung bestätigen».
- **C5, Prüfliste.** Eine neue Gruppe «Verknüpfungen zu bestätigen»:
  je vorgeschlagene Kante ein Eintrag, sichtbar nur für Personen, die beim
  Besitzer `confirmer` sind und das Ziel lesen dürfen. Die Abfrage geht
  über `catalog.links` (Spalte `state`).
- Kanten, die nach der alten Regel bestätigt wurden, bleiben bestätigt.
  Der OKF-Export gibt den Zustand der Kanten aus
  (`knowledge-store/src/okf-export.ts`, Zeile 267). Das hält der ADR fest.

Verworfen (2026-11-26): vorgeschlagene Kanten löschen, wenn die
Schnittmenge der Leser leer ist. Der Server kennt mit Anmeldung nur
Gruppen, keine Personen; er würde gültige Vorschläge löschen. Dasselbe
Argument steht in ADR 0036 unter «Considered Options».

<a id="tfx-4062a47"></a>
## 7. Teil D: Welche Kanten entstehen dürfen (Guards)

- **D1, Guard nach Scope.** Zwischen zwei Abschnitten in verschiedenen
  Bundles, die beide `local` gelten (`ruleScopeOf`), lehnt `set_relation`
  jede Kante ab, deren Rolle etwas über Geltung sagt: `contradiction`
  (heute schon, `contradiction_between_local`, `operations/relations.ts`,
  Zeilen 265–278), neu auch `exception`, `refinement` und `supersedes`.
  Neue Kennung `relation_between_local` mit der Rolle als Parameter.
  Begriffe ohne Rolle bleiben erlaubt.
- **D2, Guard nach Person.** Schlägt ein Agent im Auftrag einer
  angemeldeten Person eine Kante vor, muss diese Person beim Besitzer
  `confirmer` sein. Geprüft wird nur die Seite des Besitzers; dass die
  Person das Ziel lesen darf, prüft der Server schon heute. Ohne Anmeldung
  keine Prüfung. Neue Kennung `relation_unconfirmable`; der Text sagt dem
  Agenten, dass die Person die Kante nicht bestätigen könnte und dass er
  den Zusammenhang im Text nennen oder eine Person mit dieser Rolle fragen
  soll.
- **D3, Hinweis nach `create_section`.** `staleness_proposal` schlägt dem
  Agenten vor, einen ähnlichen Abschnitt als abgelöst zu markieren
  (`operations/create-section.ts`, Zeilen 84–117 und 634–647). Er nennt
  neu nur Abschnitte, zu denen eine Kante `supersedes` D1 und D2 bestehen
  würde. Sonst lädt das System den Agenten zu einem Aufruf ein, den der
  nächste Schritt ablehnt.
- Die Liste «Ähnlich (Index)» im Editor ist nicht betroffen: Sie liest nur,
  gefiltert nach Leserkreis, und setzt keine Kante
  (`editor/src/panels/RelationsPanel.tsx`, Zeilen 173–184 und 481–498).
- D1 und D2 stehen in einer eigenen Funktion vor dem Schreiben, die
  `set_relation` und D3 gemeinsam aufrufen.

<a id="tfx-6c8d63f"></a>
## 8. Teil E: Ausnahme über Bundle-Grenzen mit Antrag und Genehmigung

**Das Problem.** Eine Ausnahme entsteht heute nur beim Auflösen eines
Widerspruchs (ADR 0018). `resolve_contradiction` verlangt `maintainer`
und `confirmer` in beiden Bundles und das Recht, beide Abschnitte zu
lesen (`roles.ts`, Zeilen 185–189). Beispiel: Ein Projekt will eine
Ausnahme von einer Firmenregel, die alle lesen, die aber nur
Sicherheitsbeauftragte pflegen; diese sehen das Projekt nicht. Niemand
erfüllt die Bedingungen. Schon der erste Schritt schadet: Ein
Widerspruch auf die Regel blockiert ihre Bestätigung für alle (ADR 0036,
Entscheid 1).

Die Ursache sind drei Kopplungen: Rechte gelten je Bundle, nicht je
Abschnitt; der Ort eines Textes bestimmt zugleich, wer ihn liest und wo
er gilt; die Ausnahme ist eine Kante beim Projekt, das Urteil gehört zur
Regel.

**Entschieden (Nutzer, 2026-11-26):**

- Die Verantwortlichen der Regel müssen den **Text** der Ausnahme sehen;
  der eine Abschnitt genügt.
- Ändert sich der Text der Ausnahme oder der Regel, wird die Genehmigung
  zurückgezogen.
- Jeder `confirmer` des Projekts darf einen Abschnitt dafür nach aussen
  geben.
- Verfahren in zwei Schritten: Antrag mit Hash, Genehmigung mit
  demselben Hash.

<a id="tfx-d3c7f81"></a>
### 8.1 Antrag

Neues Werkzeug `request_exception`, nur für Menschen, nur aus dem Editor
(`human_only` in der Tabelle der Werkzeuge).

- **Eingaben:** Besitzer S (`file`, `section_id`), Ziel T (`target`),
  Begründung (`note`, eine Zeile, Pflicht).
- **Bedingungen:** Eine angemeldete Person, wie beim Bestätigen
  (`confirmingPerson`, `operations/section-state.ts`, Zeile 100; ohne
  Anmeldung Ablehnung `confirm_needs_sign_in`). S und T liegen in
  verschiedenen Bundles. P ist beim
  Besitzer `maintainer` und `confirmer` und darf T lesen. Beide Abschnitte
  sind gültig (`current`). Kein Kreis von Ausnahmen, keine «verfeinert»
  zwischen dem Paar (ADR 0018, Punkt 2). Klassifizierung: §10, Entscheid 10.
- **Was geschrieben wird,** in der Datei von S, ein Commit: die Kante
  `ausnahme_von` von S auf T mit dem Antrag.

```yaml
edges:
  - type: ausnahme_von
    to: bnd_…:sec-…
    state: confirmed
    note: "Fluchtweg im 2. UG: Sonderbewilligung Feuerpolizei 2026-10"
    approval:
      requested: { by: "human:…", at: "…Z", s: "sha256:…", t: "sha256:…" }
      approved:  { by: "human:…", at: "…Z", s: "sha256:…", t: "sha256:…" }
      rejected:  { by: "human:…", at: "…Z", note: "…" }
```

- `s` und `t` sind `sectionFingerprint` von S und T: Titel, Text und
  Klassifizierung (`knowledge-store/src/markdown.ts`, Zeile 361). Der
  Block `approval` wird nur vom Server geschrieben und steht in keinem
  Eingabeschema ([`arbeitsweise.md`](../arbeitsweise.md#tfx-4f13e81),
  Schnittstelle der Werkzeuge). Der Commit-Gate prüft seine Form.

<a id="tfx-344e733"></a>
### 8.2 Was die Verantwortlichen der Regel sehen

Neues Werkzeug `list_exception_requests`, nur für Menschen, nur aus dem
Editor. Es ist die einzige Stelle, an der der Server einer Person Text aus
einem Bundle zeigt, das sie nicht lesen darf. Die Tabelle der Werkzeuge
deklariert das ausdrücklich.

- **Wer:** Personen, die im Bundle von T `confirmer` sind.
- **Was:** je offener, erloschener oder abgelehnter Antrag auf einen
  Abschnitt in einem solchen Bundle: Titel und Text von S, seine
  Klassifizierung, der Name des Bundles von S, wer beantragt hat, die
  Begründung, T (Adresse und Titel), die beiden Hashes, der Zustand.
- **Nicht:** der Pfad von S, andere Abschnitte, Kanten von S, irgendetwas
  zu Anträgen auf andere Bundles.
- In der Prüfliste dieser Personen erscheint die Gruppe «Ausnahmen zu
  genehmigen» mit der Zahl und den Einträgen.
- Jede Anzeige eines Antrags wird im Audit-Log als Auslieferung an diese
  Person festgehalten (§10, Entscheid 14).
- Agenten bekommen den Text nie: Das Werkzeug ist nur für Menschen, und
  die Suche bleibt nach Leserkreis gefiltert.
- Das Abschnittsverzeichnis braucht dafür den Zustand des Antrags je
  Kante (neues Format von `catalog`, einmal neu einlesen).

<a id="tfx-adbd914"></a>
### 8.3 Genehmigung

Neues Werkzeug `decide_exception`, nur für Menschen, nur aus dem Editor.

- **Eingaben:** die Kante (S und T), `decision` (`approve` oder
  `reject`), `seen_s` und `seen_t` (die Hashes, die die Person gesehen
  hat), bei `reject` eine Begründung.
- **Bedingungen:** eine angemeldete Person (wie §8.1). P ist im Bundle
  von T `confirmer` und darf T lesen.
  `seen_s` und `seen_t` stimmen mit dem aktuellen Stand überein, sonst
  Ablehnung `exception_request_changed` (S oder T wurde inzwischen
  geändert). Dieselbe Person darf beantragen und genehmigen, ausser das
  Bundle von T verlangt vier Augen (§10, Entscheid 11).
- **Was geschrieben wird:** der Eintrag `approved` oder `rejected` im
  Block `approval` der Kante, in der Datei von S, ein Commit, mit P als
  Autor. Das ist die Ausnahme von Grundsatz 2. Begründung: Die Datei von T
  zu nehmen, verriete allen Lesern von T, dass es die Ausnahme gibt
  ([`vorrang.md`](vorrang.md#tfx-b0d34e4)); einen Ort, den nur die
  Beteiligten lesen, gibt es nicht. Geschrieben wird nur dieser eine
  Eintrag, und P hat den Abschnitt dafür gesehen.
- Eine Genehmigung lässt sich jederzeit mit `reject` zurücknehmen. P im
  Projekt zieht den Antrag zurück, indem P die Kante entfernt.

<a id="tfx-0c417e1"></a>
### 8.4 Wann die Ausnahme gilt

Der Zustand wird beim Lesen berechnet, nie gespeichert (wie `Trust`,
`knowledge-store/src/types.ts`, Zeilen 27–40):

| Zustand | Bedingung |
| --- | --- |
| beantragt | `requested`, kein `approved`, kein neueres `rejected` |
| genehmigt (gilt) | `approved` neuer als jedes `rejected`, `s` und `t` gleich den aktuellen Hashes, S und T `current` |
| erloschen | `approved` vorhanden, aber `s` oder `t` passt nicht mehr |
| abgelehnt | `rejected` neuer als `approved` |

<a id="tfx-331d651"></a>
### 8.5 Wirkung (Vorschlag zur Frage «blockiert der Antrag?»)

**Vorschlag: Nein.** Ein Antrag blockiert nichts; bis zur Genehmigung gilt
die Regel (fail-closed).

- **T** gilt unverändert und lässt sich weiter bestätigen. Ein Antrag
  zählt nicht als Widerspruch.
- **S** lässt sich im Projekt bestätigen. Ausgeliefert wird S mit einem
  Hinweis unter `precedence` ([`vorrang.md`](vorrang.md#tfx-b0d34e4)):
  - genehmigt: wie eine Ausnahme heute (`exception_to`, `wins: this`);
  - beantragt, erloschen oder abgelehnt: neue Arten
    `exception_requested`, `exception_lapsed`, `exception_rejected`, je
    mit `wins: other`. Die Regel gilt.
  - Wer S lesen darf, T aber nicht, bekommt T nur gezählt (ADR 0017).
- **Wer T liest, S aber nicht,** erfährt nichts, in keinem Zustand (wie
  heute, [`vorrang.md`](vorrang.md#tfx-b0d34e4)).
- Die Sperre der maschinellen Pflege an T (ADR 0018, Context) gilt nur für
  eine genehmigte Ausnahme.
- **Erloschen:** Im Projekt erscheint der Eintrag «Genehmigung erloschen»
  in der Prüfliste. Bei den Verantwortlichen erscheint der Antrag wieder
  unter «Ausnahmen zu genehmigen», mit dem Vermerk «geändert seit der
  Genehmigung». Einen neuen Antrag braucht es nicht.

<a id="tfx-70d98e5"></a>
### 8.6 Der bisherige Weg über `resolve_contradiction`

- Innerhalb eines Bundles: wie heute, ohne Block `approval`.
- Über Bundle-Grenzen, wenn die Person die Rollen auf beiden Seiten hat:
  wie heute, und der Server schreibt `requested` und `approved` im selben
  Commit. So gilt die Bindung an die Hashes für jede Ausnahme über
  Bundle-Grenzen.
- Ausnahmen über Bundle-Grenzen, die vor diesem Entscheid entstanden sind
  und keinen Block `approval` haben, gelten weiter (§10, Entscheid 13).

<a id="tfx-3379b2c"></a>
## 9. Was nicht dazugehört

- **Ein Projekt kann eine Firmenregel blockieren.** Wer ein Projekt pflegt
  und die Regel lesen darf, kann «widerspricht» setzen; dann lässt sich die
  Regel nicht mehr bestätigen (ADR 0036, «Consequences»). Mit Teil E
  braucht es diesen Weg für eine Ausnahme nicht mehr; ob er eingeschränkt
  wird, ist eine eigene Frage für `docs/uebergabe/todo.md`.
- **Den Zustand einer Kante beim Lesen berechnen** statt ihn zu speichern
  (Aufwand L): eigener Eintrag in `docs/uebergabe/todo.md`.
- **Unterschiede zeigen** («was hat sich seit der Genehmigung geändert»):
  später. Zuerst wird nur der aktuelle Text gezeigt.

## 10. Entscheide (Nutzer, 2026-11-26: alle nach Empfehlung)

1. **Teil B: Wann darf das Verschieben eine verweisende Datei
   umschreiben?** Empfehlung: nur wo P `maintainer` ist (Grundsatz 2,
   ADR 0014), nicht schon, wo P lesen darf. Ohne Anmeldung: wo P lesen
   darf.
2. **D1 (Guard nach Scope).** Empfehlung: ja, für `exception`,
   `refinement` und `supersedes` wie heute für `contradiction`.
3. **D2 (Guard nach Person).** Empfehlung: ja; geprüft wird nur die Rolle
   `confirmer` beim Besitzer, nur bei Vorschlägen eines Agenten.
4. **C3 (Mensch ohne `confirmer` setzt eine Kante).** Empfehlung: Sie
   entsteht als Vorschlag, nicht als Ablehnung.
5. **D3 (Hinweis nach `create_section`).** Empfehlung: nur Abschnitte, zu
   denen die Kante erlaubt wäre.
6. **Prüfliste.** Empfehlung: zwei eigene Gruppen, «Verknüpfungen zu
   bestätigen» und «Ausnahmen zu genehmigen», nicht vor allem anderen.
7. **Blockiert ein Antrag die Regel?** Empfehlung: nein (§8.5).
8. **Für welche Ausnahmen gilt Teil E?** Empfehlung: für jede Ausnahme
   über Bundle-Grenzen, unabhängig von der Verbindlichkeit der Regel. Ein
   einziger Weg; und auch eine Ausnahme von einer Empfehlung sperrt die
   maschinelle Pflege der Regel.
9. **Wo wird die Genehmigung gespeichert?** Empfehlung: beim Besitzer, in
   der Datei von S (§8.3).
10. **Klassifizierung von S.** Empfehlung: Ein Abschnitt `secret` kann
    nicht beantragt werden (Ablehnung `exception_secret`); bis
    `confidential` geht es, und der Dialog sagt vor dem Absenden, wer den
    Text sehen wird.
11. **Dieselbe Person beantragt und genehmigt.** Empfehlung: erlaubt,
    ausser das Bundle von T hat `four_eyes`.
12. **Hash.** Empfehlung: `sectionFingerprint` (Titel, Text,
    Klassifizierung) für S und T.
13. **Bestehende Ausnahmen über Bundle-Grenzen ohne Block `approval`.**
    Empfehlung: Sie gelten weiter (wie ADR 0018, Punkt 4).
14. **Audit-Log.** Empfehlung: Jede Anzeige eines Antrags wird als
    Auslieferung festgehalten.
15. **Erloschene Genehmigung.** Empfehlung: Der Antrag erscheint von selbst
    wieder bei den Verantwortlichen; ein neuer Antrag ist nicht nötig.

<a id="tfx-e3d0b42"></a>
## 11. Bauplan

Ein Block auf einmal, nach jedem Block `pnpm typecheck` und die Tests der
geänderten Pakete ([`arbeitsweise.md`](../arbeitsweise.md#tfx-dd2025c)).
Zuerst je ein Test, der ohne Korrektur rot ist.

| Schritt | Inhalt | Aufwand |
| --- | --- | --- |
| 1 | Teil A und B: `retargetIncoming`, `file_note`, `supersede_note`, Kennungen in `reasons.ts`, Texte in vier Sprachen, Editor (`MoveNote.tsx`) | M |
| 2 | Teil C1 bis C3: Bestätigen schreibt nicht mehr in fremde Dateien, liest keine unlesbaren Ziele; `set_relation` mit `confirmer` | M |
| 3 | Teil D1 bis D3: Guards vor dem Schreiben, Hinweis nach `create_section` | M |
| 4 | Teil C4 und C5: Knopf im Editor, Gruppe in der Prüfliste | M |
| 5 | Teil E: Block `approval` (Typen, Kopf der Datei, Commit-Gate, Berechnung des Zustands), drei Werkzeuge mit Rollen und Schemata, `precedence` und Auslieferung, Prüfliste, `catalog` (neues Format), Editor (Antrag, Ansicht, Genehmigung), vier Sprachen, OKF-Export, Audit-Log | L |
| 6 | ADRs: einer für A bis D (ergänzt ADR 0036), einer für E (ergänzt ADR 0018 und ADR 0010); `vorrang.md` §3 nachführen; `docs/uebergabe/todo.md` | S |

Schritte 1 bis 4 passen in eine Nacht. Schritt 5 ist mehr als eine Nacht.

<a id="tfx-5b81e2f"></a>
## 12. Tests (geplant)

**Leckversuche** (Wirkungstest, `packages/mcp-server/scripts/test-leak.mjs`,
Liste `LEAK_FILES`):

- `file_note` und `supersede_note` nennen keinen Pfad aus einem
  unlesbaren Bundle; gezählt wird richtig.
- `list_exception_requests` zeigt nur S von Anträgen auf Bundles, in denen
  die Person `confirmer` ist; einer Person ohne diese Rolle nichts; nie
  einen anderen Abschnitt.
- Wer T liest, S aber nicht, erfährt in keinem Zustand etwas von Antrag
  oder Genehmigung: Suche, `read_note`, `list_relations`, `note_context`,
  Prüfliste.

**Beide Seiten einer Regel im selben Test**
([`arbeitsweise.md`](../arbeitsweise.md#tfx-277dd97)):

- Verschieben: Die fremde Datei bleibt Byte für Byte gleich, **und** die
  Ablehnung nennt die Zahl.
- Bestätigen von T: R bleibt gleich, **und** eine Kante in einer Datei, in
  der P `confirmer` ist, wird bestätigt.
- D1 und D2: abgelehnt bei `local`/`local` bzw. ohne Rolle, **und**
  erlaubt bei `shared` bzw. mit Rolle.
- Zustand der Ausnahme: S ändern ergibt «erloschen», T ändern ergibt
  «erloschen», `reject` ergibt «abgelehnt», **und** genehmigt gewinnt in
  `precedence`.
- Kein Eingabeschema enthält `approval` (Test über die zod-Schemata).

<a id="tfx-8f2c6d1"></a>
## 13. Umsetzung (2026-11-26)

**Gebaut:**

- Teil A und B: `operations/acting-rights.ts` (`actingRights`,
  `splitByReadable`); `retargetIncoming` bekommt `mayChange` und schreibt
  keine Datei, die die Person nicht ändern darf; `referencedError` mit den
  drei Kennungen; `supersede_note` mit `kept_hidden`; Editor
  (`MoveNote.tsx`) zählt genannte und gezählte Stellen zusammen.
- Teil C1 bis C3: `confirmSectionOp` liest den Zustand unlesbarer Ziele
  nicht mehr; `settleIncomingProposals` nur in Dateien, in denen die
  Person `confirmer` ist; `set_relation` setzt «bestätigt» nur mit
  `confirmer` beim Besitzer.
- Teil C4: Knopf «Verknüpfung bestätigen» unter «Zusammenhang»
  (`RelationsPanel.tsx`), nur wo die Person laut `list_bundles` bestätigen
  darf.
- Teil D: `operations/relation-guards.ts` (`scopeAdmits`,
  `assertScopeAdmits`, `proposerMayConfirm`), aufgerufen in
  `set_relation` vor dem Schreiben und in `proposeStaleness`
  (`create-section.ts`, neuer Parameter `admits`).
- Tests: `bundle-edges-leak.test.ts` und `edge-confirmation.test.ts` (beide
  im Wirkungstest, `LEAK_FILES`), `relation-guards.test.ts`,
  `editor/test/relations.test.tsx`. Die Tests zu Teil A, B und C waren vor
  der Korrektur rot (4 von 6 und 2 von 3).

**Nicht gebaut:**

- C5 (Gruppe in der Prüfliste): am selben Tag nachgeholt, siehe §14.
- Teil E: Aufwand L, eigener Schritt nach §11.
- D1 in `resolve_contradiction`: nur für alte Widersprüche zwischen zwei
  Bundles mit `local` erreichbar (`docs/uebergabe/todo.md`).

<a id="tfx-88b88e0"></a>
## 14. C5 und `settle_relation` (entschieden und gebaut 2026-11-26)

**Zwei Befunde am Knopf «Verknüpfung bestätigen» (C4).** Beide sind beim
Bau von C5 aufgefallen und galten seit dem Bau von C4 am selben Tag.

- Wer beim Besitzer nur `confirmer` ist und nicht `maintainer`, sah den
  Knopf, und der Server lehnte ab. Der Knopf rief `set_relation` auf, und
  dieses Werkzeug verlangt `maintainer`
  (`mcp-server/src/roles.ts`, Eintrag `set_relation`). Die beiden Rollen
  sind getrennte Gruppenlisten im Manifest. Der Test zu C4 hatte das nicht
  bemerkt: Dort war die bestätigende Gruppe zugleich `maintainer`.
- `set_relation` öffnet nach jeder Änderung an einer Verknüpfung beide
  Enden wieder für die Prüfung (`writeEdgeChange`, `reopen: true`). Wer
  eine Verknüpfung bestätigte, schickte also zwei Abschnitte zurück in die
  Prüfung, deren Text niemand geändert hatte. Der Server schrieb dafür
  auch in die Datei am anderen Ende, oft in einem anderen Bundle.

**Entscheid (Nutzer, 2026-11-26, alle nach Empfehlung):**

1. **Ein eigenes Werkzeug `settle_relation`.** Nur für Menschen. Es
   verlangt `confirmer` beim Besitzer, nicht `maintainer`; beide Enden
   muss die Person lesen dürfen (geprüft an der Grenze, wie bei
   `set_relation`). Es entscheidet nur über offene Verknüpfungen:
   - Vorschlag (`proposed`) bestätigen: Die Verknüpfung gilt als bestätigt.
   - Vorschlag verwerfen: Die Verknüpfung verschwindet.
   - Löschwunsch eines Agenten (`removed`) «Behalten»: Die Verknüpfung
     bleibt bestätigt.
   - Löschwunsch «Entfernen»: Die Verknüpfung verschwindet.

   Eine bestätigte Verknüpfung lehnt es ab (`edge_not_open`): Was gilt,
   ändert weiter nur, wer `maintainer` ist, mit `set_relation` und
   `delete_relation`. Es öffnet keinen Abschnitt wieder und schreibt nur
   die Datei des Besitzers: Der Text beider Abschnitte bleibt gleich, und
   die Entscheidung ist selbst die Prüfung durch einen Menschen. Der Knopf
   «Verknüpfung bestätigen» unter «Zusammenhang» benutzt seither dieses
   Werkzeug.
2. **Ein eigenes Werkzeug `list_edge_proposals`** statt eines neuen Felds
   in `list_review_queue`. Der Editor ruft `list_review_queue` nicht auf
   (er holt die Prüfliste über `find_sections` und den Eingang über
   `list_inbox`). Nur lesend und nur für Menschen, mit `limit` und
   `offset`.
3. **Im Editor eine Zeile auf der Startseite mit eigenem Fenster**, nicht
   Einträge in der Ansicht «Zu prüfen». Diese Ansicht zeigt Abschnitte, und
   ihr «Bestätigen» bestätigt den Text eines Abschnitts. Die Zeile «N
   Verknüpfungen zu bestätigen» erscheint nur, wenn der Server der Person
   welche nennt. «Gruppe in der Prüfliste» (ADR 0046, Punkt 3) heisst
   damit: diese Zeile und ihr Fenster.
4. **Knöpfe je Zeile im Fenster:** bei einem Vorschlag «Bestätigen»,
   «Verwerfen», «Öffnen»; bei einem Löschwunsch «Entfernen», «Behalten»,
   «Öffnen». «Öffnen» springt zum Abschnitt, der die Verknüpfung speichert.
5. **Vorschläge und Löschwünsche in derselben Liste.** Auch ein Löschwunsch
   wartet auf einen Menschen und stand bis dahin in keiner Liste.

**Wer was sieht.** Die Liste nennt eine Verknüpfung nur, wenn die Person
in der Datei des Besitzers `confirmer` ist und das andere Ende lesen darf;
Verknüpfungen ausserhalb davon werden weder genannt noch gezählt. Ohne
Anmeldung gibt es keine Rollen; dann genügt Lesen (ADR 0014, Punkt 7).

**Wie die Liste entsteht.** Mit Verzeichnis liest der Server nur die
Dateien der lesbaren Bundles, die laut `catalog.links` eine offene
Verknüpfung speichern, dazu jede Datei, die sich seit dem letzten Lauf des
Indexdienstes geändert hat. Ohne Verzeichnis liest er alle Dateien. Die
Rollen und das andere Ende prüft er an der gelesenen Datei. Die Seite
schneidet er erst danach zu; bei sehr vielen offenen Verknüpfungen wäre
das zu messen (`docs/uebergabe/todo.md`).

**Gebaut:** `settleEdge` (`knowledge-store/src/relations.ts`),
`openEdgePaths` (`retrieval/src/catalog.ts`), `settleRelationOp`
(`mcp-server/src/operations/relations.ts`), `listEdgeProposalsOp`
(`mcp-server/src/operations/edge-proposals.ts`), die beiden Werkzeuge mit
Rollen und Einträgen in der Fähigkeitentabelle, im Editor
`EdgeProposals.tsx`, `use-edge-proposal-count.ts` und die Zeile in
`App.tsx`, Texte in vier Sprachen. Tests:
`knowledge-store/test/relations.test.ts` (settle_relation),
`mcp-server/test/edge-proposals.test.ts` (im Wirkungstest),
`editor/test/edge-proposals.test.tsx`, `editor/test/app-shell.test.tsx`.

**Umgeschrieben:** Der Test zu C4 in `editor/test/relations.test.tsx`
erwartete, dass der Knopf `set_relation` aufruft. Er erwartet jetzt
`settle_relation` mit `decision: "confirm"` und dass `set_relation` nicht
aufgerufen wird; die Aussage «der Knopf bestätigt den Vorschlag, den
diese Person bestätigen darf» bleibt.

<a id="tfx-79df9b7"></a>
## 15. Teil E: Entscheide zum Bau (Nutzer, 2026-11-26, alle nach Empfehlung)

1. **Wo der Server berechnet, ob eine Ausnahme gilt.** Ein Endpunkt ohne
   Arbeitskopie (Cloud-Endpunkt) liest keine Dateien, nur seinen Index.
   Darum speichert der Indexdienst zu jeder Kante mit Antrag die Hashes
   und Zeitpunkte von Genehmigung und Ablehnung (ohne Namen von Personen)
   und zu jedem Abschnitt seinen eigenen Hash, im Suchindex (`edges`,
   `docs`) und im Verzeichnis (`catalog.links`, `catalog.sections`). Beim
   Lesen vergleicht der Server beides. Beim ersten Lauf nach dem Update
   liest der Indexdienst einmal alles neu ein.
2. **Wo die Verantwortlichen der Regel die Anträge sehen:** wie bei C5
   (§14) eine Zeile auf der Startseite, «N Ausnahmen zu genehmigen», nur
   wenn der Server der Person welche nennt, mit einem Fenster: je Antrag S
   (Titel, Text, Klassifizierung), das Bundle von S, wer beantragt hat,
   die Begründung, T (Titel, Text), der Zustand, «Genehmigen» und
   «Ablehnen…» (mit Begründung). `decide_exception` bekommt statt `file`
   die Adresse `bnd_…:sec-…`; die Tabelle der Werkzeuge nennt diese
   gewollte Stelle ausserhalb des Leserkreises ausdrücklich
   (`beyond_reader_circle`).
3. **Was die Seite des Projekts sieht:** Unter «Zusammenhang» trägt die
   Ausnahme immer ihren Zustand (beantragt, gilt, erloschen, abgelehnt mit
   Begründung). Dazu eine Zeile auf der Startseite, «N Ausnahmen gelten
   nicht mehr», nur für erloschene und abgelehnte, nur bei Personen, die
   im Projekt `confirmer` sind, mit einem Fenster und «Öffnen». Ein
   offener Antrag erscheint dort nicht.
4. **Was ein Leser von T sieht, der auch S lesen darf:** die Ausnahme
   (`has_exception`) nur, wenn sie gilt. Sonst nichts; die Regel gilt
   unverändert.
5. **Wo man beantragt:** unter «Zusammenhang» ein eigener Knopf «Ausnahme
   beantragen…», mit Wahl der Regel, Begründung (Pflicht) und vor dem
   Absenden dem Satz, wer den Text sehen wird (die Gruppen mit
   `confirmer` im Bundle von T). Bei einem Abschnitt `secret` kein Knopf,
   mit Hinweis. `ausnahme_von` bleibt in der Auswahl für Verknüpfungen
   gesperrt (ADR 0018).
6. **Bau in drei Teilen:** E1 Server (Block `approval`, Commit-Gate,
   Zustand, drei Werkzeuge, Audit-Log, `resolve_contradiction`), E2 Index
   (Format von Suchindex und Verzeichnis, Vorrang-Hinweise, Zeilen unter
   den Treffern, OKF-Export), E3 Editor.

7. **Ohne Person keine Ausnahme über Bundle-Grenzen** (Nutzer,
   2026-11-26). Antrag, Genehmigung und Ablehnung nennen die Person, die
   gehandelt hat (`human:<id>`). Eine Person kennt der Server, wenn sie
   angemeldet ist oder wenn der Editor-Endpunkt im Einzelperson-Modus
   läuft (ADR 0016, `TAFLUX_SINGLE_PERSON_*`; dort meldet sich niemand
   an, die Person steht in der Konfiguration). Kennt der Server keine
   Person, lehnt er `request_exception`, `decide_exception` und
   `resolve_contradiction` mit Ausgang «Ausnahme» über Bundle-Grenzen ab
   (`exception_needs_person`), mit dem Hinweis auf den
   Einzelperson-Modus. Präzisiert ADR 0047, Punkt 8: «über
   Bundle-Grenzen, mit einer Person». Verworfen: die Ausnahme ohne Person
   wie vor ADR 0047 ohne Block anzulegen; sie gälte ohne Bindung an die
   Texte. Verworfen: `TAFLUX_GIT_AUTHOR_NAME` als Person zu nehmen; die
   Variable nennt den Endpunkt, der committet, auch einen Endpunkt für
   Agenten (`compose.yaml`, `taflux-local`), und ein Agent dürfte so eine
   Genehmigung «eines Menschen» erzeugen.

8. **Was ein Leser der Regel erfährt, der die Ausnahme nicht lesen darf**
   (Nutzer, 2026-11-26). Gezählt wird nur eine Ausnahme, die gilt
   (genehmigt, oder alt ohne Block), wie ADR 0017 für jeden Vorrang
   («gezählt, nicht genannt»). Eine beantragte, erloschene oder
   abgelehnte zählt nicht; dort gilt die Regel unverändert. Präzisiert
   ADR 0047, Punkt 6 und `vorrang.md`, §5: «erfährt nichts ausser, bei
   einer geltenden Ausnahme, der Zahl (ADR 0017)». Verworfen: gar nicht
   zählen; das hätte ADR 0017 für diese eine Art geändert.
9. **OKF-Export** (Nutzer, 2026-11-26). Eine Ausnahme mit Block
   `approval` geht nur hinaus, wenn sie gilt, und dann ohne den Block
   (er nennt Personen, wie `last_change`, und ein Empfänger könnte ihn
   nicht prüfen, weil die Regel in einem anderen Bundle liegt). Eine, die
   nicht gilt, bleibt zu Hause. Eine Datei mit einem solchen Block geht
   darum auch im offenen Export nicht mehr Byte für Byte hinaus.

**E1, gebaut (2026-11-26):**

- `knowledge-store/src/approval.ts`: `exceptionStatus` (Tabelle §8.4;
  bei gleichem Zeitpunkt von Genehmigung und Ablehnung gilt die
  Ablehnung), `assertApprovalForm` (Commit-Gate, Stufe 3: nur an einer
  Kante mit der Rolle `exception`, Einträge von `human:`, Hashes
  `sha256:`), `assertApprovalAuthorship` (Stufe 7: einen Eintrag schreibt
  nur ein Genehmigungsweg, nur für einen Menschen, nur in dessen Namen;
  eine Kante samt Block zu entfernen bleibt jedem Schreibweg erlaubt: so
  zieht das Projekt den Antrag zurück). Der Block steht in der einen
  Zeile der Kante im Kopf der Datei.
- `mcp-server/src/operations/exceptions.ts` und
  `mcp-server/src/tools/exceptions.ts`: `request_exception`,
  `list_exception_requests`, `decide_exception`. Ein Antrag schreibt nur
  die Datei von S und öffnet nichts wieder; ein Entscheid schreibt nur
  den einen Eintrag. Jede Anzeige eines Antrags steht im Audit-Log
  (`exception_shown`, ohne Person); mit `audit_person: changes` zusätzlich
  im Protokoll der Person.
- Die Liste zeigt einen Antrag nicht (fail-closed), wenn S inzwischen
  `secret`, nicht mehr gültig oder nicht mehr auffindbar ist.
- `resolve_contradiction` mit Ausgang «Ausnahme» über Bundle-Grenzen
  schreibt Antrag und Genehmigung im selben Commit; ohne Person lehnt es
  ab (Entscheid 7).
- Tests: `knowledge-store/test/approval.test.ts`,
  `mcp-server/test/exceptions.test.ts` (im Wirkungstest).
- Die Demo «Ingenieurbüro» löst ihren Widerspruch Projekt D →
  `brandschutz` jetzt als Thomas Wyss auf (`fixture-ingenieurbuero.ts`);
  ohne Person lehnte der Server ab (Entscheid 7). Die Ausnahme trägt
  dadurch Antrag und Genehmigung; sonst ändert sich an der Demo nichts.
- **Umgeschrieben:** `mcp-server/test/precedence.test.ts`, «as an
  exception: the edge becomes ausnahme_von with the decision». Bis
  2026-11-26 endete die Kante nach ihrer Notiz und galt für immer, auch
  wenn sich einer der beiden Texte änderte. Jetzt verlangt der Test
  zusätzlich Antrag und Genehmigung durch die Person, die aufgelöst hat
  (ADR 0047, Punkt 8). Die Aussage «das Auflösen macht aus dem
  Widerspruch eine Ausnahme mit der Entscheidung» bleibt.

**E2, gebaut (2026-11-26):**

- Suchindex: `docs.fingerprint` (Hash von Titel, Text und gespeicherter
  Klassifizierung) und `edges.approval`; neues Format (Version 4), beim
  ersten Lauf liest der Indexdienst alles neu ein. Verzeichnis:
  `catalog.links.approval` (Format 8); `catalog.sections.fingerprint`
  gab es schon. Gespeichert werden nur Zeitpunkte und Hashes, keine
  Personen (`indexedApproval`). Beim Lesen vergleicht der Server die
  Hashes der Genehmigung mit denen beider Abschnitte
  (`exceptionStatusIndexed`). Fehlt ein Ende im Index (etwa in einem
  filternden Raum), passt keine Genehmigung: Die Regel gilt.
- Vorrang in der Suche (`precedenceFor`), verborgene Zählungen
  (`hiddenFromDirectory`) und die Zeilen unter den Treffern im Editor
  (`find-sections.ts`): an der Ausnahme `exception_to` nur, wenn sie
  gilt, sonst `exception_requested`, `exception_lapsed` oder
  `exception_rejected`, je mit `wins: other`; an der Regel
  `has_exception` und die Zahl nur, wenn sie gilt (Entscheide 4 und 8).
  Eine Stelle entscheidet für alle drei Wege: `exceptionKind`
  (`operations/precedence.ts`).
- OKF-Export nach Entscheid 9 (`okf-export.ts`, `holdingExceptions` in
  `operations/exceptions.ts`).
- Der Editor kennt die drei neuen Arten schon (Texte in vier Sprachen),
  damit er an ihnen nicht scheitert. Seine alte Rechnung über die
  geladenen Notizen (`precedenceBriefs`, `corpus.ts`), mit der ein Test
  die Zeilen des Servers vergleicht, kennt keine Hashes und behandelt
  jede Ausnahme wie bisher; die Demo, auf der verglichen wird, hat nur
  geltende.
- Tests: `knowledge-store/test/approval.test.ts` (Form für die
  Datenbanken, Export), `mcp-server/test/exceptions.test.ts` (Suche und
  Zeilen in jedem Zustand).
- Stolperdraht für den Bundle-Filter (`bundle-filter-tripwire.test.ts`,
  2026-11-27): `backlinks` und `outlinks` lasen die Hashes zuerst mit
  eigenen Unterabfragen auf `docs`, ohne Bundle-Filter; der Test schlug
  zu Recht an. Jetzt liest sie nur `resolveEdges`, das schon auf der
  Liste stand (Titel und Zustand des anderen Endes). Sein Grund auf der
  Liste nennt neu auch die Hashes: Sie verlassen die Methode nur als
  Zustand der Ausnahme, nie als Wert.
- `mcp-server/test/review-facts-layout.test.ts` hält das Verzeichnis-Format
  zusammen mit den Prüf-Fakten fest. Das Format stieg auf 8 wegen der
  neuen Spalte `links.approval`; die Prüf-Fakten blieben gleich. Darum
  steht im Test jetzt 8 statt 7, die Fakten unverändert.


**Entscheide für E3 (Nutzer, 2026-11-27, alle nach Empfehlung):**

10. **Der Zustand unter «Zusammenhang».** `list_relations` gibt bei einer
    eigenen Ausnahme mit Block `approval` den Zustand mit (`exception`:
    `requested`, `approved`, `lapsed`, `rejected` mit der Begründung).
    Eine eingehende Ausnahme (an der Regel) zeigt es nur, wenn sie gilt
    (Entscheid 4).
11. **Die Zeile «N Ausnahmen gelten nicht mehr»** bekommt ein eigenes
    Werkzeug, `list_lapsed_exceptions`, nur für Menschen, gebaut wie
    `list_edge_proposals` (C5): die erloschenen und abgelehnten
    Ausnahmen in Dateien, in denen die Person `confirmer` ist. Je
    Eintrag S (Titel), der Zustand und bei einer Ablehnung die
    Begründung, nicht wer abgelehnt hat (Entscheid 3). Die Regel mit
    ihrer Adresse, ihr Titel nur, wenn die Person sie lesen darf. Eine
    Regel, die fehlt oder nicht mehr gilt, steht nicht in der Liste:
    Dort gibt es nichts mehr zu genehmigen.
12. **Die Wahl der Regel im Dialog** mit derselben Suche nach Titel wie
    beim Ziel einer Verknüpfung, nur gültige Abschnitte in anderen
    Bundles, die die Person lesen darf. Der Satz, wer den Text sehen
    wird, nennt die Gruppen mit `confirmer` im Bundle der Regel (aus
    `list_bundles`).
13. **Ohne Einstufung** gilt ein Abschnitt wie seit E1 als `secret`
    (fail-closed): kein Knopf, sondern der Hinweis «Nicht eingestuft
    oder geheim: zuerst einstufen». Verworfen: ohne Einstufung als
    `internal` nehmen; das hätte E1 aufgeweicht.
14. **Wer den Knopf sieht.** Ohne `maintainer` im Bundle des Abschnitts
    ist er ausgeblendet; ohne `confirmer` oder ohne Person (weder
    angemeldet noch Einzelperson-Modus) ausgegraut, mit dem Grund, bei
    fehlender Person mit dem Hinweis auf den Einzelperson-Modus. Den
    Antrag zieht das bestehende «Entfernen» der Kante zurück; bei einer
    beantragten Ausnahme heisst es «Antrag zurückziehen».
15. **Bau in zwei Schritten:** E3a Server (Entscheide 10 und 11), E3b
    Editor (Dialog, die beiden Fenster, die beiden Zeilen auf der
    Startseite, der Zustand an der Kante).

**E3a, gebaut (2026-11-27):**

- `list_relations` (`operations/relations.ts`): `exception` an der
  eigenen Ausnahme, berechnet aus beiden Dateien
  (`edgeExceptionStatus`, `operations/exceptions.ts`); eine eingehende
  Ausnahme, die nicht gilt, fällt weg, bevor gezählt wird, was der
  Leser nicht lesen darf (`not_readable`).
- `list_lapsed_exceptions` (`listLapsedExceptionsOp`, Werkzeug in
  `tools/exceptions.ts`), mit Rolle und Eintrag in der Tabelle der
  Werkzeuge (`filtered`, `human_only`). Das Verzeichnis nennt die
  Kandidaten (`approvalPaths`, `retrieval/src/catalog.ts`, mit
  Bundle-Filter).
- Tests: `mcp-server/test/exceptions.test.ts` (in jedem Zustand),
  Zahl der Werkzeuge in `m4-namespaces.test.ts` (58) und
  `m4b-profiles.test.ts` (59).

**Weitere Entscheide für E3b (Nutzer, 2026-11-27, alle nach Empfehlung):**

16. **Die Zahl auf der Startseite ohne Eintrag im Audit-Log.**
    `list_exception_requests` mit `count_only: true` gibt nur `waiting`
    (beantragt oder erloschen), keinen Eintrag und keinen Text, und hält
    nichts im Audit-Log fest: Gesehen hat noch niemand etwas. Jede Anzeige
    im Fenster wird weiter festgehalten. Verworfen: ein zweites Werkzeug
    nur für die Zahl.
17. **Der Text der Regel im Fenster.** Die Liste gibt `target_text` mit;
    wer entscheidet, darf die Regel lesen (der Server prüft das schon).
18. **Die Knöpfe je Zustand.** Beantragt oder erloschen: «Genehmigen» und
    «Ablehnen…» (mit Begründung); genehmigt: «Ablehnen…» (nimmt die
    Genehmigung zurück); abgelehnt: «Doch genehmigen».
19. **Nach einer Ablehnung** kein Knopf «Neu beantragen», sondern der
    Hinweis «Ändere den Abschnitt, zieh den Antrag zurück und stell ihn
    neu.» So entsteht ein neuer Antrag nur bewusst. Bei einer erloschenen
    Ausnahme: «Wartet auf eine neue Genehmigung im Bundle der Regel.»

**E3b, gebaut (2026-11-27):**

- Server: `count_only` und `target_text` in `list_exception_requests`
  (`operations/exceptions.ts`, `tools/exceptions.ts`); Test in
  `mcp-server/test/exceptions.test.ts`.
- Editor, unter «Zusammenhang» (`RelationsPanel.tsx`): der Knopf
  «Ausnahme beantragen…» und sein Dialog (`ExceptionForms.tsx`) nach
  Entscheiden 5 und 12 bis 14; der Zustand an der Kante mit Begründung
  und Hinweis (Entscheide 10 und 19); «hat Vorrang» nur, wenn die
  Ausnahme gilt; «Antrag zurückziehen» statt «Entfernen» bei einer
  beantragten und bei einer abgelehnten Ausnahme (dort verlangt der
  Hinweis aus Entscheid 19 genau das).
- Die beiden Fenster «Ausnahmen zu genehmigen»
  (`ExceptionRequests.tsx`; beim Schliessen behält der Editor nichts vom
  fremden Text) und «Ausnahmen, die nicht mehr gelten»
  (`LapsedExceptions.tsx`), je mit ihrer Zeile auf der Startseite
  (`App.tsx`, Zahlen aus `use-exception-counts.ts`).
- Texte in vier Sprachen (`exc.*`, `exr.*`, `lex.*`).
- Tests: `editor/test/exceptions-ui.test.tsx`, eine Prüfung der beiden
  Zeilen in `editor/test/app-shell.test.tsx`.

<a id="tfx-421d5af"></a>
## 16. Kanten öffnen keine Abschnitte mehr (ADR 0048, Nutzer, 2026-11-27)

**Anlass.** Jede Änderung an einer Kante öffnete beide Abschnitte wieder
für die Prüfung (`reopened.reason: edge`). Ein Wegwerf-Test belegte am
2026-11-27: Ein Agent, der für Sandra Huber handelt (sie liest
`brandschutz`, hat dort keine Rolle), schlägt eine Kante auf eine
bestätigte Firmenregel vor. Der Server schreibt in die Datei der Regel,
die Regel gilt als unbestätigt und verlässt den Cloud-Index. Verwirft
Sandra den Vorschlag, bleiben beide Abschnitte trotzdem unbestätigt.

**Entschieden (Nutzer, 2026-11-27, alle nach Empfehlung):** Entscheid und
Begründung stehen in
[ADR 0048](../adr/0048-kante-oeffnet-keinen-abschnitt-vorschlag-urteil-an-texte-gebunden.md).
Kurz:

1. Keine Änderung an einer Kante öffnet einen Abschnitt wieder. Es
   bleibt nur der ausdrückliche Wunsch beim Ändern der Notiz
   (`set_relation_note`, `reopen`).
2. `set_relation` schreibt immer einen Vorschlag, auch für eine Person mit
   `confirmer`. `delete_relation` macht aus einer bestätigten Kante einen
   Löschwunsch. Nur `settle_relation` urteilt (und das Auflösen eines
   Widerspruchs). Im Editor bleibt es ein Klick: Darf die Person beim
   Besitzer bestätigen, ruft der Editor nach dem Setzen oder Entfernen
   gleich `settle_relation` auf.
3. Klassen: 0 ohne Rolle (nicht in «Verknüpfungen zu bestätigen»; wer
   einen Abschnitt bestätigt, bestätigt sie nebenbei); 1 `refinement`,
   `supersedes`; 2 `contradiction`, `parallel`, `exception` (nur
   ausdrücklich). Löschwünsche stehen für alle Klassen in der Liste.
4. Bestätigung an beide Texte gebunden: Block `confirmation` (Person,
   Zeit, beide `sectionFingerprint`) bei Klassen 1 und 2 ausser der
   Ausnahme; die Ausnahme trägt `approval` (ADR 0047), seit diesem
   Entscheid auch innerhalb eines Bundles. Erlischt eine Bestätigung,
   wirkt die Kante weiter wie zuvor und steht wieder in der Liste (Zustand
   `lapsed`). Ohne bekannte Person: ohne Block, wie bisher.
5. Eine Ablehnung bleibt am Abschnitt des Besitzers stehen
   (`rejected_edges`); ein Agent schlägt dasselbe Paar für dieselben
   Texte nicht wieder vor (`relation_rejected`). Eine Person darf die Kante
   trotzdem setzen; der Eintrag fällt dann weg.
6. Gefälle der Einstufung: Ist bei `supersedes` oder `refinement` der
   Besitzer tiefer eingestuft als das Ziel, legt der Server am Besitzer
   einen Vorschlag zur Einstufung an (Stufe des Ziels). Der Abschnitt
   verlässt damit sofort jeden Trust Space mit Filter.
7. Ein Agent gibt bei `contradiction`, `refinement` und `supersedes` eine
   Begründung an (`relation_note_required`); höchstens 5 offene Vorschläge
   je Abschnitt für Agenten (`relation_proposals_capped`).
8. OKF-Export ohne `confirmation` und `rejected_edges`; eine erloschene
   Kante geht als `proposed` hinaus.

**Warum nicht ein Werkzeug statt `set_relation` und `settle_relation`.**
Die Rollen prüft der Server je Werkzeug an der Grenze (ADR 0021); Agenten
sähen sonst ein Feld für das Urteil eines Menschen. Statt dessen wurden die
beiden getrennt wie Schreiben und Bestätigen bei Abschnitten.

**Nicht gebaut:** das Vier-Augen-Prinzip für Kanten
([`further_dev/vier-augen-fuer-kanten.md`](../further_dev/vier-augen-fuer-kanten.md)).

**Bekannte Reste, bewusst so gelassen (Nutzer, 2026-11-27):**

- **Eine gemerkte Ablehnung passt nach dem Verschieben nicht mehr.** Was
  geschieht: Verschiebt jemand die Notiz am anderen Ende einer abgelehnten
  Kante, schreibt der Server die Kanten auf den neuen Pfad um
  (`retargetIncoming`, `mcp-server/src/operations/inbox.ts`), die
  Einträge in `rejected_edges` aber nicht. Die Ablehnung nennt danach das
  alte Ziel, und ein Agent darf dieselbe Kante wieder vorschlagen. Es
  entsteht nur ein Vorschlag; nichts wird bestätigt oder wieder geöffnet.
  Warum so: Wird eine Notiz verschoben, haben sich oft auch Zusammenhang
  oder Inhalt geändert, und ein neuer Vorschlag ist dann in Ordnung. Eine
  Regel, wann eine Ablehnung nach dem Verschieben noch gelten soll, die
  für alle Anwendungen passt, ist schwer bis unmöglich zu finden. Der
  mögliche Umbau, falls es doch gebraucht wird: `retargetIncoming` schreibt
  auch `rejected_edges` auf den neuen Pfad um.
- **Die Kante «ersetzt» aus `supersede_note` trägt keinen Block
  `confirmation`.** Was geschieht: `supersede_note` legt von der neuen zur
  alten Notiz eine bestätigte Kante «ersetzt» an
  (`mcp-server/src/operations/supersede-note.ts`, `pointBack`), ohne die
  Fingerabdrücke der beiden Texte. Sie gilt darum wie eine Kante von vor
  ADR 0048: für immer, auch wenn sich einer der Texte später ändert, und
  sie erscheint nie als erloschen (`lapsed`). Warum so: Eine allgemeine
  Regel, wessen Bestätigung diese Kante tragen soll, ist schwer zu finden.
  **Wer sie trotzdem an die Texte binden will, tut es von Hand.**
  `settle_relation` lehnt eine bestätigte Kante ab (`edge_not_open`,
  `knowledge-store/src/relations.ts`, `settleEdge`). Darum: Eine Person,
  die beim Besitzer bestätigen darf, macht mit `delete_relation` daraus
  einen Löschwunsch und entfernt die Kante mit `settle_relation`
  (`reject`). Dann setzt sie die Kante mit `set_relation` neu und
  bestätigt sie mit `settle_relation` (`confirm`); jetzt trägt sie den
  Block. Im Editor: bei der Kante «Entfernen», dann «+ Kante
  hinzufügen».

**Nebenbefund, mit behoben:** Seit Teil E1 lehnte das Commit-Gate ab, wenn
`supersede_note` eine Notiz mit einer genehmigten Ausnahme kopierte, und
wenn das Verschieben einer Regel das Ziel einer Ausnahme in einer anderen
Datei umschrieb: Beides sah aus wie eine neue Genehmigung. Jetzt gilt ein
Stempel, der schon vorher in der Datei oder in der kopierten Notiz stand,
als übernommen (`approvalStampsIn`, `carried`).

**Gebaut:** `knowledge-store/src/confirmation.ts` (Klassen, Zustand,
Commit-Gate Stufen 3 und 7), `approval.ts` (übernommene Stempel),
`header.ts`, `relations.ts` (`removeEdge`, `settleEdge`,
`settleEdgesOnReview`), `lifecycle.ts`, `transitions.ts`
(`proposeClassificationRaise`), `okf-export.ts`; im Server
`operations/relations.ts`, `relation-guards.ts`, `fingerprints.ts`,
`contradictions.ts`, `exceptions.ts`, `edge-proposals.ts`,
`section-state.ts`, `supersede-note.ts`, `write-path.ts`,
`retrieval/src/catalog.ts` (`confirmedEdgePaths`), der Demo-Generator; im
Editor `EdgeForms.tsx`, `RelationsPanel.tsx`, `EdgeProposals.tsx`.
Tests: `knowledge-store/test/confirmation.test.ts`,
`mcp-server/test/edge-review.test.ts`.

**Umgeschrieben:**

- `mcp-server/test/m3-relations.test.ts`: «attaching an edge reopens both
  ends» und «a removal by an agent also reopens». Bis 2026-11-27 öffnete
  jede Kante beide Enden; jetzt prüfen die Tests, dass keine Kante einen
  Abschnitt öffnet und die Kante als Vorschlag wartet. Der Test «in either
  order» macht das andere Ende mit `request_review` unbestätigt, statt
  sich auf das Wiedereröffnen zu verlassen; seine Aussage bleibt.
- `mcp-server/test/edge-confirmation.test.ts`, C3 und C4: Eine Person mit
  `confirmer` setzte eine Kante sofort bestätigt und bestätigte einen
  Vorschlag durch erneutes Setzen. Jetzt bleibt es ein Vorschlag, erneutes
  Setzen ändert nichts, und `settle_relation` bestätigt. Die schützende
  Seite bleibt: Wer nur `maintainer` ist, erzeugt keine bestätigte Kante.
- `mcp-server/test/edge-proposals.test.ts`: Die Vorschläge P1 und P3 sind
  jetzt «verfeinert» (mit Begründung), weil Vorschläge ohne Rolle nicht
  mehr in der Liste stehen; P2 («betrifft») prüft genau das. Die
  bestätigte Kante R entsteht mit `set_relation` und `settle_relation`.
- `mcp-server/test/edge-note.test.ts` («a person's edge stores the note»),
  `mcp-server/test/m4-namespaces.test.ts` («stores the bundle id as the
  address») und `m3-relations.test.ts` («writes a curated edge once»):
  erwarteten nach `set_relation` durch eine Person `state: confirmed`,
  jetzt `proposed`. Was sie prüfen (Notiz, Adresse, ein Commit beim
  Besitzer), bleibt.
- `m3-relations.test.ts`, «an agent's removal is logical until a human
  confirms; a human's is immediate»: Das Löschen durch eine Person war
  sofort. Jetzt ist es ein Löschwunsch, den `settle_relation` ausführt; ein
  blosser Vorschlag geht weiter sofort.
- `mcp-server/test/precedence.test.ts`, «refuses either side»: verlangte,
  dass die Regel unbestätigt ist. Das war sie nur, weil der Widerspruch aus
  Projekt B sie wieder geöffnet hatte. Jetzt prüft der Test, dass die
  abgelehnten Bestätigungen nichts schreiben und die Regel ihren Zustand
  behält.
- `editor/test/edge-proposals.test.tsx`: Der Hinweis bei einem Löschwunsch
  hiess «An agent asks to remove …»; seit ADR 0048 kann der Wunsch auch von
  einer Person kommen. Neu dazu: ein Fall mit erloschener Bestätigung.
