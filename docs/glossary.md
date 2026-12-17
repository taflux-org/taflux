# taflux — Glossar

Kurzdefinitionen der Begriffe, die im [Betriebshandbuch](betriebshandbuch.md) und
in `INSTALL.md` vorkommen. Jeder Eintrag ist eine Antwort auf die Frage «was
bedeutet das hier», nicht auf «was bedeutet das allgemein» — dieselben Wörter
werden anderswo anders benutzt.

Die ausführliche Herleitung steht jeweils im Konzept
(`taflux-konzept_verbessert.md`); hier steht nur, was ein Betreiber wissen muss.

---

## Abwesenheit statt Regel

Das Leitmuster des ganzen Systems. Etwas ist geschützt, weil es an der Stelle,
wo jemand es abrufen könnte, **gar nicht existiert** — nicht, weil ein
Prüfschritt es zurückhält.

Der Unterschied ist keine Stilfrage: Eine Prüfregel ist Code, und Code kann
falsch sein, umgangen werden oder in einer Fassung vergessen werden. Eine
Abwesenheit hat nichts, was buggen könnte. Wo taflux die Zusage «Geheimes
erreicht kein fremdes Modell» macht, ist sie immer als Abwesenheit gebaut: der
geschützte Abschnitt steht im offeneren [Index](#index) nicht drin, und das
[Werkzeug](#werkzeug-registry), das ihn anders erreichen könnte, ist an dem
Endpunkt nicht registriert.

Wo das *nicht* gilt, sagt dieses Handbuch es ausdrücklich — siehe
[Ebene 1 und Ebene 2](#ebene-1-und-ebene-2).

## Akteur

`agent` oder `human`. Sagt, wer am anderen Ende des Endpunkts sitzt. Wird beim
Serverstart über `TAFLUX_ACTOR` gesetzt und ist vom Klienten **nicht wählbar** —
ein Aufrufer kann sich nicht zum Menschen erklären.

Der Akteur entscheidet über die menschen-only-Werkzeuge (etwa das Vergeben von
Vokabular) und bestimmt zugleich die [Protokollgrenze](#protokollgrenze).

## Anhebungsvorschlag

Das Feld `proposed_changes`: Achsenänderungen, die ein Agent **wünscht** und
nicht selbst vornehmen darf. Je Eintrag alte Stufe, neue Stufe, ein Grund und ein
Zeitstempel; ein offener Wunsch je Achse, kein Stapel.

Ein Agent, der eine Klassifizierung anheben will, schreibt sie nicht mehr, er
fragt. Der Wunsch wirkt trotzdem sofort: Er wird
[fail-closed](#fail-closed) eingerechnet — die Stufe zählt als angehoben, die
Bestätigung als entwertet —, der Abschnitt verlässt also in derselben Sekunde
jeden filternden Raum. Fragen kostet damit keine Vertraulichkeit.

Was es gewinnt: **Rücknehmbarkeit.** Die frühere Direktanhebung war endgültig,
auch wenn nie jemand hinsah, und ein dauerhaft schrumpfender Cloud-Index ist ein
stilles Versagen des zweiten Nutzenversprechens. Und der Datensatz sagt weiter,
dass die eingetragene Stufe die eines Menschen ist.

Ein Vorschlag **verfällt nicht**. Eine Quarantäne verfällt, weil
dort das Auflaufen von Müll das Risiko ist; ein Vorschlag kostet dagegen bereits
Reichweite, solange er liegt. Verfall wäre hier die unsichere Richtung. Er steht
stattdessen in der Prüfwarteschlange vor allem anderen.

Eine **Herabstufung** wird nicht vorgeschlagen, sondern abgelehnt: Sie ist die
einzige Operation, die Inhalt in Cloud-Reichweite bewegt, und ein wartender
Wunsch dieser Richtung hält nichts geschlossen.

## Arbeitsbaum

Die Markdown-Dateien und Sidecar-Dateien im Bundle-Verzeichnis, so wie sie auf
der Platte liegen. Die Quelle der Wahrheit. Jeder [Index](#index) ist daraus
reproduzierbar; umgekehrt gilt das nicht.

## Arbeitsbaum-Werkzeug

Ein Werkzeug, das Wissen über den **Dateipfad** adressiert und den
[Arbeitsbaum](#arbeitsbaum) liest statt den Index — etwa `read_note`,
`read_section`, `list_notes`.

Diese Werkzeuge umgehen die getrennten Indizes vollständig: sie würden einen
geschützten Abschnitt herausgeben, ohne je zu suchen. Sie tragen deshalb in der
[Werkzeug-Registry](#werkzeug-registry) das Merkmal `worktree: true` und werden
in einem **filternden** [Vertrauensraum](#vertrauensraum) gar nicht erst
angeboten.

Die Richtung ist genau umgekehrt zum [ausgehenden Kanal](#ausgehender-kanal).
Das ist kein Fehler, sondern die Sache: der gefilterte Raum darf nicht
*hineinlesen*, der geschlossene Raum darf nicht *hinausreden*.

## Audit-Log

Betriebsprotokoll unter `.taflux/audit/<datum>.jsonl` in der Bundle-Wurzel,
git-ignoriert, append-only. **Kein Wissen** — es gehört nicht in die
versionierte Wissensbasis.

Protokolliert werden jede [Auslieferung](#auslieferung) mit ausgelassenen
Abschnitten und jede Modellwahl, in
[Offenlegungsstufe](#offenlegungsstufe) L3 in allen Zeilen — unabhängig davon,
ob jemand hingesehen hat.

**Stand: gebaut.** Zwei Zeilenarten je Auslieferung, über die
[`delivery_id`](#delivery_id) verbunden. Kein Personenfeld — Berichte auf
Rollenebene sind damit durch [Abwesenheit](#abwesenheit-statt-regel) erzwungen,
nicht durch eine Regel.

## Ausgehender Kanal

Jedes Werkzeug, über das etwas das Haus verlässt: Websuche, URL-Abruf, jeder
Aufruf nach draussen.

Im [geschlossensten Raum](#geschlossenster-raum) ist der ausgehende Kanal
gesperrt, weil dort die Geheimnisse liegen — siehe [Exfiltration](#exfiltration).
Durchgesetzt wird das durch [Abwesenheit](#abwesenheit-statt-regel): das
Web-Werkzeug steht in der Werkzeugliste dieses Profils nicht drin.

Netzwerklose **Code-Ausführung** zählt ausdrücklich *nicht* dazu. Sie ist kein
Ausgangskanal, solange die Sandbox kein Netz hat, und über geheimen Daten
durchaus nützlich. Die Grenze ist der ausgehende Netzverkehr, nicht der
Funktionsumfang.

## Auslassung

Ein Abschnitt, der zur Anfrage gepasst hätte, aber nicht ausgeliefert wurde.
Fünf Gründe mit sehr verschiedenem Geheimhaltungsbedarf: Vertrauensgrad,
Gültigkeit, **Vertraulichkeit**, Widerspruch, Berechtigung.

Wieviel über eine Auslassung gesagt werden darf, regelt die
[Offenlegungsstufe](#offenlegungsstufe) — und zwar je nach Grund *und* je nach
Kanal verschieden.

Eine Auslassung stillschweigend zu verschweigen ist ausdrücklich verworfen: Wer
sie verschweigt, lässt den Nutzer auf einer Faktenlage handeln, die er für
vollständig hält.

## Auslieferung

Eine einzelne Antwort des Retrieval-Servers an einen Aufrufer. Jede Auslieferung
trägt eine [`delivery_id`](#delivery_id) — auch wenn nichts ausgelassen wurde.

Erschiene die Kennung nur im Auslassungsfall, wäre schon ihr Vorhandensein ein
Bit Information und damit ein [Existenz-Orakel](#existenz-orakel).

## Auslassungsprüfer

Der Teil, der ausrechnet, *ob und wieviel* eine [Auslieferung](#auslieferung)
ausgelassen hat.

Er läuft im [geschlossensten Raum](#geschlossenster-raum), weil nur dort der
volle [Index](#index) steht, und gibt **niemals Inhalt** zurück — keine
Abschnitts-ID, keinen Titel, keinen Rang, keinen Ähnlichkeitswert. Nur Anzahl und
Grund.

Diese Einschränkung ist der Kern: Gäbe er Rangwerte heraus, hätte der offene Raum
ein reellwertiges Ähnlichkeitssignal über den geheimen Bestand und könnte dessen
Inhalt schrittweise annähern. Eine kleine ganze Zahl, meist null, kann das nicht.

Ob die Zahl das Modell überhaupt erreicht, entscheidet die
[Offenlegungsstufe](#offenlegungsstufe). Der Mensch bekommt sie über
`get_delivery_status` unabhängig davon.

Er teilt seinen Relevanzschnitt mit `classify` — dieselbe Funktion, nicht zwei
Kopien. Ohne Schnitt meldete er bei **jeder** Anfrage Auslassungen, und eine
Warnung, die immer feuert, ist eine, die der Nutzer wegklickt.

**Stand: gebaut.** Er zählt zwei Dinge getrennt: Vertraulichkeit (gegen den
geschlossenen Index, dem Schalter unterworfen) und Vertrauensgrad im
`strict`-Modus (gegen den eigenen Index, **immer** gemeldet, weil der Aufrufer
sie mit `mode: "permissive"` selbst aufheben kann). **Nie summiert** — ein
aggregierter Zähler liesse den Aufrufer die Vertraulichkeitszahl mit einer
einzigen zusätzlichen Anfrage ausrechnen.

## Bestaetigungsanker

Das Feld `hash` im Eintrag unter `verified` (`VerifiedEntry`: `by`, `at`, `hash`), ein
sha256 über den Text, wie er im Moment der Bestätigung stand (`anchorHash`). Bis
zum Format taflux-okf/1 hiess es `reviewed_body_hash`.

`last_reviewed` sagt, **wann** bestätigt wurde. Es sagt nicht, **was**. Ein im
März bestätigter und im Juni geänderter Abschnitt trüge sonst eine
März-Bezeugung über einen Text, den niemand geprüft hat — und der OKF-Export
macht daraus `verified[].at`, zugeschrieben an den `human:`-Operator des Bundles.

Mit dem Anker gibt es drei Zustände statt zwei:

| Zustand | Bedeutung |
| --- | --- |
| nicht bestätigt | niemand hat hingesehen |
| bestätigt, Anker passt | ein Mensch steht für **diesen** Text ein |
| bestätigt, Anker passt nicht | bestätigt, aber nicht für die Fassung auf der Platte |

Der dritte ist der neue. Er kostet den Prüfenden ein Lesen, kein neues Urteil,
und die Prüfwarteschlange weist ihn getrennt aus. Der Export schreibt für eine Datei
mit einem solchen Abschnitt **kein** `verified`.

Ein Abschnitt, der vor Einführung des Ankers bestätigt wurde, trägt keinen; ein
fehlender Anker gilt als «passt». Andernfalls wäre am Tag der Einführung jeder
Bestand unbezeugt.

## Bundle

Ein versioniertes Wissenspaket: ein Verzeichnis mit `.taflux.yaml`,
Markdown-Notizen und Sidecars. Ein Ordner gehört zu genau einem Bundle — dem
nächsten darüberliegenden, der ein [Manifest](#bundle-manifest) trägt.

**Bundles schachteln nicht, Behälter schon.** Ein Verzeichnis ohne Manifest und
ohne Notiz ist ein *Behälter*, beliebig tief: `bundles/`,
`bundles/guidelines/`, und erst `bundles/guidelines/reisekosten/` ist ein
Bundle. Nichts erklärt einen Behälter zum Behälter; er ist einer, weil er
nichts anderes ist.

**Das Repository ist ein Behälter, kein Bundle.** OKF §3 kennt ein Bundle als
Unterverzeichnis eines Repositorys; sein Referenzbundle liegt bei
`bundles/acme_retail/`. Ein Manifest in der Repo-Wurzel liesse jedes Bundle
darunter in einem Bundle liegen. `list_bundles` warnt darüber, `create_bundle`
verweigert dort die Arbeit — es warnt statt zu werfen, weil jedes vor dieser
Regel gebaute Repo ein Wurzel-Manifest trägt und sich sonst nicht mehr
reparieren liesse.

Durchgesetzt wird das nicht als Formregel, sondern über die Eigenschaft, um
derentwillen die Form gilt: **jede Wissensdatei gehört zu genau einem Bundle.**
Null heisst, sie hat keinen Leserkreis und erreicht keinen Index — unsichtbar
statt mehrdeutig, und damit der schlimmere Fall. Zwei heisst, die Antwort auf
«wer darf das lesen» hinge daran, welches Manifest näher liegt.

Der Vokabularbestand liegt nicht im Bundle, sondern repo-weit unter `schema/`.

## Bundle-Manifest

Die Datei `.taflux.yaml`, die einen Ordner zum [Bundle](#bundle) macht.
Felder: `bundle_id` (Pflicht, stabil, nie aus dem Pfad abgeleitet), `readers`
(Pflicht, nicht leer, keine Vererbung) und die Rollen
(ADR 0014): `maintainers` (dürfen ändern; ohne Eintrag niemand),
`confirmers` (dürfen bestätigen; ohne eigene Liste die `maintainers`) und
`four_eyes` (Vier-Augen-Prinzip; gespeichert, wirkt noch nicht,
[`further_dev/vier-augen-prinzip.md`](further_dev/vier-augen-prinzip.md)). Alle Rollen sind Gruppen aus dem
IdP. Gesetzt von `set_bundle_roles`, nur durch einen admin.

Bestätigt wird von der angemeldeten Person; ein Feld `operator` gibt es nicht.

Auf die [Offenlegung](#offenlegungsstufe) wirkt das Manifest nur über `readers`:
Wem der Zugriff fehlt, dem wird auch die Auslassung nicht gemeldet. Wie viel ein
Endpunkt einem Modell sagen darf, steht nicht hier.

Beispiele: die Manifeste der Demo «Ingenieurbüro» (`taflux demo init`;
Rollen in [`graveyard/entwurf/demo-ingenieurbuero.md`](graveyard/entwurf/demo-ingenieurbuero.md) §5).

Geschrieben wird die Datei von `create_bundle`, die Rollen und `readers` von
`set_bundle_roles`.

Ein Manifest mit dem Schlüssel `includes` lädt; taflux liest ihn nicht und
lässt ihn stehen (ADR 0017).

## delivery_id

Die Kennung einer [Auslieferung](#auslieferung). Das Einzige neben einem
konstanten Satz, was das Modell in einer L0-Zeile zu sehen bekommt. Über sie
findet der Mensch später den Befund — im Editor, als Mensch authentifiziert.

## Ebene 1 und Ebene 2

Zwei Schutzebenen, die nicht denselben Rang haben.

**Ebene 2** ist die tragende: die getrennten Indizes. Der Cloud-Index enthält
den geschützten Abschnitt nicht, also findet ihn keine Anfrage — eine
[Abwesenheit](#abwesenheit-statt-regel).

**Ebene 1** ist der `classify`-Endpunkt: Er schaut sich die Anfrage *vorher* an
und führt den Nutzer ins richtige Profil, bevor er zu arbeiten beginnt. Sie ist
ausdrücklich **weich** und fängt nur den versehentlichen Fall ab — sie kann
nicht vorhersehen, wohin ein Agent im Verlauf der Schleife gerät.

> Wer Ebene 1 als Sicherheit verkauft, hat den Mechanismus nicht verstanden.

## Existenz-Orakel

Ein Kanal, über den jemand durch wiederholtes Fragen herausfindet, *dass* es
etwas gibt, das er nicht sehen darf — auch ohne den Inhalt je zu sehen.

Beispiel: Ein Cloud-Agent stellt hundert Anfragen und liest jeweils «2 Treffer
ausgelassen» oder «0 Treffer ausgelassen». Damit kartiert er den Geheimbereich,
ohne eine einzige Zeile davon gelesen zu haben.

Deshalb ist der modellsichtbare Teil einer L0-Zeile ein **konstanter** Satz plus
die [`delivery_id`](#delivery_id). Jede zählende oder begründende Variante öffnet
das Orakel — auch als Freitext, auch in `structuredContent`.

## Exfiltration

Inhalt verlässt das Haus. Gemeint ist **jeder** Weg dorthin, nicht nur der
offensichtliche.

Der Fall, der das Profil-Design bestimmt: Ein Modell hat im dritten
Schleifendurchlauf einen `secret`-Abschnitt gelesen und formuliert danach eine
Websuche. Niemand hat vertraulichen Text mitgeschickt — und trotzdem steht das
Wesentliche im Anfrageprotokoll eines Dritten, weil die Frage aus dem Geheimnis
abgeleitet ist.

> **Die Suchanfrage selbst ist die Exfiltration.**

Daraus folgt, dass die Sperre am [Werkzeug](#ausgehender-kanal) hängen muss und
nicht am Anfrageinhalt. Eine Regel «die Anfrage darf nichts Geheimes enthalten»
verlangte vom Modell ein Urteil über den eigenen Kontext — genau die
Konstruktion, die dieser Entwurf überall verwirft.

Abzugrenzen von **Governance** — dass neben der kuratierten Basis ein
ungeregelter Zweitbestand wächst. Nur Exfiltration rechtfertigt eine Sperre;
Governance wird über ablaufende Sitzungsdaten gelöst.

## Fail-closed

Bei Unklarheit die *engere* Antwort wählen. Fehlender oder unbekannter
Raumname ⇒ [geschlossenster Raum](#geschlossenster-raum). Unbekannte
[Klassifizierungsstufe](#klassifizierung) ⇒ wie `secret` behandeln. Unlesbare
Anfrage an `classify` ⇒ geschlossenster Raum.

**Nicht überall gilt das, und das ist Absicht.** `TAFLUX_PROFILE` ist bewusst
*nicht* fail-closed: Der Raum schützt Inhalt vor einem fremden Modell, eine
falsche Vorgabe kann Geheimnisse abfliessen lassen. Das Profil schützt nur vor
unerwünschten Schreibvorgängen, eine falsche Vorgabe kann höchstens Arbeit
verhindern. Siehe [Profil](#profil).

## Faltung

Zwei oder mehr Einstellungen, die dieselbe Frage beantworten, werden zu einer
zusammengelegt — und zwar immer auf die vorsichtigste.

Der Zweck ist nicht Bequemlichkeit, sondern der Ausschluss eines Fehlers: Ohne
Faltung entscheidet die Lesereihenfolge, und dann gewinnt eine Einstellung,
weil sie zufällig zweiter gelesen wurde. Eine Faltung kann nicht widersprüchlich
sein, weil sie keine Rangfolge kennt.

«Vorsichtig» heisst je nach Stelle etwas anderes:

| Stelle | Was zusammengelegt wird | Vorsichtig heisst hier |
| --- | --- | --- |
| Dateiaggregat | die Abschnitte einer Datei zu einer Aussage über die Datei | das **schwächste Glied** |
| Klassifizierung | eingetragene Stufe und schwebender [Anhebungsvorschlag](#anhebungsvorschlag) | die **höchste** Stufe |
| Frontmatter-Rolle | die Abschnitts-Zustände einer Datei | `draft`, sobald **ein** Abschnitt unbestätigt ist |

Das Konzept nennt die Faltung über die Abschnitte einer Datei «die konservative
Faltung»; die anderen beiden folgen demselben Muster in ihre jeweils sichere
Richtung.

Eine vierte Stelle gab es: die [Offenlegungsstufe](#offenlegungsstufe), gefaltet
aus dem Wert am Raum und einem am Bundle. Sie ist entfallen, weil der zweite
Wert entfallen ist — und das ist die Lehre daraus. Eine Faltung macht zwei
Einstellungen widerspruchsfrei; sie beantwortet nicht die Frage, ob es die
zweite Einstellung überhaupt geben soll.

## Geschlossenster Raum

Der [Vertrauensraum](#vertrauensraum), der die höchste
[Klassifizierungsstufe](#klassifizierung) zulässt und damit **alles** enthält.
In der Regel der lokale Raum.

Er ist die fail-closed-Antwort auf jede ungeklärte Frage. Er ist zugleich der
Raum, in dem der [ausgehende Kanal](#ausgehender-kanal) gesperrt ist — er hält
die Geheimnisse, also darf nichts hinaus.

Gibt es keine kuratierte Raum-Richtlinie, existiert genau **ein** Raum, der
alles enthält. Der ist dann per Definition der geschlossenste.

## Index

Eine Datenbank mit Volltext und Vektoren — SQLite im Prozess oder PostgreSQL
mit pgvector (`TAFLUX_INDEX`, siehe INSTALL.md) —, gebaut aus dem
[Arbeitsbaum](#arbeitsbaum). **Ein Index je [Vertrauensraum](#vertrauensraum)**,
und ein Endpunkt kennt genau einen.

Die Indizes stehen in Teilmengenbeziehung. Das kostet Speicherplatz und sonst
nichts.

## Kante (verfeinert, ausnahme_von, widerspricht)

Eine typisierte Verbindung zwischen zwei Abschnitten, gespeichert einmal im
Header des Abschnitts, der sie besitzt. Drei Typen haben eine Bedeutung, die
der Code auswertet (Feld `role` im Vokabular):

- **verfeinert** (`refinement`,, ADR 0018): Diese Regel sagt
  dasselbe wie jene genauer; beide gelten, keine gewinnt.
- **widerspricht** (`contradiction`): Beide sagen zur selben Frage
  Verschiedenes; offen, bis ein Mensch auflöst.
- **ausnahme_von** (`exception`): Diese Regel hebt jene für einen Fall auf
  und hat dort Vorrang. Entsteht nur beim Auflösen eines
  Widerspruchs (`resolve_contradiction`), nie direkt.

Eine Kante darf in jedes Bundle zeigen; wer ein Ende nicht lesen darf, sieht
nur Zahl und Typ (ADR 0017).

## Klassifizierung

Die Schutzstufe eines Abschnitts, als geordnete Skala:
`public` < `internal` < `confidential` < `secret`.

Sie beantwortet **«welches Modell darf das verarbeiten»** — nicht «welcher
Mensch darf das lesen». `secret` heisst «verlässt das Haus nie», nicht «nur für
die Geschäftsleitung». Der Leserkreis ist ein anderer Regler auf demselben
Inhalt, und die beiden dürfen nie verschmelzen.

Ein Agent darf eine Klassifizierung weder senken noch anheben — er **schlägt**
eine Anhebung vor, und der Vorschlag wirkt sofort vorsichtig, bleibt aber
zurücknehmbar. Siehe [Anhebungsvorschlag](#anhebungsvorschlag).

## Klassifizierungs-Bestaetigung

Das Feld `classification_confirmed_at`, ein ISO-Zeitstempel. Es hält fest,
**wann** ein Mensch einen Abschnitt bestätigt hat.

**`trust: confirmed` bedeutet beides:** Der Inhalt ist geprüft **und** die Stufe
ist richtig. Wer bestätigt, hat die Klassifizierung vor sich; er prüft das eine
nicht, ohne das andere zu sehen. Deshalb schreibt `set_section_state` mit
`trust: confirmed` den Zeitstempel automatisch mit — zwei getrennte Handlungen
wären nur ein Weg, eine davon zu vergessen.

Der Zeitstempel ist also **keine zweite Achse**, sondern die Datierung der
Bestätigung. Sein Zweck: Ein 2024 bestätigter und seither geänderter Abschnitt
ist für die heutige Fassung nicht bestätigt. `list_review_queue` nimmt dafür
`since:` und listet, was seitdem nicht bestätigt wurde.

**Eine Stufenänderung durch einen Menschen ist selbst der Akt, den das Feld
festhält.** Der Zeitstempel wird dabei **neu gesetzt**, nicht gelöscht: Er gehört
der Person, die gerade entschieden hat, und bezeugt die Stufe, die jetzt gilt.
Der alte darf nicht mitreisen — er bezeugte eine Stufe, die es nicht mehr gibt —,
aber das ist ein Argument gegen das Mitnehmen, keines gegen das Neuschreiben.

Nicht neu gesetzt wird er, wenn jemand denselben Wert schreibt, den der
Abschnitt schon trug: Das ist keine Entscheidung. Für eine Neubestätigung ohne
Änderung gibt es `confirm_section`. Beim **Anlegen** eines Abschnitts entsteht er
ebenfalls nicht.

Damit ist der Zustand `trust: confirmed` bei leerem Zeitstempel nicht mehr
erreichbar, weder maschinell noch menschlich. Zwei Wächter im Übergangsprüfer
halten die maschinelle Seite fest, beide heute ohne Wirkung und genau deshalb
dort: Ein Agent darf die Stufe gar nicht mehr direkt schreiben, und ein
Agenten-Schreibvorgang darf den Zeitstempel nie leeren.

**Eine Änderung der Klassifizierung widerruft ihn** — in beide Richtungen. Hebt
ein Agent an, darf das Siegel eines Menschen nicht mitreisen; senkt ein Mensch,
ist es nicht zwingend derselbe Mensch. Eine Änderung, die nicht die Stufe
betrifft, lässt ihn stehen.

Ein filternder Raum lässt Abschnitte **ohne** diesen Zeitstempel aus. Das ist der
Grund, warum eine Umstellung von einem Raum auf zwei ohne Vorkehrung am ersten
Tag einen leeren Cloud-Index ergibt — siehe Betriebshandbuch, Migrationsmodus.

Geschrieben wird er nur auf dem menschlichen Pfad — und dort **vom Server**, nie
aus einem Aufruf entgegengenommen. Dasselbe gilt für den Eintrag unter
[`verified`](#bestaetigungsanker), aus dem `last_reviewed` abgeleitet wird: Beide halten fest, dass ein
Mensch etwas getan hat, und ein Wert, den ein Aufrufer wählen kann, ist ein Wert,
den ein Aufrufer falsch setzen kann. `confirm_section` setzt allein die Stufe,
ohne den Inhalt neu zu prüfen; es ist der Weg, einen Anhebungsvorschlag zu
beantworten.

## Mein Bereich

Ein Bundle, das nur eine Person liest, ändert und bestätigt (ADR 0078). Im
Leserkreis steht sie als `person:<id>`, mit ihrer unveränderlichen Kennung bei
der Anmeldestelle; eine Gruppe mit einem solchen Namen zählt für niemanden.
Angelegt wird es nur auf ihren Wunsch, einmal, mit `create_my_area`, unter
`bereiche/<id>/`. Nur für sie sichtbar, aber nicht geschützt: Wer das
Repository klonen darf, liest es. Teilen heisst, die Notiz in ein Bundle mit
grösserem Leserkreis zu verschieben. Eine neue Notiz, die sie selbst schreibt, liegt sofort an
ihrem Ort, ohne Eingang; zur Prüfung vorgelegt wird dort nichts. Der Editor
zeigt den Bereich als «Mein Bereich», nie mit der Kennung.

## Offenlegungsstufe

Wieviel über eine [Auslassung](#auslassung) gesagt werden darf. Vier Stufen:

| Stufe | Bedeutung |
| --- | --- |
| **L0** | nichts |
| **L1** | nur, dass etwas ausgelassen wurde |
| **L2** | zusätzlich Anzahl und Grund |
| **L3** | zusätzlich Kennung und Zeiger auf den Abschnitt |

Die Stufe hängt am Auslassungsgrund **und** am Kanal: Modell, Mensch oder
Ladeprotokoll. Das Protokoll bekommt immer L3, der Mensch bei Vertraulichkeit
immer L2.

Für den **Modellkanal** bei Vertraulichkeit in einem filternden Raum galt
ursprünglich: L0 oder L1, abgeleitet aus dem [Vertrauensraum](#vertrauensraum),
nie eigens konfiguriert — «Cloud-Raum plus Offenlegung» sollte kein darstellbarer
Zustand sein.

**Diese Beschränkung ist bewusst gelockert worden.** Der Betreiber kann für
diese eine Zelle L2 freigeben, damit der Nutzer erfährt, dass seine Antwort
unvollständig sein könnte. Herleitung, Preis und Gegenargumente stehen im
Betriebshandbuch,
[Abschnitt 5.6](betriebshandbuch.md#56-offenlegung-von-auslassungen-an-das-modell).

Der Wert steht an **einem** Ort, am Vertrauensraum in `schema/trust-spaces.md`.
Das [Bundle-Manifest](#bundle-manifest) trug dafür zeitweise einen eigenen
Schlüssel, der nur einschränken durfte; er ist ersatzlos entfallen. Die Meldung
gilt der **Antwort**, nicht der Datei, und eine Antwort lässt sich den Bundles
nicht zurechnen, aus denen sie schöpft — offengelegt wird ja gerade, was
*nicht* geliefert wurde. Der Endpunkt musste die Werte deshalb über alle
Bundles des Repos zusammenlegen, und ein einziges stilles Bundle machte ihn für
alle anderen stumm.

Die Zeile **Berechtigung** bleibt davon unberührt und ohne Schalter bei L0.

## Profil

Was ein Endpunkt überhaupt darf, über den [Akteur](#akteur) hinaus. Gesetzt über
`TAFLUX_PROFILE`.

    read-write    Vorgabe; das bisherige Verhalten
    read-only     keine schreibenden Werkzeuge
    write-only    keine lesenden Werkzeuge (Aufnahme-Profil)

Ein Profil nimmt nur weg, nie hinzu. Es ist **kein zweiter Server**: eine
Codebasis, eine [Werkzeug-Registry](#werkzeug-registry), gefiltert. Ein zweiter
Server wäre eine Konfigurationsentscheidung, keine Sicherheitsgrenze — und wer
den schwächeren erreicht, umgeht den stärkeren.

Anders als der Vertrauensraum ist das Profil **nicht** [fail-closed](#fail-closed)
bei fehlender Vorgabe: jedes bestehende Deployment ist read-write, und es still
auf read-only zu setzen wäre ein Bruch, als Vorsicht verkleidet. Ein *falsch
geschriebenes* Profil fällt dagegen auf `read-only` — wer etwas eintippt, wollte
einschränken.

## Prompt-Injektion

Anweisungen, die in *Inhalt* versteckt sind und die ein Modell als Befehl
missversteht — in einer abgerufenen Webseite, einem importierten Dokument, einem
Abschnitt, den ein nicht vertrauenswürdiger Schreiber angelegt hat.

Relevant für den Betrieb an zwei Stellen: Eine abgerufene Seite landet im selben
Kontext wie geheimes Wissen und kann Inhalte in den nächsten Abruf kodieren
(deshalb der gesperrte [ausgehende Kanal](#ausgehender-kanal)). Und ein
Schreiber in einem gefilterten Raum kann einen Abschnitt überschreiben, den er
nicht sehen kann — die Vertraulichkeit hält, die **Integrität** nicht.

## Protokollgrenze

Die Trennung zwischen dem, was das Modell sieht, und dem, was die Anwendung
sieht. Jedes Werkzeug trägt in der Registry `visibility`: `model`, `app` oder
`both`.

Der MCP-Apps-Standard sagt, ein Host *müsse* app-only-Werkzeuge dem Modell
vorenthalten. «Host muss» ist aber eine Regel, deren Einhaltung man nicht prüfen
kann. Deshalb ruht die Zusage auf dem **Server**: ein app-only-Werkzeug wird an
einem modellseitigen Endpunkt gar nicht erst registriert.

**Stand: scharf, getestet und seit Meilenstein 4b Punkt 4 nicht mehr leer.**
`get_delivery_status` ist das erste und bislang einzige Werkzeug, das nicht
`both` ist: es beantwortet auf L2, was der Modellkanal nur auf L0 hören darf.

## Repo-Konfiguration

Die Datei `schema/repo.md`. Was für das ganze Repository gilt — das Repository
ist ein Behälter von Bundles und kein Bundle, es gibt also kein Manifest, das
für alle sprechen könnte.

Felder:

- **`company`** — der Anzeigename der Organisation. Kein Pfad: Wo das
  Stammbundle liegt, ist keine Einstellung, sondern ergibt sich daraus, wo sein
  Manifest liegt. Kein Werkzeug leitet daraus einen Pfad ab; ein Bundle heisst, wie sein
  Ordner heisst, und ein Umbenennen ist ein `git mv`.
- **`admins`** (ADR 0014) — die Gruppen aus dem IdP, die das
  Repository verwalten: Bundles anlegen, Rollen setzen, Vokabular,
  Nachvollziehbarkeit, Index und abgeleitete Felder neu bauen, Wissen
  zurücksetzen. Ohne Eintrag ist niemand admin. Ein admin liest und ändert
  nicht automatisch.
- Dazu die Einstellungen der Nachvollziehbarkeit (`git_author`,
  `audit_person`, …) und der Quarantäne.
- **`area_unused_days`** (ADR 0078) — nach wie vielen Tagen ohne Anmeldung
  ihrer einzigen Leserin ein [Mein Bereich](#mein-bereich) in der Liste der
  admins erscheint. Vorgabe 365. Die Liste zeigt nur; entscheiden tut der
  Betrieb.

**`operator` gibt es nicht mehr.** Bis dahin nannte er, wem
eine Bestätigung zugeschrieben wird, und `set_operator` setzte ihn. Weil jeder
Mensch am Editor ihn setzen konnte, war er eine Behauptung ohne Prüfung. Jetzt
bestätigt nur eine angemeldete Person mit der Rolle confirmer, und der Eintrag
`verified` nennt sie (ADR 0014). Ein `operator` in alten Dateien wird
übergangen.

## Sidecar

Die Datei `<notiz>.meta.yaml` neben jeder Notiz. Trägt die Governance-Achsen je
Abschnitt: Klassifizierung, Vertrauensgrad, Status, Kanten. Der Markdown-Text
bleibt damit lesbar und diffbar.

## Vertrauensraum

Der Grundbegriff des Vertraulichkeits-Routings — **nicht** das Paar
«lokal/Cloud». Ein Vertrauensraum ist ein [Index](#index) plus die Endpunkte,
die ihn ansprechen, und er erreicht ausschliesslich seinen eigenen Index.

Welche Räume es gibt, steht in `schema/trust-spaces.md` in der Wissensbasis
(Governance: versioniert, diffbar, unter dem Commit-Gate). Welchen Raum ein
Endpunkt bedient, steht in `TAFLUX_TRUST_SPACE` (Betrieb: je Prozess
verschieden). Eine dritte Konfigurationsfläche gibt es bewusst nicht.

Wechselt der Anbieter, wird ein Index neu gebaut. Kein Abschnitt wird angefasst.

## weakMatchThreshold

Die Relevanzschwelle im Retrieval, Vorgabe **0,02**. Sie trägt still eine
Sicherheitseigenschaft, und deshalb steht sie hier.

Ein Vektor-Nachbarschaftssuchlauf liefert **immer** seine k nächsten Nachbarn,
egal wie weit weg sie liegen. Ohne Schnitt berührt jede Anfrage jeden Abschnitt,
und `classify` antwortete auf «wann ist das Standup» mit `secret`.

Die Fusion vergibt je Suchzweig `1/(60 + Rang)`. Ein Abschnitt, den nur *ein*
Zweig findet, kommt auf 0,0167; einer, den **beide** finden, auf 0,0333. Die
Schwelle 0,02 liegt genau dazwischen. Praktisch heisst der Schnitt damit: *ein
Abschnitt zählt als berührt, wenn ihn Text- und Vektorzweig beide finden.*

**Diese Bedeutung steht nirgends im Code — sie folgt aus der Arithmetik.** Wer
die Konstante 60, die Schwelle oder die Fusionsformel ändert, verschiebt sie
lautlos: niedriger, und `classify` sagt wieder überall `secret`; höher, und es
übersieht Geheimes, das es routen sollte. Keiner der beiden Fälle sieht in einem
Diff nach einer Sicherheitsänderung aus.

Die **Suche** verwirft dagegen nichts. Sie benutzt dieselbe Schwelle nur, um
Treffer als schwach zu **markieren**. Markieren und Zurückhalten sind
verschiedene Handlungen, und dieses System tut nur das erste.

## Werkzeug-Registry

Die Tabelle in `packages/mcp-server/src/tool-registry.ts`, die für jedes Werkzeug
festhält, ob es schreibt, ob es liest, ob es den [Arbeitsbaum](#arbeitsbaum)
liest, ob es nach draussen redet, ob es einen Menschen verlangt und wer es sehen
darf.

Sie ist die **einzige** Stelle, die entscheidet, was ein Endpunkt anbietet. Ein
Werkzeug, das in der Tabelle fehlt, wird gar nicht erst registriert — ein
vergessenes neues Werkzeug ist damit ein sichtbarer Fehlschlag, keine stille
Erlaubnis.

## Wirkungstest

Die Reihe von Leckversuchen in `m4b-leak-attempts.test.ts`, deren **Erfolg ein
Fehlschlag ist**. Aufruf: `pnpm test:leak`.

Gehört bei jedem Deployment **und** nächtlich gelaufen, nicht nur in der
Entwicklung. **Stand: der Befehl existiert, der Auslöser nicht.**
