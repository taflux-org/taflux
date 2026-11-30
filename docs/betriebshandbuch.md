# taflux — Betriebshandbuch

Dieses Dokument richtet sich an den **Betreiber** einer taflux-Installation.

Es steht neben zwei anderen und überschneidet sich mit keinem:

| Dokument | Beantwortet |
| --- | --- |
| [`INSTALL.md`](../INSTALL.md) | Wie richte ich es zum Entwickeln ein (Server von Hand)? |
| [`betrieb-container.md`](betrieb-container.md) | Wie betreibe ich es mit Docker Compose, und wie sichere ich es? |
| [`taflux-konzept_verbessert.md`](taflux-konzept_verbessert.md) | Warum ist es so gebaut? |
| **dieses Dokument** | **Was muss ich entscheiden, und was hält der Code nicht?** |

Unbekannte Begriffe stehen im [Glossar](glossary.md).

Der Grund für ein eigenes Handbuch: Ein Teil der Sicherheitszusage ruht nicht auf
taflux-Code, sondern auf Entscheidungen des Betreibers. Diese Stellen unbenannt
zu lassen wäre die gefährlichste Art von Dokumentationslücke — sie sähe aus wie
eine Zusage.

---

## 1. Was der Code zusichert, und was er nicht zusichert

taflux setzt seine Vertraulichkeitszusage durch
[Abwesenheit](glossary.md#abwesenheit-statt-regel) durch: Der geschützte
Abschnitt steht im offeneren [Index](glossary.md#index) **nicht drin**, und die
Werkzeuge, die ihn anders erreichen könnten, sind an dem Endpunkt nicht
registriert. Kein Schalter, keine Prüfregel, die falsch sein kann.

Das gilt uneingeschränkt für den Index und für die Werkzeugliste.

Es gilt **nicht** für den Weg dorthin. Welches Modell an welchem Endpunkt hängt,
ist eine Eigenschaft der Agenten-Oberfläche, und die ist konfiguriert, nicht
konstruiert. Abschnitt 4 sagt, was dort zu tun ist.

Die Zusage lautet präzise: *Geheimes erreicht kein fremdes Modell.* Sie lautet
**nicht** *Geheimes ist verschlüsselt*. Wer Dateizugriff auf die Maschine hat,
liest die Notizen ohnehin.

---

## 2. Die Endpunkte

Ein Endpunkt bedient genau einen [Vertrauensraum](glossary.md#vertrauensraum)
und kennt keinen zweiten. Zwei Startparameter legen ihn fest:

    TAFLUX_TRUST_SPACE=cloud      fehlt oder unbekannt ⇒ geschlossenster Raum
    TAFLUX_PROFILE=read-only      fehlt ⇒ read-write; falsch geschrieben ⇒ read-only

Beide sind serverseitig und vom Klienten nicht wählbar — dieselbe Behandlung wie
`TAFLUX_ACTOR`.

**Die Asymmetrie zwischen den beiden ist Absicht.** Der Raum ist
[fail-closed](glossary.md#fail-closed), das [Profil](glossary.md#profil) nicht.
Der Raum schützt Inhalt vor einem fremden Modell; eine falsche Vorgabe kann
Geheimnisse abfliessen lassen. Das Profil schützt vor unerwünschten
Schreibvorgängen; eine falsche Vorgabe kann höchstens Arbeit verhindern. Jedes
bestehende Deployment ist read-write — es still auf read-only zu setzen wäre ein
Bruch, als Vorsicht verkleidet.

### Ein Arbeitsbaum, mehrere Endpunkte

Alle Endpunkte zeigen auf **dasselbe** `TAFLUX_BUNDLE_ROOT`. Daraus wird je
[Vertrauensraum](glossary.md#vertrauensraum) ein [Index](glossary.md#index)
gebaut. Es gibt keine Kopie und keinen Abgleich: Der Abschnitt, den ein
Cloud-Agent schreibt, **ist** die Datei, die der Editor liest.

Das ist der Zweck des Aufbaus und nicht bloss seine Bequemlichkeit. taflux ist
der Ort, an dem Wissen **hineingeht** und aus dem es **herauskommt** — gefiltert
für ein fremdes Modell, ungefiltert für den lokalen Endpunkt und den Editor. Ein
Cloud-Endpunkt, der nur lesen könnte, wäre die halbe Anwendung.

**Der Cloud-Endpunkt schreibt deshalb.** Eine öffentliche KI recherchiert,
fasst zusammen und legt das Ergebnis ab: `create_section` für eine neue
Notiz, `propose_change` für einen Vorschlag zu einem bestehenden Abschnitt.
Seit 2026-11-20 landet beides in Quarantäne in seinem eigenen Eingangs-Repo;
ein Mensch übernimmt oder verwirft es im Editor. Den Ordner der Wissensbasis
hat der Cloud-Endpunkt nicht mehr, und kein
[Arbeitsbaum-Werkzeug](glossary.md#arbeitsbaum-werkzeug). Ob er auch suchen
darf, sagt `cloud_access` beim Raum (Voreinstellung `write_only`: nur
schreiben; Betrieb im Container: `betrieb-container.md` §9).

Zwei Dinge auf diesem Weg überraschen und stehen deshalb in
[4b](#4b-wo-landet-was-ich-ablege).

### Eine übliche Aufstellung

| Instanz | Akteur | Raum | Profil | Zweck |
| --- | --- | --- | --- | --- |
| Editor-Backend | `human` | geschlossenster | read-write | Kuration, Prüfung, Bestätigung |
| lokaler Agent | `agent` | geschlossenster | read-write | Arbeit am vollen Bestand |
| Cloud-Agent | `agent` | gefiltert | read-write | Recherche, öffentlicher Kontext |

Das **Editor-Backend gehört per Definition in den geschlossensten Raum**: Ein
Mensch darf alles sehen, was sein Bundle hergibt. Damit bleibt die Zahl der
Instanzen in der Praxis bei zwei bis drei, obwohl Akteur × Raum × Profil
rechnerisch mehr hergäbe.

`rebuild_index` baut **alle** konfigurierten Räume, läuft aber nur vom
geschlossensten Endpunkt aus — ein Endpunkt, dessen eigener Index schon
gefiltert ist, hat nichts, woraus er die anderen bauen könnte.

---

## 3. Der ausgehende Kanal

| Profil | taflux-Index | Web-Zugriff | Code-Ausführung | Dokumente |
| --- | --- | --- | --- | --- |
| **lokal** | voll | **gesperrt** | erlaubt, **netzwerklos** | erlaubt, profilintern |
| **Cloud** | gefiltert | erlaubt | erlaubt | erlaubt, profilintern |

**Die Grenze ist der ausgehende Netzverkehr, nicht der Funktionsumfang.** Zwei
Sorgen werden hier leicht vermengt: [Exfiltration](glossary.md#exfiltration) —
Inhalt verlässt das Haus — und Governance — neben der kuratierten Basis wächst
ein ungeregelter Zweitbestand. **Nur die erste rechtfertigt eine Sperre.** Ein
vertrauliches Dokument im lokalen Profil zu analysieren ist kein Leck, weil
nichts das Haus verlässt.

### Warum Web im lokalen Profil gesperrt ist

Ein Modell hat im dritten Schleifendurchlauf einen `secret`-Abschnitt gelesen und
formuliert danach eine Websuche. Niemand hat vertraulichen Text mitgeschickt —
und trotzdem steht das Wesentliche im Anfrageprotokoll eines Dritten, weil die
Frage aus dem Geheimnis abgeleitet ist.

> **Die Suchanfrage selbst ist die Exfiltration.**

Deshalb hängt die Sperre am Werkzeug und nicht am Anfrageinhalt. Eine Regel «die
Anfrage darf nichts Geheimes enthalten» verlangte vom Modell ein Urteil über den
eigenen Kontext — genau die Konstruktion, die dieser Entwurf verwirft.

Zwei Verschärfungen kommen hinzu. Der **Rückkanal** ist ebenso kritisch: Eine
abgerufene Seite landet im selben Kontext wie geheimes Wissen, und eine
[Prompt-Injektion](glossary.md#prompt-injektion) darin kann Inhalte in den
nächsten Abruf kodieren. Und der konzeptionelle Verlust wiegt am schwersten — mit
einem Web-Werkzeug im lokalen Profil wäre der Schutz keine *Abwesenheit* mehr,
sondern eine prüfende Regel.

### Code-Ausführung ist der Gegenfall

Sie ist kein Ausgangskanal, solange die Sandbox kein Netz hat — und über geheimen
Daten durchaus nützlich: eine Konfiguration parsen, zwei Werte vergleichen, eine
Tabelle auswerten.

**Ihre Betriebsregel ist eine Zeile:** ausgehender Verkehr gesperrt, Ausnahme
allein der lokale MCP-Endpunkt.

Wo eine Oberfläche Werkzeugaufrufe *innerhalb* der Sandbox erlaubt, gilt dieselbe
Erlaubnisliste. Steht dort ein Web-Werkzeug, ist der Ausgangskanal durch die
Hintertür wieder da.

### Zwei Wege nach draussen, die nicht wie Netzverkehr aussehen

Beide müssen geschlossen werden, und beide liegen in der Oberfläche, nicht in
taflux:

- **Subagenten dürfen die Profilgrenze nie überschreiten.** Die aufrufbare Menge
  ist gleichseitig: lokal ruft lokal, Cloud ruft Cloud. Beide Kreuzungen sind
  gefährlich, in verschiedene Richtungen — ein lokaler Agent, der einen
  Cloud-Subagenten ruft, übergibt eine aus dem Geheimnis abgeleitete
  Aufgabenbeschreibung; ein Cloud-Agent, der einen lokalen Subagenten ruft,
  bekommt dessen Ergebnis als Klartext in einen Kontext, der auf einem fremden
  Modell läuft. Lässt sich die aufrufbare Menge nicht je Agent begrenzen, bleibt
  nur, sie beidseitig abzuschalten.
- **Nutzergebundene Gedächtnisfunktionen gehören beidseitig aus**, sofern sie
  sich nicht profilgebunden konfigurieren lassen. Sie sind der einzige
  Mechanismus in der ganzen Kette, in dem Inhalt **automatisch** die Profilgrenze
  überquert, ohne dass ein Mensch etwas tut: Ein aus einer lokalen Sitzung
  abgeleiteter Merksatz steht am nächsten Tag im Systemprompt der Cloud-Sitzung.

### Was der Code heute davon durchsetzt

Die [Werkzeug-Registry](glossary.md#werkzeug-registry) trägt seit Meilenstein 4b
die Spalte `network`. Ein Werkzeug mit `network: true` wird im
[geschlossensten Raum](glossary.md#geschlossenster-raum) nicht angeboten, und der
Serverstart bricht ab, wenn Tabelle und Raum sich widersprechen.

> **Ehrlicher Vorbehalt:** taflux hat heute weder ein Web-Werkzeug noch eine
> Code-Ausführung. Die Zusicherung «die Menge der netzenden Werkzeuge im
> geschlossensten Raum ist leer» ist damit über einer leeren Menge wahr — und
> **eine leere Zusicherung ist keine.** Der Mechanismus ist gegen eine
> synthetische Fähigkeit getestet, damit er am Tag des ersten echten
> Web-Werkzeugs erwiesenermassen funktioniert. Bis dahin ist alles in diesem
> Abschnitt 3 eine **Betriebsanweisung**, keine Eigenschaft des Codes.

### Was die Sperre kostet, und wie man damit arbeitet

Im geschlossensten Raum gibt es keinen Weg nach draussen: keine Recherche, kein
URL-Abruf, keine Prüfung auf eine neuere Fassung. Der Fall «geheimes Firmenwissen
mit öffentlichem Kontext zusammenbringen» braucht deshalb **zwei Sitzungen und
einen Schreibvorgang dazwischen**: Recherchiert wird im Cloud-Profil, wo kein
Geheimnis im Kontext liegt; was bewahrenswert ist, wird als Abschnitt
geschrieben; die lokale Sitzung liest es danach aus dem vollen Index.

**Die Grenze gehört sichtbar gemacht, nicht stumm gelassen.** Wer im lokalen
Modus an eine Sperre stösst und nicht versteht, warum, erzeugt eine
Supportanfrage. Eine Zeile in der Systeminstruktion genügt:

> «Im lokalen Modus habe ich keinen Webzugriff. Wechsle für die Recherche ins
> Cloud-Profil, halte das Ergebnis als Abschnitt fest, dann kann ich hier damit
> arbeiten.»

Und die Sprachregelung dazu: **Der lokale Modus ist kein eingeschränkter
Cloud-Modus.** Er ist der einzige Modus, in dem das Geheime überhaupt sichtbar
ist, und er ist voll geschäftsfähig — alles Lesende auf dem vollen Index, alles
Schreibende, Code-Ausführung ohne Netz, Dokumentanalyse und Orchestrierung
innerhalb des Profils.

---

## 4. Die Agenten-Oberfläche

Hier liegt die grösste Betriebsvoraussetzung des ganzen Systems: Das Bündel aus
**Modell und Endpunkt** muss unauflösbar sein. Wer ein Cloud-Modell an den
lokalen Endpunkt hängen kann, hat die Grenze umgangen, ohne eine einzige Zeile
taflux-Code zu berühren.

Fünf Einstellungen schliessen das (Bezeichnungen nach LibreChat, sinngemäss
übertragbar):

1. Profile erzwingen, Preset-Werte nicht überschreibbar (`modelSpecs.enforce`)
2. keine freie Modellauswahl (`interface.modelSelect: false`)
3. keine Presets, keine Parameter (`interface.presets`, `interface.parameters`)
4. **Lese-, nicht Bearbeitungsrechte** an den Profilen — sonst sind Modell und
   Werkzeugliste sichtbar *und* änderbar
5. taflux-Endpunkte nicht im Server-Menü des Chat-Bereichs (`chatMenu: false`)

Dazu: **Profile werden zentral bereitgestellt.** Die Erstellung eigener Profile
ist rollengebunden — wer selbst welche baut, kann ein Cloud-Modell mit dem vollen
Endpunkt kombinieren.

Diese fünf verhindern, dass jemand die falsche Kombination **herstellt**. Davon
zu unterscheiden sind die Massnahmen aus Abschnitt 3, die verhindern, dass Inhalt
eine korrekte Kombination **überquert**. Beide Gruppen gehören in den
[Wirkungstest](glossary.md#wirkungstest), aber als getrennte Prüffragen.

### Zwei Instanzen statt einer

Für Kunden mit echtem `secret`-Anspruch ist die stärkere Form **zwei getrennte
Instanzen**. Die Trennung wird damit eine *Erreichbarkeitsfrage* statt einer
Konfigurationsfrage: Keine Instanz kann Modell oder Endpunkt der anderen
ansprechen, unabhängig davon, was jemand in der Oberfläche klickt.

|  | **secret** | **public** |
| --- | --- | --- |
| Netz nach draussen | keins ausser taflux und Ablagesystem | Websuche, Cloud-Modell |
| Index | voll | gefiltert |
| Sitzungsdaten, Transkripte, Uploads | laufen ab | laufen ab |
| Gedächtnis über Profilgrenzen | aus | aus |
| Subagenten über Profilgrenzen | aus | aus |

**Eine Härtung, die dazugehört: den Auslassungsprüfer in einen eigenen Prozess.**
Der Prüfer aus [5.6](#56-offenlegung-von-auslassungen-an-das-modell) braucht den
vollen Index. Läuft er im selben Prozess wie der Cloud-Endpunkt, hält dieser
Prozess beide Indizes offen — wer dort Codeausführung erlangt, liest alles,
vorbei an jeder Zählschnittstelle. Eine Prozessgrenze macht daraus einen Angriff,
der zwei Schritte braucht. Das ist eine Härtung mit Betriebskosten, keine
Bedingung; für Installationen mit echtem `secret`-Anspruch ist sie empfohlen.

**Zum Ablauf von Sitzungsdaten zwei Bedingungen, ohne die er nicht trägt.** Er
schützt *nicht* vor Exfiltration — er räumt auf, was liegt, und verhindert
nichts, was tagsüber hinausgeht; die Netzisolation bleibt die tragende
Massnahme. Und **Sicherungen müssen ausgenommen sein**, sonst macht die
nächtliche Sicherung den Ablauf rückgängig.

**Der Zeitpunkt ist Inaktivität, nicht die Wanduhr.** Ein harter globaler Schnitt
trifft die laufende Analyse um 19 Uhr und erzeugt genau das Verhalten, das man
nicht will — Leute, die ihre Ergebnisse vorsichtshalber woandershin kopieren.
Ablauf nach N Stunden ohne Aktivität, mit Vorwarnung.

---

## 4a. Was der Agenten-Host tun muss

Zwei Dinge kann taflux nicht selbst tun, weil sie im Host passieren. Sie stehen
hier, damit der erste Integrator sie nicht erraten muss.

### Vor Sitzungsbeginn: `POST /classify`

Der Endpunkt existiert seit Meilenstein 4b. Der Host schickt den ersten
Nutzerbeitrag hin und bekommt eine Empfehlung, welcher
[Vertrauensraum](glossary.md#vertrauensraum) passt — und führt den Nutzer
entsprechend ins lokale oder ins Cloud-Profil, **bevor** er zu arbeiten beginnt.

**Das ist [Ebene 1](glossary.md#ebene-1-und-ebene-2) und ausdrücklich weich.** Es
fängt den versehentlichen Fall ab, mehr nicht: Der Aufruf sieht den ersten
Beitrag, nicht den Verlauf der Agentenschleife. Wer ihn als Sicherheit verkauft,
hat den Mechanismus nicht verstanden — die Sicherheit ruht allein auf den
getrennten Indizes.

Fällt der Aufruf aus, ist die richtige Antwort der geschlossenste Raum, nicht
«weitermachen wie bisher».

**Wo fragen:** am lokalen Endpunkt (Eingang 8849). Der Cloud-Endpunkt
antwortet seit 2026-11-20 immer mit dem geschlossensten Raum und
`fail_closed: true`: Er kennt die geheimen Abschnitte nicht und ruft
niemanden im geschlossenen Bereich auf.

### Nach jeder Antwort: den Befund rendern

Jedes `search_knowledge`-Ergebnis trägt in `structuredContent`:

| Feld | Bedeutung |
| --- | --- |
| `delivery_id` | immer vorhanden, auch ohne Auslassung |
| `omissions_checked` | ob die Prüfung überhaupt lief — `false` ist **nicht** «nichts ausgelassen» |
| `possible_omissions` | ab L1: es könnte etwas fehlen |
| `potential_omissions` | ab L2: wie viele (Vertraulichkeit) |
| `trust_omissions` | unbestätigte Abschnitte, im `strict`-Modus, **stufenunabhängig** |

**Die beiden Zahlen dürfen nie addiert werden.** Wer sie summiert, macht L0
wirkungslos: Ein Nutzer, dem «3» angezeigt wird, stellt dieselbe Anfrage im
`permissive`-Modus, sieht die unbestätigten Abschnitte auftauchen und zieht ab —
die Vertraulichkeitszahl fällt aus **einer** zusätzlichen Anfrage heraus.

Ebenso: Die Zahlen sind Schätzungen aus einer Relevanzprüfung. Wer sie als
Feststellung anzeigt, verspricht eine Genauigkeit, die der Prüfer nicht hat.

### Und die fünf Einstellungen aus §4

Sie sind der Teil, ohne den alles andere hinfällig ist: Wer ein Cloud-Modell an
den lokalen Endpunkt hängen kann, hat die Grenze umgangen, ohne eine Zeile
taflux-Code zu berühren.

---

## 4b. Wo landet, was ich ablege?

Die häufigste Frage zu diesem Entwurf, und sie hat heute eine unbequeme Antwort.

Angenommen, jemand legt einen Abschnitt ab — über den Editor, oder indem er
einem Agenten sagt «fass das Gespräch zusammen und leg es als Wissensbaustein
ab». Wann sieht der **Cloud**-Endpunkt ihn?

### Der vorgesehene Weg

1. Der Schreibvorgang landet im Arbeitsbaum und endet in einem Commit.
2. Der Index des **eigenen** Raums wird sofort aktualisiert.
3. Die **anderen** Räume ziehen erst bei `rebuild_index` nach (siehe
   [5.3](#53-wie-oft-rebuild_index-läuft-offene-frage)).
4. Der Abschnitt erscheint im Cloud-Index nur, wenn dieser Raum ihn zulässt:
   seine Stufe liegt unter der Obergrenze **und** ein Mensch hat die Stufe
   [bestätigt](glossary.md#klassifizierungs-bestaetigung).

Punkt 4 gilt auch für den **eigenen** Schreibvorgang eines Cloud-Agenten. Er
legt einen Abschnitt ab, der Editor sieht ihn sofort — und er selbst findet ihn
erst nach der Bestätigung wieder. Das sieht nach einem Fehler aus und ist
keiner: Ein filternder Raum lässt nur bestätigte Abschnitte zu, sonst
entschiede die Klassifizierungsentscheidung einer Maschine darüber, was in einem
filternden Raum liegt.

Verloren ist dabei nichts. Der Abschnitt steht im gemeinsamen Baum und ist für
Editor und lokalen Agenten unmittelbar da.

### Schritt 4 in der Praxis

**Der Normalweg ist die Review.** Ein Mensch sieht den Abschnitt im Editor an und
setzt `trust: confirmed` — damit ist **beides** bestätigt: der Inhalt ist geprüft
und die Stufe ist richtig. Der Zeitstempel
[`classification_confirmed_at`](glossary.md#klassifizierungs-bestaetigung) wird
automatisch mitgeschrieben.

**Ein Agent bestätigt nie, und er stuft auch nicht mehr selbst um — er fragt.**
Will er eine Stufe anheben, entsteht ein Eintrag `proposed_changes` neben dem
Abschnitt: mit alter und neuer Stufe, einem Grund und einem Zeitstempel. Was auf
der Platte steht, bleibt das, was ein Mensch hingeschrieben hat.

Die Vorsicht wirkt trotzdem **sofort**. Ein schwebender Anhebungswunsch wird
fail-closed eingerechnet — die Stufe zählt als angehoben und die Bestätigung als
entwertet —, der Abschnitt verlässt also in derselben Sekunde jeden filternden
Raum, genau wie bei der früheren Direktanhebung. Der Unterschied ist die
Rücknahme: Eine übervorsichtige Maschine sperrt Wissen nicht mehr endgültig weg.

**Was der Betreiber davon merkt:** In der Prüfwarteschlange stehen Vorschläge
**vor** allem anderen. Sie sind der einzige Posten, der etwas kostet, solange er
liegt — jeder unbeantwortete Vorschlag hält einen Abschnitt aus dem Cloud-Index.
Ein liegengebliebener Vorschlag ist deshalb kein Rückstau, sondern ein leiser
Verlust an Reichweite. Vorschläge verfallen **nicht**: Ein Verfall würde den
Abschnitt in den Cloud-Index zurückfallen lassen, ohne dass jemand die Frage
beantwortet hätte.

Eine **Herabstufung** wird weiterhin schlicht abgelehnt, nicht als Vorschlag
notiert. Sie ist die einzige Operation, die Inhalt in Cloud-Reichweite bewegen
kann; ein Wunsch dieser Richtung hält nichts geschlossen, solange er wartet.

**Eine Bestätigung gilt für den Abschnitt, wie er war** — für seine Stufe **und**
für seinen Text.

Ändert ein Mensch die Klassifizierung, ist das **selbst die Bestätigung der
neuen Stufe**: Der Zeitstempel wird neu gesetzt, nicht gelöscht. Er gehört dann
der Person, die gerade entschieden hat, und bezeugt die Stufe, die jetzt gilt.
Eine Änderung, die nicht die Stufe betrifft, lässt ihn stehen; das Schreiben
desselben Werts, den der Abschnitt schon trug, ebenfalls — dafür gibt es
`confirm_section`.

> **Betriebsfolge, die man kennen muss:** Eine **Herabstufung wirkt sofort.**
> Wer `secret` auf `internal` senkt, macht den Abschnitt in derselben Sekunde
> cloud-fähig; es gibt keinen zweiten Schritt mehr. Früher verfiel dabei die
> Bestätigung, und der Abschnitt verschwand erst einmal — was das Gegenteil der
> Absicht war und niemandem anzusehen. Der Preis der Umstellung ist, dass eine
> irrtümliche Herabstufung nicht mehr durch einen zweiten Handgriff abgefangen
> wird. Herabstufen bleibt ausschliesslich Menschen erlaubt und ist auch nicht
> vorschlagbar.

Ein Sonderfall bleibt: Ändert ein Mensch die Stufe auf einem Abschnitt, der noch
nie bestätigt war, entsteht der Zeitstempel ebenfalls. Beim **Anlegen** eines
Abschnitts dagegen nicht — anlegen ist keine Entscheidung über eine bestehende
Stufe, und andernfalls wäre jede frisch geschriebene Notiz sofort cloud-fähig. Ändert sich der **Text** nach der Bestätigung,
passt der mitgeschriebene Anker (`hash` im Eintrag unter `verified`) nicht mehr, und der
Abschnitt gilt als *bestätigt, aber nicht für diese Fassung*.

Zwei Folgen davon im Betrieb:

- **Speichern ist nicht Bestätigen.** Ein Speichern im Editor rückt
  `last_reviewed` nicht mehr vor. Früher tat es das, was eine Tippfehlerkorrektur
  zu einer stillen Neubestätigung machte. Wer bestätigen will, klickt
  «Mark reviewed».
- **Der Export sagt dann nichts statt etwas Falsches.** Passt ein Anker nicht
  mehr, schreibt der OKF-Export für diese Datei kein `verified` und meldet eine
  Warnung. Der Empfänger liest sie als ungeprüft — das ist die ehrliche Antwort,
  denn `verified[].at` behauptet, eine benannte Person habe *diesen* Text
  geprüft.

**Wiedervorlage:** `list_review_queue` nimmt `since:` — ein ISO-Datum — und
listet zusätzlich alles, was seitdem nicht bestätigt wurde. Damit lässt sich eine
quartalsweise Nachprüfung fahren oder ein Stichtag setzen, ab dem eine geänderte
Klassifizierungsrichtlinie gilt. Ohne diesen Parameter kann die Warteschlange nur
fragen, ob je bestätigt wurde — und ein Review-Prozess, der nie zurückkommt, hat
einen wachsenden blinden Fleck.

**`confirm_section(file, section_id)`:** bestätigt allein die Stufe, ohne den
Inhalt neu zu prüfen. Es beantwortet den Vorschlag eines Agenten — gleichgültig
ob zustimmend oder ablehnend, denn beides ist eine menschliche Entscheidung über
die Stufe und beides räumt den Vorschlag ab. Wer die vorgeschlagene Stufe
übernehmen will, setzt sie mit `set_section_state` und bestätigt in einem Zug.

> **Betriebsfolge:** Neu entstehendes Wissen erreicht einen filternden Raum erst
> nach einer Review. Das ist gewollt — die Schwelle ist ein **Kurationsschritt**,
> nicht bloss eine Sicherheitsschranke: Sie ist die Stelle, an der frisch
> Recherchiertes mit dem vertraulichen Bestand zusammengeführt wird, bevor es
> weiterverwendet wird. Aber es ist Arbeit, und sie fällt bei jedem neuen
> Abschnitt an. Für den **Altbestand** ist der Migrationsmodus zuständig
> ([5.2](#52-der-migrationsmodus-noch-nicht-gebaut)).

---

## 4c. Was an taflux vorbei ins Repository kommt

Das Repository ist ein gewöhnliches Git-Repository, und wer Schreibrechte hat,
kann Dateien darin von Hand ändern oder einen Branch hineinmergen. Eine
Überschrift, die so hineinkommt, trägt keine Abschnitts-ID. taflux behandelt sie
seit der Leseregel für Abschnitts-IDs so (die Vorlage
`leseregel-abschnitts-ids.md` ist verloren, siehe `todo.md`; was die Regel
festlegt, steht in der folgenden Liste):

- **Kein Agent sieht sie** — nicht im Index, nicht über `read_note`, nicht in
  `list_notes`. Sie wird auch nicht exportiert: Eine Datei mit solchem Text
  bleibt beim OKF-Export ganz zurück.
- **Die Datei ist gesperrt für Schreibvorgänge** (Fehler `unaddressed_sections`),
  bis ein Mensch den fremden Text aufgenommen oder entfernt hat.
- **Aufnehmen** geht im Editor (Quarantäne → «In Quarantäne aufnehmen») oder über
  `adopt_unaddressed_sections`: Der Text bekommt IDs und liegt in Quarantäne,
  unbestätigt. Von dort wie jeder Blind-Write: freigeben, bestätigen, verwerfen.
- **Der vorgesehene Weg für fremde Dateien bleibt der Import** (`import_note`).

Wer Wissen per Git pflegen will, schreibt die Marke `{#sec-…}` nicht von Hand,
sondern lässt den Text über den Import oder den Editor hereinkommen.

## 5. Entscheidungen, die der Betreiber treffen muss

### 5.1 Welche Räume es gibt

Die kuratierte Datei `schema/trust-spaces.md` in der Wissensbasis:

    ---
    type: schema
    trust_spaces:
      - name: local
        max_classification: secret
      - name: cloud
        max_classification: internal
        disclosure: L0
    ---

**Fehlt sie, gibt es genau einen Raum, der alles enthält, und es wird nie etwas
ausgelassen.** Ein Kunde ohne besonderen Schutzbedarf muss nichts konfigurieren.

Zwei Folgen davon, die überraschen können:

- In dieser Vorgabe ist der eine Raum der geschlossenste, also ist dort der
  [ausgehende Kanal](glossary.md#ausgehender-kanal) gesperrt. Das ist die
  richtige Lesart, kein Unfall: der eine Raum hält den ganzen Arbeitsbaum.
- Sobald es **zwei** Räume gibt, greift die Migrationsfrage aus 5.2.

### 5.2 Der Migrationsmodus — **noch nicht gebaut**

Jeder heute existierende Abschnitt hat keine
[Klassifizierungs-Bestätigung](glossary.md#klassifizierungs-bestaetigung) und
fällt damit aus jedem filternden Raum. Das ist fail-closed und richtig — aber wer
von einem Raum auf zwei umstellt, hat **am ersten Tag einen leeren Cloud-Index**,
bis jemand jeden Abschnitt einzeln bestätigt hat.

Vorgesehen ist ein Schlüssel `classification_migration:` im Bundle-Manifest
`.taflux.yaml`, mit drei Modi:

| Modus | Verhalten |
| --- | --- |
| `none` | Keine Sammelbestätigung. Der Bestand bleibt draussen, bis ein Mensch je Abschnitt bestätigt. Das strengste Verhalten. |
| `assume_confirmed` | Der Bestand zum Umstellungszeitpunkt gilt als bestätigt. Ein **Stichtag** wird gesetzt und protokolliert. |
| `rule` | Ein kundenspezifisches, **deterministisches** Regelwerk vergibt die Bestätigung (etwa: alles ausserhalb des Ordners `secret`). |

**Fehlt die Einstellung, ist es ein Fehler** — aber nur, wenn die Richtlinie mehr
als einen Raum kennt. Bei einem Raum filtert nichts, die Frage stellt sich nicht,
und ein Fehler würde jedes bestehende Manifest brechen.

`assume_confirmed` ist eine bundleweite Bestätigung — genau das, was das
Datenmodell für `trust` aus guten Gründen verbietet. Er ist deshalb **nur mit
Stichtag** vertretbar: bestätigt gilt nur, was **vor** dem Stichtag existierte;
alles Neue braucht seine eigene Bestätigung. Sonst wäre die Bestätigung keine
Handlung mehr, sondern ein Zustand.

**Stand: die Richtung ist entschieden, die Ausgestaltung offen und nichts
gebaut.**

### 5.3 Wie oft `rebuild_index` läuft — **offene Frage**

Inkrementelle Schreibvorgänge aktualisieren nur den Index des eigenen Raums. Die
anderen Räume werden erst bei `rebuild_index` nachgezogen. Es gibt also ein
Zeitfenster, in dem ein offenerer Index **veraltet** ist.

Das ist bewusst so — «ein Endpunkt kennt keinen zweiten» —, aber es ist nicht
festgelegt, wie oft der Rebuild laufen soll. **Das muss der Betreiber
entscheiden und dokumentieren.** Die Richtung des Fehlers ist harmlos (der
offenere Index ist zu klein, nie zu gross), die Ergonomie ist es nicht.

### 5.4 Ein lesendes Profil im Cloud-Raum

Zulässig und manchmal richtig, aber eine **bewusste Entscheidung**, kein
Nebenprodukt. Sie gehört mit Begründung festgehalten, weil sie die
Sicherheitseigenschaft der Gesamtinstallation verschiebt — siehe Abschnitt 7.

### 5.5 Ein schreibender Cloud-Endpunkt — **vorher klären**

Siehe Abschnitt 7, Punkt 4. Nicht in Betrieb nehmen, bevor das geklärt ist.

### 5.6 Offenlegung von Auslassungen an das Modell

**Das ist die eine Einstellung in taflux, die eine Sicherheitseigenschaft
absichtlich lockert.** Sie ist deshalb hier ausführlich beschrieben und nicht in
einer Optionsliste versteckt.

#### Das Problem, das sie löst

Ein Cloud-Endpunkt liefert drei Abschnitte aus. Zwei weitere hätten gepasst,
stehen aber nicht in seinem [Index](glossary.md#index), weil sie `secret` sind.
Das Modell weiss davon nichts — für es sieht die Antwort vollständig aus, und es
formuliert sie entsprechend.

`classify` fängt das nicht ab. Es sieht nur, was **Text- und Vektorzweig
gemeinsam** finden; eine Anfrage, die einen geschützten Abschnitt **nur
semantisch** trifft, geht daran vorbei und wird in den offenen Raum geroutet.
Das ist eine bewusst in Kauf genommene Lücke und sicher, weil der Cloud-Index
den Abschnitt nicht enthält — die Sitzung bekommt **unvollständige** Antworten,
nie geleakte.

Bleibt die Unvollständigkeit unsichtbar, handelt der Nutzer auf einer Faktenlage,
die er für vollständig hält. Genau das soll diese Einstellung verhindern.

#### Was sie tut

Eingeschaltet meldet der Endpunkt neben dem Ergebnis eine **Anzahl** potenzieller
Auslassungen samt Grund — bewusst vorsichtig formuliert, weil die Zahl eine
Relevanzschätzung ist und keine Feststellung:

    Delivery recorded. Ask a human-authenticated client for its status.
    2 potential omissions (confidentiality). This answer may be incomplete —
    please check, and consider asking again under the local profile for the
    full picture.

(Modellsichtbare Texte sind im ganzen System englisch. Die Formulierung ist
bewusst vorsichtig — «potential», «may», «please check» —, weil die Zahl eine
Relevanzschätzung ist und keine Feststellung. Wer sie als Tatsache ausgibt,
verspricht eine Genauigkeit, die der Prüfer nicht hat, und ein Nutzer, der
merkt, dass die Zahl manchmal danebenliegt, glaubt bald keiner mehr.)

Ausgeschaltet steht dort ein **konstanter Satz plus die
[`delivery_id`](glossary.md#delivery_id)**, bei null wie bei zwei Auslassungen
byteweise gleich. Das ist konstruktiv so und nicht durch Disziplin: an dieser
Stelle gibt es keinen Parameter, mit dem der Satz variieren könnte.

Zwischen den Stufen liegt L1 — «etwas könnte fehlen», ohne Zahl. Ein Bit,
bewusst gegeben.

**Eine dritte Antwort gibt es auch:** Konnte der Prüfer nicht laufen — kein
Embedder, ein Indexfehler —, sagt er das, statt null zu melden. Null behauptet
Vollständigkeit; eine Prüfung, die nicht stattgefunden hat, hat nichts zu
behaupten. Bei L0 bleibt auch dieser Fall stumm.

Der Prüfer, der die Zahl ermittelt, läuft im
[geschlossensten Raum](glossary.md#geschlossenster-raum) und gibt **niemals
Inhalt** heraus — keine Abschnitts-ID, keinen Titel, keinen Rang, keinen Score.
Nur Anzahl und Grund.

#### Was damit aufgehoben wird

Die [Offenlegungsmatrix](glossary.md#offenlegungsstufe) lässt im Modellkanal bei
Vertraulichkeit in einem filternden Raum bisher **nur L0 oder L1** zu — «L2 in
diesem Kanal» war ein Zustand, den das Datenmodell gar nicht darstellen konnte.

Eine Zahl auszugeben **ist L2.** Diese Einstellung erweitert also die eine
Richtlinienzelle von `{L0, L1}` auf `{L0, L1, L2}`. Das ist kein Bugfix, sondern
eine benannte Lockerung, und der Betreiber übernimmt sie bewusst.

#### Was dafür in Kauf genommen wird

Die Zahl ist **abtastbar**. Wer sie systematisch abfragt, erfährt aus dem
Antwortmuster etwas über den geschützten Bestand — nicht dessen Inhalt, aber
Anhaltspunkte darüber, zu welchen Begriffen es dort überhaupt etwas gibt. Ein
[Existenz-Orakel](glossary.md#existenz-orakel) also, in engen Grenzen.

Die Gegenargumente, die die Entscheidung tragen:

- Die Zahl sagt nichts über **Rang, Menge oder Bedeutung**. `Müller → 1` und
  `Schmidt → 2` lassen offen, wo mehr oder Wichtigeres liegt.
- Ein Treffer ist **mehrdeutig**. «Müller» kann der Mitarbeiter, der Lieferant
  oder ein Platzhalter in einer Musterklausel sein.
- Jeder MCP-Zugriff ist **autorisiert und protokolliert**. Ein systematisches
  Abtasten braucht viele Anfragen und hinterlässt entsprechend viele Zeilen im
  [Audit-Log](glossary.md#audit-log) — es ist der lauteste denkbare Angriff.
- Und dagegen steht der reale, tägliche Schaden einer stillen Auslassung.

**Was der Betreiber trotzdem wissen muss:** Ein Cloud-Endpunkt hat per Entwurf
Webzugriff. Eine [Prompt-Injektion](glossary.md#prompt-injektion) in einer
abgerufenen Seite kann das Modell zum Abtasten bringen, ohne dass jemand es
anweist. Die Protokollzeilen entstehen dann trotzdem — aber nur, wenn jemand sie
liest. **Diese Einstellung und ein unbeaufsichtigtes Audit-Log passen schlecht
zusammen.**

#### Wo die Einstellung steht

An **einem** Ort: `schema/trust-spaces.md`, am Vertrauensraum, als
`disclosure:`. Fehlt der Schlüssel, gilt **L2**.

    trust_spaces:
      - name: local
        max_classification: secret
      - name: cloud
        max_classification: internal
        disclosure: L1

#### Warum L2 die Vorgabe ist

Nicht wegen der Zahl, sondern wegen des **Grundes**. L1 sagt «hier könnte etwas
fehlen» und lässt den Nutzer raten, ob es an der Vertraulichkeit, an einem
Widerspruch oder schlicht an der Suche liegt. L2 sagt, dass wegen
Vertraulichkeit zurückgehalten wurde — und damit weiss der Nutzer, dass das
lokale Profil die Antwort hat. Ein Hinweis, aus dem keine Handlung folgt, wird
nach dem dritten Mal überlesen.

Die Vorgabe stand ursprünglich auf L0. Sie schützte den Fall, in dem schon die
*Existenz* eines Sachverhalts geheim ist — die Kanzlei, für die «1 Auslassung zu
diesem Namen» bereits die Auskunft ist. Dieser Fall ist real und bleibt
einstellbar, aber er ist die Ausnahme: Ihn zur Vorgabe zu machen liess jede
gewöhnliche Installation den Preis dafür zahlen, dass eine Antwort vollständig
aussah und es nicht war.

Manchmal verrät schon der Hinweis «hier wurde etwas zurückgehalten» zu viel. In
einer Kanzlei etwa ist «1 Abschnitt zu diesem Namen zurückgehalten» bereits die
Auskunft, die geschützt werden soll. Dann schaltet der Betreiber diesen Hinweis
für den betreffenden Raum ab. Dazu trägt er in der Wissensbasis, in der Datei
`schema/trust-spaces.md`, beim Eintrag dieses Raums die Zeile `disclosure: L0`
ein. Danach bekommt das Modell in diesem Raum nach jeder Suche denselben festen
Satz, Zeichen für Zeichen gleich, ob etwas zurückgehalten wurde oder nicht. Das
Modell kann daraus also nichts ablesen. Der Mensch sieht im Editor weiterhin,
was zurückgehalten wurde.

**Ein unlesbarer Wert gilt als L0, nicht als Vorgabe.** Solange die Vorgabe
Stille war, waren «Schlüssel fehlt» und «Schlüssel unleserlich» dasselbe; mit
einer redseligen Vorgabe gehen sie auseinander, und ein Tippfehler darf den
Endpunkt nicht lauter machen, als der Betreiber geschrieben hat.

**Diese Anleitung nannte hier bis vor kurzem zwei Orte:** den Raum als
Obergrenze und `omission_disclosure:` im Bundle-Manifest als Möglichkeit,
darunter zu bleiben — «ein `geschaeftsleitung`-Bundle auf L0, während `handbuch`
im selben Raum L2 bekommt». Diese Steuerung je Bundle hat nie existiert, und sie
kann es nicht.

Die Meldung spricht über die **Antwort**, nicht über eine Datei. Welche Bundles
zu ihr beigetragen haben, darf die Stufe nicht bestimmen: Offengelegt wird
gerade das, was *nicht* geliefert wurde — die Stufe aus den getroffenen Bundles
abzuleiten hiesse, sie aus der Information zu bestimmen, die sie schützen soll.
Der Endpunkt legte die Werte deshalb über **alle** Manifeste des Repos zusammen.
Ein einziges Bundle auf L0 machte ihn für alles andere stumm, während seine
Manifestdatei so aussah, als spräche sie nur für sich.

Wer die Meldung für einen Teil des Bestands abschalten will, hat dafür das
richtige Werkzeug bereits: einen eigenen Vertrauensraum. Was dort nicht im Index
steht, kann auch nicht als Auslassung gezählt werden.

#### Was die Einstellung **nicht** ändert

- **Die Zeile *Berechtigung* bleibt L0, ohne Schalter.** Sie verrät nicht «es
  gibt Geheimes», sondern «du bist nicht berechtigt» — das macht aus einem
  Modell-Orakel ein Autorisierungs-Orakel. Anderer Charakter, anderes Risiko.
- **Der menschliche Kanal und das Protokoll bleiben, wie sie sind.** Der Mensch
  bekam schon immer L2, das Protokoll immer L3.
- **Die Zeile *Widerspruch mit verborgener Seite*** folgt derselben Einstellung
  und wird ebenso vorsichtig formuliert («potenzieller Widerspruch, bitte
  prüfen»). Die Erkennung selbst kommt erst mit Meilenstein 9; die Zeile feuert
  heute nie.

#### Der Hinweis an das Modell ist eine Bitte, kein Beweis

Der Text landet im **Kontext des Modells**, und nichts zwingt das Modell, ihn an
den Nutzer weiterzugeben. Modelle kürzen Werkzeugausgaben routinemässig auf das,
was sie für die Antwort halten, und ein Hinweis über den *Suchvorgang* sieht
nicht nach Antwortinhalt aus. Der Nutzer sieht dann einen vollständig wirkenden
Satz und hat keinen Anlass, ins lokale Profil zu wechseln.

Die Zusage entsteht deshalb erst dort, wo nichts durch ein Modell läuft.

> **Als Text ist es eine Bitte, als Panel eine Zusage.**

**Gebaut ist die Ansicht «Auslieferungen» im Editor** (Einstellungen →
*Auslieferung*; bis zum Editor-Umbau «Konzept 18» Seitenleiste → *deliveries*). Sie liest das [Audit-Log](glossary.md#audit-log) über das
app-only-Werkzeug `list_deliveries` und zeigt je Auslieferung Zeit, Raum,
Anfrage und die beiden Auslassungszahlen — auch für Auslieferungen eines
*anderen* Endpunkts, denn dort passiert das Interessante. Sie funktioniert
unabhängig davon, was der Modellkanal gesagt bekam, also auch bei L0.

**Nicht gebaut ist das Panel neben der Agenten-Antwort.** Das rendert der
Agenten-Host aus `structuredContent`, und der liegt ausserhalb von taflux —
siehe §4a. Wer die Offenlegung einschaltet und keinen Host mit
Panel-Unterstützung hat, verlässt sich für den *unmittelbaren* Hinweis auf die
Kooperation des Modells. Die Ansicht «Auslieferungen» fängt das auf: sie ist
langsamer, aber nicht unterschlagbar.

---

## 6. Laufender Betrieb

### 6.1 Der Wirkungstest

    pnpm test:leak

Eine Reihe von Leckversuchen, deren **Erfolg ein Fehlschlag ist**. Sie gehört
**bei jedem Deployment und nächtlich** gelaufen, nicht nur in der Entwicklung.

**Zwei Auslöser, und sie fangen Verschiedenes:**

| Auslöser | Wo | Fängt |
| --- | --- | --- |
| **Der Bau selbst** | `Dockerfile`, Stufe 3 | Ein Abbild, dessen Leckversuche erfolgreich waren, entsteht nicht. |
| **Nächtlich, 03:17 UTC** | `.github/workflows/ci.yml` | Was ohne Commit passiert — eine Abhängigkeitsaktualisierung etwa, die die Bedeutung des Relevanzschnitts verschiebt. |

Der erste ist der stärkere: Er macht aus «bei jedem Deployment prüfen» eine
Eigenschaft des Artefakts statt einer Anweisung, die jemand befolgen muss.
Einzelheiten in [betrieb-container.md](betrieb-container.md).

Im Verlauf hat der Wirkungstest einen **eigenen Job** mit eigenem Namen. Ein
kaputter Lint-Lauf darf die Vertraulichkeitsprüfung nicht mit sich reissen, und
ein Fehlschlag soll in der Übersicht ansehbar sein, ohne ein Protokoll zu öffnen.

> **Stand: gebaut.** Wer nicht auf GitHub baut, braucht ein Gegenstück — der
> Verlauf ist der einzige Teil dieses Aufbaus, der an einen Anbieter gebunden
> ist.

### 6.2 Nach Änderungen an den Bibliotheken bauen

`mcp-server` und `retrieval` lösen `@taflux/knowledge-store` über `dist/` auf.
Eine Änderung im Quelltext ist für die anderen Pakete **unsichtbar**, bis
`pnpm build` gelaufen ist — auch für deren Tests. Reihenfolge:

    pnpm build → pnpm typecheck → pnpm test

Alle Prüfungen, auch gegen PostgreSQL: [TEST.md](../TEST.md).

### 6.3 Das Audit-Verzeichnis

`.taflux/audit/<datum>.jsonl` unter der Bundle-Wurzel, git-ignoriert,
append-only. Betriebsprotokoll, kein Wissen.

Zwei Betriebsauflagen, sobald es gebaut ist:

- **Es liegt bewusst nicht in Git.** Wer es in die Sicherung aufnimmt, muss
  wissen, dass es der einzige Ort mit L3-Auskünften über Auslassungen ist.
- **Es trägt Anfragetexte.** Die sind nicht geheim, aber im ungünstigen Fall aus
  einem Geheimnis abgeleitet. Das Verzeichnis ist damit so schutzbedürftig wie
  die Anfragen selbst.

**Der Speicher bleibt daneben bestehen.** `get_delivery_status` liest ihn, damit
eine Abfrage keinen Dateizugriff braucht; das Log ist die dauerhafte Ablage. Ein
Neustart leert den Speicher, und eine unbekannte Kennung wird dann als
**unbekannt** gemeldet — nie als «nichts ausgelassen». Das ist die einzige
Antwort, die hier aktiv irreführen würde.

Berichte daraus laufen auf **Rollen- und Teamebene, nie auf Personenebene**.

**Zwei Zeilenarten je Auslieferung.** `kind: "delivery"` (Kennung, Profil, Raum,
Anfrage, Modus) und, nur wenn etwas ausgelassen wurde, `kind: "omission"`
(Anzahl, Grund, **Abschnitts-IDs**). Beide über dieselbe `delivery_id` verbunden.

**Warum das Log L3 führen darf, während das Modell L0 hört:** Die IDs erreichen
die Datei über eine Senke, die auf der *geschlossenen* Seite gehalten wird. Sie
stehen in keinem Rückgabewert und liegen damit nie in Reichweite des offenen
Endpunkts.

**Ein fehlschlagender Schreibvorgang lässt die Auslieferung durch.** Ein
Endpunkt, der bei voller Platte den Dienst einstellt, ist das schlechtere
Ergebnis. Das ist eine bewusste Abwägung mit einer Folge, die genannt gehört:
**das Log ist best-effort und kein alleiniger Beweis, dass eine Auslieferung
stattfand.** Wer es als Nachweis braucht, muss den Plattenzustand getrennt
überwachen.

`.taflux/` wird beim ersten Schreibvorgang in `.gitignore` eingetragen — Gürtel
und Hosenträger, damit ein Bundle die Anfragetexte nicht versehentlich versioniert.

> **Stand: gebaut.** Offen: der `commit`-Hash in der Zeile (für ein
> deterministisches Nachspielen und die Verkettung in Meilenstein 7). Eine
> Zeilenart für die Wahl des Modells gibt es nicht: Das Modell wählt die
> Oberfläche des Agenten, taflux erfährt es nicht.

---

## 7. Bekannte Grenzen, ehrlich benannt

1. **Der lokale Endpunkt hat vollen Zugriff auf den Arbeitsbaum.** Richtig so —
   dort sitzt das Modell, dem der Kunde diese Stufe zugestanden hat. Die Zusage
   ist «Geheimes erreicht kein fremdes Modell», nicht «Geheimes ist
   verschlüsselt».
2. **Zwei erreichbare Endpunkte ⇒ die Sicherheitseigenschaft ist die des
   schwächeren.** Das Profil macht die Differenz klein, deklariert und maschinell
   geprüft — es beseitigt sie nicht.

   **Konkret:** Der Prozess, der ein fremdes Modell bedient, hat die geheimen
   Dateien lesbar auf der Platte. Drei Schichten hindern ihn daran, sie
   herauszugeben — der Index enthält sie nicht, kein Arbeitsbaum-Werkzeug ist
   dort registriert, und die Registry ist fail-closed. Was bleibt, ist ein
   Angreifer, der in **diesem** Prozess Codeausführung erlangt; der liest dann
   alles.

   **Das ist bewusst in Kauf genommen** und unterscheidet taflux nicht von
   anderer Software, die Daten hält und einen Netzdienst anbietet. Es wird hier
   benannt, nicht behoben. Wer es beheben will, braucht getrennte Maschinen mit
   getrennten Beständen — und verliert damit den Rückschreibpfad, also den
   halben Zweck des Systems.
2a. **Jeder neue Abschnitt braucht einen menschlichen Handgriff**, bevor ein
   filternder Raum ihn kennt. `confirm_section` ist gebaut; der Ablauf drumherum
   — wer bestätigt, wie oft, mit welcher Warteschlange — ist eine
   Betriebsentscheidung. Siehe [4b](#4b-wo-landet-was-ich-ablege).
3. **Inkrementelle Schreibvorgänge aktualisieren nur den eigenen Index.** Siehe
   5.3. Offene Betriebsfrage.
4. *Behoben 2026-11-20:* Am Cloud-Endpunkt gibt es `write_section` nicht
   mehr; er schlägt nur noch vor (`propose_change`), ein Mensch übernimmt.
   Bisher: **Ein Schreiber in einem gefilterten Raum kann einen Abschnitt
   überschreiben, den er nicht sehen kann.** Die **Vertraulichkeit** hält — `write_section` gibt
   nur zurück, was der Aufrufer hereingab. Die **Integrität** ist damit nicht
   geschützt. Das ist der Fall «Prompt-Injektion über einen nicht
   vertrauenswürdigen Schreiber», und Meilenstein 4b behandelt ihn **nicht**.
   **Vor dem Betrieb eines schreibenden Cloud-Endpunkts zu klären.**
5. **Die `network`-Spalte ist scharf, aber über einer leeren Menge.** taflux hat
   heute kein Web-Werkzeug. Die `visibility`-Spalte ist seit Punkt 4 nicht mehr
   leer: `get_delivery_status` ist app-only.
6. **`classify` ist [Ebene 1](glossary.md#ebene-1-und-ebene-2) und ausdrücklich
   weich.** Es fängt den versehentlichen Fall ab. Die Sicherheit ruht allein auf
   Ebene 2, den getrennten Indizes.
7. **Eingeschaltete Auslassungs-Offenlegung ist ein enges, aber echtes
   Existenz-Orakel.** Siehe [5.6](#56-offenlegung-von-auslassungen-an-das-modell).
   Bewusst in Kauf genommen, je Raum und je Bundle abschaltbar, und im
   Aus-Zustand nachweislich nicht vorhanden: Die Antwort ist dann bei null wie
   bei zwei Auslassungen byteweise dieselbe.
8. **Die Leseregel für Abschnitts-IDs erkennt eine von Hand geschriebene Marke
   nicht.** Wer `{#sec-…}` selbst hinschreibt oder mitkopiert, kommt an ihr
   vorbei. Sie fängt den versehentlichen Fall (Bearbeitung ausserhalb von taflux,
   ein Merge), nicht Absicht — wer Schreibrechte am Repository hat, kann ebenso
   die Sidecar auf `confirmed` setzen. Siehe [4c](#4c-was-an-taflux-vorbei-ins-repository-kommt).

---

## 7a. Container

Für Installationen mit echtem `secret`-Anspruch ist der Aufbau mit zwei
Instanzen und getrennten Netzen beschrieben in
**[betrieb-container.md](betrieb-container.md)** — mit Inbetriebnahme, Prüfung
und Sicherung. Kern: `internal: true` nimmt den taflux-Diensten das Gateway,
womit der ausgehende Kanal nicht gesperrt, sondern nicht vorhanden ist — und
zwar auch für alles, was taflux gar nicht kennt. Von aussen hinein führen nur
die drei Eingänge (rpxy, [ADR 0002](adr/0002-eingang-rpxy.md)).

**Suche und Modelle:** Die zwei Modelle laufen direkt auf dem Mac
(betrieb-container.md §2a). Der Reranker (Vorgabe Qwen3-Reranker-4B)
liest in der Suche der Agenten nur einen kleinen Kopf der Treffer, und nur
wenn Wortsuche und Vektoren sich nicht einig sind; einstellbar in `.env`
mit `TAFLUX_RERANK_FTS_TOP`, `TAFLUX_RERANK_VEC_TOP` und
`TAFLUX_RERANK_WHEN` ([ADR 0041](adr/0041-reranker-kopf-aus-beiden-armen.md)).
Die Suche im Editor läuft ohne ihn (`TAFLUX_EDITOR_SEARCH_RERANK`, Vorgabe
`off`); ganz abschalten lässt er sich mit `TAFLUX_RERANKER=none`
([ADR 0045](adr/0045-reranker-4b-nur-fuer-agenten.md)). Mehrere Texte
gleichzeitig (`llama-server --parallel`) ist beschrieben, aber nicht die
Vorgabe: Es braucht mehr Speicher, als ein lokaler Rechner nebenbei hat.

**Stand 2026-11-15:** Bau, Tests und Start sind geprüft, ebenso die Eingänge
und dass die taflux-Dienste kein Internet haben. Nicht geübt ist die
Wiederherstellung der Datenbank; siehe den Kasten in betrieb-container.md.

---

## 8. Was dieses System ausdrücklich nicht regelt

**Den Leserkreis.** Die [Klassifizierung](glossary.md#klassifizierung)
beantwortet «welches Modell darf das verarbeiten», nicht «welcher Mensch darf das
lesen». `secret` heisst «verlässt das Haus nie», nicht «nur für die
Geschäftsleitung». Die beiden Regler liegen auf demselben Inhalt und dürfen nie
verschmelzen. Wer eine Berechtigungsverwaltung braucht, braucht sie zusätzlich.

**Faktenkonflikte.** Die Auslassung *Widerspruch mit verborgener Seite* ist in der
Offenlegungsmatrix vorgesehen — die Erkennung eines Widerspruchspaars ist es
nicht.
