# Hinweistexte zur Pflege versprechen zu viel

Stand: gebaut. Wie es heute funktioniert, steht in
[`maintenance.md`](../technical/glossary/maintenance.md). **Noch zu tun:** Wird die
maschinelle Pflege gebaut, gehören die Texte wieder angepasst (letzter Abschnitt).

## Was vorher galt

Zeigt jemand im Editor auf den Wert der Achse «Pflege», erscheint ein
Hinweis (`vh.human_on_doubt`, `vh.ai_curated` in
`packages/editor/src/locales/*.json`):

| Wert | Text vorher | Was taflux heute tut |
| --- | --- | --- |
| Mensch im Zweifel | «Maschinen dürfen im gesetzten Rahmen ändern; im Zweifel entscheidet ein Mensch.» | Ein Agent darf den Text ändern. Einen Rahmen und einen Zweifel prüft niemand. |
| KI-gepflegt | «Maschinen pflegen den Abschnitt selbständig; gemeldet werden nur Konflikte.» | Dasselbe wie oben. Nichts pflegt von selbst, nichts wird gemeldet. |

**Wer es merkt:** Laura stellt einen Abschnitt auf «KI-gepflegt» und
verlässt sich darauf, dass er aktuell bleibt. Er veraltet, ohne dass
jemand es sagt. Was bleibt: Nach jeder Änderung durch einen Agenten gilt
der Abschnitt als unbestätigt.

## Entscheid

Beide Texte sagen, was heute gilt:

- **Mensch im Zweifel:** «Agenten dürfen den Text ändern. Danach muss ihn
  ein Mensch neu bestätigen.»
- **KI-gepflegt:** «Heute gleich wie ‹mensch im zweifel›. Selbständige Pflege
  durch Maschinen ist geplant, aber noch nicht gebaut.»

Verworfen: den Wert «KI-gepflegt» bis dahin auszublenden. Dann müsste man
entscheiden, was mit Abschnitten geschieht, die ihn schon haben.

## Wenn die maschinelle Pflege gebaut wird

Dann stimmen die neuen Texte nicht mehr. Die früheren stehen oben in der
Tabelle (Konzept, Meilenstein 6).
