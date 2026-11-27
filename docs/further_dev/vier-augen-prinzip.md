# Vier-Augen-Prinzip beim Bestätigen

Stand 2026-11-18: vorbereitet, nicht umgesetzt. Entschieden im Gespräch
zu den Rollen ([`entwurf/rollen.md`](../entwurf/rollen.md) §6, ADR 0014).

Mit ADR 0019 (2026-11-18) entschieden: Das Vier-Augen-Prinzip hängt nicht
am Merge, sondern an diesem Schalter.

**Gebaut am 2026-11-18, entschieden in ADR 0020.** Die Fragen unten sind
so beantwortet:

- Verfasser: ein eigenes Feld am Abschnitt (`last_change`), mit Prüfsumme
  über Titel, Text und Klassifizierung; bei `git_author: role` ein
  Pseudonym.
- Inhaltliche Änderung: Text, Titel, Klassifizierung.
- Agenten: Die Person, in deren Auftrag er schreibt, gilt als Verfasserin.
- Kleine Bundles: ein Hinweis beim Schalter, keine Prüfung.
- Schreiben und Bestätigen im selben Schritt: immer abgelehnt; der Editor
  bietet den Knopf nicht an.
- Rückwirkung: Bestehende Bestätigungen bleiben. Fehlt das Feld oder passt
  es nicht, lehnt taflux jede neue Bestätigung ab, bis jemand den
  Abschnitt über taflux speichert.

Was folgt, ist der Stand vor dem Entscheid.

## Das Problem

Im Regelfall ist dieselbe Gruppe maintainer und confirmer eines Bundles.
Eine Person kann dann einen Abschnitt schreiben und ihn gleich selbst
bestätigen. «Bestätigt» heisst dann nur: «die Verfasserin hält ihren
Text für richtig». Eine zweite Prüfung findet nicht statt.

## Die Regel

Ist in einem Bundle `four_eyes: true` gesetzt, darf einen Abschnitt nicht
bestätigen, wer ihn **zuletzt inhaltlich geändert** hat. Bestätigen muss
eine andere Person aus `confirmers`.

## Was zu klären ist, bevor es gebaut wird

- **Wer gilt als Verfasser?** Die Person der letzten inhaltlichen Änderung
  (Text, Titel, Klassifizierung), nicht die der letzten Bestätigung.
  Woher: aus git (`git_author`), oder ein eigenes Feld am Abschnitt. Mit
  `git_author: role` steht in git keine Person; dann braucht es das Feld
  am Abschnitt oder das Personen-Protokoll.
- **Agenten:** Schreibt ein Agent im Auftrag von Anna, gilt Anna als
  Verfasserin.
- **Kleine Bundles:** Mit nur einer Person in `confirmers` kann niemand
  mehr bestätigen. Das Werkzeug zum Setzen der Rollen sollte davor warnen.
- **Schreiben und Bestätigen im selben Schritt** ist bei `four_eyes: true`
  immer abgelehnt.
- **Rückwirkung:** Gilt die Regel nur für neue Bestätigungen, oder werden
  bestehende Selbst-Bestätigungen zur erneuten Prüfung vorgelegt?

## Heute

Das Feld `four_eyes` wird im Manifest gelesen und gespeichert. Im Editor
steht der Schalter in den Einstellungen des Bundles, deaktiviert, mit dem
Hinweis «noch nicht umgesetzt». Es hat keine Wirkung.
