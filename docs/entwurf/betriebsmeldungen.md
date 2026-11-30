# Entwurf: Betriebsmeldungen mit Bericht für die Entwickler

*Entwurf vom 2026-11-30, Schritt 4 der Arbeit an der Skalierung. Am selben
Tag nach den sieben Empfehlungen entschieden, mit einer Änderung des
Nutzers: kein Knopf für einen Issue-Tracker; der Admin meldet sich selbst
bei den Entwicklern. Der Entscheid steht in
[ADR 0065](../adr/0065-betriebsmeldungen-mit-bericht.md).*

<a id="tfx-4a93b20"></a>
## 1. Wozu

Was im Betrieb schiefgeht oder langsamer läuft, stand bis 2026-11-30 nur
im Protokoll der Container: dass ein Repository über den Index von git
committet (ADR 0062) und was die rollierende Konsistenzprüfung fand
(ADR 0064). Ein Admin sah es nur, wenn er die Protokolle las.

<a id="tfx-a04e2d4"></a>
## 2. Wie es läuft

**Wer schreibt:** jeder Prozess, der mit dem Repository arbeitet — der
Server jedes Endpunkts (der git-Adapter, wenn er über den Index von git
committet) und der Indexdienst (die Prüfung je Bundle).

**Wohin:** `.taflux/meldungen/<Datum>.jsonl` im Ordner des Repositorys,
nicht in git. Je Meldung und Prozess höchstens eine Zeile pro Stunde, mit
der Zahl seit der letzten Zeile. Damit `.taflux/` nicht in `git status`
erscheint, trägt der Prozess es in `.git/info/exclude` ein, ausser
`.gitignore` nennt es schon.

**Wer liest:** der Server, für das Werkzeug `list_operational_notices`
(nur Admins). Er fasst je Meldung zusammen: Schwere, zuerst und zuletzt
gesehen, Anzahl, die fünf neuesten Beispiele, ob ein Admin sie erledigt
hat. Aufbewahrt werden 90 Tage; ältere Dateien löscht der Server beim
Lesen.

**Die Meldungen** (Kennungen in `knowledge-store/src/reasons.ts`,
`OPERATIONAL_NOTICES`):

| Schwere | Kennung | Wann |
| --- | --- | --- |
| Fehler in taflux | `ops_tree_refused` | git hat einen Baum abgelehnt, den taflux gebaut hat |
| Fehler in taflux | `ops_check_differs` | die Prüfung fand Suchindex oder Abschnittsverzeichnis anders als git |
| Fehler in taflux | `ops_full_pass_stopped` | ein voller Lauf begann nicht, weil das Abschnittsverzeichnis nicht geschrieben werden konnte (ADR 0067, seit 2026-11-30) |
| Hinweis | `ops_commit_hook`, `ops_commit_gpgsign`, `ops_commit_cleanup`, `ops_commit_encoding`, `ops_git_unchecked_trees`, `ops_object_format` | ein Commit lief über den Index von git, mit dem Grund |
| Hinweis | `ops_path_not_nfc`, `ops_name_case_only` | ein Pfad nicht in NFC; ein neuer Name nur in Gross- und Kleinschreibung verschieden |
| Wissensbestand | `ops_doubled_id` | eine Abschnitts-Id doppelt in einer Notiz |

Die Hinweise zum Commit nennen die gemessenen Kosten: bei 100 000 Dateien
188 statt 90 ms je Commit (ADR 0062). Abgelehnte neue Namen (ADR 0063) sind
keine Meldung: Der Schreibende sieht die Ablehnung sofort.

**Pfade:** Eine Meldung kann eine Datei nennen. Gezeigt wird der Pfad nur,
wenn der Admin das Bundle der Datei lesen darf; im Bericht nur, wenn er
«Pfade mitgeben» ankreuzt, und dann nach derselben Regel.

**Erledigt:** `mark_operational_notice_done` hält den Zeitpunkt fest, ohne Person, in
`.taflux/meldungen/erledigt.json`. Tritt die Meldung danach wieder auf, ist
sie wieder offen.

## 3. Was ein Admin sieht

- Eine Zahl am Zahnrad und beim Punkt «Betriebsmeldungen» (Einstellungen,
  Gruppe «Betrieb»): die offenen Meldungen. Andere sehen keine Zahl, und der
  Editor fragt für sie nicht.
- Die Meldungen mit Text in vier Sprachen und je «Erledigt».
- Der Bericht für die Entwickler: Text auf Englisch mit Versionen (Server,
  Node, Betriebssystem, git) und je Meldung Anzahl, Zeiten und Beispiele.
  Der Admin kopiert ihn oder lädt ihn herunter und gibt ihn selbst weiter,
  per E-Mail, Telefon oder wie er die Entwickler erreicht. Von taflux aus
  wird nichts gesendet.

## 4. Nicht Teil dieses Vorhabens

- Ein Knopf, der ein Issue im Tracker vorbereitet (verworfen, siehe «Considered Options» im ADR).
- Meldungen aus dem Endpunkt eines filternden Raums, der ein eigenes
  Repository für den Eingang hat: Sie landen dort, wo dessen Prozess
  committet, und werden heute nicht zusammengeführt.
