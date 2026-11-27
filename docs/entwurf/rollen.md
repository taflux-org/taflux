# Bauplan: Rollen je Bundle (Meilenstein 5, Schritt 4, Teil 1)

Stand 2026-11-18. Entschieden im Gespräch am selben Tag; der Entscheid
steht in ADR 0014 ([`adr/0014-rollen-je-bundle.md`](../adr/0014-rollen-je-bundle.md)). Teil 2 von
Schritt 4 (Schreiben über Branches und Pull Requests) ist nicht Teil
dieses Bauplans; er braucht vorher den Entscheid zum Git-Host
(`graveyard/entwurf-meilenstein-5-v1.md` §8, Frage 3).

**Umsetzung:** gebaut am 2026-11-18. Abweichung vom Plan: Die Kennung
`role_missing` gibt es je Rolle (`role_missing_maintainer`,
`role_missing_confirmer`, `role_missing_admin`), ebenso
`role_not_reader_maintainer` und `role_not_reader_confirmer`; so kann die
Übersetzung die Rolle in eigenen Worten nennen.

**Editor (entschieden 2026-11-18, nach dem Bau von Teil 1):** Was die
Person nicht darf, bietet der Editor nicht an. Ohne die Rolle maintainer
ist eine Notiz eine Leseseite: Alles, was ändert, ist ausgeblendet (nicht
nur grau), weil es für diese Person nie geht und die Seite nur
unübersichtlich machte. «Bestätigen» bleibt ohne die Rolle confirmer
sichtbar und grau: Es zeigt, dass der Abschnitt auf Prüfung wartet. Der
Hinweis über den Abschnitten unterscheidet vier Fälle (beide Rollen, nur
maintainer, nur confirmer, keine) und nennt die Gruppen, die den Rest
tun.

## 1. Die vier Rollen

| Rolle | wo festgelegt | darf |
| --- | --- | --- |
| **reader** | Manifest des Bundles, `readers` | nur lesen |
| **maintainer** | Manifest des Bundles, `maintainers` | schreiben, ändern, löschen, umstrukturieren, einordnen, importieren |
| **confirmer** | Manifest des Bundles, `confirmers` | bestätigen (Verantwortung übernehmen) |
| **admin** | `schema/repo.md`, `admins` | das ganze Repository verwalten (unten) |

- Jede Rolle ist eine Liste von **Gruppen** aus dem Identity Provider
  (IdP, der Dienst, bei dem sich die Personen anmelden; wie `readers`),
  auch `everyone`. Einzelne Personen: noch nicht
  ([`further_dev/rollen-fuer-einzelne-personen.md`](../further_dev/rollen-fuer-einzelne-personen.md)).
- **Im Regelfall** sind `readers`, `maintainers` und `confirmers`
  dieselben Gruppen. Getrennt erlaubt, weil es Fälle gibt: eine
  Fachperson, die bestätigt, aber nicht umbaut; eine Administration, die
  aufräumt, aber nicht fachlich einsteht; eine Geschäftsleitung, die nur
  liest.
- **Wer maintainer oder confirmer ist, muss das Bundle auch lesen dürfen.**
  taflux prüft zuerst den Leserkreis, dann die Rolle. Eine Gruppe in
  `maintainers` oder `confirmers`, die nicht in `readers` steht, hat
  darum keine Wirkung. Das Werkzeug `set_bundle_roles` lehnt so etwas ab.
  Hat jemand die Datei von Hand so geschrieben, lässt taflux sie gelten,
  statt alle Bundles zu sperren.
- **admin darf nicht automatisch lesen oder schreiben.** Ein admin legt
  Bundles und Leserkreise an; lesen darf er nur, wo er in `readers` steht,
  schreiben nur, wo er maintainer ist. So ist admin keine Hintertür zum
  Wissen.

## 2. Fehlende Felder

- Fehlt `maintainers`: niemand darf im Bundle schreiben.
- Fehlt `confirmers`: es gilt `maintainers` (der Regelfall).
- Fehlt `admins` in `schema/repo.md`: niemand ist admin.

Es gibt keine bestehenden Repositories ausser den Demos; die Demos werden
neu gebaut. Darum fail-closed ohne Übergang.

## 3. Welche Handlung welche Rolle braucht

Geprüft wird je **Handlung**, nicht je Dateizugriff. Bestätigen ändert
technisch die Datei (`trust`, `verified`), ist aber kein Schreiben.

| Handlung (Werkzeug) | Rolle im Bundle der Datei |
| --- | --- |
| lesen, suchen, auflisten | reader |
| Abschnitt anlegen, schreiben, löschen; Überschriften, Titel, Gültigkeit, Beziehungen; Datei-Vorgaben; Abschnitt aus der Quarantäne freigeben; fremde Abschnitte übernehmen | maintainer |
| neue Notiz (Ziel-Bundle) | maintainer des Ziel-Bundles |
| Import mit Ziel | maintainer des Ziel-Bundles |
| Import ohne Ziel (allgemeiner Eingang) | maintainer des Bundles `inbox` |
| einordnen, ersetzen (`file_note`, `supersede_note`) | maintainer des Bundles, aus dem die Notiz kommt, **und** des Ziel-Bundles |
| bestätigen (`confirm_section`) | confirmer |
| schreiben und im selben Schritt bestätigen | maintainer **und** confirmer |
| Vorschlag einer Klassifizierung annehmen | confirmer |
| erneut zur Prüfung vorlegen (`request_review`) | maintainer **oder** confirmer |
| Widerspruch auflösen (`resolve_contradiction`) | maintainer **und** confirmer |
| Bundle anlegen, Rollen eines Bundles setzen | admin |
| Vokabular verwalten | admin |
| Nachvollziehbarkeit einstellen | admin (lesen: jede Person) |
| Index und abgeleitete Dateien neu bauen | admin |
| Wissen zurücksetzen | admin |
| Verweise aller Bundles prüfen (`resolve_referrers`; seit 2026-11-19, vorher keine Rolle) | admin |

- **Ein Agent bekommt höchstens die Rechte seiner Person.** Bestätigen
  darf er nie (wie bisher: menschliche Handlung).
- **Bestätigen ändert nie Text.** Eine harte Regel im Code: Die Handlung
  «bestätigen» schreibt nur die Felder der Bestätigung. Sonst wäre sie
  für einen confirmer ein Schleichweg zum Schreiben.

## 4. Ohne Anmeldung

- **Bestätigen nur mit angemeldeter Person.** Ohne Anmeldung (lokal über
  stdio, Editor-Backend ohne `TAFLUX_AUTH`) kann niemand bestätigen.
  `set_operator` und das Feld `operator` in `schema/repo.md` entfallen
  ganz: Ein Name, den jemand für alle Bestätigungen behauptet, ist eine
  Hintertür.
- **Alles andere ohne Anmeldung wie bisher.** Wer taflux auf dem eigenen
  Rechner ohne Anmeldung startet, hat die Dateien ohnehin vor sich
  ([`entwurf/anmeldung.md`](anmeldung.md) §8, Entscheid 3). Dort gibt es keine Rollen;
  es entstehen nur unbestätigte Entwürfe.
- Tests melden sich wie im Betrieb an: mit Testpersonen über den
  Dev-Login, oder bei Tests einer einzelnen Operation über
  `runAttributed` mit einer Person.

## 5. Rollen setzen

- Neues Werkzeug **`set_bundle_roles`**, nur für admin: setzt `readers`,
  `maintainers`, `confirmers` und `four_eyes` eines Bundles. Es lehnt ab,
  wenn danach niemand maintainer wäre (sonst bliebe das Bundle für immer
  gesperrt), und prüfte die Includes (bis 2026-11-18; seither entfallen,
  ADR 0017).
- Neues Feld **`admins`** in `schema/repo.md`. Es setzt nur, wer heute
  admin ist; das erste Mal steht es in der Datei (Demo) oder wird beim
  Einrichten von Hand eingetragen.
- Im Editor: in den Einstellungen des Bundles die drei Listen; nur für
  admin bearbeitbar, für alle anderen lesbar.

## 6. Vier Augen (vorbereitet, nicht gebaut)

Feld `four_eyes: true|false` im Manifest (Vorgabe `false`). Gelesen,
gespeichert und im Editor gezeigt, aber **noch ohne Wirkung**; im Editor
deaktiviert mit dem Hinweis «noch nicht umgesetzt». Beschreibung:
[`further_dev/vier-augen-prinzip.md`](../further_dev/vier-augen-prinzip.md).

## 7. Was es neben dem Werkzeug noch braucht

**Betriebsregel bis Teil 2:** Schreibzugriff auf das git-Repository hat
nur der taflux-Server, nicht die Personen. Sonst kann jemand Dateien am
Werkzeug vorbei ändern, auch `trust: confirmed` von Hand eintragen.
Steht in `INSTALL.md`.

## 8. Demos

- Die alte Demo wird ganz gelöscht (entschieden 2026-11-18): der Ordner
  `docs/example-repo`, ihr Szenario im Generator
  (`packages/mcp-server/src/demo/fixture.ts`) und der Befehl
  `pnpm demo:example`. Die 11 Testdateien, die sie als Prüfmaterial
  kopierten, prüfen danach an der Demo «Ingenieurbüro».
- Die Demo «Ingenieurbüro» bekommt Rollen nach der Spalte «Pflege» in
  [`entwurf/demo-ingenieurbuero.md`](demo-ingenieurbuero.md) §5 und `admins: [administration]`.

## 9. Reihenfolge des Baus

1. knowledge-store: Felder im Manifest und in `schema/repo.md`,
   Auflösung der Rollen für eine Person.
2. mcp-server: Rollen-Prüfung vor dem Werkzeug (wie der Leserkreis),
   Tabelle je Werkzeug; Bestätigen nur mit Person; `set_operator` weg;
   `set_bundle_roles`.
3. Tests auf Testpersonen umstellen; alte Demo löschen; Ingenieurbüro mit
   Rollen.
4. Editor: Rollen in den Einstellungen, Vier-Augen-Schalter deaktiviert,
   Betreiber-Dialog weg; Schaltflächen ohne Rolle ausgegraut.
5. Doku: `INSTALL.md`, `betriebshandbuch.md`, `todo.md`.
