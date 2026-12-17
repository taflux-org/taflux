# ADR 0014 — Rollen je Bundle: lesen, ändern und bestätigen sind getrennte Rechte

## Status

Accepted, 2026-11-18. Punkt 7, im Teil «Ohne Anmeldung … gibt es dort
keine Rollen», abgelöst durch [ADR 0051](0051-immer-eine-bekannte-person.md)
(2026-11-27): Es gibt keinen Betrieb ohne Person mehr.

## Context

Bisher gab es in einem Bundle nur ein Recht: lesen. Es steht im Manifest
des Bundles (Datei `.taflux.yaml`) in der Liste `readers` (ADR 0010).
Wer ein Bundle lesen durfte, durfte darin auch alles andere, was das
Programm anbot: schreiben, löschen, umbauen und bestätigen.

Das passt aus vier Gründen nicht:

1. **Bestätigen heisst Verantwortung übernehmen.** Ein bestätigter
   Abschnitt gilt als von einem Menschen geprüft. Andere verlassen sich
   darauf, und er darf in gefilterte Räume, zum Beispiel in den Index für
   eine Cloud-KI. In der Demo «Ingenieurbüro» ist das Bundle
   `brandschutz` für alle lesbar. Darum konnte jede angemeldete Person
   eine Brandschutzregel als geprüft markieren, auch eine Praktikantin.
2. **Viele sollen Wissen nur nutzen.** Die Geschäftsleitung soll die
   Normen lesen, aber nicht ändern können, auch nicht über einen
   KI-Agenten, der in ihrem Auftrag arbeitet.
3. **Bestätigen und Ändern fallen manchmal auseinander.** Eine
   Brandschutz-Fachperson soll Regeln in einem Projekt bestätigen, ohne
   dort Notizen umzubauen. Eine Administration soll Notizen aufräumen und
   einordnen, ohne fachlich dafür einzustehen. Meist sind es aber
   dieselben Personen.
4. **Verwalten ist nicht Wissen.** Wer Bundles, Leserkreise und Vokabular
   verwaltet, soll dadurch nicht automatisch alles Wissen lesen können.

Dazu kommt: Ohne Anmeldung weiss taflux nicht, wer am Werk ist. Bisher
stand darum in `schema/repo.md` ein «Betreiber» (Feld `operator`, gesetzt
mit dem Werkzeug `set_operator`). Unter seinem Namen wurde jede
Bestätigung gespeichert. Jeder Mensch am Editor konnte diesen Namen
setzen. Es war also ein behaupteter Name, kein geprüfter.

### Out of Scope

- Schreiben über Branches und Pull Requests (Meilenstein 5, Schritt 4,
  Teil 2).
- Rollen für einzelne Personen statt für Gruppen
  ([`further_dev/rollen-fuer-einzelne-personen.md`](../further_dev/rollen-fuer-einzelne-personen.md)).
- Das Vier-Augen-Prinzip, also «wer einen Text geschrieben hat, darf ihn
  nicht selbst bestätigen» ([`further_dev/vier-augen-prinzip.md`](../further_dev/vier-augen-prinzip.md)).

## Decision

1. **Vier Rollen.**
   - **reader** darf ein Bundle nur lesen. Liste `readers` im Manifest.
   - **maintainer** darf im Bundle schreiben, ändern, löschen,
     umstrukturieren und Notizen einordnen. Liste `maintainers` im
     Manifest.
   - **confirmer** darf im Bundle bestätigen. Liste `confirmers` im
     Manifest.
   - **admin** verwaltet das ganze Repository: legt Bundles an und setzt
     ihre Rollen, verwaltet das Vokabular, stellt die Nachvollziehbarkeit
     ein, baut den Index neu, setzt Wissen zurück. Liste `admins` in
     `schema/repo.md`.

   Jede Liste nennt Gruppen aus dem Identity Provider (IdP, der Dienst,
   bei dem sich die Personen anmelden, etwa Keycloak oder Rauthy).
2. **taflux prüft die Rolle vor jeder Handlung**, so wie es heute schon
   den Leserkreis prüft (ADR 0010). Eine Tabelle legt für jedes Werkzeug
   fest, welche Rolle in welchem Bundle es braucht
   ([`graveyard/entwurf/rollen.md`](../graveyard/entwurf/rollen.md), «Welche Handlung welche Rolle braucht»).
3. **Bestätigen ändert nie Text.** Es setzt nur die Angaben der
   Bestätigung (wer, wann). Wer in einem Schritt schreibt und bestätigt,
   braucht beide Rollen, maintainer und confirmer.
4. **Fehlt eine Liste, gilt das Strengere.** Ohne `maintainers` darf im
   Bundle niemand ändern. Ohne `confirmers` bestätigen die maintainer
   (der Normalfall). Ohne `admins` ist niemand admin.
5. **admin darf nicht automatisch lesen oder ändern.** Auch ein admin
   liest nur Bundles, in deren `readers` er steht, und ändert nur dort,
   wo er maintainer ist.
6. **Ein KI-Agent hat höchstens die Rollen seiner Person.** Bestätigen
   darf er nie, auch wenn seine Person confirmer ist.
7. **Bestätigen nur mit angemeldeter Person.** Den Betreiber (`operator`,
   `set_operator`) gibt es nicht mehr. Ohne Anmeldung, also wenn jemand
   taflux auf dem eigenen Rechner startet, bleibt alles andere wie
   bisher: Es gibt dort keine Rollen, und es entstehen nur unbestätigte
   Entwürfe.
8. **Bis Teil 2 gebaut ist,** hat nur der taflux-Server Schreibzugriff auf
   das git-Repository, keine Person. Sonst könnte jemand Dateien direkt
   in git ändern und so die Rollen umgehen.

## Considered Options

- **Leser dürfen schreiben, nur maintainer bestätigen.** Das war mein
  erster Vorschlag. Verworfen: Leser könnten über einen KI-Agenten Wissen
  ändern, und Bestätigen liesse sich nicht von Ändern trennen.
- **Eine Rolle für Ändern und Bestätigen zusammen.** Verworfen, weil
  Fachprüfung und Pflege in der Praxis bei verschiedenen Personen liegen
  können. Dass `confirmers` ohne eigene Liste den `maintainers` folgt,
  hält den Normalfall trotzdem einfach.
- **Den Betreiber beim Start des Servers einstellen statt per Werkzeug.**
  Verworfen: Auch dann ist es ein Name, den jemand behauptet, ohne dass
  ihn jemand prüft.
- **admin darf alles.** Verworfen: Dann käme jeder admin an jedes Wissen.
- **Die Rollen aus dem Git-Host übernehmen** (etwa GitHub oder GitLab,
  `graveyard/entwurf-meilenstein-5-v1.md` §8, Frage 2). Verworfen: Gruppen und Rollen
  sollen aus einer einzigen Quelle kommen, dem IdP.

## Consequences

- **Was besser wird:** Wer nur liest, kann nichts kaputt machen. Jede
  Bestätigung stammt nachweislich von einer angemeldeten Person, die dafür
  die Rolle hat. Verwalten und Wissen sind getrennt.
- **Was mehr Arbeit macht:** Jedes Bundle braucht gepflegte Rollen. Ein
  Fehler darin sperrt Personen aus. Das Werkzeug zum Setzen der Rollen
  lehnt darum ein Bundle ohne maintainer ab. Tests müssen sich mit
  Testpersonen anmelden.
- **Was wir bewusst in Kauf nehmen:** Ohne Anmeldung kann niemand
  bestätigen. Die alte Demo (`docs/example-repo`) fällt weg.
- **Was offen bleibt:** Wer direkt in git schreibt, umgeht die Rollen, bis
  Teil 2 (Pull Requests) gebaut ist. Dafür gilt die Regel unter Punkt 8.
- **Neu entscheiden, wenn** einzelne Personen Rollen brauchen, wenn das
  Vier-Augen-Prinzip wirken soll, oder wenn Teil 2 kommt.

## References

- Bauplan mit der Tabelle der Handlungen: [`graveyard/entwurf/rollen.md`](../graveyard/entwurf/rollen.md)
- [`entwurf/demo-ingenieurbuero.md`](../graveyard/entwurf/demo-ingenieurbuero.md), §8 «Entscheide», Punkt 3 «Wer
  bestätigen darf»
- [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md), §5 «Schritt 4 — Rollen und
  Schreibfluss» und §8 «Offene Fragen», Fragen 2 und 3
- ADR 0010 (Leserkreis an der Werkzeuggrenze), ADR 0011 (Anmeldung über
  einen IdP), ADR 0013 (Eingang je Bundle)
