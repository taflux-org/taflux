# ADR 0001 — Mehrsprachigkeit des Editors ohne i18n-Bibliothek

## Status

Accepted, 2026-09-29.

## Context

Der Editor spricht Deutsch, Englisch, Italienisch und Französisch (`de-CH`,
`en-US`, `it-CH`, `fr-CH`). Bis zu diesem Entscheid lagen die Texte als
TypeScript-Objekt in `lib/i18n.tsx`; Texte mit Werten waren Funktionen. Das
genügte für zwei Sprachen. Es liess sich aber nicht an Übersetzer
weitergeben, und Plurale waren mit `(s)` behelfsmässig gelöst.

Das alte Modell hatte drei Eigenschaften, die erhalten bleiben sollten:

1. **Der Compiler meldet Fehler in den Texten.** Ein unbekannter Schlüssel
   (key), ein fehlender oder überzähliger Wert, ein Text, der Werte braucht
   und keine bekommt: Alles fiel beim `typecheck` auf, nicht erst beim
   Anwender.
2. **Übersetzungen sind reine Anzeige.** Gespeichert wird kanonisches
   Englisch. `kind`, Abschnittsinhalte und kuratierte Begriffe werden nie
   übersetzt, und nichts aus der Übersetzungsschicht geht je an ein
   Werkzeug (Kopf von `lib/i18n.tsx`).
3. **Fachliche Bezeichnungen werden als TypeScript-Konstanten festgelegt.**
   Wie Achsenwerte in der Oberfläche heissen, welche Suchschlüssel es gibt 
   und welche Schreibweisen die Suche als gleichbedeutend versteht, ist
   keine gewöhnliche Übersetzungsarbeit. Diese Bezeichnungen müssen eindeutig 
   sein: Zwei Werte dürfen in derselben Sprache nicht gleich heissen, und 
   eine Schreibweise darf nicht in zwei Sprachen Verschiedenes bedeuten. 
   Deshalb stehen sie im Code und nicht in den Sprachdateien, und ein Test  
   prüft sie.

Dazu kamen die Rahmenbedingungen des Auftrags: keine neuen
Laufzeit-Abhängigkeiten (runtime dependencies), **keine Logik in den Texten**
und keine eigene Template-Sprache.

### Out of Scope

- Übersetzung von gespeicherten Werten, Abschnittsinhalten und kuratierten
  Begriffen: Sie werden nie übersetzt.
- Formatierung von Zahlen, Datum und Währung in Texten über `formatDate`
  hinaus.
- Anbindung an Übersetzungsplattformen (XLIFF, PO, ICU).

## Decision

Wir bauen eine kleine eigene Lösung aus vier Teilen, ohne Bibliothek.

**1. Texte als flaches JSON je Sprache** (`src/locales/*.json`, beim Entscheid
549 Schlüssel). Ein Text ist entweder

- ein String mit benannten Platzhaltern (placeholders), z. B.
  `"„{term}“ umbenennen"`, oder
- ein Plural-Objekt nach den Kategorien von `Intl.PluralRules`, gesteuert
  über `count`: `{ "one": …, "other": … }`.

Mehr kann ein Text nicht. Braucht ein Satz eine Verzweigung, wird er in
mehrere Schlüssel geteilt, und der Code wählt.

**2. Ein Generator statt einer Prüfung zur Laufzeit**
(`scripts/gen-i18n-types.mjs`, rund 190 Zeilen, nur Node). Er prüft alle
Sprachen gegen `en-US.json`: gleiche Schlüssel, gleiche Platzhalter je
Schlüssel, gültige Plural-Kategorien je Sprache (`other` immer, `one` wo die
Sprache es kennt, `many` freiwillig). Er erzeugt die TypeScript-Typen `Key`
und `ParamMap`. `typecheck` und `test` rufen ihn mit `--check` auf, und ein
Vitest-Test fährt denselben Check. So bleibt Eigenschaft 1 erhalten:
`t("vp.dropSynTitle", { syn })` ohne `term` ist ein Compilerfehler.

**3. Eine Laufzeit (runtime) von rund 50 Zeilen** in `lib/i18n.tsx`:

- `t(key, params)` ersetzt Platzhalter und wählt die Pluralform über
  `new Intl.PluralRules(locale)`.
- `tx(key, params)` erlaubt um einen Platzhalterwert genau ein Element aus
  einer festen Liste (`strong`, `em`, `code`, `kbd`, `mark`). Die
  Auszeichnung (markup) kommt aus dem Code, nie aus einer Sprachdatei; alles
  andere ist ein Compilerfehler und wirft zur Laufzeit.
- `serverMessage(res, fallback)` zeigt eine Server-Meldung in der Sprache
  der Oberfläche (Punkt 4).

Alle Sprachen werden gebündelt, nichts wird nachgeladen.

**4. Server-Meldungen mit Kennung (reason code).** Der Server liefert neben
dem englischen Text eine Kennung und die Werte
(`structuredContent.error.reason` und `params`). Die Kennungen und ihre
Parameternamen stehen an einer Stelle, `knowledge-store/src/reasons.ts`, und
der Compiler prüft sie dort, wo der Fehler geworfen wird. Der Editor übersetzt
`srv.<kennung>` und fällt sonst auf den englischen Text zurück. Ein Test
prüft, dass es zu jeder Kennung einen Text gibt, dessen Platzhalter genau
ihre Werte sind. Der Text, den das Sprachmodell liest, bleibt englisch und
unverändert.

Die fachlichen Bezeichnungen (VALUE_LABEL, KEY_LABEL, AXIS_LABEL, KIND_LABEL, 
Aliase der Suchsprache) werden als TypeScript-Konstanten festgelegt, nicht 
in den JSON-Dateien. buildAliases meldet jede Schreibweise, die in 
zwei Sprachen Verschiedenes bedeutet, und ein Test verhindert solche 
Kollisionen.

### Begründung: warum «keine Logik im Text»

Mit «Logik im Text» sind die Ausdrucksmittel gemeint, die Übersetzungsbibliotheken
wie i18next oder ICU MessageFormat bieten: Fallunterscheidungen (`select`),
Verweise auf andere Schlüssel (nesting), Formatierungsanweisungen und
Auszeichnung (markup). Mit ihnen entscheidet der Übersetzungstext, was angezeigt
wird, und nicht mehr der Code. Fünf Gründe sprechen dagegen.

**1. Der Compiler prüft nur, was im Code steht.** Bei flachen Texten ist die
Prüfung vollständig: Stimmen Schlüssel und Platzhalter in allen Sprachen
überein, kann nichts fehlen. Logik im Text kann der Compiler nicht prüfen.

*Beispiel (echt, vor der Umstellung):*

```ts
"md.placement": (level, where) => `h${level} → ${where} of this note`,
"md.placement": (level, where) =>
  `h${level} → ${where === "child" ? "Unterabschnitt" : "Nachbar"} dieses Abschnitts`,
```

Nur die deutsche Fassung unterschied die Fälle. Auf Englisch stand deshalb der
interne Wert in der Oberfläche: «h3 → child of this note». Der Compiler merkte
nichts, weil beide Funktionen dieselben Parameter hatten. Heute gibt es zwei
Schlüssel (`md.placementChild`, `md.placementSibling`), und der Code wählt
zwischen ihnen.

**2. Alle Sprachen müssen dasselbe aussagen.** Viele Texte in taflux handeln von
Berechtigung und Vertrauen. Steht eine Fallunterscheidung im Code, gilt sie in
allen Sprachen gleich. Steht sie im Text, kann sie in einer Sprache anders
ausfallen. Eine falsche Aussage wiegt in diesem Projekt schwerer als eine
fehlende ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)).

*Beispiel (angenommen):*

```json
"quar.releaseTitle": "{trust, select, confirmed {Gilt danach als geprüft.} other {In den normalen Prüfzyklus, unbestätigt. Du bürgst nicht dafür.}}"
```

Verwendet die italienische Übersetzung versehentlich für beide Fälle den
ersten Satz, steht auf Italienisch «gilt danach als geprüft», obwohl den Text
niemand gelesen hat. Genau diese Aussage darf taflux nie machen.

**3. Übersetzer programmieren nicht, und im Review wirkt Logik wie Text.** Eine
fehlende Klammer in der französischen Datei führt zu einem Fehler, der nur auf
Französisch auftritt. Im Review sieht neues Verhalten aus wie eine neue
Formulierung:

```diff
-  "bt.plainYes": "Non — les mêmes lecteurs qu’au-dessus.",
+  "bt.plainYes": "{readers, select, everyone {Non — tout le monde lit déjà.} other {Non — les mêmes lecteurs qu’au-dessus.}}",
```

Ohne Logik im Text muss eine solche Fallunterscheidung im Code umgesetzt
werden, und das Review prüft sie dort als Verhalten.

**4. Tests erreichen nur den Code.** Eine Fallunterscheidung im Code lässt sich
testen, eine in einer JSON-Datei nicht ([`arbeitsweise.md`, «Umgang mit Tests»](../arbeitsweise.md#tfx-277dd97)). Ob eine
Überschrift Unterabschnitt oder Nachbar wird, entscheidet `placementOf` in
`lib/headings.ts`. `relations.test.tsx` prüft das einmal, und die Prüfung gilt
für alle Sprachen.

**5. Auszeichnung ist Logik.** Ein Link oder ein hervorgehobenes Element
bestimmt, was ein Klick tut oder was auffällt. Mit der `Trans`-Komponente von
react-i18next stünden nummerierte Tags im Text (`<1>…</1>`). Dann bestimmt der
Code, wohin `<2>` führt, und die Übersetzung, wo `<2>` steht. Ohne Logik im Text
enthält die Übersetzung nur einen Platzhalter. Die Auszeichnung setzt der Code
mit `tx`, und zwar nur Elemente aus einer festen Liste:
`tx("bt.noBundlesWhere", { path: { code: "bundles/" } })`. Ein Link ist dort
nicht vorgesehen. Wer trotzdem einen setzt, bekommt einen Compilerfehler, und
zur Laufzeit wird ein Fehler geworfen.

**Erlaubt sind benannte Platzhalter und Plurale.** Die Pluralform wählt
`Intl.PluralRules` nach festen Sprachregeln, nicht der Text. Der Generator
prüft, dass jede Sprache genau ihre Kategorien liefert:

```json
"home.inbox": { "one": "{count} note dans les arrivées", "other": "{count} notes dans les arrivées" }
```

**Kosten:** Vor der Umstellung passten 5 von 66 Texten mit Werten nicht ins
flache Format. Jeder liess sich in zwei oder drei Schlüssel aufteilen, zwischen
denen der Code wählt:

```ts
t("ba.imported", { count, file }) +
(renamed ? t("ba.importedRenamed", { renamed }) : "") +
(dropped ? t("ba.importedDropped", { dropped }) : "")
```

## Considered Options

Geprüft wurden die Lösungen, die für ein React- und TypeScript-Projekt
naheliegen. Keine ist schlecht; sie lösen ein grösseres Problem und bringen
dafür genau das mit, was wir ausschliessen.

**i18next mit react-i18next.** Das verbreitetste Paket. Verworfen, weil:

- **es Logik in die Texte bringt:** Ein Text kann andere Schlüssel einbetten
  (`$t(…)`, nesting), Werte formatieren (formatter in der
  Platzhalter-Syntax) und nach Kontext verzweigen. Plurale laufen über
  Suffixe am Schlüssel (`key_one`, `key_other`), also über eine
  Namenskonvention statt über eine Struktur. Die Regel «keine Logik im Text»
  müssten wir gegen die Bibliothek durchsetzen, statt dass sie aus dem
  Format folgt;
- **die `Trans`-Komponente Auszeichnung in die Texte legt** (nummerierte
  Tags, `<1>…</1>`);
- **zwei Laufzeit-Abhängigkeiten dazukämen** (`i18next`, `react-i18next`)

Ob die TypeScript-Anbindung von i18next fehlende oder überzählige Werte
streng meldet, liess sich beim Entscheid nicht an der aktuellen
Dokumentation prüfen; für den Entscheid ist das irrelevant.

**FormatJS / react-intl (ICU MessageFormat).** Der verbreitetste Standard für
Übersetzungstexte — und genau deshalb unpassend: ICU **ist** eine
Template-Sprache mit verschachtelbarem `plural`, `select` und
`selectordinal`. Die Plural-Frage, die wir haben, deckt `Intl.PluralRules`
ohne Parser ab. Dazu käme eine Laufzeit-Abhängigkeit.

**Lingui.** Arbeitet mit Makros im Quellcode und zieht die Texte in Kataloge
(meist PO). Verlangt ein Compiler-Plugin (Babel oder SWC) und kehrt die
Quelle der Wahrheit (source of truth) um: Die Schlüssel entstehen aus dem
Code, nicht aus `en-US.json`. Nutzt ebenfalls ICU.

**typesafe-i18n.** Kommt unserer Lösung am nächsten: Generator für Typen und
kleine Laufzeit. Bringt aber eine eigene Syntax für Platzhalter, Plurale und
Formatter in den Texten mit und wäre eine Laufzeit-Abhängigkeit.

**Project Fluent.** Sprachlich das ausdrucksstärkste Format (select
expressions, terms, attributes). Es gibt Übersetzern mit Absicht die
Verzweigung in die Hand — das Gegenteil unserer Regel.

**Warum die eigene Lösung genügt:** Gebraucht wird wenig: Platzhalter
ersetzen, eine Pluralform wählen, vier Dateien gegeneinander prüfen, Typen
erzeugen. Das Schwierige liefert die Plattform (`Intl.PluralRules`,
`Intl.DateTimeFormat`). Der Rest sind rund 190 Zeilen Generator und 50
Zeilen Laufzeit, die jeder im Projekt lesen kann.

## Consequences

**Leichter**

- Falsche Schlüssel, fehlende oder überzählige Werte und Unterschiede
  zwischen den Sprachen fallen beim `typecheck` auf.
- Übersetzer sehen reine Texte mit benannten Platzhaltern und können nichts
  einbauen, was sich anders verhält.
- Keine Laufzeit-Abhängigkeit, kein Nachladen, kein Build-Plugin.
- Server und Editor sind über die Kennungen in `reasons.ts` gekoppelt, nicht
  über den englischen Wortlaut. Vorher erkannte der Editor eine fehlende
  Angabe an einem Wort in der Meldung.

**Schwerer, bewusst in Kauf genommen**

- Kein direkter Anschluss an Übersetzungsplattformen, die XLIFF, PO oder ICU
  erwarten; das flache JSON lässt sich aber mit wenig Aufwand exportieren.
- Sätze mit Verzweigung werden in mehrere Schlüssel geteilt: mehr Schlüssel,
  jeder für sich einfach.
- Zahlen in Texten werden nicht formatiert (`1000000`, nicht `1 000 000`).
- Die Pflege liegt bei uns. Der Code ist klein, aber er ist unserer.

**Neu zu entscheiden, wenn (revisit triggers)**

- ein externes Übersetzungsbüro mit einem Werkzeug arbeiten soll, das ein
  bestimmtes Format verlangt;
- deutlich mehr Sprachen dazukommen, besonders mit mehr als drei
  Pluralformen oder mit Genus-Kongruenz in vielen Sätzen;
- Zahlen-, Datums- oder Währungsformate in Texten nötig werden, die über
  `formatDate` hinausgehen.

## References

- Code: `packages/editor/src/lib/i18n.tsx` (Laufzeit);
  `packages/editor/scripts/gen-i18n-types.mjs` (Generator, erzeugt
  `src/lib/i18n-keys.generated.ts`);
  `packages/editor/src/locales/{en-US,de-CH,it-CH,fr-CH}.json`;
  `packages/knowledge-store/src/reasons.ts` (Kennungen der Server-Meldungen)
- Tests: `packages/editor/test/i18n-locales.test.ts`, `i18n-t.test.ts`,
  `i18n-tx.test.tsx`, `i18n-domain.test.ts`, `i18n-server.test.tsx`,
  `i18n-ui.test.tsx`
- Anleitung, wie ein Text dazukommt: [`docs/i18n.md`](../i18n.md); Regeln:
  [`arbeitsweise.md`, «Mehrsprachigkeit der Oberfläche»](../arbeitsweise.md#tfx-ddfffe9)
- i18next-Dokumentation, auf die sich die Aussagen beziehen:
  [Nesting](https://www.i18next.com/translation-function/nesting),
  [Plurals](https://www.i18next.com/translation-function/plurals),
  [TypeScript](https://www.i18next.com/overview/typescript),
  [Trans-Komponente](https://react.i18next.com/latest/trans-component);
  Issue [react-i18next #1547 «Typescript safer interpolation»](https://github.com/i18next/react-i18next/issues/1547)
