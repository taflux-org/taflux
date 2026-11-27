# ADR 0010 — Leserkreis an der Werkzeuggrenze: jedes Werkzeug nennt seine Eingaben, die Wissen bezeichnen, und sie werden geprüft, bevor es läuft

## Status

Accepted, 2026-11-17.

## Context

Die Suche hält den Leserkreis ein (ADR 0009). Aber rund 30 Werkzeuge öffnen
Dateien direkt über ihren Pfad: Notiz lesen (`read_note`), Abschnitt
schreiben (`write_section`), Verknüpfung setzen (`set_relation`) und viele
mehr. Keines prüfte den Leserkreis. Wer einen Dateinamen kannte, las und
schrieb jedes Bundle.

Worauf es dabei ankommt:

- **Viele Werkzeuge, und es kommen weitere dazu.** Eine Prüfung in jedem
  Werkzeug einzeln wird beim nächsten neuen Werkzeug vergessen.
- **Interne Prüfungen brauchen den ganzen Baum.** Der Commit-Gate prüft zum
  Beispiel Verweise über Bundle-Grenzen; dafür muss er auch Bundles sehen,
  die der Fragende nicht lesen darf.
- **Schreiben auf eine versteckte Datei ist gefährlich.** Sieht ein
  Werkzeug eine Datei nicht, kann es sie für nicht vorhanden halten, eine
  neue anlegen und so die bestehende überschreiben.
- **Die Liste der Werkzeuge** (`tool-registry.ts`) entscheidet schon heute
  allein, was ein Endpunkt anbietet; ein Werkzeug ohne Eintrag wird nicht
  angeboten. Eine Regel vor dem Tor ist dort prüfbar
  ([`arbeitsweise.md`, «Umgang mit Tests»](../arbeitsweise.md#tfx-277dd97): neue Regeln gehören vor das Tor, nicht hinein).
- **Namen und Existenz gelten nicht als Leck** (Bedrohungsmodell,
  [`entwurf/meilenstein-5.md`](../entwurf/meilenstein-5.md) §2).

### Out of Scope

- Wer schreiben oder bestätigen darf (Rollen, `maintainers`), regelt
  dieser Entscheid nicht; er regelt nur Lesen und das Schreiben dort, wo
  man nicht lesen darf.
- Woher der Fragende und seine Gruppen kommen, regelt dieser Entscheid
  nicht (ADR 0011).
- Die Suche regelt ADR 0009.

## Decision

1. **Jedes Werkzeug gibt in der Liste der Werkzeuge an, wie es dem
   Leserkreis begegnet** (Feld `readerCircle`). Die Angabe ist Pflicht:
   Ohne sie lässt sich ein Werkzeug nicht eintragen, der Bau scheitert.
2. **Die Eingaben, die Wissen bezeichnen, werden ausdrücklich genannt**, je
   mit ihrer Art:
   - `file`: ein Pfad zu einer Wissensdatei;
   - `bundle`: der Pfad eines Bundles oder eines Ordners darin;
   - `ref`: eine Abschnitts-Adresse (`sec-…`, `pfad.md#sec-…`,
     `bnd_…:sec-…`), aufgelöst gegen die Datei des Werkzeugs.
3. **Geprüft wird vor dem Werkzeug**, an einer Stelle für alle Werkzeuge
   (`registerTools`), bei schreibenden Werkzeugen innerhalb der
   Schreibsperre (ADR 0006). Liegt eine Eingabe in einem Bundle, das der
   Fragende nicht lesen darf, läuft das Werkzeug nicht: Es wird nichts
   gelesen und nichts geschrieben.
4. **Die Antwort lautet «nicht lesbar», nicht «nicht gefunden»**: Kennung
   `bundle_not_readable`, Text in allen vier Sprachen des Editors. Name und
   Existenz sind kein Leck; «nicht gefunden» würde Person und Agent nach
   etwas suchen lassen, das da ist.
5. **Schreiben in ein Bundle, das man nicht lesen darf, wird ebenso
   abgewiesen.**
6. **Die Antwort jedes Werkzeugs gehört einer von vier Arten an**, ebenfalls
   in der Liste angegeben:
   - `addressed`: Sie enthält nichts über die geprüften Eingaben hinaus.
   - `filtered`: Sie enthält Einträge aus mehreren Bundles; das Werkzeug
     filtert sie selbst auf lesbare Bundles (Liste der Notizen,
     Verknüpfungen, Prüfliste, Quarantäne, Suche).
   - `structure`: Sie enthält keinen Text und keinen Titel eines
     Abschnitts, nur Namen, Pfade, Kennungen und Zahlen.
   - `repo_wide`: Das Werkzeug pflegt den ganzen Bestand (Vokabular,
     abgeleitete Dateien, Verweise, Zurücksetzen) und prüft keinen
     Leserkreis. Solche Werkzeuge sind nur für Menschen.
7. **Dateien ausserhalb jedes Bundles haben keinen Leserkreis**; für sie
   prüft die Werkzeuggrenze nichts. Ein Mensch muss sie sehen können, um
   sie in ein Bundle abzulegen.

## Considered Options

**Eine Prüfung in jedem Werkzeug.** Verworfen: bei rund 30 Werkzeugen wird
sie beim nächsten vergessen, und ein Test kann nicht sehen, ob ein neues
Werkzeug sie hat.

**Eine gefilterte Sicht auf die Dateien je Anfrage** (Variante B): Das
Werkzeug sieht nur Dateien lesbarer Bundles. Wirkt überall auf einmal.
Verworfen, weil die internen Prüfungen den ganzen Baum brauchen (zwei
Sichten im selben Vorgang) und weil ein Schreibvorgang auf eine versteckte
Datei sie für nicht vorhanden halten und überschreiben könnte.

**Die Prüfung aus dem Eingabeschema ableiten** (jede Eingabe namens `file`
ist ein Pfad). Verworfen: Gleiche Namen bedeuten Verschiedenes (`to` ist bei
`file_note` ein Bundle, bei `rename_vocabulary_term` ein Begriff). Die
ausdrückliche Angabe ist lesbarer und prüfbar.

## Consequences

- Ein neues Werkzeug muss sagen, wie es dem Leserkreis begegnet, sonst baut
  es nicht. Ein Test vergleicht jede genannte Eingabe mit dem Eingabeschema
  des Werkzeugs, damit ein Tippfehler die Prüfung nicht still abschaltet.
  Ein weiterer Test hält fest, dass `repo_wide`-Werkzeuge nur für Menschen
  sind.
- Jeder Werkzeugaufruf mit einer solchen Eingabe liest die Manifeste neu
  (wie die Suche, ADR 0009).
- Die Einordnung als `addressed` oder `structure` ist eine Behauptung über
  die Antwort des Werkzeugs, die kein Test allgemein prüft. Ändert sich die
  Antwort eines Werkzeugs, ist die Einordnung mitzuprüfen.
- `repo_wide`-Werkzeuge ändern auch Dateien, die der aufrufende Mensch nicht
  lesen darf. Neu zu entscheiden mit den Rollen: Dann sollten sie eine Rolle
  verlangen (Kuration oder Repo-Owner), nicht nur «Mensch».
- Ob Dateien ausserhalb jedes Bundles nur für Menschen lesbar sein sollen,
  ist offen (`docs/uebergabe/todo.md` §S).

## References

- Code: `packages/mcp-server/src/tool-registry.ts` (`ReaderCircle`,
  `TOOL_CAPABILITIES`), `packages/mcp-server/src/reader-circle.ts`,
  `packages/mcp-server/src/tools.ts` (`registerTools`),
  `packages/knowledge-store/src/reasons.ts` (`bundle_not_readable`),
  `packages/editor/src/locales/*.json` (`srv.bundle_not_readable`)
- Tests: `packages/mcp-server/test/reader-circle-tools.test.ts`
- Entwurf: [`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md) §5 (Schritt 3), §7
- ADR 0006, ADR 0009
