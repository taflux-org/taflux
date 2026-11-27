# Demo «Ingenieurbüro» — Entwurf

*Entwurf 2026-11-17; die Fragen in §8 sind am selben Tag entschieden.
Gehört zu Meilenstein 5, Schritt 3 (Leserkreis, Anmeldung und Gruppen;
`graveyard/entwurf-meilenstein-5-v1.md` §4.5 und §8). Die bestehende Demo
(`taflux demo init`, `docs/example-repo/`) bleibt unverändert; diese hier
kommt als zweites Szenario dazu. Alle Namen sind erfunden.*

*Nachgeführt 2026-11-18:* Includes gibt es nicht mehr (ADR 0017). Die Spalte
«Includes» in §5 ist entfernt; Szenario 3 zeigt nur noch den Leserkreis,
Szenario 4 die gezählte Kante statt des nicht lesbaren Includes, und
Szenario 8 ist neu: Projekt D widerspricht der Brandschutzregel, der
Widerspruch ist zur Ausnahme aufgelöst; Projekt E verfeinert die
Absturzsicherung (ADR 0018). Bis dahin waren beide als «ausnahme_von»
direkt gesetzt.

## 1. Wozu diese Demo

Die heutige Demo (`packages/mcp-server/src/demo/fixture.ts`, Thema
Spesen und Reisen) kennt zwei Akteure (`human`, `agent`) und fünf
Bundles. Mit Anmeldung und Leserkreis je Person braucht es eine Demo, an
der man sieht:

- dass verschiedene Personen verschiedene Bundles finden,
- wie Leserkreise und Kanten über Bundle-Grenzen zusammenspielen,
- wie ein Agent im Auftrag einer Person arbeitet
  ([`entwurf/agent-im-auftrag.md`](agent-im-auftrag.md)),
- und was taflux anzeigt, wenn eine Kante in ein Bundle führt, das jemand
  nicht lesen darf.

Die Demo dient **Vorführung und Entwicklung**. Angemeldet wird in der
Entwicklung über einen **Dev-Login** in taflux (Person aus einer Liste
wählen; nur mit `TAFLUX_DEV_LOGIN=1`, entschieden 2026-11-17), für eine
Vorführung des echten Anmeldeablaufs über **Rauthy** im Container, das ein
Skript mit denselben Personen und Gruppen füllt.

## 2. Die Firma

**Keller Graf Ingenieure AG**, Bauingenieurbüro mit zehn Personen. Fünf
laufende Projekte (A bis E). Eine Person ist zugleich Sicherheitsbeauftragter
für Brandschutz und Arbeitssicherheit.

## 3. Personen

| Person | Funktion | Gruppen |
| --- | --- | --- |
| Andrea Keller | Geschäftsführerin, leitet Projekt A | `geschaeftsleitung`, `projekt-a` |
| Martin Graf | Geschäftsführer | `geschaeftsleitung` |
| Lukas Meier | Projektleiter B und C | `projekt-b`, `projekt-c` |
| Sandra Huber | Bauingenieurin | `projekt-a`, `projekt-b` |
| Reto Brunner | Bauingenieur | `projekt-c`, `projekt-d`, `projekt-e` |
| Nina Frei | Planerin | `projekt-a`, `projekt-e` |
| Fabian Roth | Projektleiter D und E | `projekt-d`, `projekt-e` |
| Claudia Baumann | Planerin | `projekt-b`, `projekt-c` |
| Thomas Wyss | Sicherheitsbeauftragter, Bauingenieur | `sicherheit`, `projekt-d` |
| Petra Schmid | Administration | `administration` |

Jede Person ist zusätzlich in `everyone` (eingebaut, nicht im IdP
gepflegt; siehe §8, Entscheid 4).

**Mehrere Projekte:** Reto Brunner arbeitet in drei Projekten, sechs
Personen in zwei. Martin Graf ist in keinem Projekt.

## 4. Gruppen

| Gruppe | Mitglieder |
| --- | --- |
| `geschaeftsleitung` | Keller, Graf |
| `administration` | Schmid |
| `sicherheit` | Wyss |
| `projekt-a` | Keller (Leitung), Huber, Frei |
| `projekt-b` | Meier (Leitung), Huber, Baumann |
| `projekt-c` | Meier (Leitung), Brunner, Baumann |
| `projekt-d` | Roth (Leitung), Brunner, Wyss |
| `projekt-e` | Roth (Leitung), Brunner, Frei |

Die Gruppen heissen im IdP gleich wie in taflux. Darum braucht es keine
Zuordnung in `schema/roles.md` (die bräuchte es erst bei Entra ID, das
Gruppen als lange Kennungen schickt;
`further_dev/microsoft-graph-gruppen.md`).

<a id="tfx-4f68078"></a>
## 5. Bundles

17 Bundles. Die Rollen je Bundle stehen seit 2026-11-18 im Manifest
(ADR 0014):

- `readers` (Leserkreis): dürfen lesen.
- `maintainers`: dürfen ändern (schreiben, löschen, umbauen, ablegen,
  importieren).
- `confirmers`: dürfen bestätigen. Ohne eigene Liste bestätigen die
  `maintainers` («wie maintainers»).

Admin des Repositorys (`admins` in `schema/repo.md`) ist `administration`.
Bis 2026-11-18 hiess die Spalte «Pflege» und war nur geplant; dabei stand
bei den Projekten «Leitung A» usw. Gebaut ist: die ganze Projektgruppe.

| Bundle | Inhalt | Leserkreis (`readers`) | `maintainers` | `confirmers` |
| --- | --- | --- | --- | --- |
| `grundlagen` | Leitbild, Abläufe, Qualitätsmanagement | `everyone` | `geschaeftsleitung` | wie maintainers |
| `normen` | eigene Zusammenfassungen der geltenden Normen | `everyone` | `geschaeftsleitung` | `geschaeftsleitung`, `sicherheit` |
| `vorlagen` | Berichts- und Planvorlagen | `everyone` | `administration` | wie maintainers |
| `brandschutz` | Brandschutzregeln, Entrauchung, Fluchtwege | `everyone` | `sicherheit` | `sicherheit`, `geschaeftsleitung` |
| `arbeitssicherheit` | Baustellensicherheit, Notfallabläufe | `everyone` | `sicherheit` | `sicherheit`, `geschaeftsleitung` |
| `it` | Zugänge, Software, Datenablage | `everyone` | `administration` | wie maintainers |
| `inbox` | Allgemeiner Eingang: nur Importe und Notizen in Quarantäne ohne Ziel (seit 2026-11-17) | `administration`, `geschaeftsleitung` | `administration` | wie maintainers |
| `geschaeftsleitung` | Strategie, Protokolle der GL | `geschaeftsleitung` | `geschaeftsleitung` | wie maintainers |
| `personal` | Personaldossiers, Löhne | `geschaeftsleitung` | `geschaeftsleitung` | wie maintainers |
| `finanzen` | Budget, Abrechnung | `geschaeftsleitung`, `administration` | `geschaeftsleitung` | wie maintainers |
| `administration` | Sekretariat, Ablage | `administration`, `geschaeftsleitung` | `administration` | wie maintainers |
| `akquise` | Offerten, Ausschreibungen | `geschaeftsleitung`, `administration` | `geschaeftsleitung` | wie maintainers |
| `projekte/projekt-a` | Projekt A | `projekt-a` | `projekt-a` | wie maintainers |
| `projekte/projekt-b` | Projekt B | `projekt-b` | `projekt-b` | wie maintainers |
| `projekte/projekt-c` | Projekt C | `projekt-c` | `projekt-c` | wie maintainers |
| `projekte/projekt-d` | Projekt D | `projekt-d`, **`projekt-c`** | `projekt-d` | wie maintainers |
| `projekte/projekt-e` | Projekt E | `projekt-e` | `projekt-e` | wie maintainers |

**Warum `projekt-c` im Leserkreis von Projekt D steht:** Projekt C und D
teilen sich eine Tiefgarage; die Lüftung von C stützt sich auf die
Entrauchung von D (Kante «gilt_nur_mit»). Damit Lukas Meier und Claudia
Baumann D lesen, steht `projekt-c` im Leserkreis von D. *Bis 2026-11-18*
schloss C zusätzlich D ein, und taflux verlangte genau diesen Leserkreis
(Meldung `include_wider`); Includes sind entfallen (ADR 0017).

## 6. Wer sieht was

Alle zehn Personen lesen die sieben Bundles mit `everyone`. Dazu:

| Person | zusätzlich lesbar |
| --- | --- |
| Andrea Keller | `geschaeftsleitung`, `personal`, `finanzen`, `administration`, `akquise`, Projekt A |
| Martin Graf | `geschaeftsleitung`, `personal`, `finanzen`, `administration`, `akquise` |
| Lukas Meier | Projekte B, C, D |
| Sandra Huber | Projekte A, B |
| Reto Brunner | Projekte C, D, E |
| Nina Frei | Projekte A, E |
| Fabian Roth | Projekte D, E |
| Claudia Baumann | Projekte B, C, D |
| Thomas Wyss | Projekt D |
| Petra Schmid | `finanzen`, `administration`, `akquise` |

<a id="tfx-0c5b3d8"></a>
## 7. Szenarien für Vorführung und Tests

Jedes Szenario wird ein Browser-Test oder ein Test gegen den echten Server.

1. **Drei Projekte.** Reto Brunner sucht «Entrauchung Tiefgarage». Er
   findet Treffer aus `brandschutz` und aus den Projekten C, D und E, aber
   nichts aus A oder B.
2. **Geschäftsleitung ohne Projekt.** Martin Graf sucht dasselbe. Er
   findet `brandschutz`, aber keines der Projekte, auch nicht A, obwohl
   seine Kollegin aus der Geschäftsleitung dort mitarbeitet.
3. **Leserkreis.** Claudia Baumann sucht nach der gemeinsamen Tiefgarage.
   Treffer aus Projekt D erscheinen, weil sie D lesen darf.
4. **Eine Kante führt in ein Bundle, das jemand nicht mehr lesen darf**
   *(geändert 2026-11-18, ADR 0017).* Der Administrator entfernt in den
   Einstellungen `projekt-c` aus dem Leserkreis von Projekt D.
   - **Suche:** Claudia Baumann bekommt keine Treffer mehr aus D.
   - **Kanten:** Bei «Lüftung» in Projekt C sieht sie: «1 weitere Kante
     (gilt_nur_mit) führt in ein Bundle, das du nicht lesen darfst.» Ziel,
     Titel und Notiz bleiben verborgen. Dass es dort etwas gibt, gilt im
     Bedrohungsmodell nicht als Leck ([`entwurf/meilenstein-5.md`](meilenstein-5.md) §2).
   - **Reto Brunner** (in `projekt-c` und `projekt-d`) sieht die Kante
     vollständig.
   *Bis 2026-11-18* schloss C D ein; die Suche nannte das nicht lesbare
   Include, und vor dem Speichern war eine Warnung geplant.
5. **Agent im Auftrag.** Nina Frei lässt einen Agenten in Claude Desktop
   eine Übersicht «Fluchtwege Projekt E» erstellen. Der Agent findet nur,
   was Nina lesen darf, und legt die Notiz in Projekt E ab. Autorin in git
   ist Nina, mit Vermerk `Taflux-Actor: agent`. Die Notiz ist nicht
   bestätigt, bis Nina oder Fabian Roth sie im Editor bestätigt
   ([`entwurf/agent-im-auftrag.md`](agent-im-auftrag.md) §4).
6. **Brandschutz: alle lesen, wenige bestätigen.** Sandra Huber schlägt
   eine Änderung an einer Brandschutzregel vor. Bestätigen kann sie nicht;
   Thomas Wyss oder die Geschäftsleitung bestätigt (§8, Entscheid 3).
7. **Administration.** Petra Schmid findet Offerten in `akquise`, aber
   nichts aus `personal`.
8. **Ausnahme und Verfeinerung** *(neu 2026-11-18, ADR 0018).* Projekt D
   entraucht die gemeinsame Tiefgarage mit Zu- und Abluft übereck, die
   Brandschutzregel verlangt sie gegenüber: ein Widerspruch, den Fabian
   Roth als Ausnahme auflöst. Reto Brunner sieht bei der Regel: «Ausnahme
   dazu in Projekt D, hat dort Vorrang». Projekt E verlangt am Shed-Dach
   immer Auffangsicherung; die allgemeine Regel lässt das zu: eine
   Verfeinerung, beide gelten. Martin Graf, der Projekt E nicht lesen darf,
   sieht bei der Regel nur, dass es eine genauere gibt.

## 8. Entscheide

*Alle am 2026-11-17 nach den Empfehlungen entschieden. Die Begründungen
stehen beim jeweiligen Entscheid.*

1. **Neue Demo neben der alten.** Die neue Demo kommt als zweites
   Szenario dazu (`taflux demo init --szenario ingenieurbuero`). Die alte
   bleibt, weil viele Tests auf ihr aufbauen (Pflichtfall 12:
   `taflux demo init` erzeugt byte-genau `docs/example-repo/`). Ein
   Ersatz wäre ein eigener Schritt mit Vergleich Alt gegen Neu
   ([`arbeitsweise.md`, «Daten ersetzen heisst vergleichen»](../arbeitsweise.md#tfx-dd2025c)).
2. **Hinweis auf ein nicht lesbares Include** (Szenario 4): in der Antwort
   der Suche (ein Feld mit den nicht lesbaren eingeschlossenen Bundles,
   nur Name und Pfad) und in der Ansicht des Bundles im Editor. In den
   Einstellungen eine Warnung vor dem Speichern; Speichern bleibt
   erlaubt. Begründung: Den Leserkreis zu verengen ist eine bewusste
   Entscheidung des Administrators, und die Suche gibt danach ohnehin
   nichts Gesperrtes heraus. *Abgelöst 2026-11-18 (ADR 0017):* Includes
   gibt es nicht mehr; an ihre Stelle tritt die Zahl der Kanten je Typ, die
   in nicht lesbare Bundles führen.
3. **Wer bestätigen darf:** ein neues Feld `maintainers` im Manifest,
   neben `readers`, bearbeitet in denselben Einstellungen. Wer liest,
   darf Änderungen vorschlagen; bestätigen oder (mit Schritt 4) mergen
   dürfen nur die `maintainers`. Gebaut wird es mit Meilenstein 5,
   Schritt 4 (Rollen); bis dahin steht die Spalte «Pflege» in §5 nur in
   diesem Entwurf. *Nachtrag 2026-11-18:* Gebaut mit ADR 0014, mit einer
   Rolle mehr: `maintainers` ändern, `confirmers` bestätigen (ohne eigene
   Liste die `maintainers`). §5 zeigt beide.
4. **`everyone`** heisst mit Anmeldung «jede angemeldete Person dieses
   taflux», ohne eigenen Eintrag im IdP.
5. **Inhalt der Notizen:** nur eigene, kurze Zusammenfassungen mit
   erfundenen Beispielen. Normen werden nicht abgeschrieben (sie sind
   urheberrechtlich geschützt).
6. **Umfang:** je Bundle zwei bis vier Notizen, zusammen etwa 50, mit
   einigen Ausnahmen und Widersprüchen über Bundle-Grenzen, damit
   Szenario 4 auch die Hinweise auf Ausnahmen zeigt.
7. **Includes nach Gruppennamen prüfen**, sobald die Gruppen aus dem IdP
   kommen: Jede Lesegruppe des einschliessenden Bundles muss im
   Leserkreis des eingeschlossenen stehen (oder dort `everyone`). *Gebaut
   2026-11-17, entfallen 2026-11-18 mit den Includes (ADR 0017).*

## 9. Stand (2026-11-17)

**Gebaut:** `taflux demo init <Ordner> --scenario ingenieurbuero` (auch
`--szenario`), kurz `pnpm demo:ingenieurbuero` → Ordner
`demo-ingenieurbuero/`. Beschreibung: `packages/mcp-server/src/demo/fixture-ingenieurbuero.ts`;
derselbe Generator wie die alte Demo (die alte bleibt byte-gleich, Test
`okf-native.test.ts`). Tests der Szenarien:
`packages/mcp-server/test/demo-ingenieurbuero.test.ts`.

| Szenario (§7) | Stand |
| --- | --- |
| 1 Drei Projekte | gebaut, Test |
| 2 Geschäftsleitung ohne Projekt | gebaut, Test |
| 3 Leserkreis | gebaut, Test |
| 4 Kante in ein nicht mehr lesbares Bundle | gebaut 2026-11-18, Test (`not_readable`); Anzeige im Editor unter den Kanten. Bis dahin: nicht lesbares Include (`unreadable_includes`) |
| 5 Agent im Auftrag | gebaut, Test: Autorin Nina Frei, `Taflux-Actor: agent`, nicht bestätigt |
| 6 Wer bestätigen darf | **nicht gebaut**: braucht `maintainers` (Schritt 4) |
| 7 Administration | gebaut, Test |
| 8 Ausnahme und Verfeinerung | gebaut 2026-11-18, Test |

Abweichungen vom Entwurf:

- **41 Notizen statt etwa 50**, in allen 17 Bundles (zwei bis drei je
  Bundle). Ausnahmen und Widersprüche über Bundle-Grenzen: Projekt D
  weicht bei der Entrauchung von `brandschutz` ab, Projekt E bei der
  Absturzsicherung von `arbeitssicherheit` (bis 2026-11-18 beide
  `ausnahme_von`, direkt gesetzt; seither D über einen aufgelösten
  Widerspruch, E als `verfeinert`, ADR 0018);
  Projekt B widerspricht `brandschutz` bei der Fluchtweglänge (offen);
  Projekt C stützt sich auf die Entrauchung von D (`gilt_nur_mit`).
- **Personen in git mit Namen:** `schema/repo.md` sagt `git_author: name`,
  damit die Vorführung zeigt, wer was schrieb. Bestätigungen nennen die
  Person (`verified[].by: human:thomas.wyss`).
- **Ohne Anmeldung** sind nur die sieben Bundles für `everyone` lesbar
  (die Gruppen haben in `schema/roles.md` keine Mitglieder; wer wo
  Mitglied ist, sagt die Anmeldung). Die Demo ist für Dev-Login, Keycloak
  oder Rauthy gedacht.
- **Beim Bau gefunden:** Ein geerbtes `GIT_AUTHOR_NAME` (Shell, CI, der
  Generator) ersetzte in git die angemeldete Person. Behoben in
  `git-adapter.ts`; Test `git-author-env.test.ts`.

**Gelöst 2026-11-17 (Sicherheit): Eingang je Bundle.** Früher war der
Eingang (`inbox`) für `everyone` lesbar, und jede neue Notiz landete
dort: Eine Notiz für Projekt A sah bis zum Ablegen jede angemeldete
Person. Jetzt wartet eine neue Notiz im Eingang ihres Ziel-Bundles
(`<Bundle>/inbox/`), lesbar nur für dessen Leser. Der allgemeine Eingang
nimmt nur noch Importe und Notizen in Quarantäne ohne Ziel auf und ist
nur für `administration` und `geschaeftsleitung` lesbar. Bauplan und
Regeln: [`entwurf/eingang-je-bundle.md`](eingang-je-bundle.md).


<a id="tfx-1c529ea"></a>
## 10. Zwei Grössen (seit 2026-11-24)

`taflux demo init` baut seit 2026-11-24 die **grosse** Fassung: dieselbe
Firma, dieselben zehn Personen und Themen, rund 180 Notizen mit mehreren
Abschnitten, Projekte mit Namen, lokale und übergreifende Bundles
([demo-ausbau.md](demo-ausbau.md)). Die Beschreibung oben gilt für die
**kleine** Fassung (`--size klein`), die die Tests bauen; sie ist
unverändert.

In der grossen Fassung heissen die Projekte und Gruppen anders, die
Szenarien 1–8 oben gelten mit diesen Namen:

| klein | gross | Gruppe |
| --- | --- | --- |
| Projekt A | `projekte/sonnenhalde` | `team-sonnenhalde` |
| Projekt B | `projekte/rietli` | `team-rietli` |
| Projekt C | `projekte/bahnhofplatz-west` | `team-bahnhofplatz-west` |
| Projekt D | `projekte/bahnhofplatz-ost` | `team-bahnhofplatz-ost` |
| Projekt E | `projekte/shed-frauenfeld` | `team-shed` |
| — | `projekte/holzbau-brandschutz` | `team-holzbau` |

Die Szenarien 9–18 stehen in
[demo-ausbau.md](demo-ausbau.md#tfx-32cb2c1), die Abweichungen beim Bau
in [demo-ausbau.md](demo-ausbau.md#tfx-ae346ec). Wie man die Demo mit
Dev-Login, Keycloak oder Rauthy startet: `docker/auth/README.md`,
«Vorführung «Ingenieurbüro» (Block 7)».
