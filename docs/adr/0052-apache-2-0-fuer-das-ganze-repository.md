# ADR 0052 — taflux steht vollständig unter der Apache License 2.0; das gestufte Lizenzmodell entfällt

## Status

Accepted, 2026-11-27. Löst im Konzept das gestufte Lizenzmodell ab:
[USP 5, Absatz «offener Kern»](../taflux-konzept_verbessert.md#tfx-b4f1aa1)
und im Abschnitt [Roadmap](../taflux-konzept_verbessert.md#tfx-ebee3be) die
Spalte «Lizenz und Produkt» und die Absätze zum Lizenzmodell.

## Context

Bis zu diesem Entscheid hatte taflux keine Lizenz. Ohne Lizenz darf
niemand den Code benutzen, verändern oder weitergeben; eine
Veröffentlichung wäre kein Open Source.

Das Konzept sah zwei Stufen vor:

- taflux Core (Meilenstein 1–4) steht dauerhaft unter einer Lizenz, die
  die Open Source Initiative (OSI) anerkennt.
- Was darüber liegt (ab Meilenstein 5: Anmeldung über OpenID Connect
  (OIDC), PostgreSQL, Betrieb im Team), erscheint zuerst nur einsehbar,
  nicht unter einer OSI-Lizenz, und fällt zwölf Monate nach jeder
  Fassung in dieselbe freie Lizenz. Bezahlt werden sollte in dieser Zeit
  der Betrieb im Team.

Die Lage am 2026-11-27, drei Tage vor der Veröffentlichung:

- Der Code enthält Meilenstein 5 schon. Er ist nicht nach Ordnern
  getrennt: Die Anmeldung über OIDC steht im selben Server wie der Kern,
  PostgreSQL ist seit [ADR 0030](0030-ein-indexdienst-fuer-jeden-betrieb-sqlite-entfernt.md)
  der einzige Index. Zwei Lizenzen liessen sich nur mit einem Umbau
  trennen.
- Das Konzept nannte selbst den Preis des gestuften Modells: zwei
  Lizenzzonen im selben Repository, mit einem Umwandlungsdatum je Fassung,
  als dauerhafte Pflegearbeit.
- Das Thema ist komplex, und taflux muss weiterentwickelt werden, auch
  von anderen. Eine Lizenz, die Firmen ohne Rückfrage bei ihrer
  Rechtsabteilung einsetzen dürfen, senkt die Hürde dafür.
- Ein Fork (eine Abspaltung, die jemand eigenständig weiterentwickelt),
  der taflux als geschlossenen Dienst anbietet, ist wenig wahrscheinlich:
  Wer das will, muss das Verfahren und das Datenmodell verstehen und
  pflegen.

### Out of Scope

- Wie taflux Geld verdient, regelt dieser Entscheid nicht.
- Die Lizenzen der Abhängigkeiten regelt dieser Entscheid nicht. pg_search
  im Image der Datenbank (`docker/postgres/Dockerfile`) steht unter der
  GNU Affero General Public License 3.0 (AGPL-3.0); wer dieses Image
  weitergibt, muss dessen Quelltext bereitstellen.
- Ob Beiträge von aussen eine Vereinbarung brauchen (Contributor License
  Agreement (CLA) oder Developer Certificate of Origin (DCO)), regelt
  dieser Entscheid nicht.

## Decision

1. Das ganze Repository steht unter der Apache License 2.0
   (`Apache-2.0`): die Datei `LICENSE` im Projektordner und das Feld
   `license` in jeder `package.json`. Kein Teil steht unter einer anderen
   Lizenz.
2. Es gibt kein gestuftes Modell mehr: keine Teile, die zuerst nur
   einsehbar sind, und kein Umwandlungsdatum.
3. Begründung des Nutzers: Es besteht wenig Druck durch Forks, das Thema
   ist komplex und muss weiterentwickelt werden. Die Kommerzialisierung
   läuft nicht über die Lizenz.

## Considered Options

- **Das gestufte Modell aus dem Konzept** (Core unter einer OSI-Lizenz,
  Meilenstein 5 und höher zuerst nur einsehbar). Verworfen: Der Code
  lässt sich nicht ohne Umbau in zwei Lizenzzonen teilen, und die Pflege
  zweier Zonen mit Umwandlungsdaten kostet dauerhaft.
- **GNU Affero General Public License 3.0 (AGPL-3.0)** für alles. Auch
  eine OSI-Lizenz; wer taflux verändert und weitergibt oder als Dienst
  anbietet, muss seine Änderungen offenlegen, und der Inhaber der Rechte
  könnte daneben Lizenzen gegen Geld vergeben (Dual Licensing).
  Verworfen: Manche Rechtsabteilungen schliessen AGPL aus, und der Schutz
  vor geschlossenen Forks wiegt bei geringem Druck durch Forks weniger als
  eine niedrige Hürde für den Einsatz.
- **Business Source License 1.1 (BSL)** für alles, nach zwölf Monaten
  Apache-2.0. Verworfen: Das ist keine OSI-Lizenz, also kein Open Source,
  und es bräche die Zusage, dass der Kern von Anfang an frei ist.

## Consequences

- Jeder darf taflux benutzen, verändern, weitergeben und verkaufen, auch
  als geschlossenen Dienst. Die Apache License 2.0 gewährt dabei eine
  Lizenz an den Patenten der Beitragenden und verlangt, dass Weitergaben
  die Lizenz und Hinweise auf Änderungen mitführen.
- Der Code ist von Anfang an prüfbar. Das stützt die Sicherheitszusagen
  (USP 2), und wer taflux einsetzt, hängt nicht vom Fortbestand des
  Anbieters ab. Diese beiden Vorteile hatte das Konzept dem gestuften
  Modell zugeschrieben; sie gelten jetzt ohne Frist.
- Beiträge, die jemand zu taflux einreicht, stehen ohne eigene
  Vereinbarung unter derselben Lizenz (Apache License 2.0, Abschnitt 5).
- Der Entscheid lässt sich für veröffentlichte Fassungen nicht
  zurücknehmen: Was unter Apache-2.0 veröffentlicht ist, bleibt es.
  Spätere Fassungen könnte der Inhaber der Rechte anders lizenzieren,
  solange Beiträge Dritter das nicht verhindern.
- Neu zu entscheiden wäre, wenn ein geschlossener Fork die
  Weiterentwicklung von taflux spürbar schwächt.

## References

- `LICENSE` (Text der Apache License 2.0), `package.json` und
  `packages/*/package.json` (Feld `license`).
- [`taflux-konzept_verbessert.md`](../taflux-konzept_verbessert.md#tfx-ebee3be),
  Abschnitt «Roadmap», mit dem früheren Modell.
- `docker/postgres/Dockerfile` (pg_search, AGPL-3.0).
- Apache License 2.0: <https://www.apache.org/licenses/LICENSE-2.0>
