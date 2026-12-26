# Warnungen vor Abgeschafftem entfernen

Stand: entschieden, nicht gebaut. taflux läuft noch nirgends produktiv. Niemand hat also
eine alte Konfiguration, die taflux erkennen und erklären müsste.

| | |
| --- | --- |
| **Aufwand** | klein bis mittel: wenige Stellen im Code, ihre Tests und Übersetzungen, ein kurzer ADR |
| **Bester Zeitpunkt** | bald, spätestens vor der ersten produktiven Installation |
| **Zu entscheiden** | nichts mehr |

## Worum es geht

An mehreren Stellen sagt taflux: «Das gibt es nicht mehr, nimm stattdessen …».
Das hilft nur jemandem, der eine frühere Version benutzt hat. Allen anderen
nennt es Dinge, die sie nie gekannt haben, und der Code wird länger.

**Die Regel danach:** taflux kennt nur, was heute gilt. Ist etwas falsch, sagt
es, was gebraucht wird, nicht, was früher war.

## Was entfernt wird

| Was | Wo | Danach |
| --- | --- | --- |
| `TAFLUX_OIDC_ACCEPTED_AUDIENCES` «no longer exists» | `packages/mcp-server/src/server.ts` | Die Variable ist unbekannt und wirkungslos. Tokens werden gleich streng geprüft. |
| `TAFLUX_STATE_DIR` «no longer holds a sign-in database» | `packages/mcp-server/src/server.ts` | Fehlt `TAFLUX_AUTH_DB_URL`, nennt die Meldung nur diese. |
| `TAFLUX_INDEX=…` «is no longer supported» | `packages/mcp-server/src/indexer/wiring.ts` | Die Variable ist unbekannt. Ohne `TAFLUX_PG_URL` startet taflux weiterhin nicht. |
| `--with-includes` «is gone» | `packages/mcp-server/src/bin/export-okf.ts` | siehe «Darauf achten» |
| Schlüssel `relations` und `bundles` «belongs to the old format» | `packages/knowledge-store/src/edge-suggestion-policy.ts` | Sie werden weiterhin abgelehnt, wie jeder unbekannte Schlüssel. |
| Skript, das dieses alte Format umschreibt | `scripts/kantenvorschlaege-policy-migrieren.mjs` | Es entfällt, mit seinem Test. |
| Prüfung auf Begleitdateien `*.meta.yaml` «no longer exist» | `packages/knowledge-store/src/gate.ts`, `packages/mcp-server/src/operations/write-path.ts` und `reset-knowledge.ts` | Eine solche Datei liegt wirkungslos da: taflux liest sie nicht und lehnt nichts mehr ab. |

`TAFLUX_STATE_DIR` selbst bleibt: Der Cloud-Endpunkt braucht es für seine
Protokolle.

**Nur Text:** Auch zwei Meldungen (`Since 2026-11-20 no endpoint builds …` in
`wiring.ts`, «The bundle root is created by migration» in `operations/bundles.ts`)
erzählen von früher. Die Prüfung dahinter bleibt, nur der Satz wird neu
geschrieben. Den zweiten gibt es auch in den vier Sprachdateien des Editors.

**Nur Kommentare und ein Test:** `staleness_list_days` in `schema/repo.md` und
`includes` im Manifest eines Bundles. taflux übergeht diese alten Schlüssel
still. Das bleibt so; nur die Kommentare dazu und der Test in
`repo-config.test.ts` entfallen.

## Was mitgeändert wird

- **Tests:** `agent-tokens`, `oidc`, `index-backend`, `okf-native`,
  `edge-suggestions` und `policy-migration` in `packages/mcp-server/test/`,
  `edge-suggestion-policy`, `gate` und `repo-config` in
  `packages/knowledge-store/test/`.
- **Übersetzungen:** `srv.sidecar_present` in den vier Sprachdateien des Editors
  und `sidecar_present` in `packages/knowledge-store/src/reasons.ts`. Die Datei
  `i18n-keys.generated.ts` wird neu erzeugt.
- **`compose.yaml`:** `TAFLUX_INDEX: postgres` steht dort dreimal und bewirkt
  dann nichts mehr. Entfernen.
- **`docs/technical/guides/suggest-edges-with-a-language-model.md`:** der
  Abschnitt «Convert old settings», die Zeile dazu in der Tabelle und das
  Skript in `x-doc-code`.
- **`docker/auth/README.md`:** Zwei Beispiele setzen noch `TAFLUX_STATE_DIR`
  für die Anmeldung. Prüfen und berichtigen.
- **Kommentare** an diesen Stellen, die nur die Vorgeschichte erzählen.
- **Ein kurzer ADR:** [0012](../adr/0012-agenten-tokens-des-idp-direkt-pruefen.md),
  [0017](../adr/0017-keine-includes-kanten-ueber-bundle-grenzen.md),
  [0068](../adr/0068-okf-header-einzige-wahrheit.md) und
  [0087](../adr/0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md)
  verlangen Meldungen, die Prüfung oder das Skript. Dort ändert sich nur die Statuszeile.

## Darauf achten

- **`taflux export` übergeht unbekannte Optionen stillschweigend.** Fällt nur
  die Warnung weg, bewirkt `--with-includes` nichts und niemand merkt es. Das
  gilt heute schon für jeden Tippfehler. Darum soll der Befehl **jede**
  unbekannte Option ablehnen.
- **Eigene Wissensbasen zuerst prüfen.** Enthält `schema/edge-suggestions.md`
  in einer Demo noch `relations` oder `bundles`, muss das Skript vor dem
  Löschen einmal laufen.

## Was bleibt

- **Der Zustand `legacy` bei Kanten und Ausnahmen.** Der Name klingt alt,
  aber er gilt auch für heutige Kanten: solche, die keine eigene Bestätigung
  oder Genehmigung brauchen. Entfernen würde gültige Ausnahmen aufheben.
- **Die Prüfung, ob die Datenbank zur Version passt.** Sie wird bei jeder
  künftigen Aktualisierung gebraucht.
- **«Gibt es nicht mehr» über Inhalte,** zum Beispiel über eine gelöschte
  Notiz oder eine Ausnahme, die nicht mehr gilt. Das ist der heutige Zustand.
