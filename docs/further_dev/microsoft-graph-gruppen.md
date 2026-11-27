# Erweiterung: Gruppen über Microsoft Graph nachfragen (Entra ID)

*Notiz 2026-11-17, nicht eingeplant. Wird gebraucht, falls der erste Kunde
Microsoft Entra ID nutzt und einzelne Personen sehr vielen Gruppen
angehören. Bezug: `graveyard/entwurf-meilenstein-5-v1.md` §4.5, Punkt 2.*

## Das Problem

taflux bekommt die Gruppen einer Person aus dem Token, das der Identity
Provider (IdP) bei der Anmeldung ausstellt. Microsoft Entra ID schreibt
aber nicht beliebig viele Gruppen hinein:

- In einem JWT stehen höchstens **200** Gruppen, in einer SAML-Antwort
  höchstens 150, verschachtelte Gruppen mitgezählt.
- Ist es mehr, schickt Entra ID **keine** Gruppenliste, auch keine
  gekürzte, sondern nur einen Hinweis («Group Overage»): Statt der Liste
  stehen im Token die Felder `_claim_names` und `_claim_sources`, die auf
  eine Adresse von Microsoft Graph zeigen (die Programmierschnittstelle von
  Microsoft 365).
- Entra ID schickt die Gruppen ausserdem als **Kennungen** (GUIDs, z. B.
  `3f2a…`), nicht als Namen.

**Wer merkt es, und wann?** Eine Person mit vielen Gruppen meldet sich an
und sieht plötzlich fast nichts mehr, weil taflux «keine Gruppen» als
«gehört nur zu `everyone`» liest. Das ist sicher (fail-closed), aber für
die Person unverständlich. Vorkommen: eher in grossen Firmen mit vielen
verschachtelten Gruppen; in einem Ingenieurbüro mit zehn Personen kaum.

## Was taflux dann tun müsste

1. Beim Prüfen des Tokens drei Fälle unterscheiden:
   - Gruppenliste vorhanden → verwenden.
   - Hinweis «Overage» vorhanden → nachfragen (Schritt 2).
   - weder noch → die Person hat keine Gruppen.
   **Nie** «Overage» wie «keine Gruppen» behandeln, ohne es zu melden.
2. Bei «Overage»: Microsoft Graph fragen, zu welchen Gruppen die Person
   gehört, inklusive verschachtelter Gruppen (`transitiveMemberOf` oder
   `getMemberObjects`). Dazu braucht taflux eine eigene Berechtigung in
   Entra ID (z. B. `GroupMember.Read.All`), die ein Administrator des
   Kunden erteilt.
3. Das Ergebnis höchstens so lange zwischenspeichern, wie das Token gilt
   (10 Minuten). Scheitert die Abfrage: Anmeldung abweisen mit klarer
   Meldung, nicht still mit weniger Gruppen weitermachen.
4. GUIDs über die taflux-Policy (`schema/roles.md`) auf taflux-Gruppen
   abbilden.

## Einfacher, wenn es reicht

Entra ID kann auch nur die Gruppen ins Token schreiben, die der App
**zugewiesen** sind («Groups assigned to the application»). Weist der
Kunde taflux nur die zehn bis zwanzig Gruppen zu, die für taflux zählen,
tritt die Grenze nie ein, und es braucht keine Graph-Abfrage. Das ist
eine Einstellung beim Kunden, kein Code in taflux. **Zuerst das
versuchen.**

## Andere IdP ausserhalb der Microsoft-Welt

Diese schreiben Gruppen in der Regel als Namen in ein Feld `groups`
(meist muss das je App eingeschaltet werden):

- **Keycloak** (Open Source, von Red Hat),
- **Authentik**, **Zitadel** (Open Source, selbst betreibbar),
- **Okta**, **Google Workspace**, **JumpCloud** (Cloud-Dienste),
- klein, für Demo und Entwicklung: **Pocket ID**, **Rauthy**.

Eine Grenze wie bei Entra ID ist mir bei diesen nicht bekannt (nicht
geprüft); die Abbildung Name → taflux-Gruppe braucht es trotzdem, weil die Gruppen beim
Kunden anders heissen als in den Manifesten.
