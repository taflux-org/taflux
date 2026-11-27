# ADR 0043 — Im Suchpanel wählt nur die Tastatur aus; die Maus zeigt nur

## Status

Accepted, 2026-11-25, vom Nutzer so entschieden (Variante D unten).

## Context

Das Suchpanel öffnet sich unter dem Suchfeld (⌘K). Es zeigt Zeilen:
Vorschläge für Filter, die letzten Suchen, Treffer der Vorschau und im
Befehlsmodus («/») Ansichten und Befehle. Enter führt eine Zeile aus, ↑/↓
bewegen die Auswahl (`packages/editor/src/panels/SearchField.tsx`).

Bis zu diesem Entscheid setzte auch die Maus die Auswahl: Jede Zeile
reagierte auf `mouseenter`. Chrome meldet `mouseenter` aber auch dann,
wenn sich die Maus nicht bewegt, sondern eine Zeile unter den ruhenden
Zeiger rutscht, weil das Panel sich neu aufbaut. Diese Meldung kommt zu
einem Zeitpunkt, der vom Takt abhängt.

Gefunden am Browser-Test «⌘K, «/rev», Enter: from a note to «To review»
without the mouse» (`packages/editor/e2e/navigation.e2e.ts`). Er war in
zwei von drei ganzen Läufen rot: Der Zeiger stand noch dort, wo der Test
zuvor geklickt hatte; bei «/rev» erschien darunter die Zeile «Start the
review run»; Enter startete den Prüfdurchgang statt die Liste «To review»
zu öffnen. Im Alltag geschieht dasselbe: Wer die Maus über dem Panel
liegen lässt, tippt und Enter drückt, kann eine Zeile ausführen, die er nie
gewählt hat.

### Out of Scope

- Die Ergebnisliste unter dem Suchfeld und ihre Tastenkürzel regelt dieser
  Entscheid nicht.
- Das Verhalten bei Touch-Bedienung regelt dieser Entscheid nicht.

## Decision

- **Nur ↑/↓ wählen eine Zeile aus.** Die gewählte Zeile ist deutlich
  markiert (Klasse `cur`), und nur sie führt Enter aus.
- **Die Maus zeigt nur auf eine Zeile**, und zwar erst nach einer echten
  Bewegung: Die Stelle des Zeigers muss sich seit der letzten Meldung
  geändert haben. Eine Meldung an derselben Stelle stammt vom Browser nach
  einem Neuaufbau, nicht vom Menschen, und wird nicht beachtet. Die Zeile
  unter der Maus ist schwächer markiert (Klasse `hov`).
- **Immer nur eine Markierung:** Eine echte Bewegung der Maus löscht die
  Auswahl der Tastatur; ↑/↓ löschen die Markierung der Maus.
- **↑/↓ setzen bei der Zeile unter der Maus fort:** ↓ wählt die Zeile
  darunter, ↑ die darüber.
- **Enter ohne Auswahl der Tastatur** startet die Suche, wie bisher ohne
  Auswahl.
- **Im Befehlsmodus** ist ohne Auswahl und ohne Maus auf einer Zeile die
  erste Zeile markiert; Enter führt sie aus. Zeigt die Maus auf eine
  Zeile, tut Enter nichts, bis mit ↑/↓ gewählt oder geklickt wird.
- **Ein Klick** führt die Zeile aus, wie bisher.
- Beim Tippen verschwinden Auswahl und Markierung der Maus.

Begründung: Enter tut nur, was deutlich markiert ist und mit der Tastatur
gewählt wurde. Damit hängt das Ergebnis von Enter nicht mehr vom Takt ab,
auf keinem Rechner. Bildschirmleser lesen die gewählte Zeile vor
(`aria-activedescendant`) und springen bei Mausbewegungen nicht mehr mit.

## Considered Options

- **Bis 2026-11-25: Maus und Tasten setzen dieselbe Auswahl**
  (`onMouseEnter`). Gewählt, damit nie zwei Zeilen gleich hell
  leuchten (eine unter der Maus, eine durch ↓). Verworfen, weil eine Zeile
  unter dem ruhenden Zeiger die Auswahl übernimmt und Enter sie ausführt.
- **A: Die Maus wählt erst 0,6 s nach dem letzten Zeichen und der letzten
  Aktualisierung des Panels.** Verworfen: Baut das Panel länger als 0,6 s
  auf (langsamer Rechner, Last), kommt die Meldung des Browsers nach der
  Sperre, und der Fehler bleibt. Die Lösung tritt gegen den Takt an, der
  den Fehler verursacht; im Test nur mit Wartezeiten prüfbar.
- **B: Die Maus wählt wie bisher, aber nur nach einer echten Bewegung.**
  Behebt den Fehler, lässt aber Enter weiter ausführen, was nur die Maus
  berührt hat. Verworfen zugunsten von D.
- **C: Die Maus wählt nichts; Enter nur nach ↑/↓; die Zeile unter der Maus
  schwach markiert, die Auswahl der Tastatur bleibt daneben stehen.**
  Verworfen, weil zwei Markierungen zugleich sichtbar sein können.

## Consequences

- Wer eine Zeile mit der Maus berührt und Enter drückt, bekommt nicht diese
  Zeile, sondern die Suche (im Befehlsmodus: nichts). Er sieht das, weil
  die Zeile nur schwach markiert ist.
- Die erste Meldung des Zeigers nach dem Laden zählt nie als Bewegung, weil
  es keine frühere Stelle zum Vergleich gibt. Eine echte Bewegung erzeugt
  viele Meldungen; die zweite zählt.
- Tests: `packages/editor/e2e/navigation.e2e.ts` (Abschnitt «the mouse
  chooses nothing for Enter») und
  `packages/editor/test/hits-and-keys.test.tsx` («one mark only…», «a
  report of the pointer at the same place…»).

## References

- `packages/editor/src/panels/SearchField.tsx` (`pointAt`, `marked`)
- `packages/editor/src/styles.css` (`.cur`, `.hov`)
- [ADR README](README.md)
