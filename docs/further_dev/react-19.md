# Erweiterung: Editor auf React 19

*Notiz, nicht eingeplant. Entstanden aus einer Frage des Nutzers nach dem
Aufwand. Gebaut wird erst, wenn der Editor etwas aus React 19 braucht oder
eine Bibliothek React 18 nicht mehr unterstützt.*

<a id="tfx-fe35c46"></a>
## Was heute gilt

Der Editor (`packages/editor`) läuft mit React 18.3.1 und `react-dom`
18.3.1. Eine Bibliothek für den Zustand der Oberfläche (Redux, Zustand,
XState) gibt es nicht: Der Zustand liegt in den Komponenten (`useState`)
und an wenigen Stellen in einem React Context (Sprache, Frage beim
Verlassen, Entwürfe der Einstellungen). Zustandsmaschinen stecken nur in
Ark UI: Jede Komponente von Ark (Dialog, Menü, Combobox) ist intern eine
Zustandsmaschine von Zag.js.

Die Bibliotheken der Oberfläche und was sie von React verlangen (Angabe
`peerDependencies` der installierten Fassungen):

| Paket | verlangt | heisst für React 19 |
| --- | --- | --- |
| `@ark-ui/react` 5.39, `@zag-js/react` 1.43 | `react >=18.0.0` | erlaubt |
| `@milkdown/react` 7.22 | `react: *` | keine Grenze angegeben; ob 19 getestet ist, sagt das nicht |
| `@testing-library/react` 16 | `^18 \|\| ^19` | erlaubt |
| `@vitejs/plugin-react` 6.3 | nur Vite (`^8`) | nicht betroffen |
| `unified`, `remark-parse`, `remark-gfm` | kein React | nicht betroffen: Sie lesen Markdown ohne React |

Gebaut wird der Editor mit Vite 8. Vite 8 bündelt mit Rolldown statt
Rollup und übersetzt TypeScript und JSX mit Oxc statt esbuild. Das
React-Plugin 6 setzt React Refresh (das Neuladen einer geänderten
Komponente im Browser, ohne ihren Zustand zu verlieren) ebenfalls mit Oxc
um und braucht kein Babel mehr. Beides hängt nicht an der Fassung von
React.

<a id="tfx-f000538"></a>
## Was im Code zu ändern wäre

Nachgesehen im Code des Editors (rund 30 700 Zeilen):

- **`JSX.Element` an 120 Stellen.** Die Typen von React 19 haben den
  globalen Namensraum `JSX` nicht mehr; es heisst dann
  `React.JSX.Element`. Mechanisch, mit einem Codemod (ein Skript, das Code
  automatisch umschreibt, etwa `types-react-codemod`) oder mit Suchen und
  Ersetzen.
- **`RefObject` an 3 Stellen.** Die Typen von `useRef` sind in React 19
  strenger; eventuell kleine Anpassungen.
- **Ein `forwardRef`** (`src/lib/editor/TafluxMarkdownEditor.tsx`). Es
  funktioniert in React 19 weiter. In React 19 ist `ref` ein gewöhnliches
  Prop; der Umbau ist möglich, aber nicht nötig.
- **Schon passend:** Der Start nutzt `createRoot` (`src/main.tsx`).
  Muster, die React 19 entfernt (`ReactDOM.render`, `defaultProps` bei
  Funktionen, `findDOMNode`, `useRef()` ohne Argument), kommen nicht vor.

<a id="tfx-e6b8c5a"></a>
## Wo das Risiko liegt

Nicht im eigenen Code, sondern im Zusammenspiel:

- **Milkdown** bettet React in den Editor für den Text ein (ProseMirror mit
  React-Komponenten darin). Ob das unter React 19 unverändert läuft, zeigt
  erst ein Lauf der Tests; vorher die Änderungshinweise von Milkdown zu
  React 19 lesen.
- **Ark UI und Fokus:** React 19 kann die Reihenfolge von Effekten und
  damit von Fokuswechseln verschieben. Wie empfindlich das ist, zeigte das
  Fenster über einem Fenster der Kantenvorschläge: zwei Focus Traps gaben
  den Fokus endlos hin und her
  ([`graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md`](../graveyard/entwurf/kantenvorschlaege-ueberarbeitung.md#tfx-5c0e9d1)).
- **Tests mit jsdom:** Warnungen und Zeitpunkte ändern sich; einzelne
  Tests, die auf ein Fenster warten, müssen eventuell anders warten.

Abgedeckt ist das gut: rund 780 Tests des Editors und 134 Browser-Tests
mit Playwright.

<a id="tfx-acdbbb0"></a>
## Was React 19 brächte

Für den Editor heute wenig, das er braucht:

- Formulare mit «Actions» (`useActionState`, `useOptimistic`): könnten die
  vielen Formulare mit `busy` und Fehlertext vereinfachen.
- `ref` als gewöhnliches Prop statt `forwardRef`.
- Neuere Fassungen bringen weitere Bausteine, etwa `<Activity>` und
  `useEffectEvent` (19.2) und View Transitions (19.3).

Ein Grund zum Wechseln wäre eher von aussen: eine Bibliothek, die React 18
nicht mehr unterstützt.

<a id="tfx-b929b5c"></a>
## Aufwand und Vorgehen

Geschätzt: die Änderung selbst etwa eine Stunde Arbeit eines
Sprachmodells, dazu zwei bis vier Runden der fünf Prüfungen, bis alles
grün ist. Insgesamt etwa ein halber Tag, das meiste davon Warten auf die
Prüfungen.

Vorgehen als eigener Auftrag:

1. Baseline der fünf Prüfungen.
2. Änderungshinweise von Milkdown, Ark UI und React 19 lesen.
3. `react`, `react-dom`, `@types/react`, `@types/react-dom` auf 19 heben;
   die Typen mit dem Codemod umschreiben.
4. Typecheck, dann die Tests des Editors, dann e2e; Fehler einzeln
   beheben.
5. Kein Umbau auf neue Bausteine (Actions, `ref` als Prop) im selben
   Auftrag: erst der Wechsel, dann, wenn gewünscht, die Vereinfachungen.
