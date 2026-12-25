# Hinweistexte zur Pflege versprechen zu viel

Stand: nicht gebaut. Aufgefallen beim Schreiben von
[`maintenance.md`](../technical/glossary/maintenance.md).

| | |
| --- | --- |
| **Aufwand** | klein: 2 Texte in 4 Sprachen, kein Code |
| **Bester Zeitpunkt** | sofort, spätestens vor den ersten echten Benutzern |
| **Zu entscheiden** | nur der Wortlaut |

## Was heute gilt

Zeigt jemand im Editor auf den Wert der Achse «Pflege», erscheint ein
Hinweis (`vh.human_on_doubt`, `vh.ai_curated` in
`packages/editor/src/locales/*.json`):

| Wert | Text heute | Was taflux heute tut |
| --- | --- | --- |
| Mensch im Zweifel | «Maschinen dürfen im gesetzten Rahmen ändern; im Zweifel entscheidet ein Mensch.» | Ein Agent darf den Text ändern. Einen Rahmen und einen Zweifel prüft niemand. |
| KI-gepflegt | «Maschinen pflegen den Abschnitt selbständig; gemeldet werden nur Konflikte.» | Dasselbe wie oben. Nichts pflegt von selbst, nichts wird gemeldet. |

**Wer es merkt:** Laura stellt einen Abschnitt auf «KI-gepflegt» und
verlässt sich darauf, dass er aktuell bleibt. Er veraltet, ohne dass
jemand es sagt. Was bleibt: Nach jeder Änderung durch einen Agenten gilt
der Abschnitt als unbestätigt.

## Vorschlag

Beide Texte sagen, was heute gilt:

- **Mensch im Zweifel:** «Agenten dürfen den Text ändern. Danach muss ihn
  ein Mensch neu bestätigen.»
- **KI-gepflegt:** «Heute wie ‹Mensch im Zweifel›. Selbständige Pflege ist
  geplant, aber noch nicht gebaut.»

Den Wert «KI-gepflegt» bis dahin auszublenden, wäre die Alternative. Dann
müsste man aber entscheiden, was mit Abschnitten geschieht, die ihn schon
haben.

## Was zu tun wäre

1. Die zwei Texte in `de-CH`, `en-US`, `it-CH` und `fr-CH` ändern.
   Italienisch und Französisch gegenlesen lassen.
2. `pnpm i18n:gen`, dann die fünf Prüfungen.
3. Wird die maschinelle Pflege gebaut (Konzept, Meilenstein 6), gehören die
   heutigen Texte zurück. Dort vermerken.
