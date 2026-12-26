# Nach einem Vorfall nachsehen, was ein Agent gelesen hat: verschlüsselt protokollieren

Stand: **baldigst umzusetzen**, noch nicht gebaut. Im Konzept heisst es
[Ladeprotokoll](../taflux-konzept_verbessert.md#das-ladeprotokoll-verschlüsselt-was-ein-agent-bekommen-hat).
taflux zeichnet heute keine Suchen auf
([ADR 0112](../adr/0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md)).

| | |
| --- | --- |
| **Aufwand** | mittel: Verschlüsseln und Schreiben sind klein. Dazu kommen Schlüssel, Frist, eigene Sicherung, ein Werkzeug zum Öffnen, Tests und ein ADR. |
| **Bester Zeitpunkt** | baldigst, auf jeden Fall vor dem ersten produktiven Betrieb: Was nicht aufgezeichnet wurde, fehlt nach einem Vorfall. |

## Wozu

Ein Agent am lokalen Endpunkt darf auch Geheimes lesen. Bringt ihn ein
versteckter Befehl in einem Text (prompt injection) dazu, es zu sammeln und
weiterzugeben, fragt die Firma danach: **Was ist wann hinausgegangen?** Heute gibt
es darauf keine Antwort.

## Was gebaut wird

taflux bekommt einen **öffentlichen Schlüssel**. Damit kann es schreiben, aber
nicht lesen. Der private Schlüssel zum Öffnen liegt ausserhalb von taflux.

- **Voreinstellung: aus.** Ohne Schlüssel wird nichts aufgezeichnet.
- **Aufgezeichnet wird je Antwort an einen Agenten:** Zeit, Endpunkt,
  Programm, Kennung der Person und die Kennungen der Abschnitte, die er
  bekommen hat, beim Suchen und beim direkten Lesen.
- **Der Suchtext wird nicht aufgezeichnet.** Nach einem Vorfall zählt, was
  hinausging. Der Suchtext verrät mehr über den Menschen als über den
  Schaden.
- **Alles in der Zeile ist verschlüsselt,** auch Zeit und Person.
- **Frist, zum Beispiel 90 Tage.** Danach löscht taflux die Tagesdatei.

## Wer darf öffnen?

Das entscheidet die Firma, nicht taflux. Sie kann den privaten Schlüssel zum
Beispiel in einen Tresor legen, den nur zwei Personen gemeinsam öffnen, oder
ihn in Teile aufteilen. In die Dokumentation gehört dazu ein Satz: **Nicht
der Administrator allein,** sonst schützt es die Mitarbeitenden nicht vor ihm.

## Die Sicherung

Einzelne Dateien aus bestehenden Sicherungen zu entfernen, ist heikel. Darum
gehört dieses Log **nicht in die normale Sicherung**, sondern in eine eigene
mit derselben Frist. Ganz ohne Sicherung wäre es nach einem Angriff auf den
Server vielleicht verloren.

## Grenzen

- **Verschlüsselt heisst nicht anonym.** Es bleiben Personendaten. Die
  Mitarbeitenden müssen davon wissen, und eine Fachperson muss es prüfen.
- **Wer den Server beherrscht,** kann künftige Anfragen trotzdem mitlesen.
- **Geht der private Schlüssel verloren,** ist das Log wertlos.
- **Es erkennt keinen Angriff.** Es hilft erst, wenn jemand einen Verdacht
  hat.

## Zu klären

1. Der Cloud-Endpunkt schreibt in einen eigenen Ordner, der nicht gesichert
   wird. Soll er überhaupt aufzeichnen? Geheimes kann er nicht ausliefern.
2. Womit verschlüsselt wird. Es soll ein verbreitetes Verfahren sein, das man
   auch ohne taflux öffnen kann.
3. Ein Cloud-Modell am lokalen Endpunkt erkennt man im Log nicht: taflux
   erfährt das Programm, aber nicht das Modell dahinter. Genügt das?
4. Ob ein Fehler beim Schreiben die Antwort verhindern soll. Beim Audit-Log
   ist es nicht so.

## Verworfen

- **Alle Suchen im Klartext aufzeichnen:** Gründe im ADR 0112.
- **Auslassungen zählen, um mit den Maintainern über die Einstufung zu
  reden:** Wer etwas vermisst, fragt nach. Falls es doch gewünscht wird,
  genügt eine Anzahl je Abschnitt und Tag.
- **Vor Angriffen warnen, wenn viele Suchen in kurzer Zeit kommen:** Wer
  langsam sucht, bleibt unbemerkt. Die Warnung täuscht Sicherheit vor.
