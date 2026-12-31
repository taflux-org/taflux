# ADR 0019 — Schreiben im Team: taflux committet direkt auf `main`, Pull Requests nur für Änderungen von aussen

## Status

Accepted, 2026-11-18. Für Agenten geändert durch [ADR 0132](0132-an-agent-changes-a-section-only-with-the-checksum-of-the-text-it-read.md):
Sie müssen eine Prüfsumme des gelesenen Texts mitschicken.

## Context

Mehrere Personen arbeiten am selben Wissen. Das Konzept sah dafür den
üblichen Ablauf von git-Plattformen vor (Abschnitt «Schreib- und
Merge-Workflow»): Jede Person schreibt auf einem eigenen Branch (einer
eigenen Entwicklungslinie in git). Sie reicht ihre Änderung als Pull Request
(PR, Antrag auf Übernahme) ein. Ein «Repo-Owner» übernimmt sie mit einem
Merge (dem Zusammenführen zweier Branches) in den Branch `main`. Der Merge
sollte zugleich die Bestätigung sein.

Seither ist anderes entschieden oder gebaut worden:

- **Rollen je Bundle** (ADR 0014): reader (lesen), maintainer (ändern),
  confirmer (bestätigen), dazu admin für das Repository. Ändern und
  Bestätigen sind getrennte Rechte. Bestätigt wird je Abschnitt, nicht je
  Merge.
- **Nur Bestätigtes verlässt das Haus.** Der Raum `cloud` nimmt nur
  Abschnitte auf, die bestätigt sind und deren Klassifizierung bestätigt ist.
  Ungeprüftes ist im Index als `unconfirmed` markiert.
- **Write Lock** (eine Sperre, die Schreibvorgänge nacheinander ordnet,
  ADR 0006): Gleichzeitige Schreibvorgänge gehen nicht mehr verloren.
- **Git-Host:** Forgejo im Container. Das Wissen liegt dort in einem eigenen
  git-Repository, und nur dessen Branch `main` kommt in den Index
  ([`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md), §8 Frage 3 und §10).

Der Nutzer will ein leichtgewichtiges Team. Ein Branch je Person oder je
Vorgang heisst: Die Arbeit einer Person bleibt für die anderen unsichtbar,
bis jemand mergt, und jemand muss laufend mergen. Seine Frage war: «Können
wir nicht einfach immer auf `main` committen, was spricht dagegen?»

Dagegen sprachen drei Dinge. Alle drei sind inzwischen anders gelöst:

1. **Es fehlt die Stelle zum Bestätigen.** Bestätigen ist seit ADR 0014 ein
   eigener Schritt je Abschnitt, nur mit der Rolle confirmer.
2. **Ungeprüftes Schreiben ist nicht vom Index getrennt.** Ungeprüftes ist
   markiert und kommt nicht in den Raum `cloud`.
3. **Es fehlt die Branch Protection** (die Einstellung des Git-Hosts, die
   festlegt, wer auf einen Branch schreiben darf). Forgejo kann `main` auch
   ohne Pull Requests schützen.

Eine Lücke bleibt, und sie war bei der Prüfung zu sehen: Öffnen zwei Personen
denselben Abschnitt und speichern beide, ersetzt die zweite Speicherung die
erste, ohne Meldung (Lost Update, verlorene Änderung). Der Write Lock hilft
hier nicht. Er stellt die beiden Speichervorgänge nur hintereinander.
Branches hätten den Fall beim Merge als Konflikt gezeigt. Mit nur einem
Branch muss das Speichern selbst ihn merken.

### Out of Scope

- Wie taflux von einem Pull Request erfährt und wie der Knopf zum Mergen im
  Editor aussieht, regelt dieser Entscheid nicht.
- Die Kuration (wenige Personen, die über alle Bundles lesen dürfen, um
  Widersprüche über Bundle-Grenzen aufzulösen) regelt dieser Entscheid nicht.
- Die Einzelheiten des Vier-Augen-Prinzips (wer als Verfasser gilt, was mit
  früheren Bestätigungen geschieht) regelt dieser Entscheid nicht.
- Faktenkonflikte (zwei Werte für dieselbe Sache) im Merge regelt dieser
  Entscheid nicht.

## Decision

1. **Alles, was durch taflux geht, kommt direkt auf `main`.** Das sind die
   Änderungen im Editor, die Änderungen von Agenten über das Model Context
   Protocol (MCP, die Schnittstelle für KI-Agenten) und der Ablauf der
   Quarantäne. Der taflux-Server prüft vor jedem Commit die Rolle der Person
   (ADR 0014) und führt das Commit-Gate durch (die Prüfung jedes Commits
   gegen die Schreibregeln). Danach committet er auf `main` des
   Wissens-Repositorys. Es gibt keinen Branch je Person und keinen je
   Vorgang.
2. **`main` ist in Forgejo geschützt.** Nur das Dienstkonto des
   taflux-Servers darf auf `main` pushen. Damit wird die Betriebsregel aus
   ADR 0014, Punkt 8 («nur der taflux-Server schreibt ins Repository»)
   technisch durchgesetzt, statt nur vereinbart.
3. **Änderungen von aussen kommen als Pull Request.** Wer an taflux vorbei
   ändert, etwa mit einem git-Programm oder in der Weboberfläche von
   Forgejo, pusht einen eigenen Branch und öffnet einen Pull Request.
   - **Mergen darf**, wer in **jedem** Bundle, das der Pull Request berührt,
     die Rolle maintainer hat. admin genügt nicht, denn admin verwaltet und
     darf nicht automatisch Wissen ändern (ADR 0014, Punkt 5).
   - **Den Merge führt der taflux-Server aus**, unter dem Write Lock und
     durch das Commit-Gate, wie jeden anderen Commit.
   - **Ein Pull Request bringt keine Bestätigung mit.** Jeder Abschnitt, den
     er ändert, kommt als `unconfirmed` an. Bestätigt wird danach wie
     gewohnt im Editor, von einer Person mit der Rolle confirmer.
4. **Die Rollen des Konzepts gehen in denen von ADR 0014 auf.**
   «Contributor» ist der maintainer. «Repo-Owner» ist aufgeteilt: Ändern und
   Mergen tut der maintainer, Bestätigen der confirmer, Verwalten der admin.
   Eine eigene Rolle für das Mergen gibt es nicht.
5. **Speichern prüft, ob der Abschnitt inzwischen geändert wurde.** Beim
   Speichern eines Abschnitts (Werkzeug `write_section`) schickt der
   Schreibende den Text mit, von dem er ausgegangen ist (`base_body`).
   - Stimmt der gespeicherte Text nicht mehr damit überein, schreibt
     taflux nichts und meldet `section_changed`.
   - Geprüft wird, während der Write Lock gehalten wird. Darum kann
     zwischen Prüfung und Commit kein dritter Schreibvorgang dazukommen.
   - Verglichen wird so, wie taflux Markdown schreibt. Andere Zeilenenden,
     Leerzeilen am Rand und die Vereinheitlichung der Schreibweise
     (`* Punkt` wird `- Punkt`, wenn taflux eine von Hand geschriebene Datei
     zum ersten Mal schreibt) gelten nicht als Änderung. Jedes geänderte
     Wort gilt als Änderung.
   - Der Editor schickt den Ausgangstext immer mit. Bei einer Abweisung
     zeigt er beide Fassungen nebeneinander. Die Person speichert dann
     ihre Fassung bewusst über die andere, übernimmt die gespeicherte oder
     bearbeitet weiter.
   - Für Agenten und Skripte ist das Feld freiwillig. Fehlt es, gewinnt wie
     bisher die letzte Speicherung.
   - *Ergänzt am selben Tag (2026-11-18), mit dem Nutzer entschieden:*
     Dieselbe Prüfung gilt beim Umbenennen und Verschieben einer
     Überschrift (`set_heading`: `base_title`, `base_level`), beim
     Umwandeln einer Überschrift im Text in einen Abschnitt
     (`promote_heading`: `base_body`), beim Titel der Notiz
     (`set_note_title`: `base_title`), bei den Achsen eines Abschnitts
     (`set_section_state`: `base` mit den gesehenen Werten der geänderten
     Schlüssel) und beim Verschieben oder Ablösen einer ganzen Notiz
     (`file_note`, `supersede_note`: `base_fingerprint`, eine Prüfsumme der
     Notiz aus `read_note`). **Kanten werden nicht geprüft:** Wer eine
     Kante setzt oder entfernt, ändert keinen Text, und dieselbe Kante
     zweimal zu setzen ergibt dieselbe Kante.
6. **Das Vier-Augen-Prinzip hängt nicht am Merge.** Im Konzept ergab es
   sich daraus, dass der Repo-Owner beim Merge bestätigt. Ohne Merge gilt
   der Schalter `four_eyes` je Bundle (Standard: aus): Ist er an, darf einen
   Abschnitt nicht bestätigen, wer ihn zuletzt inhaltlich geändert hat
   ([`further_dev/vier-augen-prinzip.md`](../further_dev/vier-augen-prinzip.md)).

## Considered Options

- **Pull Requests für alles, gemergt vom Repo-Owner (Konzept).** Verworfen:
  Jede Änderung bliebe unsichtbar, bis jemand mergt, und eine Person müsste
  laufend mergen. Das passt nicht zu einem leichtgewichtigen Team. Die
  Aufgaben des Merge (bestätigen, Ungeprüftes zurückhalten, `main`
  schützen) sind anders gelöst (siehe Context).
- **Ein Branch je Person.** Verworfen aus demselben Grund. Dazu bräuchte
  jeder Branch eine eigene Arbeitskopie (Git Worktree) und einen eigenen
  Write Lock.
- **Ein Branch je Vorgang.** Am 2026-11-18 vorgeschlagen. Vom Nutzer als zu
  aufwändig verworfen.
- **Immer auf `main`, ohne Prüfung auf Änderungen in der Zwischenzeit.**
  Verworfen: Im Team ginge die Änderung einer Person ohne Meldung verloren.
- **`base_body` als Pflichtfeld.** Verworfen: Es würde alle bestehenden
  Agenten auf einen Schlag brechen. Ein Agent, der den Abschnitt gelesen
  hat, kann das Feld mitschicken, und die Beschreibung des Werkzeugs sagt
  es ihm.
- **Den gespeicherten Text Byte für Byte vergleichen.** Verworfen: Eine
  Person, die an einem Abschnitt schreibt und dazwischen an einem anderen
  Abschnitt derselben Datei etwas einstellt, bekäme die Meldung, jemand
  habe ihren Text geändert. Das Schreiben der Datei vereinheitlicht nämlich
  alle Abschnitte.
- **Mergen nur durch admin.** Verworfen: admin heisst Verwalten, nicht
  Wissen (ADR 0014).

## Consequences

- **Was besser wird:** Was eine Person speichert, sehen die anderen sofort.
  Niemand muss mergen, solange alle durch taflux arbeiten. Eine Änderung
  geht nicht mehr verloren, wenn zwei Personen denselben Abschnitt
  bearbeiten.
- **Was einfacher wird:** Es bleibt bei einer Arbeitskopie auf `main` und
  einem Write Lock. Die Frage, ob jeder Branch eine eigene Arbeitskopie
  braucht, entfällt. Der Merge in drei Spalten (Meilenstein 5, Schritt 6)
  wird nur noch für Pull Requests von aussen gebraucht.
- **Was wir bewusst in Kauf nehmen:** Das Vier-Augen-Prinzip entsteht nicht
  mehr von selbst. Es muss je Bundle eingeschaltet werden. Ein Agent, der
  `base_body` nicht mitschickt, kann eine Änderung einer Person
  überschreiben. Was er schreibt, ist aber immer unbestätigt, und der Text
  davor bleibt für den Vergleich erhalten (`previous`).
- **Neu entscheiden, wenn** ein Kunde einen Prüfschritt vor jeder Änderung
  verlangt (dann doch Branches), oder wenn viele Personen gleichzeitig
  schreiben und der Write Lock zu lange warten lässt.

## References

- [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md), §5 «Schritt 4 — Rollen und Schreibfluss»
  und §10 «Eingänge aus anderen Entscheiden»
- [`taflux-konzept_verbessert.md`](../taflux-konzept_verbessert.md), Abschnitte «Rollenmodell» und
  «Schreib- und Merge-Workflow»
- [`further_dev/vier-augen-prinzip.md`](../further_dev/vier-augen-prinzip.md), [`further_dev/kuration.md`](../further_dev/kuration.md)
- ADR 0006 (Write Lock), ADR 0014 (Rollen je Bundle)
