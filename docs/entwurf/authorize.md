# Entwurf: eine Entscheidungsstelle für Berechtigungen (`authorize()`)

*Entwurf 2026-11-18; entschieden am selben Tag (§4: allen fünf
Empfehlungen gefolgt), danach gebaut (§5). Grundlage:
[`graveyard/entwurf-meilenstein-5-v1.md`](../graveyard/entwurf-meilenstein-5-v1.md), §4.3 «Eine Entscheidungsstelle» und §4.3a
«OPA», dazu der Code-Stand nach ADR 0020.*

## 1. Worum es geht

Der M5-Entwurf verlangt (§4.3), dass alle Prüfungen von Berechtigungen durch
**eine** Funktion laufen, einen Policy Decision Point (PDP, die Stelle, die
entscheidet, ob eine Handlung erlaubt ist):

```ts
authorize(subject, action, resource): { allow: boolean; reason: string }
```

Diese Funktion gibt es nicht. Die Entscheidungen sind trotzdem gebaut, aber
an mehreren Stellen verteilt. Dieses Dokument zeigt, wo sie heute stehen,
und schlägt vor, wie sie zu einer Stelle zusammenkommen, ohne dass sich am
Verhalten etwas ändert.

## 2. Wo heute entschieden wird

Jeder Aufruf eines Werkzeugs, ob aus dem Editor oder von einem Agenten,
läuft durch den Server `mcp-server`. Der Editor hat keinen eigenen Weg zum
Wissen: Er ruft dieselben Werkzeuge auf (`callTool`). Die HTTP-Schnittstelle
hat ausser `/mcp` nur Wege für die Anmeldung (`/auth/…`), einen für die
Einordnung einer Anfrage in einen Trust Space (`/classify`) und `/health`
(`packages/mcp-server/src/http.ts`).

Für jedes Werkzeug prüft der Server in dieser Reihenfolge
(`packages/mcp-server/src/tools.ts`, Funktion `registerTools`, Zeilen
141–171):

| # | Frage | Wo | Woraus |
|---|---|---|---|
| 1 | Bietet dieser Endpunkt das Werkzeug überhaupt an? | `offers` / `offersCapability` in `tool-registry.ts` (Zeilen 580–607) | Tabelle der Werkzeuge: nur für Menschen, nur App, nur Modell, liest, schreibt, braucht den Arbeitsbaum, braucht Netz; dazu das Profil des Endpunkts (nur lesen, nur schreiben) und sein Trust Space |
| 2 | Darf die Person die genannten Dateien und Bundles lesen? | `readerChecked` in `tools.ts`, darunter `unreadableInput` in `reader-circle.ts` (ADR 0010) | Manifeste (`readers`), Gruppen der Person |
| 3 | Hat die Person die nötige Rolle dort? | `roleChecked` in `tools.ts`, darunter `missingRole` in `roles.ts` (ADR 0014) | Manifeste (`maintainers`, `confirmers`), `admins` in `schema/repo.md` |

Dazu kommen Entscheidungen **im** Werkzeug, weil sie den Inhalt der Datei
brauchen:

| Frage | Wo |
|---|---|
| Ist eine Person angemeldet, die bestätigen kann? | `confirmingPerson` in `operations/section-state.ts` |
| Ist die bestätigende Person nicht die Verfasserin (Vier-Augen-Prinzip)? | `assertFourEyes`, `assertNotSaveAndConfirm` in `operations/four-eyes.ts` (ADR 0020) |
| Darf ein Agent diese Achse so ändern? | `assertStateTransition` / `applyStateChange` in `knowledge-store/src/transitions.ts` |
| Darf ein Abschnitt in diesen Trust Space? | `spaceAdmits`, `admissionInputFor` in `knowledge-store/src/trust-spaces.ts`, aufgerufen von Index, Suche und Export |
| Welche Bundles darf die Person durchsuchen? | `readableBundlesFor` (ADR 0009) |

Was daran gut ist: Jede Prüfung hat Tests, und Schritte 1 bis 3 sitzen an
**einer** Stelle im Code, vor jedem Werkzeug. Was fehlt:

- **Keine einzelne Antwort auf die Frage «darf X Y an Z?»**. Wer wissen
  will, warum etwas abgelehnt wurde, liest drei Dateien.
- **Kein Protokoll der Entscheidungen.** Eine Ablehnung geht als Fehler an
  den Aufrufer, aber nirgends gesammelt hin. Schritt 7 (zentrales Audit)
  braucht das.
- **Keine Tabelle, die ein Mensch ohne TypeScript prüfen kann.** §4.3a
  empfiehlt Tabellentests als Datendateien.
- **Das Cloud-Gateway (Schritt 7)** soll seine Regeln für Rollen und Budget
  aus `authorize()` nehmen. Ohne diese Stelle bekäme es eine vierte
  verstreute Prüfung.

## 3. Vorschlag

### 3.1 Was hineinkommt und was nicht

**Hinein: die Fragen 1 bis 3 der ersten Tabelle**, dazu «angemeldete
Person zum Bestätigen» und «nur für Menschen». Diese Fragen hängen nur an
Person, Werkzeug, Endpunkt und Manifesten, nicht am Inhalt einer Datei.

**Draussen bleiben:**

- **Die Aufnahme eines Abschnitts in einen Trust Space** (`spaceAdmits`).
  Sie entscheidet je Abschnitt nach dessen Klassifizierung, nicht je
  Handlung, und ist eine der sicherheitskritischen Stellen
  ([`arbeitsweise.md`, «Sicherheitskritische Stellen»](../arbeitsweise.md#tfx-4f13e81)). Sie hat ihre eigene Tabelle und ihre
  eigenen Tests. `authorize()` ruft sie nicht auf und ersetzt sie nicht.
- **Die Regeln der Zustandsübergänge** (`assertStateTransition`): Sie sind
  Schreibregeln über den Inhalt, nicht Berechtigungen.
- **Das Vier-Augen-Prinzip:** Es braucht den Inhalt der Datei
  (`last_change`, Prüfsumme, `git status`). Vorschlag: Das Werkzeug liest
  diese Angaben und übergibt sie als Eigenschaft der Ressource
  (`resource.lastChangedBy`, `resource.authorKnown`). Die Entscheidung
  selbst fällt dann in `authorize()`. So steht auch diese Ablehnung im
  Protokoll.

### 3.2 Die Form

Eine reine Funktion in `knowledge-store` (neue Datei `policy.ts`): Sie
liest keine Dateien und öffnet keine Datenbank. Alles kommt als Eingabe, und
alles ist als JSON darstellbar, damit dieselben Fälle später auch gegen eine
Fassung in Rego (der Sprache von OPA) laufen können (§4.3a).

```ts
interface PolicyInput {
  subject: {
    person?: { id: string; groups: string[] };   // fehlt: keine Anmeldung
    actor: "human" | "agent";
    endpoint: { profile: "read_write" | "read_only" | "write_only";
                space?: string; filtering: boolean; egress: boolean };
  };
  action: { tool: string };                      // Name des Werkzeugs
  resource: {
    bundles: { id: string; readers: string[]; maintainers: string[];
               confirmers: string[]; four_eyes: boolean }[];
    admins: string[];                            // aus schema/repo.md
    lastChangedBy?: string; authorKnown?: boolean; // nur beim Bestätigen
  };
}
type Decision =
  | { allow: true }
  | { allow: false; reason: string; params: Record<string, string> };
```

- **Nein ist der Normalfall.** Ein Werkzeug ohne Regel wird abgelehnt (das
  gilt heute schon für die Rollen: `roleRuleOf`).
- **`reason`** ist dieselbe Kennung wie heute (`bundle_not_readable`,
  `role_missing_maintainer`, `four_eyes_self` …). Der Editor zeigt also
  dieselben Texte, und keine Übersetzung ändert sich.
- **Wer was wann aufruft:** `registerTools` baut vor jedem Werkzeug die
  Eingabe aus den Argumenten, der angemeldeten Person und den Manifesten und
  ruft `authorize()` auf, für schreibende Werkzeuge innerhalb des Write
  Lock (wie heute). Das Bestätigen ruft `authorize()` ein zweites Mal auf,
  mit der Aktion «bestätigen» und den Angaben zum Verfasser.

### 3.3 Das Protokoll

Jede **Ablehnung** schreibt eine Zeile in das bestehende Audit-Log
(`packages/mcp-server/src/audit.ts`): Zeitpunkt, Kennung der Person (nach
der Einstellung `audit_person`), Werkzeug, Bundle-Kennungen, `reason`. Kein
Inhalt, kein Titel. Erlaubte Entscheidungen werden nicht protokolliert:
Das wären bei jeder Suche Dutzende Zeilen, und das zentrale Audit
(Schritt 7) entscheidet später, was es braucht.

### 3.4 Die Tests

- **Tabellentests als Datendateien**
  (`knowledge-store/test/policy-cases/*.json`): je Fall Eingabe und
  erwartete Entscheidung. Ein Mensch kann sie lesen, ohne TypeScript zu
  können.
- **Die bestehenden Tests bleiben unverändert grün**
  (`reader-circle-tools.test.ts`, `roles.test.ts`, `four-eyes.test.ts`,
  `m4b-profiles.test.ts` …). Sie prüfen von aussen, über die Werkzeuge. Wird
  einer rot, hat der Umbau das Verhalten geändert.
- **Ein Test, der jede Ablehnung im Protokoll erwartet**, und zugleich, dass
  dort kein Text eines Abschnitts steht.

### 3.5 Vorgehen

1. `policy.ts` mit den Tabellentests, ohne Aufrufer.
2. `registerTools` ruft `authorize()` statt `offers`, `readerChecked` und
   `roleChecked`. Die alten Funktionen bleiben als Teile, die `authorize()`
   zusammensetzt; nur der Aufruf wandert. Alle fünf Prüfungen grün.
3. Bestätigen und Vier-Augen-Prinzip über `authorize()`.
4. Protokoll der Ablehnungen.

## 4. Entschieden (2026-11-18, mit dem Nutzer)

Allen fünf Empfehlungen gefolgt:

1. **Umfang:** Die Aufnahme eines Abschnitts in einen Trust Space
   (`spaceAdmits`) und die Regeln der Zustandsübergänge
   (`assertStateTransition`) bleiben ausserhalb von `authorize()`. Sie
   entscheiden je Abschnitt nach dem Inhalt, nicht je Handlung.
2. **Ort:** eine reine Funktion in `knowledge-store` (`policy.ts`), ohne
   Dateien, Datenbank und Netz. Ohne Server testbar, vom Gateway
   (Schritt 7) aus aufrufbar.
3. **Vier-Augen-Prinzip in `authorize()`:** Das Werkzeug liest die Angaben
   zum Verfasser (`last_change`, Prüfsumme, `git status`) und übergibt sie
   als Eigenschaft der Ressource; entschieden wird in `authorize()`.
4. **Protokoll:** Nur Ablehnungen kommen ins bestehende Audit-Log, ohne
   Inhalt und ohne Titel.
5. **Kein OPA zur Laufzeit,** aber Ein- und Ausgaben in der Form, die OPA
   erwartet; die Tabellentests liegen als Datendateien vor.

## 5. Gebaut (2026-11-18)

Entschieden in ADR 0021. Gebaut in der Reihenfolge aus §3.5:

1. **`knowledge-store/src/policy.ts`**: `authorize()` mit den Arten
   `offer`, `call` und `confirm`. Die Fälle stehen in
   `knowledge-store/test/policy-cases/` (`offer.json`, `call.json`,
   `confirm.json`), dazu ein Test für eine unbekannte Art (Ablehnung).
2. **`mcp-server/src/policy-input.ts`** sammelt die Fakten für einen
   Aufruf. `registerTools` (`tools.ts`) ruft vor jedem Werkzeug
   `authorize()` auf, statt `readerChecked` und `roleChecked`;
   `offersCapability` (`tool-registry.ts`) fragt `authorize()` mit
   `offer`. `unreadableInput` und `missingRole` sind entfernt; was sie
   entschieden, steht in `policy.ts`, was sie zuordneten, in
   `policy-input.ts`.
3. **Vier-Augen-Prinzip:** `four-eyes.ts` sammelt die Angaben zum
   Verfasser und fragt `authorize()` mit `confirm`.
4. **Protokoll:** Jede Ablehnung mit einer Kennung aus `POLICY_REASONS`
   schreibt eine Zeile `refusal` ins Audit-Log, auch eine Ablehnung im
   Werkzeug (Vier-Augen-Prinzip). Test: `mcp-server/test/refusal-log.test.ts`.

Die bestehenden Tests von aussen (`reader-circle-tools.test.ts`,
`roles.test.ts`, `four-eyes.test.ts`, `m4b-profiles.test.ts` …) sind
unverändert grün: Das Verhalten hat sich nicht geändert.

**Nicht hinein** (siehe ADR 0021, Out of Scope): das Filtern von Listen
und Suchergebnissen (`readerView`, `readableBundlesFor`). Es nimmt dieselbe
Regel für Gruppen (`personHasGroupIn`).
