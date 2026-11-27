# Rollen für einzelne Personen

Stand 2026-11-18: nicht umgesetzt, bewusst. Entschieden im Gespräch zu
den Rollen ([`entwurf/rollen.md`](../entwurf/rollen.md) §1, ADR 0014).

## Heute

Die Rollen eines Bundles (`readers`, `maintainers`, `confirmers`) und die
admins des Repositories sind **Gruppen** aus dem IdP. Soll eine einzelne
Person eine Rolle bekommen, zum Beispiel eine Brandschutz-Fachperson als
confirmer im Projekt C, braucht es dafür beim IdP eine eigene Gruppe.

Vorteil: Wer welche Rolle hat, steht an einer Stelle, beim IdP. Wer dort
eine Person aus einer Gruppe entfernt, nimmt ihr alle Rollen in taflux,
ohne dass jemand in taflux etwas ändern muss.

## Die Erweiterung, wenn jemand sie braucht

Einträge der Form `human:<id>` in den Listen, neben den Gruppen:

```yaml
readers: [projekt-c]
maintainers: [projekt-c]
confirmers: [projekt-c, human:thomas.wyss]
```

`<id>` ist die Kennung der Person beim IdP (`sub`). Zu klären:

- **Lesbarkeit:** Eine Kennung wie `sub` ist bei manchen IdPs eine
  unlesbare Zeichenfolge. Der Editor müsste den Namen dazu zeigen.
- **Pflege:** Verlässt die Person die Firma, bleibt der Eintrag stehen,
  bis jemand ihn entfernt. Bei Gruppen erledigt das der IdP.
- **Prüfung beim Speichern:** Eine Person in `maintainers` muss das Bundle
  lesen dürfen, also in einer Gruppe aus `readers` sein, oder auch in
  `readers` stehen.
- **Zeiger, die taflux selbst schreibt:** Die Prüfung, ob jeder Leser
  folgen kann (`everyReaderCanFollow`, ADR 0017), müsste Personen mit
  einbeziehen. (Bis 2026-11-18 stand hier die Prüfung der Includes; sie ist
  entfallen.)
