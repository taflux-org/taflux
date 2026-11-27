# Kuration: über Bundle-Grenzen lesen, um Widersprüche aufzulösen

Stand 2026-11-18: zurückgestellt, nicht gebaut. Entschieden mit ADR 0019.

## Was das Konzept vorsah

Die Kuration sollten wenige Personen sein, die über Bundle-Grenzen hinweg
lesen dürfen. Sie wären allein dafür zuständig, Widersprüche zwischen
Abschnitten in verschiedenen Bundles aufzulösen. Ihre Zugriffe würden im
Ladeprotokoll stehen (dem Protokoll, das festhält, wer welchen Abschnitt
geladen hat). Damit wäre ihr Zugriff ein protokollierter Sonderfall und kein
stiller Vollzugriff (Konzept, Abschnitt «Rollenmodell», und Abschnitt zur
maschinellen Pflege: «Die Auflösung des Widerspruchs geht an eine benannte
Kurationsrolle»).

## Warum zurückgestellt

- Sie wird erst gebraucht, wenn taflux Widersprüche über Bundle-Grenzen
  selbst findet: mit der Prüf-Kaskade über den sichtbaren Bestand
  (Meilenstein 5, Schritt 5) und der maschinellen Pflege (Meilenstein 6).
- Bis dahin legt ein Mensch einen Widerspruch selbst an. Er sieht dabei
  beide Abschnitte, darf also beide Bundles lesen.
- Seit ADR 0017 darf eine Kante in jedes Bundle zeigen. Wer ein Ende nicht
  lesen darf, sieht nur Zahl und Typ. Ein Widerspruch in ein Bundle, das
  niemand der Beteiligten lesen darf, bleibt darum heute offen stehen, bis
  jemand mit Leserecht ihn auflöst.

## Was zu klären ist, bevor sie gebaut wird

- **Lesen oder nur sehen?** Liest die Kuration den ganzen Text beider
  Abschnitte, oder nur die beiden Abschnitte, die sich widersprechen?
  Empfehlung im Konzept: nur, was der Widerspruch braucht.
- **Woher die Rolle kommt:** eine Liste `curators` in `schema/repo.md`,
  wie `admins` (ADR 0014)?
- **Was die Kuration tun darf:** nur den Widerspruch auflösen
  (`resolve_contradiction`), oder auch Text ändern? Ändern hiesse, sie wäre
  in beiden Bundles maintainer.
- **Protokoll:** Reicht das Ladeprotokoll, oder braucht es einen eigenen
  Eintrag «Sonderzugriff» je Auflösung?
