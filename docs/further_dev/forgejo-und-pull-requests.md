# Forgejo: `main` schützen, Pull Requests von aussen

Stand 2026-11-18: zurückgestellt, nicht gebaut. Entschieden ist der
Grundsatz (ADR 0019): Alles, was durch taflux geht, kommt direkt auf
`main`. Pull Requests (PR, Antrag auf Übernahme einer Änderung) gibt es nur
für Änderungen, die an taflux vorbei entstehen. Diese Notiz hält fest, was
dafür zu bauen wäre und was bis dahin gilt.

## Bis dahin: Änderungen von aussen von Hand, danach neu indexieren

Es gilt weiter die Betriebsregel aus ADR 0014, Punkt 8 (`INSTALL.md`,
«Betriebsregel»): Nur das Konto, unter dem der taflux-Server läuft, hat
Schreibrechte auf das git-Repository mit dem Wissen.

Muss doch etwas an taflux vorbei geändert werden, etwa viele Dateien auf
einmal:

1. **Wer:** eine Person mit Zugang zum Server, auf dem die Arbeitskopie des
   Wissens-Repositorys liegt. Sie ändert die Dateien von Hand und committet.
2. **Wann:** wenn niemand gleichzeitig über taflux schreibt. taflux
   wartet zwar auf die Sperre von git (`index.lock`, ADR 0006), kennt die
   Änderung aber erst nach dem Commit.
3. **Was danach von selbst geschieht:**
   - Ein geänderter Abschnitt passt nicht mehr zu seiner Bestätigung (die
     Bestätigung hängt an einer Prüfsumme über den Text). Er gilt darum als
     unbestätigt und verlässt den Raum `cloud`.
   - Ist im Bundle das Vier-Augen-Prinzip an, passt auch die Angabe
     «zuletzt geändert von» nicht mehr zum Inhalt. taflux lehnt jede
     Bestätigung ab, bis jemand den Abschnitt über taflux speichert. Danach
     bestätigt eine andere Person.
   - Eine neue Überschrift ohne Abschnitts-ID sperrt die Datei für
     Schreibvorgänge, bis ein Mensch sie im Editor aufnimmt (Quarantäne →
     «In Quarantäne aufnehmen») oder entfernt ([`betriebshandbuch.md`](../betriebshandbuch.md),
     Abschnitt zu Text ohne Abschnitts-ID).
4. **Neu indexieren:** Der Indexdienst sieht den neuen Commit bei seiner
   nächsten Prüfung, spätestens nach 5 Minuten (ADR 0007). Wer nicht warten
   will, baut den Index im Editor neu (Einstellungen, als admin) oder mit dem
   Werkzeug `rebuild_index`.

## Was zu bauen wäre

### `main` in Forgejo schützen

- Forgejo kommt in den Compose-Verbund, mit dem Wissens-Repository darin.
- Branch Protection (die Einstellung, wer auf einen Branch schreiben darf)
  für `main`: Pushen darf nur das Dienstkonto des taflux-Servers. Kein
  Force-Push.
- Der taflux-Server pusht nach jedem Commit nach Forgejo, oder Forgejo ist
  selbst der Ort der Arbeitskopie. Zu entscheiden.

### Pull Requests von aussen

Entschieden (ADR 0019): Mergen darf, wer in jedem berührten Bundle die
Rolle maintainer hat. Den Merge führt der taflux-Server aus, unter dem Write
Lock und durch das Commit-Gate. Ein Pull Request bringt keine Bestätigung
mit.

Offen, mit einem Vorschlag je Punkt:

1. **Wie erfährt taflux von einem Pull Request?**
   - (a) Forgejo ruft taflux bei jedem neuen oder geänderten Pull Request
     auf (Webhook).
   - (b) taflux fragt Forgejo regelmässig nach offenen Pull Requests
     (Abfrage über die API von Forgejo).
   - *Vorschlag:* (b) zuerst. Es braucht keinen Weg von Forgejo zu taflux
     und keine Prüfung, ob ein Webhook echt ist. Die Liste ist ohnehin
     klein.
2. **Wo sitzt der Knopf zum Mergen?**
   - *Vorschlag:* in der Seitenleiste des Editors ein Eintrag «Pull
     Requests» mit der Zahl der offenen. Er ist nur sichtbar für Personen,
     die in mindestens einem berührten Bundle maintainer sind. Die Seite
     zeigt je Pull Request die berührten Notizen, je Abschnitt alt und
     neu, und den Knopf «Übernehmen». Bei einem Konflikt öffnet sich der
     Merge in drei Spalten (Meilenstein 5, Schritt 6).
3. **Wie weist das Commit-Gate eine mitgebrachte Bestätigung ab?** Ein
   Pull Request könnte im Header einen Eintrag `human:…` unter `verified`
   oder eine Angabe «zuletzt geändert von» mitbringen. Die Prüfung der
   Autorenschaft im Commit-Gate lässt neue `human:`-Einträge heute nur auf
   dem Bestätigungsweg zu. Ein Merge ist kein Bestätigungsweg und würde
   darum abgewiesen. Ob «abweisen» oder «Eintrag beim Merge entfernen»
   besser ist, ist zu entscheiden. Das Commit-Gate ist eine
   sicherheitskritische Stelle ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)): nur mit
   Rückfrage.
4. **Wer gilt als Verfasser der Änderungen eines Pull Requests?** Für das
   Vier-Augen-Prinzip: die Person, die mergt, oder die Person, die den Pull
   Request geöffnet hat (aus Forgejo)? *Vorschlag:* die Person, die
   mergt. Nur sie ist bei taflux angemeldet und geprüft.
5. **Branch Protection «up to date before merge»** (ein Pull Request muss
   den aktuellen Stand von `main` enthalten): Weil taflux laufend auf
   `main` schreibt, wäre ein Pull Request fast immer veraltet. *Vorschlag:*
   nicht verlangen. taflux mergt selbst und prüft das Ergebnis im
   Commit-Gate.
