# taflux — kuratierte Wissensbasis für KI-Agenten

taflux ist eine Wissensbasis, die weiss, was noch gilt, was geprüft ist und was die Cloud nie sehen darf — als Markdown im Git, agent-unabhängig über MCP nutzbar, mit einem Editor für alle, die kein Git können.

> **Schreibweise:** Der Produktname wird durchgehend kleingeschrieben, auch am Satzanfang.

> **Status:** Konsolidiertes Konzept- und Umsetzungsdokument. Es vereinigt die ursprüngliche Bausteine-Beschreibung, den Gegenvorschlag zur v1-Abgrenzung samt Roadmap und MCP-Design sowie das Team-Erweiterungskonzept. Die Einzeldokumente sind damit abgelöst.
>
> **Umsetzungsstand (2026-09-09, vor Meilenstein 5):** Die blockierenden Vor-M5-Punkte aus `taflux-ms4c-uebergabe.md` §3.1 sind erledigt: die Anzeige der Baumwarnungen im Editor, das Werkzeug `rebuild_derived` (erneuert die abgeleiteten, committeten Tree-Dateien nach einem Hand-`git mv`), und die Anker-Prüfung des Headers (die eine Faltung hält `verified` an denselben Text-Hash wie der Export). Der letzte blockierende Punkt — die **Integrität des schreibenden Cloud-Endpunkts** (Modus b2, Nur-Schreib-Endpunkt mit Quarantäne, §Nur-Schreib-Endpunkt und Quarantäne) — war als eigener Meilenstein-Umfang geplant; bis dahin durfte kein schreibender Endpunkt in einem gefilterten Raum in Betrieb gehen. *Stand 2026-11-18: b2 ist gebaut* (Profil `write-only` mit Quarantäne, Quittung, drei Ausgängen, Obergrenze je Client und Verfall; Tests `mcp-server/test/quarantine-*.test.ts`), der Sperrpunkt ist erfüllt (`graveyard/entwurf-meilenstein-5-v1.md` §3.5). Entscheidungen protokolliert in `entscheidungsprotokoll-ms4c-pre5.md`.
>
> **Umsetzungsstand (2026-10-03): Meilenstein 4d — Seitenmodell des Editors — ist gebaut** (Schritte 1–7 der Bauvorlage, alle Pflichtfälle aus §8 grün). Nächster Meilenstein ist 5; der blockierende Punkt aus dem vorigen Absatz (Integrität des schreibenden Cloud-Endpunkts) galt damals weiter; seit dem Bau von b2 ist er erfüllt (Stand 2026-11-18). Ursprüngliche Ankündigung: **Meilenstein 4d — Seitenmodell des Editors**, vor Meilenstein 5. Der Editor wird von «Liste links, Notiz rechts» auf getrennte Seiten umgebaut: Suche → Ergebnisseite → Notizseite, die Notiz immer ganz und in Dateireihenfolge, mit Inhaltsverzeichnis, Treffer- und Prüf-Leiste; Adressen und Browser-Zurück. Entscheidungen unter [Seitenmodell](#seitenmodell-suche-ergebnisse-notiz), Bauvorlage in `entwurf-seitenmodell.md` (nicht mehr im Repository), Übergabe in `taflux-ms4d-uebergabe.md` (nicht mehr im Repository).
>
> **Umsetzungsstand (2026-11-18): Rollen je Bundle (ADR 0014).** Den `operator` in `schema/repo.md` und `set_operator` gibt es nicht mehr. Bestätigt wird nur von einer Person mit der Rolle confirmer, angemeldet oder als Einzelperson (ADR 0016); der Eintrag lautet `{ by: human:<Kennung der Person>, at, hash }`. Die Demo ist «Ingenieurbüro»; `docs/example-repo` ist entfernt.

> **Umsetzungsstand (2026-11-08): Profil `taflux-okf/1` ist gebaut.** Jede Wissensdatei ist ein OKF-v0.2-Konzept, dessen Header den Zustand jedes Abschnitts trägt ([Der Header konkret](#der-header-konkret)); Vertrauen wird aus `verified` und `reopened` abgeleitet; der Export filtert. `taflux demo init` erzeugt das Demo-Repository aus einer Fixture-Beschreibung über die regulären Schreibpfade; dieselbe Ausgabe ist das CI-Golden-Fixture `docs/example-repo`. Bauvorlage [`entwurf/okf-nativ.md`](entwurf/okf-nativ.md), der OKF-Text liegt angepinnt unter [`okf/okf-v0.2.md`](okf/okf-v0.2.md).
>
> **Leitentscheidungen, die sich durch das ganze Dokument ziehen:** Der Retrieval-Modus hängt am Endpunkt, nicht an einer Einstellung in der Agenten-Oberfläche; Web-Werkzeuge und Code-Ausführung sind nach Profil geregelt; recherchiertes Wissen ist eine eigene Herkunftsart; die Editor-Ansichten werden zusätzlich als Panels ausgeliefert. Die Vertraulichkeit erzeugt **einen Retrieval-Index je Vertrauensraum** — wie viele Räume es gibt und welcher Anbieter an welchem hängt, ist eine Kundenentscheidung, keine Architektureigenschaft. Und es gibt **einen einzigen Weg, wie fremdes Material hereinkommt**: den Import. Die Dokumentschicht der Agenten-Oberfläche ist eine Lesekopie für Menschen, nie eine zweite Wissensbasis.

> **Rechtlicher Vorbehalt:** Dieses Dokument beschreibt *technische Architektur*, keine Rechtskonformität. Aussagen zu Löschung, Vertraulichkeit und Auditierbarkeit sind technische Eigenschaften; ob sie im konkreten Einsatz eine gesetzliche Pflicht erfüllen, ist eine juristische Bewertung und gehört in fachkundige Hände. Vor dem ersten Kunden mit Berufsgeheimnisträger-Status ist eine solche Bewertung nötig.
>
> **Lizenzen übernommener Werke liegen beim Kunden.** Wer ein Dokument übernimmt, verantwortet, ob er das darf — dieselbe Verantwortung wie beim Ablegen in einem Dokumentenmanagement. Das System prüft das nicht und behauptet es nicht; es weist am Übernahme-Übergang darauf hin. Näheres unter [Bestandsübernahme](#bestandsübernahme-import-ohne-prüfstau).

------

## Inhalt

[TOC]

------

## TL;DR

taflux ist eine schlanke Kurationsschicht auf Git und Markdown — kein episodisches Memory-System. Die Anforderung ist eine *kuratierte* Wissensbasis mit menschlichem Prüfschritt, nicht auto-akkumulierendes Gesprächsgedächtnis.

Das Managementproblem dahinter ist älter als KI: **Firmenwissen hat Unterhaltsbedarf.** Menschen gehen, Regeln und Verträge ändern sich, Zusammenhänge werden vergessen. Neu ist die Konsequenz: Sobald KI auf diesem Bestand handelt, ist veraltetes Wissen nicht nur unpraktisch, sondern kann schlechter sein als eine sichtbare Wissenslücke. taflux behandelt Aktualität deshalb als laufende Bewirtschaftung, nicht als einmalige Dokumentation.

**Wissensbasis und KI verstärken sich gegenseitig:** Je aktueller und besser aufbereitet das Wissen ist, desto besser arbeitet die KI; zugleich bereitet die KI das Wissen weiter auf, setzt Metadaten, pflegt semantische Bezüge, stösst nötige Prüfungen an und verbessert so die Wissensbasis. **Aber der Mensch entscheidet**, was gilt, trägt die Verantwortung und verleiht Geltung.

**Neun Eigenschaften tragen das Ganze:**

1. **Git + OKF als Quelle der Wahrheit.** Markdown mit YAML-Frontmatter, stabile Abschnitts-IDs. Der Index ist abgeleitet und wegwerfbar.
2. **Zustand pro Abschnitt im OKF-Header.** Vertraulichkeit, Gültigkeit, Aufbewahrungszweck, Vertrauensgrad, Verbindlichkeit, Pflegezuständigkeit — sechs getrennte Achsen, je Abschnitt eine Zeile im Header derselben Datei. Die Datei ist zugleich ein gewöhnliches OKF-Konzept, das jeder fremde Consumer liest. Die KI leitet ab, was aus der Quelle folgt, und schlägt vor, was Beurteilung ist — aber eine menschliche Bestätigung kann maschinell nicht entstehen; der Vertrauensgrad wird aus den Bestätigungen abgeleitet, nicht gesetzt. Das ist die schärfste Abgrenzung des Entwurfs: Der nächste Wettbewerber in der Kuration hat die Gegenentscheidung getroffen und lässt den Vertrauenszustand automatisch setzen ([Details](#wer-den-vertrauenszustand-setzt)).
3. **Agent-unabhängige Nutzung über MCP.** Dieselbe Wissensbasis für Hermes, Claude Desktop, Cursor, Continue und jede MCP-fähige Oberfläche. Kein Vendor-Lock-in.
4. **Vertraulichkeits-Routing über einen Retrieval-Index je Vertrauensraum.** Was ein Raum nicht sehen darf, existiert in seinem Index gar nicht. Der Schutz ist eine Abwesenheit, keine Regel — und die Zahl der Räume ist eine Kundenentscheidung, nicht eine Eigenschaft des Entwurfs.
5. **Ein dünner Web-Editor**, der über dieselben MCP-Tools schreibt wie der Agent. Damit tragen auch Mitarbeitende ohne Git-Kenntnisse bei.
6. **Bundles als einzige Berechtigungsgrenze.** Jedes Bundle nennt seinen Leserkreis selbst; Bundles stehen nebeneinander, ohne Beziehung untereinander (seit 2026-11-18 ohne Includes, ADR 0017). Ein Autorisierungsmodell, keine zweite Autorisierungsschicht.
7. **Ein Source Watcher, der Änderungen im Fremdsystem in Prüfereignisse verwandelt.** Ändert sich ein Dokument, aus dem Wissen stammt, werden die betroffenen Abschnitte herabgestuft und vorgelegt — ein Vorschlag an den Menschen, keine Synchronisation.
8. **Typisierte Kanten zwischen Abschnitten.** Wissen hängt zusammen; die Kante trägt, was ein Embedding nicht findet — die Ausnahme zur Regel, das Dokument hinter der Vorgabe. Sie dient dem Retrieval *und* der Aktualität: Ändert sich ein Abschnitt, sagt das Netz, was mitaltert. Die KI schlägt Kanten vor, der Mensch bestätigt — und die Kante altert selbst mit: Wechselt ein Endpunkt seinen Zustand, erbt sie ein Prüfereignis.
9. **Verantwortung und Pflege sind getrennt.** Wer für einen Abschnitt einsteht, ist eine andere Frage als wer ihn künftig aktuell hält. Die Trennung macht **maschinelle Pflege** möglich, ohne den menschlichen Prüfschritt anzutasten: Erneuert und fortgeschrieben werden darf nur, was ein Mensch ausdrücklich dafür freigegeben hat — das erste Ja bleibt ihm vorbehalten.

**Was bewusst erst spät kommt:** Fakten-Tripel und die deterministische Konflikt-Engine, die Vokabel-Freigabe-Queue, der Team-/PR-Workflow, der Source Watcher — und die Mechanik der maschinellen Pflege. Sie sind die teure Hälfte und liefern erst Wert, wenn genug Wissen da ist. Die *Achse* dagegen steht von Anfang an: Sie wird beim Review gesetzt, und wer sie nachrüstet, muss den ganzen bestätigten Bestand noch einmal ansehen.

------

## Was das System bewusst nicht leistet

Diese Abgrenzung steht bewusst weit vorn. Sie ist keine Einschränkung, die man kleinreden sollte, sondern eine Konstruktionsentscheidung, die mehrere Sicherheitseigenschaften überhaupt erst ermöglicht.

### Keine personenbezogenen Daten

**taflux ist keine Ablage für personenbezogene Daten.** Es speichert Firmenwissen: Leitlinien, Architekturentscheidungen, Begriffe, Konfigurationswerte, Projektkontext. Namen, Kontaktdaten, Personalinformationen, Kundendossiers und vergleichbare Inhalte gehören nicht hinein und werden von der Architektur nicht unterstützt.

Das ist eine **Nutzungsbedingung, keine technische Sperre**: Wer einen Namen in einen Fliesstext schreibt, kann das tun. [Meilenstein 8](#meilenstein-8--pii-schutz-und-bestandsübernahme) ergänzt eine PII-Warnung am Schreib-Übergang, die die häufigsten Muster erkennt und meldet. Sie senkt die Häufigkeit, sie verhindert nichts — und ändert an der Abgrenzung nichts.

**Eine bewusste, benannte Ausnahme: die Bearbeiter-Metadaten von Git.** Jeder Commit trägt Name und E-Mail-Adresse seines Autors, und beides steht dauerhaft in der Historie, die ausdrücklich nicht umgeschrieben wird. Das ist kein Versehen, sondern die Voraussetzung des Audit-Trails: «wer hat wann bestätigt» lässt sich ohne Urheber nicht nachweisen, und ein anonymes Freigabeverfahren wäre keines. Die Ausnahme ist auf das beschränkt, was das Verfahren selbst erzeugt — Bearbeiter, Zeitpunkt, Commit-Nachricht — und erstreckt sich nicht auf Inhalte. Sie gehört in die Verarbeitungsdokumentation des Kunden und ausdrücklich in die rechtliche Vorabbewertung, weil sie der einzige Punkt ist, an dem personenbezogene Daten unlöschbar im System stehen.

Wer personenbezogene Daten verwalten muss, braucht dafür ein anderes System. Die Wissensbasis darf solche Datensätze höchstens *erwähnen*, indem sie auf das führende System verweist, nicht indem sie sie enthält.

### Löschen heisst: aus der aktuellen Version entfernen

Der Löschbegriff dieses Systems ist präzise und enger als der umgangssprachliche:

> **Löschen entfernt einen Inhalt aus der aktuellen Version und aus allen Folgeversionen. Die Git-Historie bleibt erhalten.**

Konkret: Die Datei bzw. der Abschnitt verschwindet aus dem Arbeitsbaum, alle abgeleiteten Artefakte (Vektoren, Volltext-Index, `index.md` und Verweisliste) werden verworfen und aus den verbliebenen Quellen neu gebaut. Ab diesem Moment ist der Inhalt **für jedes Retrieval, jeden Agenten und jedes Modell unerreichbar**. Er steht weiterhin in der Commit-Historie und ist über Git-Werkzeuge einsehbar.

Das ist bewusst so und wird nicht durch einen History-Rewrite ergänzt. Die Historie ist der Audit-Trail, auf dem die Nachvollziehbarkeit beruht; sie zerstörbar zu machen, hiesse den Kern des Vertrauensmodells zu untergraben. Wer eine Löschung *inklusive* Historie braucht, ist ausserhalb des vorgesehenen Einsatzbereichs — was mit der Abgrenzung oben zusammenfällt, denn diese Anforderung entsteht praktisch nur bei personenbezogenen Daten.

**Was daraus für eine Fehlablage folgt.** Landet ein Inhalt im falschen Bundle — also für einen breiteren Leserkreis als vorgesehen —, wirkt seine Entfernung nur nach vorn. Wer das Repo klonen darf, erreicht ihn weiterhin über gewöhnliche Git-Werkzeuge. Drei Dinge begrenzen den Schaden, und sie sind die ehrliche Antwort auf diesen Fall:

- **Der Weg ist eng.** Weder der Indexer noch der MCP-Server berühren die Historie; ein Agent erreicht sie nie. Es braucht einen Menschen mit Repo-Zugriff und der Absicht, im Log zu suchen — dieselbe Grenze zwischen Versehen und Vorsatz, die auch das [Vertraulichkeits-Routing](#die-grenze-des-schutzes-versehen-vs-vorsatz) zieht. Das Ziel ist nicht, Wissen berechtigungsdicht zu machen, sondern seine Verbreitung einzudämmen.
- **Der Vorfall wird protokolliert.** Eine erkannte Fehlablage gehört als Ereignis in das Datenschutz-Protokoll: was betroffen war, seit wann, welcher Leserkreis Zugriff hatte, wann korrigiert wurde. Das ist die Meldung, die ein Kunde im Ernstfall braucht — und sie ist mehr, als ein System liefert, das den Inhalt still überschreibt.
- **Der History-Rewrite bleibt die Notfallmassnahme.** Er ist kein Löschmechanismus des Systems und darf nie zu einem werden; als einmalige, begründete und dokumentierte Ausnahme bei einem schwerwiegenden Vorfall steht er dem Betreiber offen. Er kostet die Unversehrtheit des Audit-Trails ab diesem Punkt, und genau deshalb ist er die letzte und nicht die erste Option.

**Die Konsequenz gehört ins Einrichtungsgespräch, nicht ins Kleingedruckte:** Die Bundle-Zuordnung beim Anlegen ist die Entscheidung, die zählt. Ein späterer Umzug in einen engeren Bundle korrigiert die Zukunft, nicht die Vergangenheit.

### Zwei Invarianten, die diese Löschsemantik tragen

Der Wert der obigen Zusage steht und fällt damit, dass die Historie tatsächlich unerreichbar bleibt. Zwei Regeln sichern das ab, und sie sind nicht verhandelbar:

- **Der Indexer liest ausschliesslich den Arbeitsbaum, niemals die Git-Historie.** Weder Volltext-, noch Vektor-, noch Fakten-Index werden je aus vergangenen Commits gespeist. Ein gelöschter Inhalt kann damit nicht als Retrieval-Treffer auftauchen — auch nicht durch einen Programmierfehler an anderer Stelle, weil der Pfad schlicht nicht existiert.
- **Der MCP-Server exponiert kein historienlesendes Tool.** Kein `git_log`, kein `git_show`, kein „Stand von letzter Woche". Ein Agent kann in seinem Loop beliebig viele Aufrufe absetzen und erreicht die Historie nie. Wer sie einsehen will, tut das mit Git-Werkzeugen ausserhalb des Agenten — als bewusster menschlicher Akt.

Zusammengenommen: Gelöschtes Wissen kann selbst bei einem Fehler in der Anwendungslogik nicht zu einem Cloud-Modell wandern, weil kein Codepfad es je in den Kontext holen kann.

**Der bewusst akzeptierte Preis: keine historische Abfrage über das System.** Die Invariante schliesst nicht nur die Löschung aus der Historie aus, sondern auch die Frage «was galt bei uns am 3. März, als diese Entscheidung fiel». Systeme mit bitemporaler Auslegung können das; dieses nicht — und das ist eine getroffene Entscheidung, kein Versäumnis. Die Begründung: Der Fall tritt praktisch nur bei einer Prüfung oder im Ausnahmefall auf, und dann steht die vollständige Historie über gewöhnliche Git-Werkzeuge zur Verfügung, direkt und ohne Umweg über den MCP-Server. Bei Bedarf lässt sich diese Auswertung ausserhalb des Agenten automatisieren. Der laufende Betrieb bezahlt dafür nichts; die Sicherheitseigenschaft ist es wert.

### Weitere Nicht-Ziele

- **Kein Gesprächsgedächtnis.** Das System merkt sich nicht, was in Chats gesagt wurde. Wissen entsteht nur durch einen bewussten Schreibvorgang.
- **Keine schöne Editier-Oberfläche.** Der Editor existiert, damit Nicht-Entwickler beitragen können, nicht um mit Notion zu konkurrieren.
- **Kein kollaboratives Live-Editing, keine Kommentare, kein WYSIWYG.**
- **Keine Konnektoren-Landschaft.** Das System hält keine 40 Fremdsysteme dauerhaft synchron. Es führt *eine* kuratierte Basis, deren Inhalt bewusst hineingeschrieben wird. Drei Dinge sind davon ausdrücklich **nicht** ausgeschlossen, weil sie das Prinzip nicht verletzen:
  - **Das Nebeneinander mit einem Bestandsarchiv.** Ein Agent darf gleichzeitig diese Wissensbasis und einen zweiten MCP-Server auf das Roharchiv des Kunden ansprechen. Das ist kein Widerspruch, sondern die Arbeitsteilung, für die das System gebaut ist: Das Archiv liefert *was jemand einmal geschrieben hat*, die Wissensbasis liefert *was gilt*. Damit die Unterscheidung nicht verwischt, gilt die [Trennungsregel](#archiv-neben-kuratierter-basis-die-trennungsregel).
  - **Die einmalige Bestandsübernahme.** Ein Import ist ein Schreibvorgang mit vielen Sätzen, kein Konnektor: Er läuft einmal, erzeugt Commits, und was danach passiert, folgt denselben Regeln wie jeder andere Inhalt. Verboten bleibt die *fortlaufende Synchronisation*, weil sie eine Ableitung erzeugt, die niemand verantwortet. Näheres unter [Bestandsübernahme](#bestandsübernahme-import-ohne-prüfstau).
  - **Der Source Watcher.** Er beobachtet die Dokumente, aus denen importiert wurde, und meldet Änderungen — er überträgt sie nicht. Die Trennlinie ist scharf: Bei einer *Synchronisation* bestimmt das Quelldokument den Zustand der Basis, und niemand entscheidet; bei einem *Melder* erzeugt das Quelldokument ein Prüfereignis, und der Commit trägt den Namen eines Menschen. Näheres unter [Source Watcher](#der-source-watcher-fremdänderungen-als-prüfereignis).
- **Kein Schutz gegen vorsätzliche Insider.** Siehe [Die Grenze des Schutzes](#die-grenze-des-schutzes-versehen-vs-vorsatz).

------

## Leitprinzip

Alle Entscheidungen folgen einer Regel:

> **Jedes abgeleitete Artefakt (Embedding, Volltext-Index, extrahierter Fakt, erzeugte Datei wie `index.md`) muss (a) einer Quelle zurechenbar und (b) aus den verbleibenden Quellen deterministisch reproduzierbar sein.**

Gilt das, wird das Entfernen von Wissen trivial: Quelle entfernen → alle Ableitungen verwerfen → aus den verbliebenen Quellen neu bauen. Kein chirurgisches Herausschneiden einzelner Fakten aus einem gewachsenen Graphen.

Das ist zugleich der Grund, warum synthetisierende Systeme hier im Nachteil sind: Sie erzeugen irreversible Ableitungen, aus denen sich der Beitrag einer einzelnen Quelle nicht mehr sauber herauslösen lässt. Deshalb enthält das Bundle **kein KI-synthetisiertes Wissen**. Jeder Abschnitt ist von einem Menschen geschrieben oder von einem Menschen freigegeben; die einzigen maschinell erzeugten Dateien sind `index.md` und die Verweisliste je Bundle (ADR 0042), und die sind deterministische Auszüge aus den Notizen, keine Textsynthese.

Ein zweites Prinzip ergänzt es und zieht sich durch das ganze Dokument:

> **Die KI schreibt, der Mensch verantwortet.**

Die KI darf Wissen anlegen und einstufen — sie setzt an dem, was sie *selbst schreibt*, Vertraulichkeit, Gültigkeit und Verbindlichkeit. Zwei Dinge darf sie nicht: **bestätigen** und **Bestehendes umdeuten.** Der Vertrauensgrad ist ausschliesslich menschlich, und einen bereits existierenden Abschnitt auf «überholt» oder «ausser Dienst» zu setzen bleibt ein Vorschlag.

Der Grund für diesen Schnitt: Beim eigenen Schreiben ist ein Modellfehler sichtbar und lokal — der Abschnitt ist als ungeprüft markiert, und ein Reviewer korrigiert ihn. Beim Umdeuten von Bestehendem verschwindet dagegen geltendes Firmenwissen aus dem Retrieval, ohne dass jemand entschieden hat; und eine eigenmächtige Bestätigung verliehe Ungeprüftem ein Gütesiegel. Das eine ist ein Entwurf, das andere eine Entscheidung.

Ein drittes Prinzip betrifft nicht das Schreiben, sondern den Zugang, und es ist dieselbe Asymmetrie eine Ebene höher:

> **Ein Endpunkt darf nur beschränken, nie erweitern.**

Sobald ein System über mehrere Endpunkte erreichbar ist, ist seine Sicherheitseigenschaft die des *schwächsten*, nicht die des besten. Ein zusätzlicher Zugang darf deshalb Fähigkeiten wegnehmen — nur lesend, nur ein Vertrauensraum, weniger Offenlegung —, aber niemals eine Fähigkeit anbieten, die der Hauptzugang absichtlich nicht hat. Was daraus für den Betrieb folgt, steht unter [Endpunkt-Profile](#endpunkt-profile).

------

## Managementrahmen: Wissen als unterhaltsbedürftige Substanz

Die Architektur lässt sich auch ohne KI-Vokabular beschreiben: **Firmenwissen ist eine Substanz mit Unterhaltsbedarf.** Der Vergleich mit einem Gebäude ist eine Metapher, keine Bilanzierungsbehauptung. Er macht drei verschiedene Verlustwege sichtbar:

1. **Abgang:** Wissen verlässt die Organisation mit Menschen, weil es nie festgehalten wurde.
2. **Entwertung:** Eine Aussage bleibt unverändert gespeichert, obwohl sich die Welt geändert hat.
3. **Unauffindbarkeit oder fehlendes Vertrauen:** Wissen existiert, wird aber nicht gefunden oder niemand weiss, ob es noch gilt.

Für taflux ist vor allem die zweite Form entscheidend. Ein veralteter Wissensbaustein ist nicht bloss wertlos: Wird er als geltende Grundlage an ein KI-System ausgeliefert, kann er aktiv zu einer falschen Handlung beitragen. Deshalb ist eine **sichtbare Lücke** im Zweifel besser als eine plausible Antwort aus fragwürdigem Bestand. Diese Priorität erklärt den Source Watcher, die Prüfintervalle, die Vertrauensachse und das Fail-closed-Verhalten besser als das Wort «Wissensmanagement».

Der Unterhaltsvergleich bedeutet ausdrücklich **nicht**, dass Wissen verbraucht wird. Wissen ist nicht-rival. Es altert, geht mit Menschen verloren oder wird unauffindbar. Ebenso wenig ist taflux ein Archiv: Ein Archiv beantwortet, *was einmal dokumentiert wurde*; taflux soll beantworten, *was heute gilt*.

### Mögliche Ressourcenwirkung — kein Architekturversprechen

Kuratiertes, abschnittsgranulares Retrieval kann den Kontext reduzieren, den ein Modell für eine Aufgabe verarbeiten muss. Daraus folgt eine **plausible, aber zu messende** Produktthese: Für bestimmte Aufgaben kann ein kleineres oder günstigeres Modell auf gut kuratiertem Firmenwissen ausreichen, wo sonst ein grösseres Modell auf einem Dokumenthaufen nötig wäre. Das Konzept setzt diese These **nicht** als Voraussetzung voraus. Die Architektur muss auch dann tragen, wenn sie sich empirisch nur teilweise bestätigt.

Deshalb gelten drei Kommunikationsregeln:

- **Nicht behaupten:** «lokal ist grün» oder «taflux spart unter dem Strich Energie». Auslastung, Hardware, Rebound-Effekte und Einsatzmuster entscheiden mit.
- **Haltbar formulieren:** Kuration reduziert unnötigen Kontext und erhöht die Freiheit bei der Wahl des für die Aufgabe ausreichenden Modells.
- **Messen statt versprechen:** Modellgrösse, Kontextmenge, Antwortqualität, Latenz und Energie-/Kostenwirkung gehören in spätere Benchmarks, nicht in die Architekturannahmen.

### Mögliche soziale Wirkung des Reviews — ebenfalls zu messen

Der Review hat im Entwurf einen unmittelbar technischen Zweck: Menschen übernehmen Verantwortung für Geltung, Einstufung und Freigabe. Zwei weitere Wirkungen sind denkbar, aber nicht vorausgesetzt:

- **Wissensdiffusion:** Wer regelmässig kleine Wissensbausteine und ihre Beziehungen prüft, begegnet Themen ausserhalb des eigenen unmittelbaren Arbeitskontexts.
- **Erhalt von Urteilsfähigkeit:** Wer KI-Vorschläge fachlich beurteilen muss, übt genau die Kompetenz, die bei reinem Abnicken verkümmern könnte.

Beides kann auch ins Gegenteil kippen: Schlecht adressierte Prüfvorlagen erzeugen Lärm; reflexhaftes Bestätigen erzeugt Automation Bias mit Zeitstempel. Der Review ist deshalb kein Nachhaltigkeitsversprechen, sondern eine **zu evaluierende Organisationswirkung**.

------

## USPs und Wettbewerbsumfeld

### Das Umfeld, ehrlich betrachtet

Das Feld «Markdown + Git + MCP + Supersession» ist 2026 dicht besetzt. Eine Recherche über die einschlägigen MCP-Verzeichnisse und Awesome-Listen fördert eine ganze Reihe naher Nachbarn zutage:

| Projekt                        | Datenmodell                                                  | Editor                | Review-Verfahren             | Team-Merge | Vertraulichkeits-Routing |
| ------------------------------ | ------------------------------------------------------------ | --------------------- | ---------------------------- | ---------- | ------------------------ |
| `knaisoma/data-olympus`        | OKF-lesbar, Lifecycle-State, Gültigkeitsfenster, Provenance, typisierte Supersession, `in_force`-/`abstain`-Modi, provisorische Schreibvorschläge | –                     | Einzelprüfer                 | –          | –                        |
| `ampres-ai/talamus`            | source-grounded Markdown, bitemporale Historie, Provenance   | –                     | review-gated correction      | –          | –                        |
| `esaradev/icarus-memory-infra` | Provenance, Rollback, Lifecycle/Supersession, Markdown auf Platte | –                     | –                            | –          | –                        |
| `akitaonrails/ai-memory`       | git-versionierter Markdown-Baum, Supersession, SQLite als Index | read-only Web-Ansicht | –                            | –          | –                        |
| `joshuaswarren/remnic`         | Dateien als Wahrheit, Hybrid-Index, `valid_at`/`invalid_at`  | –                     | –                            | –          | –                        |
| `kgai`, `inspeximus`/`mnemo`   | unveränderlicher Entscheidungsgraph bzw. keyed supersession  | –                     | –                            | –          | –                        |
| Onyx (ehem. Danswer)           | Enterprise-Suche über 40+ Konnektoren, berechtigungsbewusst  | Suche/Chat            | –                            | –          | –                        |
| Guru                           | kuratiertes Wissen, drei Vertrauenszustände; Verifikation **auch maschinell gesetzt** und auch über verbundene Fremdquellen | ja                    | ja, plus Publishing-Workflow | –          | –                        |
| Ratum (Sikker IT, DK)          | kein Wissensmodell — Mandate als Autorisierungsobjekt über *Handlungen* | Operator-Portal       | zwei strukturelle Gates      | –          | –                        |

**Souveränität als Standort ist inzwischen käuflich — und das verschiebt die Argumentation, nicht den Entwurf.** Europäische Anbieter verkaufen Rechenkapazität, Modell-Hosting und regionale Zusicherung im Paket und nehmen dabei zunehmend fremde offene Modelle in ihr eigenes Angebot auf; die Tokenpreise fallen; «gehostet in Europa» ist eine Vertragszeile geworden. Wer mit *souverän* als Hauptargument verkauft, verkauft gegen ein halbes Dutzend Anbieter, die es billiger zusichern.

Zwei Konsequenzen, und beide sind gut. Erstens: Was hier commoditisiert wird, ist Souveränität als **Ort**. Unbesetzt bleibt Souveränität als **Eigenschaft des einzelnen Abschnitts** — die Stufe entscheidet über den Vertrauensraum, und dass ein Kunde drei Räume statt zwei führt, ist eine Konfigurationszeile. Zweitens: Wenn Modelle austauschbar und billig werden, wandert der Wert in den Kontext. Das ist genau die These dieses Produkts, und der Markt bestätigt sie, statt sie zu untergraben.

Daraus folgt auch die Antwort auf den Kosteneinwand «lange Kontexte sind lokal zu teuer». Sie stimmt — und trifft das Gegenteil dessen, was dieses System tut: Abschnittsgranulares, kuratiertes Retrieval mit Titelzeilen für die Breite und Volltext für die Tiefe ist die Gegenmassnahme gegen aufgeblähten Input, nicht sein Beispiel. Dazu die Mengenrechnung, die ins Verkaufsgespräch gehört: Läuft der lokale Raum nur für das strengste Material, trägt er einen kleinen Bruchteil der Anfragen. Das ist eine Workstation, kein Rechenzentrum.

**Das Datenmodell ist Commodity — und das ist eine gute Nachricht.** Dass mehrere unabhängige Projekte auf dieselbe Lösung gekommen sind (Markdown im Git, abgeleiteter Index, Supersession statt Überschreiben, Statusfelder pro Einheit), validiert den Entwurf. Es heisst zugleich: «Git ist die Wahrheit», «Aktualitätsstatus», «lokal und quelloffen» taugen nicht als Verkaufsargument. Wer damit verkauft, verkauft gegen ein halbes Dutzend Apache-/MIT-lizenzierter Projekte, die es schon können.

**Der Wettbewerb findet aber gar nicht dort statt.** Sämtliche gefundenen quelloffenen Projekte haben dieselbe Gestalt: ein MCP-Server, den ein Entwickler an seinen Coding-Agenten hängt, bedient über CLI und Chat, mit einem einzelnen Schreiber und ohne organisatorisches Verfahren. Sie lösen «mein Agent vergisst, was wir letzten Monat entschieden haben».

taflux löst etwas anderes: **kuratiertes Firmenwissen mit einem Freigabeverfahren, das nebenbei agentenlesbar ist.** Fünf Eigenschaften trennen es vom quelloffenen Umfeld, und keines der gefundenen Projekte hat auch nur eine davon:

- **Eine Oberfläche für Menschen, die kein Git können.** Nicht als Zugabe, sondern als Arbeitsplatz des Reviewers.
- **Ein Review-Verfahren als Organisationsform** — Reviewer-Rolle, Freigabe als protokollierter Zustandsübergang, Vier-Augen-Prinzip.
- **Team-Merge, der Fakten und Prosa unterschiedlich behandelt** — deterministische Konfliktvisualisierung für Fakten, LLM-gestützter Abschnitts-Merge für Prosa.
- **Fremdquellen unter Kuration statt unter Synchronisation.** Der [Source Watcher](#der-source-watcher-fremdänderungen-als-prüfereignis) erkennt Änderungen an den Dokumenten, aus denen Wissen stammt, und führt sie in ein entscheidbares, protokolliertes Prüfverfahren über — statt den Index still nachzuziehen. Die Projekte im Umfeld haben gar keine Fremdquellen; die Systeme, die welche haben, spiegeln sie.
- **Vertraulichkeitsgesteuertes Modell-Routing.** Auch der publizierte Stand der Technik löst das anders: SecMulti-RAG (arXiv 2504.13425) klassifiziert die *Anfrage* und überspringt bei erkanntem vertraulichem Inhalt die externe Retrieval-Stufe — ein Anfangs-Gate, das im Agenten-Loop bricht (Begründung unter [Vertraulichkeits-Routing](#vertraulichkeits-routing)). RH-RAG arbeitet mit zweistufigem Index, aber vollständig lokal, ohne Cloud-Achse. Ein loop-sicherer, klassifizierungsgesteuerter Doppel-Index findet sich in keinem Projekt und keiner Arbeit.

Die **eigentlichen Nachbarn von taflux sind deshalb nicht die Agenten-Gedächtnisse, sondern Guru und Onyx** — Guru mit kuratiertem, verifiziertem Wissen für compliance-sensible Umgebungen, Onyx mit der souveränen, selbst-hostbaren Suche. Gegen beide grenzt sich taflux über dasselbe ab: den geschlossenen Kreislauf aus Schreiben, Prüfen und Nutzen in *einem* System — und über das Routing, das keiner von beiden hat.

Eine fünfte Abgrenzung ist eher Reifegrad als Kategorie: **deterministische Faktenkonflikte auf kontrolliertem Vokabular.** Die Nachbarn erkennen Supersession über Zeitstempel und Zeiger; ein hartes «gleiches Subjekt + funktionale Relation + anderes Objekt = Konflikt» ohne LLM findet sich nicht.

### Die vier kritischen Konkurrenten im Detail

Vier Anbieter verdienen eine genauere Betrachtung, weil sie je eine der Positionen besetzen, die taflux beansprucht: **data-olympus** das Datenmodell und die Agenten-Governance, **Guru** die Kuration und Verifikation, **Onyx** die Souveränität, **Ratum** die Erzählung von souveräner KI unter menschlicher Autorität. Bewusst *nicht* im Detail betrachtet: `talamus`, `icarus-memory-infra` und die übrigen Markdown-Memory-Projekte — ihr Datenmodell überschneidet sich zwar, aber sie sind Einzelentwickler-Projekte ohne Produktgestalt, ohne Oberfläche und ohne Verfahren. Sie sind Inspirationsquelle, keine Wettbewerbsgefahr.

> Stand der Recherche: Anfang August 2026. Kennzahlen zu Projekten und Firmen veralten schnell; vor einer Vertriebsentscheidung nachprüfen.

------

#### knaisoma/data-olympus — der nächste Nachbar im Datenmodell

**Reife und Grösse.** Ein sehr junges Projekt: Apache-2.0, Python, rund 59 Commits, drei Releases (zuletzt v0.2.0 am 3. Juli 2026), ausdrücklich als Pre-Release gekennzeichnet, 3 Sterne, 1 Fork, 16 offene Issues, eine Handvoll Beitragende. Nach Eigenaussage aus einem internen Werkzeug entstanden, das mehrere Monate produktiv genutzt und dann herausgelöst wurde — die Substanz ist also älter als die öffentliche Historie.

**Was sie haben, was hier fehlt.** Das ist der unbequeme Teil, und die Liste ist länger als erwartet:

- **Ein publizierter, reproduzierbarer Retrieval-Benchmark** — 250 synthetische Konzepte, 500 Anfragen, gegen eine BM25-Baseline, mit offengelegter Methodik *und offengelegten Schwächen*. Gemessen: Staleness-Rate 0,000 gegenüber 0,050 der Baseline (auf Lifecycle-Anfragen sogar 0,000 gegenüber 1,000), bei rund einem Viertel weniger Tokens pro Anfrage. Hier gibt es bisher keine eigene Messung; sie ist als [Meilenstein 7](#meilenstein-7--nachweis-messung-nutzungssignale-und-manipulationssichere-quittungen) eingeplant, samt der noch offenen Wahl des Benchmarks.
- **Mehr-Agenten-Schreibsicherheit ab Tag eins.** Advisory Locks, ein eigener Git-Worktree pro Agenten-Session, eine dauerhafte Push-Queue. Hier ist gleichzeitiges Schreiben erst in Meilenstein 5 über Branches gelöst. Für den Fall «zwei Agenten schreiben parallel im Einzelbetrieb» gilt seit 2026-11-16: In ein Repository schreibt immer nur ein Vorgang zur Zeit. Wer schreiben will, wartet, bis er an der Reihe ist — innerhalb eines Servers in einer Warteschlange, zwischen den Servern (Agent, Editor, Ablauf der Quarantäne) über eine Sperrdatei im Repository. Eine Datei wird als Ganzes ersetzt, sodass niemand eine halb geschriebene liest. Wer länger als eine halbe Minute warten müsste, bekommt eine klare Absage und es wird nichts geschrieben. Einen eigenen Worktree je Sitzung und eine Push-Queue gibt es weiterhin nicht.
- **CI-geprüfte OKF-Interoperabilität** gegen einen fest angepinnten offiziellen Google-OKF-Commit, mit ehrlicher Einordnung als fixture-bezogener Nachweis statt als Garantie. Als Meilenstein 2 eingeplant, weil das Commit-Gate dort ohnehin gebaut wird.

Fünf weitere ihrer Fähigkeiten sind hier **bereits abgedeckt oder bewusst anders entschieden**:

- **Abstention-Modus.** Existiert zu einer Anfrage keine geltende Regel, antwortet das System bewusst *gar nicht*. Gemessen fällt die Falsch-Positiv-Rate auf ausserhalb liegenden Anfragen von 1,000 auf 0,000. Hier umgesetzt als weiches [Vertrauenssignal](#wenn-nichts-wirklich-passt-das-vertrauenssignal) statt als harte Verweigerung — dieselbe Wirkung, ohne die heikle Schwellwert-Kalibrierung.
- **Verbindlichkeitsstufe (`tier`).** Der Gedanke ist übernommen und zur [Achse 4](#achse-4--verbindlichkeit-tier) ausgebaut, inklusive Vorgabewerten je `type`, damit er keine zusätzliche Pflegelast erzeugt.
- **Erzwungene Konsultation.** Ein dokumentierter Weg, die Wissensbasis über Hooks zu einem Pflicht-Nachschlagewerk zu machen, statt darauf zu hoffen, dass der Agent von sich aus fragt. Hier abgestuft gelöst, weil eine harte Erzwingung nicht agent-unabhängig möglich ist — siehe [Konsultation sicherstellen](#konsultation-sicherstellen).
- **Kuratierte Auslöse-Metadaten (`applies_when`).** Handgepflegte Angaben, bei welcher Absicht eine Regel greifen soll; gemessen hebt das die Trefferquote auf abgedeckten Absichten von 0,867 auf 1,000. Bewusst nicht übernommen, weil es Pflegearbeit auf den Autor verlagert und damit die Einstiegshürde aus USP 4 wieder erhöht — ausgeführt unter [Verworfene Ansätze](#verworfene-ansätze).
- **Geltungsebenen:** data-olympus kennt **drei** fest eingebaute (universell / Projekt / Komponente). Hier sind sie nicht abgezählt: Eine Geltungsbeziehung steht als [Kante zwischen zwei Abschnitten](#typisierte-kanten-das-netz-ab-meilenstein-2) — «verfeinert», wenn eine Projektregel die allgemeine genauer fasst, «ausnahme_von», wenn sie ihr für einen Fall widerspricht und ein Mensch das entschieden hat. Beliebig viele Ebenen sind damit möglich, und jede Beziehung steht dort, wo sie gilt, im Header des Abschnitts, ist im Commit-Gate prüfbar und in einem Diff sichtbar. Wer wissen will, warum eine Regel hier gilt, liest es nach, statt es aus der Ordnerstruktur zu erschliessen. *(Bis 2026-11-18 entstanden Geltungsebenen aus Inklusionskanten zwischen Bundles; diese sind entfallen, ADR 0017.)*

Was bei taflux **nicht** fehlt, obwohl es auf den ersten Blick so aussieht: Ihr token-budgetiertes Antwortformat (Gliederung, Ausschnitte, ein Volldokument) rechnet sich vor allem, weil dort das *ganze Konzeptdokument* die Abrufeinheit ist. Weil hier der **Abschnitt** die Einheit ist, entsteht dieser Aufwand gar nicht erst — Näheres unter [Auslieferungsumfang](#auslieferungsumfang-breite-ist-billig-tiefe-ist-teuer).

**Wo sie schwach sind, und zwar strukturell.** Ihr Retrieval ist **keyword-basiert ohne dichte Vektoren**, und sie messen und benennen die Folge selbst: Bei locker formulierten Anfragen, die kaum Wörter mit der hinterlegten Regel teilen, liegt die Trefferquote bei 0,036. Das ist genau der Alltagsfall im nicht-technischen Firmenwissen, wo jemand «wie war das nochmal mit dem Urlaubsantrag» fragt und die Regel «Abwesenheitsverwaltung» heisst. Der hier gewählte Hybrid-Ansatz aus BM25 und Embeddings mit RRF ist dort systematisch im Vorteil — das ist der am besten belegte Vorteil, den dieses Produkt gegenüber data-olympus hat.

Dazu die Positionsunterschiede: data-olympus richtet sich ausdrücklich an *Coding-Agents* und regiert Entwicklungsentscheidungen; es hat **keine Oberfläche für Nicht-Entwickler**, kein Rollen-/Review-Verfahren über die Proposal-Freigabe hinaus, keinen Team-Merge und kein Vertraulichkeits-Routing.

**Wissenschaftliche Basis.** Kein Rückgriff auf Publikationen, aber eine eigene, offengelegte empirische Methodik — reproduzierbarer Benchmark mit veröffentlichter Datenerzeugung, BM25 als Vergleichsbaseline, getrennte Auswertung nach Anfragetyp. Das ist methodisch solide und rhetorisch stark: Ein Projekt, das seine eigenen Schwächen beziffert, wirkt glaubwürdiger als eines, das nur Argumente vorträgt.

**Einschätzung.** Als Firma keine Bedrohung — drei Sterne, Pre-Release, kein Vertrieb. Als *Referenz* gefährlich: Ein technisch versierter Kunde, der beide vergleicht, sieht dort belegte Zahlen und hier Behauptungen. Zwei Konsequenzen: die Benchmark-Lücke schliessen (siehe unten), und die eigene Position auf das verlagern, was dort strukturell fehlt — Nicht-Entwickler, Verfahren, Vertraulichkeit.

------

#### Guru — der nächste Nachbar in der Kuration

**Reife und Grösse.** Etabliert und zehn Jahre alt: rund 68 Mio. USD Finanzierung über sechs Runden, Investoren u. a. Accel, Thrive Capital, Emergence und der Slack Fund. Die Angaben zur Mitarbeiterzahl gehen weit auseinander (eine Quelle nennt rund 60, eine andere über 2.000) — die Grössenordnung ist also unsicher, die Marktpräsenz nicht: Referenzkunden aus der Wachstumsphase sind Shopify, Square, Spotify und Intercom, und Guru ist bei Gartner Peer Insights gelistet. Preisanker: ab etwa 25 USD pro Nutzer und Monat, Enterprise auf Anfrage. **Bemerkenswert:** Die letzte gemeldete Finanzierungsrunde ist eine Series C aus dem April 2020 — sechs Jahre ohne neue Runde, in einem Markt, in dem Glean gerade mit sehr viel Kapital dasselbe Feld bearbeitet.

**Was sie haben, was hier fehlt.** Guru ist der einzige Wettbewerber, der dieselbe Grundthese vertritt — kuratiertes, verifiziertes Wissen statt breiter Indexierung — und ihn seit Jahren produktiv betreibt:

- **Verifikationsintervalle mit benanntem Verantwortlichen.** Jede Wissenskarte hat einen Verifier — Person oder Gruppe — und einen Prüfrhythmus, der sich pro Karte, per Vorlage als Vorgabewert und per Sammelaktion setzen lässt; läuft die Frist ab, landet die Karte in der Aufgabenliste des Verifiers. Dies ist der Punkt, an dem ein Wettbewerber die stille Veraltung am ernsthaftesten adressiert — hier gelöst über den [rollierenden Prüfzyklus](#veraltung-ereignisgesteuert-plus-rollierend), der über die Backlog-Obergrenze selbstregulierend ist.
- **Drei Vertrauenszustände mit Retrieval-Wirkung.** Verifiziert, unverifiziert, unbewertet — und die Agenten lassen sich so einstellen, dass sie nur verifizierte Quellen verwenden, verifizierte plus unbewertete, oder alle. Das ist funktional der Strict-/Permissiv-Schalter aus [Meilenstein 2](#meilenstein-2--mvp). Unverifiziertes lässt sich zudem aus Suchergebnissen filtern, und ungenutzte unverifizierte Karten wandern in eine Auto-Archiv-Warteschlange.
- **Verifikation über verbundene Fremdquellen hinweg.** Nicht nur eigene Karten, sondern auch Dokumente in Google Drive, Confluence oder SharePoint werden im Quellsystem selbst als verifiziert oder unverifiziert geführt.
- **Maschinell gesetzte Verifikation.** Agenten prüfen täglich, was tatsächlich in Antworten verwendet wurde, und entscheiden nach Nutzungs-, Inhalts- und Engagement-Regeln über den Vertrauenszustand. Auto-Verify ist Vorgabe, Auto-Unverify ist abgeschaltet. Jede Entscheidung landet mit Begründung in einem Quality Log und ist überschreibbar. **Das ist keine Annäherung an diesen Entwurf, sondern seine Umkehrung** — siehe [Wer den Vertrauenszustand setzt](#wer-den-vertrauenszustand-setzt).
- **Widerspruch zwischen Agenten als Prüfsignal.** Bewerten mehrere Agenten dieselbe Fremdquelle unterschiedlich, wird das sichtbar gemacht — eine Vorstufe der [Prüf-Kaskade](#veraltung-ereignisgesteuert-plus-rollierend).
- **MCP in beide Richtungen.** Guru betreibt einen eigenen MCP-Server und bindet umgekehrt Fremdwerkzeuge über MCP an. «MCP als Schnittstelle» trägt als Verkaufsargument nicht mehr; was aus [USP 5](#die-fünf-usps) trägt, ist das Datenversprechen, nicht das Protokoll.
- **Publishing-Workflow** — ein Freigabe-Gate vor der Veröffentlichung, nicht nur Verifikation danach.
- **Nutzungssignale** als Qualitätsindikator: Was oft abgerufen wird, wird bevorzugt gepflegt. Billig zu bauen und sinnvoll, deshalb als [Meilenstein 7](#meilenstein-7--nachweis-messung-nutzungssignale-und-manipulationssichere-quittungen) eingeplant.
- **Zitierte Antworten** mit Rückverweis auf die Quellkarte. Ab Meilenstein 2 ebenfalls vorhanden ([Details](#belegte-antworten)) — der Unterbau ist ohnehin da, weil jeder Treffer seine Abschnitts-ID mitführt.

Drei weitere Guru-Fähigkeiten sind hier **bewusst nicht vorgesehen**, nicht etwa übersehen:

- **Auslieferung im Arbeitsfluss** (Browser-Erweiterung, Slack, Teams). Verworfen: Firmenwissen ist in weiten Teilen intern und teilweise vertraulich. Es überall dort einzublenden, wo jemand gerade arbeitet — auch in Fremdanwendungen und geteilten Kanälen —, arbeitet direkt gegen die Vertraulichkeitsachse. Der Zugang bleibt bewusst der Agent und der Editor. Zur Überlegung: Schnittstelle ist MCP, daher könnte Abfrage von Informationen auch in Fremdsystemen angeboten werden (zumindest der nicht-vertrauliche Teil)
- **Berechtigungsbewusster Zugriff über Fremdsysteme hinweg** samt Konnektoren-Landschaft. Entfällt, weil aus Fremdsystemen nicht laufend indiziert wird: Die Basis wird geschrieben, einmalig übernommen und danach vom [Source Watcher](#der-source-watcher-fremdänderungen-als-prüfereignis) beobachtet. Berechtigungen kommen deshalb aus dem eigenen [Bundle-Modell](#bundles-berechtigung-zusammenhang-und-vorrang), nicht aus vierzig gespiegelten Zugriffslisten.
- **Dublettenerkennung beim Schreiben.** Vorhanden, nur an anderer Stelle: Die [Prüf-Kaskade](#veraltung-ereignisgesteuert-plus-rollierend) legt ähnliche Abschnitte vor, und die Ähnlichkeitsanzeige im Editor zeigt sie bereits beim Schreiben.

**Wo sie schwach sind.** Nutzerberichte nennen durchgängig dieselben Punkte: Das Karten-Format stösst bei langen, zusammenhängenden Dokumenten an Grenzen; die Suche verrauscht, wenn die Basis wächst; und der Nutzen hängt vollständig an der Pflegedisziplin.

Drei präzisere Unterschiede, die im Gespräch tragen:

- **Der Auslöser ist die Nutzung, nicht die Frist.** Die maschinelle Prüfung sieht ausschliesslich Inhalte an, die tatsächlich verwendet wurden. Ein Abschnitt, den ein Jahr lang niemand abgefragt hat, wird nie angefasst — und genau dort wird stille Veraltung teuer. Hier läuft die Frist unabhängig von der Nutzung; die Nutzungssignale aus [Meilenstein 7](#meilenstein-7--nachweis-messung-nutzungssignale-und-manipulationssichere-quittungen) sortieren die Warteschlange, sie öffnen sie nicht. **Diese Zusage muss ehrlich bleiben:** Der rollierende Zyklus hat eine Backlog-Obergrenze und erreicht in einem grossen Bestand auch nicht alles. Die Aussage lautet nicht «wir finden alles», sondern «unsere Auswahl folgt Alter, Verbindlichkeit und Risiko statt Beliebtheit, und der Rückstand ist sichtbar».
- **Der Ausgang ist ein anderer.** Ungenutztes Unverifiziertes wandert dort in eine Auto-Archiv-Warteschlange. Hier wird herabgestuft, mit Anlass, Datum und Entscheider — beides verschwindet aus den Antworten, aber nur bei einem lässt sich hinterher beantworten, warum.
- **Verifiziert wird das Fremddokument als Ganzes.** Eine Aussage über eine Datei, nicht über einen Abschnitt — dieselbe Granularitätsgrenze, die auch beim Kartenformat auftritt. Der Gegenentwurf hier ist der Import: zerlegen, einzeln beurteilbar machen, und die Quelle danach nur noch als Auslöser führen ([Details](#der-source-watcher-fremdänderungen-als-prüfereignis)).

Entscheidend für die Abgrenzung ist aber etwas anderes: **Guru ist ein Cloud-Dienst.** AWS-gehostet, US-amerikanisch, mit SOC 2 Type II, PCI, SAML/SCIM und IP-Whitelisting, und mit der Zusicherung, dass keine Daten in Fremdmodellen verbleiben; Übermittlungen stützen sich auf das EU-U.S. Data Privacy Framework und dessen Schweizer Gegenstück. Das ist eine ernstzunehmende Sicherheitslage — aber es ist eine **Zusicherung über den Inhalt**, keine **Abwesenheit des Inhalts**. Für Berufsgeheimnisträger (Art. 321 StGB), regulierte KMU und souveränitätsbewusste Käufer bleibt die Jurisdiktionsfrage bestehen, unabhängig von der Qualität der Zusicherung, und das DPF ist politisch nicht stabil. Diese Abgrenzung ist strukturell: Guru kann sie nicht ohne Neubau auflösen.

> **Der Satz für das Gespräch:** *Guru sichert zu, dass kein vertraulicher Inhalt bei einem Fremdmodell verbleibt. taflux sorgt dafür, dass er dort gar nicht erst ankommen kann, weil er im Index dieses Vertrauensraums nicht existiert.*

**Wissenschaftliche Basis.** Keine publizierte Forschung. Die Grundlage ist ein Jahrzehnt Produktpraxis und ein empirisches Argument, das in der Branche inzwischen Konsens ist: Das eigentliche Problem der Unternehmenssuche ist nicht Auffinden, sondern Vertrauen — veraltete Information ist gefährlicher als fehlende, weil Mitarbeitende danach handeln. Genau diese These trägt auch dieses Produkt; Guru hat sie nur früher besetzt.

------

#### Onyx (ehemals Danswer) — der nächste Nachbar in der Souveränität

**Reife und Grösse.** Y-Combinator-Jahrgang W24, MIT-lizenziert, Community Edition frei, Enterprise Edition und Cloud kommerziell (Grössenordnung 16–20 USD pro Nutzer und Monat). Deutlich grösser und produktionsreifer als alles andere in diesem Vergleich: über 40 Konnektoren, Deployment über Docker, Kubernetes und Terraform, Indexierung bis in den zweistelligen Millionenbereich an Dokumenten.

**Was sie haben, was hier fehlt.** Praktisch die gesamte Enterprise-Betriebsschicht:

- **Konnektoren-Breite und inkrementelle Synchronisation** — Slack, Drive, Confluence, GitHub, Jira, Salesforce, SharePoint und weitere, über 40 an der Zahl.
- **Berechtigungs-Spiegelung aus Fremdsystemen.** Konnektoren lassen sich auf «Auto Sync Permissions» stellen: Onyx führt dann eine Zugriffsliste aus der Quelle mit und schränkt Nutzer auf das ein, was sie dort sehen dürfen. Dokument-Zugriffslisten und externe Gruppenmitgliedschaften werden periodisch nachgezogen. Verfügbar für einen Teil der Konnektoren und nur in der Enterprise Edition.
- **Skalierung und Betriebsreife**, inklusive luftdicht getrennter (air-gapped) Installationen.

**Identität: gleiche Grundlage, anderer Schnitt.** Onyx authentifiziert über OIDC/SAML/OAuth2 und hat RBAC mit den Rollen Basic, Curator und Admin — dieselbe Grundlage, die auch hier ab [Meilenstein 5](#meilenstein-5--geteilter-betrieb) trägt. Der Unterschied liegt eine Ebene tiefer: Onyx hat *eine* Identitätsverwaltung, aber *zwei* Berechtigungsbestände — den eigenen und die gespiegelte Kopie aus jeder Quelle. Hier gibt es genau einen: den [Bundle](#bundles-berechtigung-zusammenhang-und-vorrang).

**Warum die Spiegelung hier nicht nachgebaut wird.** Sie ist für Onyx richtig, weil dort das indizierte Objekt *identisch mit dem Quelldokument* ist — dann ist die Quell-Zugriffsliste die passende Regel. Ein kuratierter Abschnitt ist das nicht: Er ist von einem Menschen formuliert und speist sich womöglich aus mehreren Dokumenten. Für Vererbung gäbe es nur zwei Regeln, und beide taugen nicht — die Vereinigung wäre eine Rechteausweitung, die Schnittmenge erzeugte Abschnitte, die niemand mehr lesen darf. Dazu kommen zwei strukturelle Punkte: SharePoint und Confluence kennen keine Berechtigung *unterhalb der Datei*, könnten über Abschnitte also gar nichts aussagen; und eine periodisch nachgezogene Kopie ist fail-open — wird ein Zugriff in der Quelle entzogen, gilt bis zum nächsten Lauf der alte Stand. Die Quell-Zugriffsliste wird deshalb nur als *Vertraulichkeitssignal* für das Modell-Routing ausgewertet, nie als Leseregel für Menschen ([Details](#der-source-watcher-fremdänderungen-als-prüfereignis)).

**Wo sie schwach sind.** Zwei Dinge, und beide sind für dieses Produkt die Einstiegstür. Erstens die bekannte Klage aus dem Markt: Self-Hosting ist eine dauerhafte technische Verpflichtung, kein Häkchen — Cluster betreiben, patchen, Upgrades fahren. Für einen KMU ohne eigene Plattform-Mannschaft ist das der Grund, warum die Souveränitäts-Zusage in der Praxis oft nicht eingelöst wird. Zweitens, und wichtiger: **Onyx indiziert, es kuratiert nicht.** Es gibt keinen Gültigkeitsstatus, keine Supersession, keinen Vertrauensgrad, kein Freigabeverfahren — Onyx findet, was da ist, einschliesslich des drei Jahre alten Confluence-Dokuments, das niemand gelöscht hat. Und es kennt keine Vertraulichkeitsachse, die über die Modellwahl entscheidet: Souveränität ist bei Onyx eine Alles-oder-nichts-Entscheidung auf Deployment-Ebene, nicht eine Eigenschaft pro Wissenseinheit.

**Der Satz, auf den sich die Abgrenzung eindampfen lässt:** *Onyx sagt, was in einem Dokument steht. taflux sagt, was gilt — und meldet, wenn das Dokument dahinter sich ändert.* Beide beobachten dieselben Quellen; der Unterschied ist, was mit einer erkannten Änderung geschieht. Onyx zieht den Index still nach — die unverantwortete Ableitung, die das [Leitprinzip](#leitprinzip) ausschliesst. Hier wird daraus eine Herabstufung mit Prüfvorlage, also ein Vorgang mit Entscheider, Datum und Audit-Spur.

**Wissenschaftliche Basis.** Keine eigene Publikation; der Ansatz folgt dem etablierten Stand der Technik zu berechtigungsbewusstem RAG mit Access-Control-Vorfilterung — dasselbe Prinzip, das auch hier im Team-Betrieb über Index-Räume angewandt wird.

------

#### Ratum — der Nachbar in der Erzählung, nicht im Produkt

> Stand: Anfang August 2026, auf Basis der öffentlichen Produktseite. Vor einer Partnerschafts- oder Vertriebsentscheidung nachprüfen.

**Was es ist.** Eine selbst-gehostete Plattform, die Coding-Agenten in eine überwachte Belegschaft verwandelt. Aus Dänemark (Sikker IT), auf der WieseAI-OS-Engine. Der Ablauf: Aufgabe in Alltagssprache → das System formt daraus ein schriftliches Briefing → **Freigabe-Gate durch einen benannten Operator** → Ausführung in einem isolierten Wegwerf-Container mit Zugriff nur auf dieses eine Projekt → Lieferung als maschinen-signierter Pull Request → **zweites Gate vor dem Merge**. Dazwischen ein Maschinen-Reviewer mit begrenztem Korrekturzyklus, der eskaliert statt durchzuwinken.

**Funktional gibt es keine Überschneidung.** Ratum regiert, was ein Agent *tut*; taflux regiert, was er *weiss*. Ihr Audit-Trail beantwortet «wer hat diese Codeänderung autorisiert», dieser beantwortet «was galt, wer stand dafür ein». Ratum hat **keine Wissensschicht überhaupt**: keinen Gültigkeitsstatus, keine Verbindlichkeitsstufe, keine Vertraulichkeit pro Einheit. Souveränität ist dort — wie bei Onyx — eine Deployment-Entscheidung, nicht eine Eigenschaft pro Wissenseinheit.

**Warum es trotzdem hierher gehört.** Es besetzt dieselben Wörter: selbst-gehostet, menschliche Freigabe, Audit-Trail, reguliertes Europa, EU AI Act. Es hat eine deutsche Sprachfassung und zielt auf denselben Käufer und dasselbe Budget — und eine Geschäftsleitung bewilligt einen Souveränitäts-Piloten pro Jahr, nicht zwei. Als *Erzählkonkurrent* ist es damit näher als data-olympus.

**Was sie haben, was hier fehlt.**

- **Das Mandat als erstklassiges Objekt.** Statt einer Freigabe pro Vorgang gibt es eine benannte, stehende Autorisierung: zweckgebunden, mit harten Obergrenzen für Kosten und Parallelität, **on thy fly widerrufbar**, vollständig auditiert. Der Widerruf ist physisch — er beendet die laufenden Container. Das ist für *ihr* Problem eine saubere Konstruktion — sie brauchen sie, weil autonome worker fortlaufend und unbeaufsichtigt fremden Code verändern. Für eine Wissensbasis trägt das Konzept nicht; siehe [Verworfene Ansätze](#verworfene-ansätze).
- **Zwei strukturelle Gates in einer Zustandsmaschine.** Unzulässige Übergänge werden von der Plattform abgelehnt, nicht von einer Konvention. Hier existiert dasselbe in der Übergangsvalidierung von `set_section_state` — aber als Implementierungsdetail, nicht als benannte Architekturaussage.
- **Automatischer-Reviewer mit begrenztem Korrekturzyklus** und Eskalation statt Durchwinken.
- **Betriebsbild statt Warteschlange.** Dashboard mit Infos: Alles in Arbeit, alle Projekte, was auf wen wartet, was es gekostet hat. Die Ansicht *Zur Prüfung* ist dagegen eine Liste ohne Kostenachse.
- **Die hybride Betriebsform.** Der Anbieter hostet die Steuerungsebene, die Ausführung läuft im Cluster des Kunden: «dein Code verlässt dich nie, unsere Plattform betritt dich nie.» Dieselbe Frage, nur taflux hat eine andere Antwort darauf.

**Was übernommen wird — und was nicht.** Das Mandat wurde geprüft und **verworfen**: Es löst ein Problem, das in taflux nicht existiert (Begründung unter [Verworfene Ansätze](#verworfene-ansätze)). Das Auto-Review ist allenfalls für die *Sortierung* des Prüfbestands übernehmbar, nie für die Entscheidung — genau wie Tripel nie per LLM gemergt werden. Übernehmenswert ist dagegen ihre kommerzielle Verpackung: ein bezahlter Pilot zu Festpreis mit einem vorab vereinbarten, messbaren Erfolgskriterium statt eines offenen Proof of Concept.

**Reife und Belege.** Vergleichbar dünn mit allem anderen in diesem Vergleich: ein verifizierter Ende-zu-Ende-Durchlauf vom 11. Juni 2026, Dogfooding als Beweis («die Plattform betreibt das Geschäft, das sie baut»), kein einziger benannter Kunde. Kommerziell dagegen deutlich weiter als die quelloffenen Nachbarn: bezahlter Dreimonats-Pilot zu Festpreis mit messbarem Erfolgskriterium, danach Jahresabonnement nach gleichzeitigen Arbeitern.

**Die eigentliche Einordnung: komplementär.** Ratum hat keine Wissensschicht; taflux hat keine Ausführungsschicht — sie *soll* auch keine haben, denn Ausführung gehört in den Agenten. Wo der Agent Hermes ist, kommen beide Hälften ohnehin aus einer Hand (siehe [Ausblick zur Ausführungsschicht](#ausblick-verhältnis-zur-ausführungsschicht)); wo er es nicht ist, koppeln sich die Teile über MCP. Ratum ist damit eher Partner- als Wettbewerbskandidat: dänisch, klein, EU, selbst-gehostet, gleiche Werte, komplementäres Stück.

------

#### Drei kleinere Projekte mit übernehmenswerten Ideen

Diese drei sind als Wettbewerber unerheblich — Einzelentwickler-Projekte ohne Oberfläche, ohne Verfahren, ohne Vertrieb. Als *Ideengeber* sind sie es nicht.

**Talamus (`ampres-ai/talamus`).** Lokal-first, Markdown als Quelle der Wahrheit, deterministische SQLite/FTS5-Suche, review-gesteuerte Korrekturen über MCP; mit Dokumentation, PyPI-Paket und eigenen Benchmarks in beiden grossen akademischen Sammlungen zum Agenten-Gedächtnis gelistet. Die interessante Idee ist die **Bitemporalität**: die saubere Trennung zwischen *wann ein Fakt galt* (valid time) und *wann das System davon erfuhr* (transaction time). Rückwirkende Korrekturen werden damit unterscheidbar — «der Timeout war seit Mai 60s, wir haben es erst im Juli bemerkt» ist etwas anderes als «der Timeout wurde im Juli geändert». Hier ist die erste Achse über `valid_from`/`valid_until` vorhanden, die zweite steckt im Commit-Datum. Für den Alltag genügt das; siehe dazu den bewussten Verzicht unter [Löschsemantik](#löschen-heisst-aus-der-aktuellen-version-entfernen).

**inspeximus (vormals mnemo).** Von Talamus inspiriert, aber governance-first zugespitzt: wertgewichteter Abruf, Verfall pro Typ, gekoppelte Supersession, signierte Provenance. Zwei ihrer Bausteine haben hier bereits ein Gegenstück, und zwar ein stärkeres:

- **Verfall pro Typ** entspricht dem typabhängigen `review_interval`. Deren Variante lässt einen Vertrauenswert selbsttätig absinken; die hier gewählte löst stattdessen eine *menschliche Wiedervorlage* aus — dasselbe Prinzip mit dem besseren Ausgang, weil am Ende jemand entscheidet statt eine Zahl zu sinken.
- **Wertgewichteter Abruf** — Rangfolge nach Relevanz *mal* Wichtigkeit statt nach Relevanz allein — entspricht der Wertgewichtung nach `type` und [`tier`](#achse-4--verbindlichkeit-tier). Bemerkenswert ist die Konvergenz: inspeximus und data-olympus (dessen `tier`-Feld) kommen aus verschiedenen Richtungen bei derselben Einsicht an, dass nicht jeder Abschnitt dieselbe Autorität hat. Nicht übernommen wird der dort ebenfalls einfliessende Nutzungsanteil (siehe [Verworfene Ansätze](#verworfene-ansätze)).
- **Gekoppelte Supersession** — ein neuer Datensatz mit demselben Schlüssel löst den alten ab — ist ab Meilenstein 9 vorhanden: Der Schlüssel ist Subjekt plus funktionale Relation, ein abweichendes Objekt löst den Ablöse- oder Konfliktfall aus. Der Unterschied liegt allein darin, dass es hier *vorgelegt* statt *vollzogen* wird, und das ist Absicht, keine fehlende Fähigkeit.

Zwei Ideen sind dagegen anschlussfähig und nicht abgedeckt. **Löschzertifikate**: ein maschinenlesbarer Nachweis darüber, was genau wann entfernt wurde. Gerade weil die Löschung hier bewusst begrenzt ist («aus der aktuellen Version, nicht aus der Historie»), wäre ein präzises Protokoll darüber das ehrliche Gegenstück — es macht aus einer Einschränkung ein nachweisbares Verfahren und zahlt auf USP 3 ein. Dazu **manipulationssichere, hash-verkettete Quittungen** über Zustandsänderungen. **Beides ist inzwischen in Meilenstein 7 eingeplant** — siehe [USP 1](#die-fünf-usps); die Nachprüfung zweier Nachbarn mit Compliance-Ausrichtung hat gezeigt, dass Hash-Ketten dort bereits gebaut sind und die Abgrenzung deshalb über den externen Anker läuft, nicht über die Kette selbst.

**Memento (`shane-farkas/memento-memory`).** Ein bitemporaler Wissensgraph mit unveränderlicher Historie, dessen Wert hier weniger im Ansatz als in seinen **Messungen** liegt. Drei Punkte:

- **Verbatim-Fallback.** Der Rohtext wird neben dem Graphen aufbewahrt, damit Extraktionsverlust kein Informationsverlust ist. Das ist exakt die Zwei-Ebenen-Architektur aus Meilenstein 9 — Prosa bleibt führend, Tripel sind nur der Prüf-Index — und eine unabhängige Bestätigung, dass diese Aufteilung richtig ist.
- **Vertrauen, das nicht von selbst hoch bleibt.** Sie lassen Vertrauenswerte kontinuierlich absinken und begründen das damit, dass wiederholte Bestätigungen keinen künstlichen Vertrauens-Boden erzeugen dürfen. Hier ist dieselbe Einsicht diskret statt kontinuierlich umgesetzt: Der [Prüfzyklus](#veraltung-ereignisgesteuert-plus-rollierend) lässt die Bestätigung ablaufen statt einen Wert sinken, und das Verbot der Sammelbestätigung verhindert genau den reflexhaften Klick, der sonst den künstlichen Boden erzeugen würde.
- **Der Befund, der USP 2 stützt.** In ihrer Messung auf LongMemEval (500 Fragen, End-to-End statt reiner Trefferquote) erreichen offene Modelle praktisch dieselben Werte wie proprietäre Spitzenmodelle, sobald die Gedächtnisschicht strukturiert und das Retrieval stark ist. Das ist **fremde empirische Evidenz für die zentrale Behauptung dieses Produkts** — dass ein lokales Modell keine Frontier-Qualität braucht, wenn es auf einer geprüften Wissensbasis arbeitet. Diese Zahl ist im Vertrieb mehr wert als jedes eigene Argument.

------

#### Was aus dem Vergleich folgt

**Die eigene Position ist tragfähig, aber schmaler als gedacht.** Kein Wettbewerber verbindet Kuration mit Souveränität: Guru kuratiert ohne Souveränität, Onyx ist souverän ohne Kuration, data-olympus hat beides im Ansatz, aber nur für Entwickler und ohne Vertraulichkeitsachse, und Ratum regiert Handlungen statt Wissen. Die Kombination aus **Freigabeverfahren + Nicht-Entwickler-Oberfläche + Vertraulichkeits-Routing** ist unbesetzt. Das bleibt nach der genaueren Prüfung stehen.

**Die Abgrenzung zu Guru ruht auf zwei Pfeilern — einem harten und einem eleganten.**

*Der harte Pfeiler: Souveränität, und zwar strukturell.* Guru ist ein Cloud-Dienst, AWS-gehostet, US-amerikanisch, proprietär (Details unten). Die Abgrenzung ist damit nicht ein Funktionsvergleich, sondern ein Kategorie-Unterschied, den Guru **ohne Neubau nicht auflösen kann**. Sie hat zwei untrennbare Seiten:

- **Die Freiheit, selbst zu bestimmen, was mit vertraulichem Wissen geschieht** — je Wissensbaustein, bis hin zu «kein Cloud-Modell sieht das je», wobei das Wissen für lokale Modelle verfügbar bleibt ([USP 2](#die-fünf-usps)). Gurus vertragliche Zusicherung ist eine Aussage über den Inhalt; hier geht es um die Abwesenheit des Inhalts dort, wo er nicht hingehört.
- **Daten-Souveränität über einfache, offene Formate.** Die Basis ist Markdown, Git und OKF — jederzeit exportierbar, ohne Migration lesbar, kein Lock-in ([USP 5](#die-fünf-usps)). Der Ausstieg ist das einzige belastbare Druckmittel gegen jeden Anbieter, und bei Guru fehlt es.
*Der elegante Pfeiler (sekundär): das stille Veraltern.* Guru prüft *intervallgesteuert*, taflux zusätzlich *ereignisgesteuert* über (a) den [Source Watcher](#der-source-watcher-fremdänderungen-als-prüfereignis) — das Quelldokument selbst erzeugt das Prüfereignis, sobald es sich ändert, und (b) Änderungen in der Nachbarschaft (innerhalb des Wissensnetzwerks). Alterung wird *aktiv* entgegengewirkt, nicht zeitversetzt durch Intervallprüfung.


*Die Architekturgrenze, die beide Pfeiler stützt:* **wer den Vertrauenszustand setzen darf.** Bei Guru ist die automatische Setzung der Normalfall und der Mensch die Korrektur; hier ist es umgekehrt, und zwar technisch erzwungen. Das ist die Verlagerung der Abgrenzung von einem Funktionsvergleich, der irgendwann eingeholt wird, auf eine Entwurfsentscheidung, die nicht nebenbei nachgerüstet werden kann.

**Und eine Abgrenzung, die dem häufigsten Einwand zuvorkommt.** «Wir haben doch schon SharePoint» ist die Standardreaktion, und sie lässt sich nicht mit einem Argument über Kuration beantworten, sondern nur mit einem Mechanismus: *Die Dokumente bleiben, wo sie sind. Was gilt, steht in der Basis. Ändert sich ein Dokument, das eine geltende Regel trägt, wird die Regel herabgestuft und vorgelegt.* Das ist der Punkt, an dem Kuration aufhört, nach Mehrarbeit zu klingen.

**Die Wörter sind es allerdings nicht mehr.** «Souverän», «menschliche Freigabe», «Audit-Trail», «reguliertes Europa» werden inzwischen von mehreren Anbietern gleichzeitig belegt, Ratum eingeschlossen und auf Deutsch. Der Unterschied muss deshalb am Mechanismus vorgeführt werden — an der sichtbaren Auslassung, am Datum neben der Antwort — und nicht am Vokabular behauptet werden.

**Was aus dem Vergleich übernommen wurde:**

- **Der rollierende Prüfzyklus** gegen stille Veraltung — angeregt durch Guru, aber schärfer ausgeführt: echte Herabstufung statt Markierung, mit Backlog-Rückkopplung ([Details](#veraltung-ereignisgesteuert-plus-rollierend)).
- **Das Vertrauenssignal** bei schwachen Treffern — angeregt durch data-olympus' Abstention-Modus, hier bewusst weich statt als harte Verweigerung ([Details](#wenn-nichts-wirklich-passt-das-vertrauenssignal)). Beachtenswert: LongMemEval, einer der etablierten akademischen Benchmarks für Gedächtnissysteme, führt Abstention als eigene, getrennt bewertete Dimension mit absichtlich unbeantwortbaren Fragen — die Fähigkeit ist keine Marotte, sondern Standardanforderung an diese Systemklasse.
- **Der Anschluss an ihr OKF-Governance-Profil** bei den Feldnamen, wo es schmerzfrei geht.
- **Nutzungssignale und eine eigene Messung** als Meilenstein 7.

**Was bewusst nicht übernommen wurde:** Konnektoren-Breite (widerspricht dem kuratierten Ansatz), Auslieferung in Fremdanwendungen (widerspricht der Vertraulichkeitsachse), kuratierte Auslöse-Metadaten und ein eigenes Token-Antwortformat (beides unter [Verworfene Ansätze](#verworfene-ansätze) begründet).

**Ein Vorteil ist bereits durch Dritte belegt und sollte offensiv genutzt werden.** data-olympus arbeitet keyword-basiert ohne dichte Vektoren und beziffert die Folge selbst: Trefferquote 0,036 bei locker formulierten Anfragen. Eine unabhängige Messung auf LongMemEval kommt für BM25+Vektor-Hybrid auf 95,2 % Recall@5 gegenüber 86,2 % bei reinem BM25. Der hier gewählte Hybrid-Ansatz ist damit fremdbelegt im Vorteil — und zwar genau im Alltagsfall des nicht-technischen Firmenwissens, wo jemand «wie war das nochmal mit dem Urlaubsantrag» fragt und die Regel «Abwesenheitsverwaltung» heisst.

**Wo die Identitätsverwaltung steht.** Die Anbindung an den Identitätsanbieter des Kunden (OIDC, wahlweise SAML) gehört zu [Meilenstein 5](#meilenstein-5--geteilter-betrieb) und ist keine spätere Ergänzung: Sobald das Bundle die Berechtigungsgrenze trägt, muss die Zuordnung Mensch → Lesegruppe aus Verzeichnisgruppen kommen. Eine handgepflegte Zuordnungsliste wäre genau die Nebenbuchhaltung, die still veraltet — im Mechanismus gegen Veraltung ein besonders schlechter Ort dafür.

### Wer den Vertrauenszustand setzt

Dies ist die schärfste Abgrenzung des Entwurfs und zugleich die am leichtesten zu übersehende, weil sie nicht als Funktion auftritt, sondern als Verbot.

**Der Übergang auf `confirmed` ist ein protokollierter menschlicher Akt und maschinell nicht möglich.** Nicht «standardmässig abgeschaltet», nicht «überschreibbar», nicht «für kritische Inhalte empfohlen» — sondern im Werkzeug nicht vorgesehen. Der Wettbewerber, der der Kuration am nächsten steht, hat die Gegenentscheidung getroffen: Dort wird der Zustand als Vorgabe automatisch gesetzt, und der Mensch korrigiert nachträglich. Beides ist begründbar; nur ist es dieselbe Frage mit entgegengesetzter Antwort, und sie lässt sich nicht nachrüsten, ohne das jeweils andere Produkt zu bauen.

Aus dieser Grenze folgt eine Dreiteilung, die jede automatische Beteiligung an der Wissensbasis einordnet — beim Erfassen, beim Import und bei der maschinellen Pflege gleichermassen.

### Ableiten — automatisch gesetzt, und es wirkt vollständig

Was **reproduzierbar aus der Quelle folgt**, darf automatisch gesetzt werden, und der Wert wirkt ohne Einschränkung. Ein solcher Wert trägt keinen eigenen Wahrheitsanspruch und keinen Autor: Wird er gelöscht und der Lauf wiederholt, entsteht derselbe Wert. Ein Fehler darin ist ein Fehler der Ableitung, kein Fehlurteil, und wird durch einen neuen Lauf behoben.

Dazu gehören: Abschnittsgrenzen und stabile IDs, `origin`, Herkunftszeiger mit Fassung und Hash, `source_url`, `researched_at`, das Alter aus dem Quellsystem, `tags`, `tier` aus dem Vorgabewert des `type`, und `classification` **ausschliesslich höherstufend**.

`type` liegt auf der Grenze und wird deshalb gesondert behandelt: Formal ist es eine Ableitung, in der Wirkung ein Urteil, weil `review_interval` und `tier` daran hängen. Ein geratenes `type` erzeugt einen falschen Prüfrhythmus für einen Abschnitt, den nie jemand angesehen hat. **`type` wird deshalb nur abgeleitet, wo ein Quellsignal es trägt** — Ordnerlage, Dokumentklasse, Vorlage —, sonst bleibt es leer und geht in den Befund.

#### Vorschlagen — automatisch gesetzt, aber es wirkt nur additiv

Was **Beurteilung** ist, darf ebenfalls automatisch geschrieben werden. Ein Vorschlag ist nicht wirkungslos: Eine Basis mit maschinell vorgeschlagenen Kanten und aufgedeckten Widersprüchen ist sofort und ohne jeden Klick besser als eine ohne. Ein Vorschlag ist aber nicht reproduzierbar, macht eine Aussage über die Welt, die über die Quelle hinausgeht, und trägt einen Autor. Deshalb gilt die Asymmetrie:

> **Vorschläge dürfen erweitern, nie beschneiden und nie aufwerten.**

| Vorschlag         | darf                                                         | darf nicht                                                   |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| Typisierte Kante  | den Kandidatenkreis erweitern, im Wirkungsradius erscheinen, in der Seitenleiste stehen — als maschinell markiert | `tier` erhöhen, eine autonome Ablösung begründen, allein einen Abschnitt in den Cloud-Index bringen |
| Widerspruchspaar  | beide Abschnitte mit dem Vermerk «Widerspruch gemeldet» ausliefern, eine Prüfvorlage erzeugen | einen der beiden auf `superseded` setzen                     |
| Nestzugehörigkeit | die Drei-Spalten-Ansicht füllen und den Befundbericht speisen | zusammenführen                                               |
| Ablösekandidat    | mit Basiswahl vorgelegt werden                               | vollzogen werden                                             |

Das ist tragbar, weil ein falscher Vorschlag sichtbar am Abschnitt hängt: Er kann Rauschen erzeugen, aber nie eine Auslassung und nie eine unverdiente Autorität. Dazu eine Zusatzregel, die sonst ein Loch lässt: **Ein Vorschlag ist nie Eingabe einer automatischen Entscheidung, die vollzieht.** Sonst wird aus zwei harmlosen Schritten eine Kette. Der Kettengrenzwert im `type`-Vokabular deckt einen Teil davon ab; die Regel gilt darüber hinaus.

#### Bestätigen — niemals automatisch

Eine Bestätigung ist ausnahmslos menschlich: Ein `human:`-Eintrag in `verified` entsteht nur im app-only Pfad, und das Commit-Gate lehnt jeden Commit ab, der auf anderem Weg einen hinzufügt, entfernt oder ändert. Kein Import, kein Erschliessungslauf, keine maschinelle Pflege und kein Mandat schreibt einen. *Erneuern* (siehe [Maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben)) verlängert eine Frist an einem **bereits bestätigten** Abschnitt und ist genau deshalb zulässig — es erzeugt kein erstes Ja, es verlängert ein vorhandenes.

**Der Satz für das Gespräch:** *Wir belegen maschinell vor, was aus der Quelle folgt, und schlagen maschinell vor, was Beurteilung ist — aber die Automatik erklärt nichts für gültig.*

#### Die Protokollgrenze: app-only Werkzeuge

Die Dreiteilung bleibt eine Absichtserklärung, solange sie nur im Prompt steht. Sie wird zur **Protokoll-Eigenschaft**, weil die MCP-Apps-Erweiterung Werkzeuge kennt, die dem Modell gar nicht erst angeboten werden.

Ein Werkzeug trägt unter `_meta.ui` ein `visibility`-Array aus `"model"` und `"app"`; fehlt es, gilt beides. Der Host **darf** ein Werkzeug nicht in die Werkzeugliste des Agenten aufnehmen, wenn `"model"` fehlt, und **muss** App-Aufrufe für Werkzeuge ohne `"app"` ablehnen. Server-übergreifende Aufrufe sind für app-only Werkzeuge grundsätzlich blockiert — ein zweiter, kompromittierter MCP-Server erreicht sie also nicht.

**Die Grenze folgt exakt der Dreiteilung, nicht einer eigenen Liste:**

| Kategorie      | Sichtbarkeit      | Beispiele                                                    |
| -------------- | ----------------- | ------------------------------------------------------------ |
| Ableiten       | `["model","app"]` | `type`, `tags`, Herkunftszeiger                              |
| Vorschlagen    | `["model","app"]` | Kanten, Widerspruchspaare, Ablösekandidaten, `classification` **hoch**stufend, `propose_state_change` |
| **Bestätigen** | **`["app"]`**     | erstes `confirmed`, `classification` **herab**stufend        |

> **Korrektur, Meilenstein 4b.** Die Anhebung der Klassifizierung stand in der ersten Zeile, unter *Ableiten*, mit einem guten Grund: Sie wirkt sofort, und die Richtung ist sicher — sie kann Reichweite kosten, nie Vertraulichkeit. Genau deshalb durfte sie nicht warten.
>
> Sie ist trotzdem in die zweite Zeile gewandert, weil der Direktschreibvorgang den einen Zustand erzeugte, in dem sich die Achsen widersprachen: ein bestätigter Abschnitt (ein Mensch steht für Inhalt **und** Stufe ein) neben leerem `classification_confirmed_at` (für die Stufe steht niemand ein). Der Datensatz sagte zwei Dinge zugleich.
>
> Der Vorschlag verliert die Sofortwirkung **nicht**: Ein schwebender Anhebungswunsch wird fail-closed eingefaltet — die Stufe zählt als angehoben und die Bestätigung als entwertet —, der Abschnitt verlässt also im selben Moment jeden filternden Raum. Was er gewinnt, ist die Rücknehmbarkeit. Die Direktanhebung war eine Einbahnstrasse: Eine übervorsichtige Maschine sperrte Wissen endgültig weg, auch wenn nie jemand hinsah, und ein dauerhaft schrumpfender Cloud-Index ist nach [§Pflege](#pflege) ein stilles Versagen von USP 2.
>
> Für die **Herabstufung** gilt das Gegenteil, und sie bleibt in der dritten Zeile: Falten hilft dort nicht — ein Wunsch, eine Tür zu öffnen, hält nichts geschlossen, solange er in der Warteschlange liegt. Eine Ablehnung ist ein klares Signal, ein still notierter Wunsch nicht.

Die Herabstufung gehört ausdrücklich dazu und ist sogar der wichtigere Fall: Sie ist die einzige Operation, die Inhalt in den Cloud-Index bewegen kann. Ein Fehler beim Bestätigen ist ein Governance-Versagen, ein Fehler bei der Herabstufung ein Datenabfluss.

**Ablösung und Fortschreibung bleiben dagegen modellsichtbar.** Sie gehören zur maschinellen Pflege innerhalb des [Autonomierahmens](#maschinelle-pflege-erneuern-und-fortschreiben); wer sie mitsperrt, nimmt Meilenstein 6 seinen Inhalt.

**Der Ablauf einer Bestätigung:**

1. Das Modell darf schreiben und vorschlagen. `set_section_state` weist `verified`, `classification_confirmed_at`, `reopened` und `frame` über den modellsichtbaren Pfad **grundsätzlich ab** — die Felder, die festhalten, dass ein **Mensch** etwas getan hat oder ein interner Lauf etwas festgestellt hat. Sie werden serverseitig erzeugt und nie von einem Aufrufer entgegengenommen, auch nicht vom Editor: Ein Wert, den ein Client wählen kann, ist ein Wert, den ein Client falsch setzen kann, und alle tragen nach aussen.
2. Will der Nutzer bestätigen, ruft das Modell höchstens `open_review(section_id)` auf — lesend, öffnet die Prüfansicht.
3. Die Ansicht zeigt Text und Änderung, Klassifizierung, Gültigkeit, Verbindlichkeit und bisherigen Vertrauensgrad. Damit ist die Bedingung erfüllt, dass die Bestätigung erst **nach Sicht der Einstufung** erfolgen kann.
4. Erst die App ruft `confirm_section(...)` mit `visibility: ["app"]` auf und sendet dabei die Stufe mit, die sie gezeigt hat (`seen_classification`). Der Server hängt `{ by: human:<Kennung der Person>, at, hash }` an und datiert `classification_confirmed_at` nur, wenn die gesehene Stufe die gespeicherte ist. Das Modell kennt weder Namen noch Schema.

**Die Garantie ruht auf dem Server, nicht auf dem Host.** «Host MUST NOT list» ist eine Vorschrift, deren Einhaltung sich nicht überprüfen lässt; ein nachlässiger Host bricht die Zusage, ohne dass es auffällt. Deshalb verlangt der Server zusätzlich einen **Review-Token**: serverseitig geprägt bei `open_review`, einmalig verwendbar, kurzlebig, gebunden an Abschnitt, Fassungs-Hash und Person. Ändert sich der Abschnitt zwischen Anzeige und Klick, schlägt die Bestätigung fehl und die Ansicht lädt neu. Das Bedrohungsmodell der Erweiterung nennt den Fall einer kompromittierten Ansicht ausdrücklich — ein von der App selbst erzeugter Token wäre wertlos.

Damit gilt der Satz auch dann, wenn der Host sich nicht an die Spezifikation hält: **Was ein Mensch nicht gesehen hat, kann er nicht bestätigen — und was kein Agent aufrufen kann, kann er nicht auslösen.**

**Der Rückfall ohne MCP Apps: ein Deep Link, keine textuelle Bestätigung.** Unterstützt der Host keine `ui://`-Ressourcen, liefert `open_review` statt eines Panels eine **URL in die Prüfansicht des Web-Editors**, gebunden an denselben einmaligen Token. Das Modell darf den Link ausgeben — mehr nicht. Der Mensch klickt, landet in einem als Mensch authentifizierten Kontext, sieht die Einstufung und bestätigt dort.

Das ist nicht nur der Notbehelf, sondern der sachlich richtige Weg: Eine textuelle Bestätigung im Chat könnte die Bedingung «erst nach Sicht der Einstufung» gar nicht erfüllen. Ein Modell, das die Einstufung vorliest, hat sie nicht *gezeigt* — es hat sie *behauptet*, und genau diese Verwechslung schliesst der Entwurf an allen anderen Stellen aus.

> **Abhängigkeit, die benannt bleibt:** Die Erzählung («das Werkzeug existiert für das Modell nicht») verlangt, dass die Referenz-Integration app-only Werkzeuge unterstützt. Ist das nicht der Fall, fällt die Durchsetzung auf die Server-Token-Prüfung allein zurück — sie hält, aber der Vorführeffekt entfällt. Vor einer Produktzusage ist das am laufenden System nachzuweisen.

### Skaliert das menschliche Gate?

Der naheliegendste Einwand gegen die vorige Grenze lautet: *«Ihr menschliches Gate skaliert nicht.»* Er kommt mit Zahlen — Guru beziffert selbst, dass rein manuelle Verfahren typischerweise nur 8–12 % eines Bestands erreichen und dass die maschinelle Variante über 80 % der Prüfarbeit einspart. Der Einwand ist ernst und wird nicht mit einer Haltung beantwortet, sondern mit sechs Mechanismen.

- **Die Bezugsmenge ist eine andere.** Jene Zahl misst die Abdeckung eines *gesamten verbundenen Bestands* — jedes Dokument in Drive, Confluence und SharePoint. Hier wird eine *kuratierte Basis* geprüft, die um Grössenordnungen kleiner ist, weil nur hineinkommt, was jemand als geltend festhalten wollte. 100 % von tausend Abschnitten ist kein schlechteres Ergebnis als 10 % von hunderttausend Dokumenten; es ist ein anderer Gegenstand. Das ist kein rhetorischer Kniff, sondern der ganze Sinn des kuratierten Ansatzes.
- **Die meisten Zustandsänderungen laufen ohnehin automatisch.** Herabstufen, Ableiten, Vorschlagen und *Erneuern* ohne Textzugriff brauchen keinen Menschen. Einem Menschen vorbehalten ist genau **ein** Übergang — der auf `confirmed` —, und der ist gleichzeitig der einzige, der etwas behauptet.
- **Der Rückstand ist gedeckelt, nicht offen.** Die Backlog-Obergrenze des rollierenden Zyklus regelt die Menge selbst: Wächst der Prüfbestand, drosselt sich die Vorlage. Es entsteht kein Stau, der irgendwann für Resignation sorgt.
- **Die Reihenfolge folgt Risiko, nicht Zufall.** Verbindlichkeit, `type`, Nest-Härte, Bundle und — als Sortierung innerhalb der Klasse, nie als Tor — die Nutzungshäufigkeit. Was zuerst vorgelegt wird, ist das, wo ein Irrtum am teuersten wäre.
- **Die Prüfung ist billig, weil die Einheit klein ist.** Ein Abschnitt mit vorgelegtem Diff, vorgeschlagenen Kanten und Ähnlichkeitsliste ist eine Entscheidung von Sekunden, keine Dokumentendurchsicht.
- **Ungeprüftes ist nicht unsichtbar, sondern markiert.** Nichts verschwindet, weil niemand geklickt hat. Es wird ausgeliefert und trägt seinen Zustand mit — das ist [USP 2](#die-fünf-usps), und es nimmt dem Rückstand die Schärfe.

**Was ehrlich benannt bleibt:** Bei einer Bestandsübernahme mit zehntausenden Abschnitten wird ein Grossteil des Bestands auf absehbare Zeit `unconfirmed` bleiben. Das ist gewollt und wird sichtbar ausgeliefert. Die Zusage lautet nicht «alles ist geprüft», sondern «Sie sehen jederzeit, was geprüft ist, was nicht, und warum das Nächste an der Reihe ist».

### Drei Umsetzungsmodi — eine Wertleiter, kein Baukasten

Bevor die USPs kommen, eine Einordnung, die den ganzen Rest lesbar macht. Der Markt hat sich verschoben: **Immer mehr KI-Anbieter sichern vertraglich zu, dass der Eingabetext sicher ist und nicht ins Training fliesst — und für die meisten Kunden genügt das.** Das ist keine Bedrohung des Entwurfs, sondern die Klärung, wo sein Wert liegt. Denn die Provider-Zusicherung macht den Eingabetext *sicher*, nicht *wahr*. «Gilt das noch?» beantwortet kein Vertrag.

Daraus folgen drei Modi, und sie sind **Punkte auf einer Achse, die der Kunde selbst wählt**, nicht drei verschiedene Produkte. Es ist dieselbe Codebasis, dieselbe Wissensbasis; was sich ändert, ist eine Handvoll Konfigurationszeilen.

| Modus | Was der Kunde annimmt | Was aktiv ist | UX |
| ----- | --------------------- | ------------- | --- |
| **(a) Vertrauensmodus** | Die vertragliche Zusicherung der genutzten Provider genügt | Kein Vertraulichkeits-Routing, ein Raum, ein Profil. Voller Fokus auf Verfügbarmachen geltenden Wissens | perfekt, ein Klick |
| **(b1) Getrennte Räume** | Vertrauliches darf bestimmte Modelle nicht erreichen; dem *Client* wird bezüglich Prompt-Injektion vertraut | Vertraulichkeits-Routing über getrennte Indizes je Raum | eine sichtbare Profilwahl mehr |
| **(b2) Feindlicher Client** | Auch der schreibende Client könnte kompromittiert sein | Zusätzlich der [Nur-Schreib-Endpunkt mit Quarantäne](#nur-schreib-endpunkt-und-quarantäne) | für den benannten Bedrohungsfall, nicht für alle |

**Modus (a) ist das Produkt und der Volumenmarkt.** Er trägt vollständig auf USP 1, 3, 4 und 5 — keiner davon hängt an der Cloud-Frage. **(b1) und (b2) sind Ausbaustufen für benannte Schutz- und Bedrohungsfälle**, die nur sieht, wer sie ausdrücklich will. Insbesondere gehört die Quarantäne-Mechanik aus (b2) nie in die Standard-Erzählung — sie ist die Antwort auf eine Frage, die die wenigsten stellen («was, wenn der schreibende Client selbst feindlich ist?»), und als *Antwort auf diese Frage* ist sie ein Beweis von Ernsthaftigkeit, nicht ein Vermittlungsproblem.

**Was das für die Gewichtung der USPs heisst:** Der Einstieg der Erzählung läuft über **USP 1 — verantwortete Geltung**, weil das das Problem trifft, das jeder Kunde hat, auch der mit vollem Vertrauen in seinen Provider. **USP 2 — Souveränität — bleibt gleichrangig im Zentrum, ist aber nicht die Eröffnung.** Souveränität wird dadurch nicht kleiner: Sie hat mehrere Dimensionen — Daten-Souveränität über offene Formate ([USP 5](#die-fünf-usps)), die Freiheit, selbst zu bestimmen, was mit Vertraulichem geschieht ([USP 2](#die-fünf-usps)), und die Erkenntnis-Souveränität, selbst zu wissen, was gilt ([USP 1](#die-fünf-usps)) — und nur *eine* davon, der Cloud-Schutz, wird von der Provider-Zusicherung berührt. Die anderen wachsen mit ihr: Je mehr Firmen ihrer KI ihr Wissen anvertrauen, desto grösser wird das Problem, dass dieses Wissen veraltet und unverantwortet ist.

<a id="tfx-b4f1aa1"></a>
### Die fünf USPs

**USP 1 — Verantwortete und nachweisbare Geltung.** *Jede Aussage in dieser Basis hat einen Menschen, der dafür einsteht — und das lässt sich nachweisen.*

*Die Substanz.* Was aus der Quelle folgt, wird automatisch abgeleitet; was Beurteilung ist, automatisch vorgeschlagen. Für gültig erklären lässt sich auf diesem Weg nichts. Der Übergang auf `confirmed` und die Herabstufung der Vertraulichkeit sind protokollierte menschliche Akte — und sie sind nicht bloss verboten, sondern **in der Werkzeugliste des Agenten gar nicht enthalten** ([Die Protokollgrenze](#die-protokollgrenze-app-only-werkzeuge)). Die vollständige Dreiteilung steht unter [Wer den Vertrauenszustand setzt](#wer-den-vertrauenszustand-setzt).

Der nächstgelegene kommerzielle Wettbewerber hat die Gegenentscheidung getroffen und lässt Agenten den Vertrauenszustand als Vorgabe setzen; die reifen quelloffenen Nachbarn sammeln ohnehin automatisch aus Gesprächen. Beides ist begründbar — nur ist es dieselbe Frage mit entgegengesetzter Antwort, und sie lässt sich nicht nachrüsten, ohne das jeweils andere Produkt zu bauen.

> **Der Satz für das Gespräch:** *Kein Agent verfügt über ein Werkzeug, mit dem er Wissen bestätigen könnte.*

*Der Nachweis.* Was andere Systeme als Protokoll nachrüsten, ist hier Architektur-Eigenschaft. Nachweisbar sind **jede Änderung** (Commit mit Autor, Zeitpunkt, Diff, unveränderliche Historie), **jede Freigabe**, **jede Informationsklassifizierung** samt protokollierter Herabstufung, **jede Wissensauslieferung** (für den Nutzer als Beleg an der Antwort, für den Prüfer als Ladeprotokoll), **jede Modellwahl und jede Auslassung** sowie **jeder Anlass einer Prüfung** — abgelaufenes Intervall, widersprechendes neues Wissen oder eine Quellenänderung. Das beantwortet die Auditorenfrage «woher wissen Sie, dass das noch gilt» mit einem Ereignis statt mit einer Zusicherung.

Die Audit-Ereignisse werden **hash-verkettet** und der Kettenkopf periodisch an ein Ziel geschrieben, **das der Kunde bestimmt**. Verkettet wird über Ereignis-Metadaten und einen Inhalts-Hash, nie über den Inhalt selbst, damit gelöschte Inhalte die Kette nicht brechen. Ohne externen Anker beweist eine Kette nichts gegen den Betreiber — genau das ist die Lücke bei den geprüften Nachbarn, die Ketten bereits haben.

Dazu die Erlebnisseite: **keine Blackbox.** Der Nutzer sieht, welches Modell antwortet, welcher Index angesprochen wird und welches Wissen geladen wurde. Kein heimliches Umschalten, kein stilles Filtern, keine verborgene Zusammenfassung — und keine gewachsene Ableitungsschicht, in der Wissen unkontrolliert driftet.

Praktisch verwertbar für die Nachweisführung bei **ISO 27001**, **SOC 2**, **TISAX**, **ISO 9001** sowie für revDSG- und DSGVO-Nachweise.

> Formulierung mit Sorgfalt: Das System *unterstützt die Nachweisführung* für diese Normen. Es ist nicht «zertifiziert nach» ihnen — zertifiziert werden Organisationen, nicht Werkzeuge.

*Und skaliert das?* Der Einwand kommt sofort und mit Zahlen — rein manuelle Prüfverfahren erreichen typischerweise 8–12 % eines Bestands. Die Antwort hat drei Teile.

**Nur ein einziger Schritt ist einem Menschen vorbehalten:** die erstmalige Freigabe eines Abschnitts, also der Schritt von *unbestätigt* zu *bestätigt* (`unconfirmed → confirmed`). Ein Mensch liest den Abschnitt samt seiner Einstufung und erklärt ihn für geltend. Alles davor und alles danach läuft automatisch — anlegen, einstufen, verknüpfen, bei Zweifeln die Bestätigung wieder zurücknehmen und Prüffristen verlängern.

**Geprüft wird ausserdem eine kuratierte Wissensbasis, nicht ein ganzer Dokumentenbestand.** Vollständige Abdeckung von tausend bewusst aufgenommenen Abschnitten ist etwas anderes als zehn Prozent von hunderttausend Dateien.

**Und was noch nicht freigegeben ist, verschwindet nicht, sondern wird als solches angezeigt.** Die Prüfreihenfolge ist nach Wichtigkeit sortiert und der offene Prüfbestand nach oben begrenzt, damit er nicht ins Uferlose wächst. Die vollständige Rechnung samt der Grenzen, die ehrlich benannt bleiben, steht unter [Skaliert das menschliche Gate?](#skaliert-das-menschliche-gate).

**USP 2 — Souveräne KI ohne blinde Flecken.** *Sie bestimmen selbst, was mit Vertraulichem geschieht — und wenn ein Modell etwas nicht sehen darf, ist das Wissen nicht verloren, sondern bleibt lokal verarbeitbar.*

> **Zur Einordnung:** Dies ist der Kern-USP für die, die ihn brauchen, aber nicht mehr die Eröffnung der Erzählung — siehe [Drei Umsetzungsmodi](#drei-umsetzungsmodi--eine-wertleiter-kein-baukasten). Er ist in **Modus (a)** schlicht abgeschaltet und in **(b1)/(b2)** eine Konfiguration, kein Neubau. Souveränität selbst bleibt gleichrangig im Zentrum — nur ist sie mehrdimensional, und der hier beschriebene Cloud-Schutz ist *eine* ihrer Dimensionen, nicht ihre Gesamtheit.

*Die Souveränität, um die es geht.* Souveränität ist hier nicht «gehostet in Europa» — das ist käuflich geworden (siehe [Das Umfeld](#das-umfeld-ehrlich-betrachtet)). Sie ist die **Freiheit, je Wissensbaustein selbst zu bestimmen, was mit ihm geschehen darf**: welches Modell ihn verarbeiten darf und welches nicht. Diese Freiheit sichert kein Vertrag zu, weil ein Vertrag eine Zusicherung über den Inhalt ist, keine Abwesenheit des Inhalts.

*Das Versprechen.* Vertrauliches wird überhaupt erst KI-verarbeitbar; Frontier-Modelle bleiben nutzbar, ohne dass Vertrauliches sie erreicht; die Kosten sinken, weil lokal läuft, was lokal laufen kann; und das lokale Modell braucht keine Frontier-Qualität, weil es auf einer geprüften Wissensbasis arbeitet. **Der entscheidende Punkt gegen den naheliegenden Einwand «dann fehlt dem Cloud-Modell doch die Hälfte»:** Ausgelassenes Wissen ist nicht aus der KI-Verarbeitung verschwunden — es bleibt für **lokale Modelle** vollständig verfügbar. Die Auslassung ist eine Einschränkung auf den lokalen Raum, kein Verlust. Der Nutzer sieht die Lücke und wechselt für die vollständige Antwort ins lokale Profil.

*Der Mechanismus.* **Physischer Schutz durch getrennte Indizes je Vertrauensraum** — was ein Raum nicht sehen darf, existiert in seinem Index gar nicht. Der Schutz beruht auf der Abwesenheit des Inhalts, nicht auf korrektem Regel-Code, und ist loop-sicher, weil ein Agent nicht nachladen kann, was nicht da ist. Beliebig viele Räume, ohne dass der Bestand angefasst wird; **fail-closed** bei Unsicherheit; zentrales Audit-Trail über jede Modellwahl.

*Die Sichtbarkeit der Lücke.* Der Agent antwortet nie stillschweigend auf beschnittener Faktenlage. Der Unterschied zum reifsten Wettbewerber ist inzwischen fein und muss präzise sitzen: Dort wird **subtraktiv** gearbeitet — Ungeprüftes verschwindet aus der Antwort, und danach kann der Nutzer nicht mehr unterscheiden, ob es nichts gibt oder ob es etwas Ungeprüftes gibt. Hier wird **deklarativ** gearbeitet: Ungeprüftes wird ausgeliefert und trägt seinen Zustand mit.

> *Ein System, das Unsicheres entfernt, macht die Wissenslücke unsichtbar. Ein System, das es markiert ausliefert, macht sie zur Information.*

Die zweite Sorte Auslassung kann nur benennen, wer Routing hat: «Hier gibt es etwas, das dieses Modell nicht sehen darf.» Gemeldet wird sie **nicht vom Sprachmodell**, sondern von der Auslieferungsschicht direkt an den Menschen — über den [Auslieferungsbefund](#der-auslieferungsbefund) und einen app-only Kanal. Gerechnet wird gegen die **Berechtigungssicht des Nutzers**, nie gegen den Bestand, damit aus der Meldung kein Orakel auf Fremdes wird.

> **Der Satz für das Gespräch:** *Nicht das Modell meldet die Lücke. Die Auslieferungsschicht meldet sie — und das Modell erfährt nicht einmal, dass es eine gab.*

**USP 3 — Wissen, das zusammenhängt und mitaltert.** Abschnitte tragen typisierte Kanten — *betrifft*, *ersetzt*, *verfeinert*, *Ausnahme von*, *gilt nur mit*, *beruht auf*.

**Was hier ausdrücklich nicht der USP ist:** einen Graphen zu haben. Bitemporale Kanten mit maschineller Ungültigsetzung sind Stand der Technik und in mehreren Projekten mit fünfstelligen Sternzahlen produktiv. Drei Dinge sind es nicht:

- **Die Kante trägt Verantwortung.** Anderswo entscheidet ein Sprachmodell über Kanten-Ungültigsetzung. Hier ist die Kante ein Vorschlag, bis ein Mensch sie bestätigt — und ein unbestätigter Vorschlag darf **erweitern, nie beschneiden und nie aufwerten**.
- **Die Richtung ist umgekehrt.** Ein temporaler Wissensgraph nutzt Kanten, um über **Wahrheit** zu entscheiden. Hier lenken sie **menschliche Aufmerksamkeit**: Widerspruch erkannt, Prüfvorlage am Nachbarn erzeugt.
- **Der Gegenstand ist ein anderer.** Anderswo sind Kanten extrahierte Fakten in Subjekt-Prädikat-Objekt-Form. Hier sind sie Governance-Relationen: «Ausnahme von» ist ein Urteil, keine Extraktion.

*Vier Mechanismen auf demselben Kantensatz:* Retrieval-Erweiterung (die Sonderregelung für den Aussendienst heisst anders als die Spesenregelung und wird von keinem Embedding gefunden), Alterung («was altert mit»), Prüfpriorisierung über die Nest-Härte, und Konfliktumfang im Merge.

*Link-Pflege — Kanten altern selbst.* Eine vor zwei Jahren bestätigte Kante zwischen zwei Abschnitten, von denen einer seither dreimal abgelöst wurde, ist ein stiller Fehler. Die Regel ist billig, weil die Ereignisse existieren: **Wechselt ein Endpunkt seinen Zustand, erbt die Kante ein Prüfereignis.** Bei keinem geprüften Nachbarn wurde eine Entsprechung gefunden — dort wird die Kante ungültig gesetzt, aber nie zur Prüfung vorgelegt.

Zwei Konstruktionsauflagen: Kanten sind zahlreicher als Abschnitte, brauchen also eine **eigene Prioritätsklasse** und werden nur vorgelegt, wenn ihre Prüfung ein Ergebnis ändern würde. Und die Wirkung wird über Alterung, Prüflenkung und Merge verkauft, nicht über Trefferquote: Eine bias-kontrollierte Neubewertung findet die Retrieval-Vorteile graphgestützter Verfahren deutlich kleiner als ursprünglich berichtet, in Einzelfällen umgekehrt.

> *Ein Dokument sagt Ihnen, was drinsteht. taflux sagt Ihnen, was noch davon betroffen ist — und meldet sich, wenn diese Beziehung selbst veraltet.*

**USP 4 — Das Prüfverfahren als Lernmechanismus.** Wissen wächst aus dem Arbeitsalltag statt in einem separaten Dokumentationsprojekt. Der Wert liegt aber nicht darin, dass Beitragen leicht ist — Oberflächen haben andere inzwischen auch. Er liegt darin, **was der Prüfschritt dem Prüfenden zeigt**.

Weil die Warteschlange nach Pflegezuständigkeit, `type` und `tier` sortiert, wird ein Mensch wiederholt mit Material konfrontiert, das dicht an seiner eigenen Expertise liegt. Dabei erfährt er dreierlei:

- **Was andere ähnlich sehen** — der Ähnlichkeitsbefund legt eine Fassung aus einem fremden Team daneben.
- **Was andere widersprüchlich sehen** — das Widerspruchspaar macht aus einem unbemerkten Auseinanderlaufen ein benanntes Prüfereignis mit zwei Zuständigen.
- **Was die eigene Änderung anderswo auslöst** — der Wirkungsradius über die Kanten aus [USP 3](#die-fünf-usps), vor der Freigabe statt als Beschwerde danach.

**Damit ist der Prüfschritt kein Verwaltungsaufwand, sondern der Mechanismus, über den ein Unternehmen erfährt, was es weiss.** Ein System, in dem der Vertrauenszustand automatisch gesetzt wird, kann das nicht leisten — dort ist kein Mensch, der konfrontiert werden könnte. Das ist die zweite, unabhängige Antwort auf den Skalierungseinwand.

Zwei Voraussetzungen bleiben: **Man kann nichts kaputt machen** (was die KI erfasst, ist ausnahmslos `unconfirmed`, erreicht die Cloud gar nicht und erhält Verbindlichkeit erst nach menschlicher Prüfung), und **freie Modellwahl beim Erfassen**.

> **Ehrlich zur Reichweite:** Dies ist eine Aussage über Organisationsverhalten und vor dem ersten Kunden nicht beweisbar. Vorführbar ist der **Wirkungsradius** — der ist ein Bildschirmfoto, keine Behauptung. Und es ist ein **Team-Merkmal**: Ohne Meilenstein 5 gibt es keine «anderen»; im Einzelplatz bleibt die Dublettenwarnung.

**USP 5 — Portabel und ohne Medienbruch.** Zwei Zusagen, eine über die Daten, eine über das Verfahren.

*Das Datenversprechen.* **Markdown und Git sind Commodity** — ein finanzierter Plattformanbieter führt Agenten-Gedächtnis inzwischen als git-gestütztes Markdown-Dateisystem mit YAML-Frontmatter, Versionshistorie und Bearbeitung im gewohnten Editor. **Und der Geltungszustand allein ist es seit OKF v0.2 auch nicht mehr**: Der Standard führt selbst Provenienz, Vertrauensstufen bis «human-reviewed», Lebenszyklus, Frische und nachweisbar berechnete Werte.

Das ist überwiegend eine gute Nachricht — beim Ausstieg geht heute mehr Geltungszustand verlustfrei mit als vor einem Jahr. Die Zusage ist deshalb enger und ehrlicher zu fassen: Vier der sechs Achsen werden als Dateiaggregat so geschrieben, dass **jeder** OKF-Consumer sie versteht und daraus nie mehr Vertrauen ableitet, als gedeckt ist. Alles Übrige — Abschnittsgranularität und die vier Achsen ohne Entsprechung — ist eine **dokumentierte OKF-Erweiterung**, die ein fremder Consumer ignorieren darf.

> *Ein beliebiger OKF-Consumer liest Ihre Basis sofort. Wer die Erweiterung liest, bekommt zusätzlich den abschnittsgranularen Geltungszustand — spezifiziert, nicht proprietär, und mit der Zusage, dass kein Automat ihn gesetzt hat.*

Dazu der **offene Code.** taflux steht vollständig unter der Apache License 2.0, einer Lizenz, die die Open Source Initiative (OSI) anerkennt ([ADR 0052](adr/0052-apache-2-0-fuer-das-ganze-repository.md)). Zwei Dinge leistet das: Der Code ist von Anfang an prüfbar, was eine Sicherheitszusage wie USP 2 erst glaubwürdig macht; und wer taflux einsetzt, hängt nicht vom Fortbestand des Anbieters ab. *(Bis 2026-11-27 stand hier ein gestuftes Modell: Meilenstein 1–4 dauerhaft unter einer OSI-Lizenz, alles darüber zuerst nur einsehbar und zwölf Monate nach jeder Fassung frei. Warum es entfiel, steht in ADR 0052.)*

*Das Verfahrensversprechen.* **Die Prüfarbeit findet dort statt, wo gearbeitet wird.** Der Prüfschritt ist die Kostenstelle des ganzen Entwurfs; wenn Prüfen bedeutet, den Agenten zu verlassen und in den Browser zu wechseln, dominiert der Kontextwechsel die Kosten, nicht die Entscheidung. Über [MCP Apps](#mcp-apps-panels-in-jedem-host) erscheinen Drei-Spalten-Ansicht, Diff, Einstufungs-Widget und Auslassungs-Anzeige im Host des Kunden.

**Was das ausdrücklich nicht ist: ein technischer Graben.** Die MCP-Apps-Architektur sieht vor, dass der **Server** eine UI-Ressource unter `ui://` deklariert und der **vorhandene Host** sie rendert. Ein Wettbewerber mit bestehendem MCP-Server muss keinen Host bauen. Der belastbare Vorteil ist eine Produktentscheidung: Die Panels liegen von Anfang an im selben MCP-Tool- und Audit-Pfad, ihr Inhalt ist abschnittsgranularer Governance-Zustand — wer auf Dateiebene verifiziert, kann ein Panel bauen, es zeigt dann eine Datei mit einem Abzeichen —, und über die app-only Werkzeuge sind sie zugleich **Durchsetzungsmechanik für USP 1 und USP 2**, nicht bloss Komfort.

> **Ehrlich zur Reife:** MCP Apps ist jung, und die Unterstützung in den Hosts ist ungleich. Der Rückfall auf den Web-Editor ist deshalb eine geplante Entwurfsentscheidung, keine Überraschung — und die Governance-Garantien hängen nicht am Host, sondern an der serverseitigen Prüfung ([Die Protokollgrenze](#die-protokollgrenze-app-only-werkzeuge)).

------

## Datenmodell

### Eine Datei pro Wissenseinheit

Jede Wissenseinheit ist **genau eine Datei**: `<name>.md`, ein vollständiges OKF-v0.2-Konzept. Ihr YAML-Header trägt zweierlei — die OKF-Felder der Datei, nativ und mit OKF-Bedeutung geschrieben, und unter dem einen Schlüssel `taflux:` den Zustand **jedes Abschnitts**, eine Zeile je Überschrift.

| Teil der Datei | Inhalt | Wer schreibt |
| --- | --- | --- |
| OKF-Felder (`type`, `title`, `description`, `tags`, `status`, `generated`, `verified`, `stale_after`, `sources`) | was jeder OKF-Consumer liest; `status`, `verified` und `stale_after` sind aus den Abschnitten gefaltet | Server bei jedem Schreibvorgang |
| `taflux:` | Profil, die abgeleitete Höchststufe der Vertraulichkeit, die Datei-Vorgaben und `sections` — je Abschnitt die sechs Achsen, Bestätigungen, Kanten, offene Fragen | KI beim Anlegen (Achsen 0, 1, 4); Mensch über Editor oder verbal im Chat (MCP) |
| Prosa | Abschnitte entlang der Überschriften, jede mit stabiler ID | Mensch (Editor/Git), Agent über MCP |

Daraus folgen drei Eigenschaften, die das Ganze tragen:

- **Kein Übersetzen, nirgends.** Die Datei ist in jedem Moment ein vertrauenskorrektes OKF-Konzept. Ein fremder Consumer liest `verified` und leitet daraus die Stufe ab, die tatsächlich gedeckt ist — nie eine höhere ([Die OKF-Abbildung](#die-okf-abbildung)).
- **Eine Zeile je Abschnitt.** Der Zustand eines Abschnitts ist eine Zeile im Diff und eine Zeile im `grep`. `grep -rn "classification: secret" --include=*.md` findet jeden geheimen Abschnitt samt ID, weil die Stufe an jedem Abschnitt ausgeschrieben steht und nie vererbt wird.
- **Jede Wahrheit genau einmal.** Gespeichert wird, was primär ist; Abgeleitetes nur dort, wo ein fremder Consumer es braucht (die OKF-Felder der Datei und `taflux.classification`). Das Commit-Gate rechnet es nach.

Der Header wird nie von Hand editiert. Er wird über den Editor gepflegt («Klassifizierung: intern ▾», «Gilt: aktuell ▾») oder verbal im Chat, wo der Agent den entsprechenden MCP-Aufruf absetzt; geschrieben wird er ausschliesslich vom kanonischen Serialisierer der Kern-Bibliothek ([Der Header konkret](#der-header-konkret)).

Reserviert ist ausserdem `<name>.facts.yaml` für die Fakten-Tripel ab Meilenstein 9 — keine `.md`, für OKF unsichtbar, vom Gate zugelassen. Wird ein Abschnitt gelöscht, verschwinden seine Einträge dort mit.

### Das Markdown: OKF als erzwungenes Fundament

Die Dateistruktur folgt **Googles Open Knowledge Format (OKF)** — dem im Juni 2026 veröffentlichten offenen Standard, der das LLM-Wiki-Muster formalisiert: ein Verzeichnis von Markdown-Dateien mit YAML-Frontmatter, eine Datei pro Konzept, verlinkt über normale Markdown-Links. Statt ein eigenes Schema zu erfinden, richtet sich die Basis an OKF aus — das macht sie ohne Migration in jeden OKF-Consumer übertragbar ([USP 5](#die-fünf-usps)).

**Der Standard führt fünf Signalfamilien**, alle optional und abwärtskompatibel: `sources` für die Provenienz, `generated` und `verified` für das Vertrauen, `status` für den Lebenszyklus, `stale_after` für die Frische und einen eigenen Konzepttyp für nachweisbar berechnete Werte. Vier der sechs Achsen dieses Entwurfs finden dort eine Entsprechung; die Abbildung ist im Abschnitt [Die OKF-Abbildung](#die-okf-abbildung) vollständig festgelegt, weil sie an mehreren Stellen fail-open wäre, wenn man sie dem Zufall überliesse.

**Was OKF verlangt (bewusst minimal):** Ein Bundle ist konform, wenn jede nicht-reservierte `.md`-Datei parsebares YAML-Frontmatter mit nicht-leerem `type` hat und `index.md`/`log.md` — falls vorhanden — ihrer Struktur folgen. Einziges Pflichtfeld ist `type`. Produzenten dürfen Zusatzschlüssel ergänzen, und Consumer dürfen ein Bundle wegen unbekannter Schlüssel, unbekannter `type`-Werte, fehlender optionaler Felder oder gebrochener Querverweise **nicht** ablehnen.

**Eine Index-Datei trägt kein Frontmatter — mit genau einer Ausnahme.** Die `index.md` einer Bundle-Wurzel darf `okf_version: "0.2"` deklarieren, und sonst nichts. Die Ausnahme gilt dem *Schlüssel*, nicht dem Block: Ein zusätzliches `type:` oder ein Produzenten-Schlüssel parst weiterhin anstandslos und macht das Bundle trotzdem unkonform — die Sorte Bruch, die niemand bemerkt, bis ein fremder Consumer ablehnt. Alles, was taflux über ein Bundle festhalten will, steht deshalb in `.taflux.yaml`; das ist tafluxs eigene Datei und für die Konformität unsichtbar, weil sie keine `.md`-Datei ist. Dasselbe gilt für die reservierten `<name>.facts.yaml`.

**Bundle-Wurzel heisst «Verzeichnis mit Manifest», nicht «oberstes Verzeichnis».** Das Format nennt das Unterverzeichnis eines grösseren Repositoriums ausdrücklich als Verteilungsform. Eine `index.md` in einem gewöhnlichen Navigationsordner *innerhalb* eines Bundles trägt daher kein Frontmatter — und genau deshalb dürfen [Bundles nicht verschachteln](#bundles-verschachteln-nicht).

**Ausliefern ist Filtern, nicht Übersetzen.** Das Verzeichnis *ist* bereits ein konformes Bundle, und jede Datei trägt ihren Vertrauenszustand schon in den genormten Feldern: `verified` mit Akteur und Zeitpunkt, `status`, `stale_after` als absoluter Zeitpunkt. `git clone` war immer die Auslieferung — für den Raum, in dem das Repository liegt. Was das Haus verlässt, wird nur **gefiltert**: `taflux export --bundle <pfad> --space <raum> --out <ziel>` entfernt, was der Zielraum nicht sehen darf, und was stillgelegt ist, und rechnet die Faltung über den Rest neu.

1. Abschnitte mit `validity: retired` aus Text **und** `taflux.sections` entfernen.
2. Abschnitte, die im Zielraum nicht sichtbar sind, ebenso entfernen; eine abgelöste Fassung, deren Nachfolger dabei wegfällt, gleich mit.
3. Die Faltung über den Rest neu rechnen.
4. `taflux.omitted: { count, reasons }` ergänzen, wo etwas entfernt wurde.
5. Optional `--plain`: den `taflux:`-Block und `sources[].taflux` entfernen. Die OKF-Felder bleiben korrekt, weil sie vor dem Entfernen gerechnet wurden.

Ohne Filter — offener Raum, nichts stillgelegt — ist der Export byte-gleich mit dem Repository. Diese Gleichheit ist der Nachweis, dass das Repository nativ ist, und läuft als Test in der CI.

Drei Entscheidungen darin tragen:

- **Die Datei nimmt das schwächste Glied.** taflux regiert je Abschnitt, ein OKF-Konzept ist eine Datei. Ein Consumer liest die ganze Datei, also ist sie genau so vertrauenswürdig wie ihr schwächster Abschnitt. Optimistisch zusammenzufassen hiesse, einen bestätigten Absatz für vier ungelesene bürgen zu lassen — und zwar im System eines Dritten.
- **Der Akteur steht im Eintrag, vom ersten Moment an.** Jede menschliche Bestätigung trägt `human:<Kennung>` der Person, die bestätigt; ohne bekannte Person (angemeldet oder Einzelperson) lehnt der Server ab. Der Export braucht deshalb nichts mehr nachzutragen. Näheres unter [Wem eine Prüfung zugeschrieben wird](#wem-eine-prüfung-zugeschrieben-wird).
- **Erzeugung und Bestätigung bleiben getrennt.** `generated` nennt den Akteur und Zeitpunkt des letzten Schreibvorgangs und wird nie aus `verified` abgeleitet — wer etwas geschrieben hat, muss nicht der sein, der es bestätigt hat.

**Es ist ein Bauartefakt, kein gespeicherter Bestand.** Der Export wird gerechnet, wenn geliefert wird, und nie zurückcommittet; das Werkzeug weigert sich, in das Repositorium selbst zu schreiben, und jeder Export ist ein Ereignis im Audit-Protokoll. Damit entsteht keine zweite Historie, die denselben Inhalt für immer an einem zweiten Ort hält, und keine zum Bauzeitpunkt eingefrorene Berechtigung.

**Erzwingung auf der Producer-Seite als Commit-Gate.** Weil OKF *tolerante Konsumenten* vorschreibt, gehört «Erzwingen» an den Schreib-Übergang, nicht ins Retrieval. Zwei Stufen:

1. **OKF-Minimum (hart):** Kein valides Frontmatter oder kein `type` → kein Commit.
2. **Domänen-Schema (strenger):** `type` und `tags` müssen aus dem kuratierten Vokabular stammen. Das macht die Bundles strenger als OKF, aber weiterhin konform — OKF verbietet Strenge nicht.

**Ausgenommen von der zweiten Stufe sind zwei Pfade:** `_views/` und `schema/`. Sie enthalten kein Wissen — `_views/` ist im OKF für erzeugte Sammlungen reserviert; taflux erzeugt dort nichts, das Commit-Gate hält den Pfad frei; `schema/` führt die Vokabulare selbst und kann sich nicht gegen sie prüfen lassen. Der Domänen-Validator überspringt beide.

**Vom OKF-Minimum bleiben sie jedoch nicht ausgenommen.** Generator- und Schema-Dateien schreiben weiterhin valides Frontmatter mit den reservierten `type`-Werten `view` bzw. `schema`, die dafür im Vokabular stehen. Sonst wäre das Bundle in genau diesen Pfaden nicht mehr konform, und der CI-Lauf aus Meilenstein 2 würde es zu Recht melden — die Ausnahme betrifft die *Strenge*, nicht die *Konformität*.

**`generated.at` bedeutet «letzte sinnvolle Datei-Änderung»** und hat mit fachlicher Gültigkeit nichts zu tun. Gültigkeit lebt ausschliesslich in der Abschnittszeile (`validity`). Diese beiden nie vermischen. (In v0.1 hiess dieses Feld `timestamp`; wer ältere Bundles einliest, muss beide kennen — ebenso, dass Zitatlisten im Fliesstext durch `sources` im Frontmatter abgelöst wurden.)

### Die OKF-Abbildung

Der Standard führt seine Signale **je Konzept, also je Datei**; dieser Entwurf führt sie **je Abschnitt**. Aus dieser einen Differenz folgt fast alles Übrige. Die Abbildung ist deshalb ein Satz Regeln — jede davon so gewählt, dass ein fremder Consumer im Zweifel *weniger* Vertrauen ableitet, als gedeckt ist, nie mehr.

#### Nativ, ein Namensraum, jede Wahrheit einmal

- **OKF-Felder werden nativ und mit OKF-Bedeutung geschrieben**, nie umgedeutet: `type`, `title`, `description`, `tags`, `status`, `generated`, `verified`, `stale_after`, `sources`. Was dort steht, heisst für taflux dasselbe wie für jeden anderen Consumer.
- **Alles taflux-Eigene steht unter genau einem Schlüssel `taflux:`.** Keine Präfixe, keine weiteren Schlüssel auf oberster Ebene. Ein OKF-Consumer ignoriert ihn, wie der Standard es vorschreibt; ein taflux-fähiger liest dort den Zustand je Abschnitt.
- **Jede Wahrheit wird genau einmal gespeichert.** Primär sind die Abschnittszeilen, `sources`, `generated` und die beschreibenden Felder. `status`, `verified`, `stale_after` und `taflux.classification` sind aus den Abschnitten **abgeleitet** und stehen nur deshalb im Header, weil ein fremder Consumer sie dort sucht. Das Commit-Gate rechnet sie bei jedem Commit nach und lehnt jede Abweichung ab.

#### Vertrauen je Abschnitt: abgeleitet, nicht gespeichert

Ein Abschnitt trägt keine Vertrauens-Angabe, sondern seine Bestätigungen: `verified: [{ by, at, hash }]`. `hash` ist der SHA-256 über den normalisierten Abschnittstext zum Zeitpunkt der Bestätigung. Mit `B` als Hash des aktuellen Texts und `R` als Zeitpunkt einer Wiedereröffnung (`reopened.at`, sonst −∞) gilt:

| Abgeleitet | Regel |
| --- | --- |
| **bestätigt** | ein `human:`-Eintrag mit `hash = B` und `at > R` |
| **bestätigt, nicht diese Fassung** | nicht bestätigt, aber ein `human:`-Eintrag zu einem anderen Text |
| **unbestätigt** | sonst |
| OKF-Stufe | *human-reviewed* wenn bestätigt; *machine-confirmed* wenn ein `process:`-Eintrag mit `hash = B` und `at > R` existiert; sonst *unverified* |
| `last_reviewed` | spätestes `at` aller `human:`-Einträge, auch zu älterem Text — die Letztsichtung |
| `stale_after` | spätestes gültiges `at` plus Prüfintervall; fehlt, wenn es keines gibt |

Eine maschinelle Textänderung braucht deshalb niemand herabzustufen: Der Text ändert sich, `B` ändert sich, und die Bestätigung gilt nicht mehr für ihn. Die alte Bestätigung bleibt als Historie im Feld — «bestätigt, nicht diese Fassung» sagt dem Reviewer, dass ein erneutes Lesen genügt.

#### Die Faltung auf die Datei

Gefaltet wird über alle Abschnitte, die nicht stillgelegt sind.

| Feld | Regel | Warum so herum |
| --- | --- | --- |
| `status` | `deprecated`, wenn **alle** abgelöst sind; sonst `draft`, wenn **mindestens einer** nicht *human-reviewed* ist; sonst `stable` | Ein Dokument mit einem überholten Abschnitt ist nicht überholt — aber sehr wohl unvollständig geprüft, und genau das heisst `draft` |
| `verified` | Stufe der Datei = **niedrigste** Stufe ihrer Abschnitte (siehe unten) | Ein Consumer leitet aus der Datei nie eine höhere Stufe ab als die ihres schwächsten Abschnitts |
| `stale_after` | **frühestes** über die Abschnitte; weglassen, wenn keiner eines hat | Das schwächste Glied bestimmt die Frische |
| `taflux.classification` | **höchste** Stufe | Für Consumer, die die Datei am Stück lesen |

**`status` wird immer explizit geschrieben, nie weggelassen.** Fehlt das Feld, gilt im Standard `stable` — die Umkehrung der Vorgabe dieses Entwurfs, nach der Ungeprüftes nicht auslieferungsbereit ist. Ein weggelassenes Feld wäre ein Fail-open im Schreibpfad. Der Schlüssel `status` gehört ausschliesslich OKF; der Lebenszyklus eines Abschnitts ist die eigene Achse `validity` ([Achse 1](#achse-1--gültigkeit-validity)).

#### `verified`: drei Stufen, ehrlich ausgewiesen

Consumer leiten die Stufe aus den Akteuren ab: kein `verified` ⇒ *unverified*, ausschliesslich Nicht-`human:`-Akteure ⇒ *machine-confirmed*, ein `human:<id>` ⇒ *human-reviewed*. Die Datei schreibt deshalb genau die Einträge, die ihre tatsächliche Stufe tragen:

- ***human-reviewed*** — jeder Abschnitt ist von einem Menschen bestätigt: je beteiligtem `human:`-Akteur ein Eintrag mit dem **ältesten** gültigen Zeitpunkt, dazu je `process:`-Akteur einer.
- ***machine-confirmed*** — mindestens ein Abschnitt trägt nur eine maschinelle Prüfung: **nur** die `process:`-Einträge. Ein einziger `human:`-Eintrag in der Liste höbe die ganze Datei auf *human-reviewed* — für einen Abschnitt, den kein Mensch gesehen hat.
- ***unverified*** — mindestens ein Abschnitt ist ungeprüft: kein `verified`.

Das maschinelle **Erneuern** aus Meilenstein 6 hängt einen `process:taflux-renewal`-Eintrag mit dem aktuellen Hash an. Der menschliche Eintrag bleibt gültig, die Stufe bleibt *human-reviewed*, die Frist läuft weiter — und die Verlängerung ist dem Automaten zugeschrieben. Eine maschinelle Prüfung ohne menschliche Bestätigung (Meilenstein 6, `ai_review: validated`) ergibt ehrlich *machine-confirmed*.

#### `stale_after`: gerechnet, nie geraten

`stale_after` = spätester gültiger Bestätigungszeitpunkt plus Prüfintervall. Ein absolutes Datum statt einer relativen Lebensdauer hält die Veraltungsentscheidung einen simplen Datumsvergleich, unabhängig davon, wann gelesen wurde — dieselbe Begründung, aus der der Prüfzyklus fristgetrieben statt nutzungsgetrieben arbeitet.

Zwei Fälle, die bewusst so bleiben:

- **Ein Datum in der Vergangenheit ist richtig.** Der rollierende Zyklus hat eine Backlog-Obergrenze; ein Abschnitt kann überfällig sein, ohne wiedereröffnet worden zu sein. Er bleibt bestätigt, und das exportierte Datum sagt «überfällig, noch nicht geprüft». Das ist die Wahrheit und wird nicht weggerechnet.
- **Ohne Bestätigung entfällt es.** Importierte Abschnitte tragen keine Bestätigung, also ist `stale_after` nicht berechenbar und wird weggelassen; `status: draft` trägt die Warnung. Ein aus dem Importdatum gerechnetes Datum wäre genau die Bestätigungsbehauptung, die der Erschliessungslauf ausschliesst.

#### `sources`: Herkunft, Belege und eine Falle

Ein Eintrag verlangt nur `resource` — eine Adresse, ein bundle-relativer Pfad oder ein Mengenausdruck, dem ein Consumer nicht folgen kann. Optional kommen `id`, `title` sowie die Signale `author`, `usage_count` und `last_modified` hinzu. Abschnitte verweisen über `sources: [<id>]` auf die Einträge ihrer Datei. Was taflux selbst über eine Quelle wissen muss, steht im Eintrag unter `taflux:` — der Herkunftszeiger eines Imports (`doc`, `version`, `hash`; nie ein Dateipfad im Klartext) und bei einer Recherche `researched_at` und `query`, mit der URL in `resource`.

- **`last_modified` ist der Ausgabekanal des [Source Watchers](#der-source-watcher-fremdänderungen-als-prüfereignis).** Was Meilenstein 11 intern über Fassung und Hash feststellt, wird zusätzlich hier geschrieben. Damit sieht auch ein fremder Consumer, dass die Quelle sich bewegt hat — der Mechanismus wird zur portablen Aussage.
- **Belege je Aussage statt je Abschnitt.** Eine einzelne Behauptung wird über eine Markdown-Fussnote zugeordnet, deren Bezeichner ein `sources[].id` ist; aufgelöst wird über den passenden Eintrag, nicht über den Fussnotentext. Die Bezeichner sind schlüssel- statt positionsbasiert, weil ein Positionsindex beim Umsortieren still falsch zuordnet — und diese Dokumente werden von Agenten laufend umgeschrieben. Das verfeinert den Beleg an der Antwort.
- **Herkunft läuft über Verweise.** Zeigt ein `resource` auf ein anderes Konzept im Bundle, existiert die Ableitungskante bereits im Graphen, und ein Consumer darf in dessen eigene `sources` rekursieren. Die Kante `beruht auf` ist damit teilweise nach aussen tragbar.
- **Falle `usage_count`.** Das Signal misst die *Quelle*, nicht den Abschnitt — es zu schreiben ist unbedenklich. Es darf aber **nie in die Rangfolge des eigenen Retrievals einfliessen**; wertgewichteter Abruf über Nutzungshäufigkeit ist unter [Verworfene Ansätze](#verworfene-ansätze) begründet ausgeschlossen. Die Regel steht hier, weil die Versuchung genau an dieser Stelle entsteht.

#### Nachweisbar berechnete Werte: annehmen, nicht bauen

Der Standard kennt einen eigenen Konzepttyp für sanktionierte Berechnungen — er speichert den Vertrag und die Prüfmethode und führt selbst nichts aus. Für diesen Entwurf ist das als **Wissensträger** brauchbar: «so berechnen wir den Deckungsbeitrag» ist genau die Sorte verbindlicher Hausregel, die kuratiert gehört. Solche Konzepte werden deshalb gelesen, gespeichert und ausgeliefert wie jedes andere Wissen.

Die zugehörige Maschinerie wird nicht gebaut. Der Standard unterscheidet ausdrücklich: `verified` bestätigt, dass die *Definition* noch zur Richtlinie passt — dokumentweit, langsam, im Bundle gespeichert; die Attestierung bestätigt, dass ein einzelner *Lauf* den Wert auf dem vorgesehenen Weg erzeugt hat — pro Aufruf, zur Laufzeit, nicht im Bundle. Das erste ist die Aufgabe dieses Systems, das zweite die des ausführenden Werkzeugs. Hinzu kommt, dass Laufzeitprotokoll, Quittungsformate und Attester-Schnittstelle im Standard auf eine spätere Fassung verschoben sind — darauf jetzt zu bauen hiesse, auf eine offene Stelle zu bauen.

#### Der Bundle-Export ist eine Auslieferung

Zu unterscheiden sind zwei Dinge, die leicht durcheinandergeraten:

- **Ein Bundle im Repository \*ist\* ein OKF-Bundle.** Es liegt vollständig und ungefiltert im Vertrauensraum des Kunden, jede Datei trägt ihre Faltung über alle ihre Abschnitte, und es ist die Wahrheit.

> **Nachtrag.** Dieser Punkt hiess ursprünglich «Das Repository *ist* ein OKF-Bundle». Das ist zurückgenommen: Das Repository ist ein **Behälter**, ein Bundle liegt unter `bundles/<firma>/`. OKF §3 kennt ein Bundle als Unterverzeichnis eines Repositorys, sein Referenzbundle liegt bei `bundles/acme_retail/` unter einem Behälter, der selbst keiner ist — und da Bundles nicht schachteln, kann ein Repo, das selbst Bundle ist, kein zweites enthalten. Behälter dürfen dagegen beliebig tief schachteln. Am Export ändert das nichts: Was das Haus verlässt, war immer ein Bundle und nie «das Repo».
- **Ein OKF-Bundle-Export** ist eine abgeleitete Kopie, die diesen Raum verlässt — an ein Fremdsystem des Kunden, an einen Partner, an einen Consumer. Das ist eine **Auslieferung** und unterliegt damit demselben [Vertraulichkeits-Routing](#vertraulichkeits-routing) wie jede Antwort.

Daraus folgt: **Es gibt keinen kanonischen Export, sondern einen je Vertrauensraum.** Die Faltung wird nach dem Filtern über die in diesem Raum *sichtbaren* Abschnitte neu gerechnet, nie über alle. Andernfalls trüge ein Export in einen Cloud-Kontext entweder vertraulichen Inhalt oder verriete über sein Aggregat dessen Existenz — beides genau das, was [USP 2](#die-fünf-usps) ausschliesst.

Zwei Konsequenzen, die zum Mechanismus gehören:

- **Die Auslassung wird mitexportiert.** `taflux.omitted: { count, reasons }` nennt Zahl und Grund der in dieser Sicht ausgelassenen Abschnitte — dieselbe Regel wie bei der [sichtbaren Auslassung](#die-fünf-usps) im Retrieval, nur für den Dateipfad statt für die Antwort.
- **Der Export läuft durch denselben Audit-Pfad.** Wer wann welches Bundle in welchen Vertrauensraum exportiert hat, ist ein protokolliertes Ereignis wie jede Modellwahl.

**Anschluss an das entstehende Governance-Profil.** Wo es ohne Schmerzen geht, werden die Feldnamen an das OKF-Profil von data-olympus angeglichen — `id`, `supersedes`/`superseded_by`; ihren Lebenszyklus führt taflux als `validity`, weil der Schlüssel `status` OKF gehört. Dabei ist zu beachten, dass dieses Profil aus der v0.1-Zeit stammt: Wer es einliest, bildet `timestamp` auf `generated.at` ab und Zitatlisten im Fliesstext auf `sources`. Das kostet nichts und erweitert USP 5 um konkrete Anschlussfähigkeit: Bundles sind dann nicht nur OKF-konform, sondern auch für dessen Werkzeuge lesbar, und bei einem Kunden, der bereits so arbeitet, kann dieses System als Aufsatz statt als Ersatz auftreten. Die Abweichung bleibt dort, wo sie inhaltlich begründet ist — sechs Achsen pro *Abschnitt* im `taflux:`-Namensraum statt einiger Felder pro Dokument. Der `tier`-Gedanke stammt ohnehin aus ihrem Profil.

*Vorbehalt bewusst akzeptiert:* OKF ist ein Entwurf in Version 0.2 (der Text liegt angepinnt unter [`okf/okf-v0.2.md`](okf/okf-v0.2.md)); künftige Major-Versionen dürfen Pflichtfelder und Reserved-Filenames ändern. Anpassungen am Commit-Gate sind dann nachzuziehen — ein kalkulierter, überschaubarer Wartungsposten.

### Stabile Abschnitts-IDs

Jede Überschrift trägt eine stabile ID (`{#sec-b1e8d4}`), serverseitig vergeben. Sie sind die Klammer zwischen Prosa und Abschnittszeile im Header, das Ziel aller Referenzen und die Adresse jeder MCP-Operation.

**Sie werden von Anfang an vergeben, nicht später nachgerüstet.** Nachrüsten bräche jede bestehende Referenz. Adressiert wird immer über `(file, section_id)`, nie über Position oder Überschriftentext — beides ist instabil.

### Die sechs Achsen

Jeder Abschnitt trägt sechs **getrennte** Angaben. Sie werden nie vermischt, weil sie sechs verschiedene Fragen beantworten:

- **Achse 0 — Vertraulichkeit** (`classification`): *Wer darf das sehen, und darf es in die Cloud?* Steuert die Index-Zugehörigkeit.
- **Achse 1 — Gültigkeit** (`validity`): *Gilt das noch?* Steuert das Retrieval.
- **Achse 2 — Aufbewahrungszweck** (`retention`): *Warum heben wir es auf, obwohl es nicht mehr gilt?* Nur wenn `validity` ≠ `current`.
- **Achse 3 — Vertrauensgrad** (abgeleitet): *Hat ein Mensch genau diesen Text bestätigt?* Steuert die Präsentation.
- **Achse 4 — Verbindlichkeit** (`tier`): *Muss man sich daran halten?* Steuert Rangfolge und Tonfall der Antwort.
- **Achse 5 — Pflegezuständigkeit** (`curation`): *Wer pflegt das künftig?* Steuert, was ohne menschlichen Entscheid geschehen darf.

**Die letzte Achse fällt aus der Reihe, und das ist Absicht.** Die Achsen 0 bis 4 beschreiben den Ist-Zustand eines Abschnitts; Achse 5 beschreibt seine künftige Behandlung. Dieser Wechsel der Zeitrichtung ist genau der Grund, warum sie nicht im Vertrauensgrad aufgeht — «wer hat eingestanden?» und «wer pflegt künftig?» sind verschiedene Fragen —, und er ist am Listenende besser sichtbar als in der Mitte.

**Wer setzt was.** Die KI setzt beim Anlegen eines neuen Abschnitts die Achsen 0, 1 und 4 — Vertraulichkeit, Gültigkeit, Verbindlichkeit — und schreibt keine Bestätigung — Achse 3 ist damit unbestätigt, bis ein Mensch bestätigt. Achse 2 entfällt, weil neu Angelegtes immer `current` ist und der Aufbewahrungszweck dort verboten ist. Achse 5 entfällt ebenfalls: Sie steht bis zur ersten menschlichen Prüfung auf `human_only` und ist der KI in jeder Richtung verwehrt. Ein Reviewer prüft, bestätigt, korrigiert und pflegt dabei auch die *verbundenen* Abschnitte: Was durch das neue Wissen überholt ist, wird von ihm auf `superseded` gesetzt und verknüpft. So bleibt das Firmenwissen aktuell und in sich konsistent.

Drei Dinge bleiben der KI verwehrt:

- **Bestätigen.** Ein `human:`-Eintrag in `verified` entsteht ausschliesslich im app-only Bestätigungspfad; das Commit-Gate lehnt jeden anderen Weg ab. Das ist der Kern des Verfahrens.
- **Bestehendes umdeuten.** Einen bereits existierenden Abschnitt auf `superseded` oder `retired` zu setzen oder seine Klassifizierung herabzustufen darf die KI nur *vorschlagen*. Dort verschwindet geltendes Wissen aus dem Retrieval bzw. wandert Geschütztes in Cloud-Reichweite — beides sind Entscheidungen, keine Entwürfe. Was Achse 5 an dieser Regel ändert und was nicht, steht bei der [maschinellen Pflege](#maschinelle-pflege-erneuern-und-fortschreiben).
- **Sich selbst Spielraum verschaffen.** Achse 5 in Richtung Autonomie zu bewegen, ist ihr verwehrt; in Richtung `human_only` darf sie jederzeit. Dasselbe gilt für alles, woraus sich Autonomie ableitet.

Höherstufungen der Vertraulichkeit darf die KI dagegen jederzeit auch an Bestehendem vornehmen: Sie sind restriktiv und damit unkritisch.

#### Vorgaben werden übernommen, nicht vererbt

Vorgabewerte gibt es auf drei Ebenen — **Bundle** (etwa `owner`, das Prüfintervall-Regime, der `confidential`-Cloud-Schalter), **Datei** (`taflux.defaults`) und **`type`** im Vokabular. Sie sind Vorschläge beim Anlegen, keine Regeln beim Lesen:

- **Vertraulichkeit, Verbindlichkeit und Pflegezuständigkeit stehen an jedem Abschnitt ausgeschrieben.** Beim Anlegen werden sie übernommen — die Stufe vom Abschnitt, neben dem der neue entsteht, sonst von der vertraulichsten Stufe der Datei, sonst `internal`; `tier` aus der `type`-Vorgabe. Danach gilt der Wert am Abschnitt und nichts anderes. Ein Agent darf beim Anlegen höher einstufen, nie niedriger.
- **`taflux.defaults` enthält nur, was keine Sicherheitsangabe ist:** `owner` (wer für den Inhalt zuständig ist), `review_interval` (wie lange eine Bestätigung gilt, z.B. `3M`) und die Obergrenze `curation_cap` (wie weit Maschinen pflegen dürfen). Sie gelten für jeden Abschnitt der Datei ohne eigenen Wert; gelesen wird in der Reihenfolge Abschnitt → Datei → Typ im Vokabular. Gesetzt werden sie nur von einem Menschen, mit `set_file_defaults` oder im Editor unter «Datei…» (bis 2026-11-13 «Vorgaben…») neben dem Dateipfad.
- **Der Titel einer Notiz** (OKF `title` im Kopf) benennt das ganze Dokument, nicht seinen ersten Abschnitt (*seit 2026-11-13*). Vorher übernahm der Server beim Anlegen einer Datei die erste Überschrift als Titel, und die Seite sagte es zweimal («Stand» über «Stand»). Jetzt: Legt `create_section` eine neue Datei an, muss `note_title` angegeben sein (leerer Text = kein Titel); fehlt es, lehnt der Server ab (`note_title_required`). Geändert oder entfernt wird der Titel mit `set_note_title` (Mensch und Agent, wie `set_heading`) oder im Editor im Fenster «Datei…». Ein Titel gleich der ersten Überschrift (ohne Gross-/Kleinschreibung und Leerraum) wird auf keinem dieser Wege gespeichert; die Antwort sagt es. Eine Zeile, höchstens 200 Zeichen. Der Titel hat keine eigene Vertraulichkeitsstufe: Er steht überall, wo die Notiz aufgeführt ist, auch für Leser, die nicht jeden Abschnitt sehen; die Werkzeugbeschreibungen warnen davor. Ohne Titel zeigt der Editor «ohne Titel» (im Kopf und in den Gruppenköpfen der Listen, dort mit dem Dateinamen). Offen: `import_note` übernimmt den Titel der Quelle unverändert, auch wenn er der ersten Überschrift gleicht; bestehende Dateien mit übernommenem Titel werden nicht bereinigt (todo.md, N). Ein kürzeres Intervall legt bestätigte Abschnitte früher wieder vor; eine Obergrenze unter der Pflege eines Abschnitts wird abgelehnt, mit Nennung der Abschnitte.
- **Eine Bestätigung gilt immer genau einem Abschnitt.** Es gibt weder eine Datei- noch eine Bundle-Bestätigung — eine dateiweite Bestätigung wäre exakt die Sammelbestätigung, die aus gutem Grund ausgeschlossen ist.

Weil nichts vererbt wird, gibt es keine Operation, die mit einem einzigen Wert still viele Abschnitte umstuft: Wer eine Stufe ändert, ändert sie an einem Abschnitt, und `grep` findet jeden Abschnitt einer Stufe ohne Auswertung von Vorgaben.

**Achse 5 kennt Vorgaben, aber nur als Deckel.** Im Vokabular steht je `type`, wie viel Pflegezuständigkeit ein Abschnitt dieser Art höchstens erreichen darf; `taflux.defaults.curation_cap` kann denselben Deckel weiter senken, es gilt der strengere. Der Ist-Wert wird immer am einzelnen Abschnitt gesetzt: Eine dateiweite Freigabe an eine Automatik wäre eine Sammelentscheidung.

**Aggregation nach oben.** Wo ein Konsument eine *ganze Datei* am Stück liest — OKF-Export, Fremdwerkzeug, Dateivorschau —, gilt sie als so vertraulich wie ihr vertraulichster Abschnitt; der Header führt diese Stufe als `taflux.classification`. Der Cloud-Index kennt diesen Fall nicht, weil er abschnittsweise gebaut wird; für alles, was Dateien ungeteilt ausliefert, ist das Maximum die verbindliche Regel.

#### Achse 0 — Vertraulichkeit (`classification`)

Genau ein Wert pro Abschnitt. Pflichtfeld.

| Wert           | Bedeutung                                          | Cloud-Index    |
| -------------- | -------------------------------------------------- | -------------- |
| `public`       | Unbedenklich, auch extern zeigbar                  | ja             |
| `internal`     | Firmenintern, unkritisch                           | ja             |
| `confidential` | Sensibel, aber cloud-tauglich nach Kundenentscheid | konfigurierbar |
| `secret`       | Darf das Haus nie verlassen                        | **nie**        |

Ob `confidential` in den Cloud-Index aufgenommen wird, ist **ein Schalter pro Bundle**, gesetzt im Einrichtungsgespräch und ausgewertet beim Index-Bau. Er ist bewusst nicht pro Abschnitt konfigurierbar: Eine Vertraulichkeitsstufe, deren Cloud-Verhalten von Abschnitt zu Abschnitt schwankt, wäre für den Kunden nicht mehr überschaubar — wer einzelne Abschnitte anders behandeln will, stuft sie auf `secret` oder `internal` um. Der Vorgabewert ist **nein**.

**Fail-closed, dreifach.** Ein Abschnitt kommt nur dann in den Cloud-Index, wenn alles gilt:

1. Seine Klassifizierung ist vorhanden und auflösbar, der Raum erlaubt sie, und keine Anhebung ist offen — sonst gilt er als `secret`.
2. **Ein Mensch hat seine Klassifizierung gesehen** — `classification_confirmed_at` ist gesetzt. Solange das Feld leer ist, wird der Abschnitt beim Cloud-Index-Bau wie `secret` behandelt.
3. **Ein Mensch hat genau diesen Text gesehen, und er ist nicht wiedereröffnet** — es gibt einen `human:`-Eintrag mit dem Hash des aktuellen Texts, und die OKF-Stufe des Abschnitts ist nicht *unverified* ([Die OKF-Abbildung](#vertrauen-je-abschnitt-abgeleitet-nicht-gespeichert)).

Die beiden Felder hinter Bedingung 2 und 3 sehen ähnlich aus und beantworten verschiedene Fragen. `classification_confirmed_at` ist ein **Sicherheitstor** — steht die Stufe, an der alles hängt, auf einem menschlichen Urteil? Es entsteht ausschliesslich durch einen menschlichen Akt: beim Bestätigen, wenn die Person die Stufe gesehen hat, oder wenn sie die Stufe selbst setzt; eine Stufenänderung durch einen Menschen **erneuert** es, denn der alte Stempel bezeugte eine Stufe, die es nicht mehr gibt. Ein Agent kann es weder setzen noch leeren, weil er die Stufe gar nicht herabsetzen darf. Die Einträge in `verified` dagegen sind eine **Frischeuhr** — wann hat zuletzt jemand ausdrücklich für diesen Text eingestanden, damit still veraltendes Wissen wieder vorgelegt wird? Ein Feld für beides hiesse, eine Sicherheitsentscheidung an einen Prüfrhythmus zu binden.

Bedingung 2 schützt vor **ungeprüfter Einstufung**: Weil die KI die Klassifizierung setzt, hinge der `secret`-Schutz sonst an einem ungeprüften Modellurteil — ein zu niedrig eingestufter Abschnitt wäre sofort im Cloud-Index, bevor je ein Mensch draufgeschaut hat. Bedingung 3 schützt vor **ungelesenem und veraltetem Inhalt** und hält das Prüfintervall als Drossel wirksam: Ein wiedereröffneter Abschnitt fällt heraus, bis ihn wieder jemand ansieht.

Beide sind nicht optional, und sie tragen zusammen USP 2. Es gilt: **Unbestätigt heisst lokal** — und **ungepflegt heisst lokal**.

**Was die maschinelle Pflege daran ändert, und was nicht.** Das *Erneuern* hält Bedingung 3 offen: Bei unverändertem Text hängt es einen `process:`-Eintrag an, der menschliche Eintrag zum selben Text bleibt gültig, und das Leck-Risiko ist unverändert. Bedingung 2 lässt sich so nie erfüllen. Und eine maschinelle *Textänderung* ändert den Hash: Der menschliche Eintrag gilt dem alten Text, Bedingung 3 fällt, und **der Abschnitt verlässt den Cloud-Index von selbst, bis ein Mensch ihn wieder gesehen hat.** Eine maschinelle Prüfung ohne menschlichen Eintrag ergibt *machine-confirmed* und bleibt lokal.

Der Effekt ist sauber und für den Beitragenden angenehm — neues Wissen ist ab Sekunde eins über das lokale Modell voll nutzbar, wandert aber erst nach dem Review in Cloud-Reichweite. Der Review bekommt damit einen greifbaren Zweck über die Qualitätssicherung hinaus: **Er ist es, der Wissen cloud-fähig macht.**

Der Cloud-Index darf niemals vor der Klassifizierung gebaut werden.

**Herabstufen ist ein bewusster Akt.** Ein Wechsel zu einer niedrigeren Klasse wird protokolliert und nie von der KI vorgenommen — sie darf ihn nur vorschlagen. Höherstufung darf sie selbst setzen.

Diese Achse wird bereits im MVP eingeführt, obwohl das Routing erst später scharf geschaltet wird: Klassifizierung ist billig einzuführen und teuer nachzurüsten.

#### Achse 1 — Gültigkeit (`validity`)

Genau ein Wert. Pflichtfeld.

| Wert         | Bedeutung                                                    | Nachfolger nötig?        |
| ------------ | ------------------------------------------------------------ | ------------------------ |
| `current`    | Gilt, ist der aktuelle Stand                                 | nein                     |
| `superseded` | Abgelöst durch einen **benannten** Nachfolger. Ersetzt, nicht abgeschafft | **ja** (`superseded_by`) |
| `retired`    | Ausser Dienst, **ohne** Nachfolger. Die Sache selbst gibt es nicht mehr | nein                     |

**Abgrenzung:** «Timeout 30s → 60s» ist `superseded` (60s ist der Nachfolger). «Feature X ersatzlos entfernt» ist `retired`.

**Es gibt bewusst keinen `draft`-Status.** «Entwurf, noch nicht in Kraft» wäre eine Verwechslungsquelle zwischen «gilt noch nicht» (Gültigkeit) und «noch nicht geprüft» (Vertrauen). Ungeprüftes ist ein Abschnitt ohne gültige Bestätigung (Achse 3); der Schlüssel `status` gehört ausschliesslich OKF und trägt dort die Faltung. Ein geplanter Zukunftszustand wird über ein `valid_from` in der Zukunft ausgedrückt.

**Abgrenzung zur Löschung:** `retired` heisst *aufbewahrt, gilt nicht mehr*. Löschen heisst *aus der aktuellen Version entfernt* (siehe [Abgrenzung](#löschen-heisst-aus-der-aktuellen-version-entfernen)). Nie vermischen.

#### Achse 2 — Aufbewahrungszweck (`retention`)

Genau ein Wert. **Nur** gesetzt, wenn `validity` ≠ `current`; bei `current` leer.

| Wert        | Bedeutung                                              | Sichtbar bei              |
| ----------- | ------------------------------------------------------ | ------------------------- |
| `lesson`    | Bewusst aufbewahrt als Lehre. «So gemacht, war falsch» | «Welche Fehler …?»-Fragen |
| `history`   | Reine Nachvollziehbarkeit, ohne Wertung                | Audit-/Verlaufskontext    |
| `reference` | Bleibt als Vergleichs-/Kontextwert nützlich            | Vergleichsfragen          |

Der reine «gilt nicht mehr, darf irgendwann weg»-Fall braucht keinen Wert: `retired` ohne `retention` ist Kandidat für spätere Entfernung.

#### Achse 3 — Vertrauensgrad (abgeleitet)

**Diese Achse wird nicht gespeichert, sondern abgeleitet** — aus den Bestätigungen des Abschnitts (`verified`: Akteur, Zeitpunkt, Text-Hash) und einer allfälligen Wiedereröffnung (`reopened`). «Vertrauen» bleibt Begriff in Oberfläche und Konzept; ein Feld dafür gibt es nicht, und deshalb kann es auch niemand setzen. Die Regeln stehen unter [Vertrauen je Abschnitt](#vertrauen-je-abschnitt-abgeleitet-nicht-gespeichert).

| Wert | Bedeutung | Im Retrieval |
| --- | --- | --- |
| **unbestätigt** | Kein Mensch hat diesen Text bestätigt, oder er ist seit der letzten Bestätigung wiedereröffnet. Nutzbar | permissiv: mit Markierung; strict: unterdrückt |
| **bestätigt, nicht diese Fassung** | Ein Mensch hat eine frühere Fassung bestätigt; der Text hat sich seither geändert. Nutzbar | permissiv: mit Markierung; strict: unterdrückt |
| **bestätigt** | Ein Mensch hat genau diesen Text bestätigt, und nichts hat ihn seither wiedereröffnet | als gesicherte Wahrheit |

**Herabstufen heisst wiedereröffnen.** Der rollierende Prüfzyklus, der Source Watcher, die Prüf-Kaskade und der Veraltungshinweis setzen `reopened: { at, reason }` mit `reason ∈ interval | source | neighbor | hint | edge | heading`. Ein Mensch kann einen bestätigten Abschnitt ausserdem erneut prüfen lassen — `reason: request`, dann steht auch `by: human:<Kennung der Person>` dabei. Das ist ein Commit — die Herabstufung bleibt ein sichtbares Ereignis —, und eine Bestätigung zählt danach nur, wenn sie jünger ist. Die Bestätigungen selbst bleiben stehen: Sie sind Historie und zeigen dem Reviewer, wer den Abschnitt zuletzt gesehen hat.

**Eine Textänderung braucht keine Herabstufung.** Ändert sich der Text, ändert sich sein Hash, und keine bestehende Bestätigung gilt für ihn. Daraus entsteht der mittlere Wert, der dem Reviewer sagt, dass ein erneutes Lesen genügt, statt eines neuen Urteils.

**Diese Achse gilt ab Meilenstein 9 auf einer zweiten Granularität**, dem einzelnen Fakt. Dort kennt sie zusätzlich `blocked` — «wartet auf Freigabe eines noch nicht scharfen Vokabel-Werts», nie ausgeliefert. Auf Abschnittsebene gibt es diesen Wert nicht.

**Warum Abschnitt und Fakt getrennt geführt werden, ohne Ableitung.** Naheliegend wäre: «ein Abschnitt ist bestätigt, wenn alle seine Fakten es sind.» Das vermischt aber zwei verschiedene Zusicherungen — «ich habe *diese Prosa* gelesen und stehe dafür ein» gegenüber «ich habe *diese Extraktion* geprüft, das Tripel gibt die Prosa korrekt wieder». Das Zweite ist ein Urteil über die Arbeit des Extraktors, nicht über den Inhalt. Bei einer Ableitung könnte eine schlampige Extraktion geprüfte Prosa nachträglich entwerten und im strict-Modus aus dem Retrieval kippen — der falsche Fehlerfall.

Getrennt geführt lösen sich alle Grenzfälle von selbst:

- **Keine Fakten vorhanden** (im MVP durchgehend, später bei reinen Nuance-Abschnitten): Der Vertrauensgrad des Abschnitts steht allein. Kein Sonderfall.
- **Fakten `blocked`:** berührt den Abschnitt nicht. `blocked` ist ein *technischer Übergangszustand*, kein Vertrauensurteil — ein hängender Vokabel-Vorschlag darf geprüfte Prosa nicht aus dem strict-Retrieval kippen.
- **Strict-Retrieval:** liefert Prosa nur, wenn der Abschnitt bestätigt ist, und Fakten nur, wenn der Fakt bestätigt ist. Jede Ebene filtert sich selbst.

**Vertrauen ist eine Aussage über Inhalt, nicht über Zustandsfelder.** Die Frage «kann man Gültigkeit oder Aufbewahrungszweck schon bestätigen, bevor die Fakten geprüft sind?» stellt sich nicht: `classification`, `validity` und `retention` werden zwar von der KI vorgeschlagen, sind aber genau das, was der Mensch beim Bestätigen mit ansieht — die Bestätigung ist die Aussage über sie mit.

#### Achse 4 — Verbindlichkeit (`tier`)

Genau ein Wert pro Abschnitt. Pflichtfeld, aber mit Vorgabewert.

| Wert            | Bedeutung                                                    | Wie der Agent es behandelt                        |
| --------------- | ------------------------------------------------------------ | ------------------------------------------------- |
| `binding`       | Verbindlicher Standard. Abweichung ist ein Verstoss.         | als Vorgabe, nicht als Option                     |
| `recommended`   | Empfehlung. Abweichung möglich, sollte begründet sein.       | als Rat, mit Hinweis auf den Empfehlungscharakter |
| `informational` | Beschreibt, schreibt nicht vor: Kontext, Hintergrund, Begriffsklärung. | als Information                                   |

**Warum das eine eigene Achse rechtfertigt.** Sie beantwortet eine Frage, die keine der anderen stellt, und ist zu allen orthogonal: Es gibt überholte verbindliche Standards (`superseded` + `binding`) ebenso wie geltende blosse Hintergrundinformation (`current` + `informational`). Der praktische Anlass ist aber ein anderer und wiegt schwerer: **Ein Modell behandelt eine Vorgabe von sich aus wie einen freundlichen Hinweis.** Ohne eine Verbindlichkeitsangabe bekommt der Agent «wir verwenden Bibliothek X» und «Bibliothek X ist eine gängige Wahl» in derselben Form geliefert und macht daraus dieselbe unverbindliche Auskunft. Genau diese Beobachtung nennen auch andere Projekte dieser Kategorie als Hauptmotiv für ein solches Feld.

**Zwei Wirkungen:**

- **Rangfolge.** `tier` geht als Faktor in die Trefferbewertung ein (siehe [Gewichtung](#gewichtung-rrf-statt-fester-score-formel)): Bei ähnlich guter Passung steht der verbindliche Standard vor der Hintergrundinformation.
- **Tonfall.** Der Agent gibt einen `binding`-Abschnitt als geltende Vorgabe wieder, nicht als eine von mehreren Möglichkeiten. Das ist die eigentliche Wirkung — sie kostet nichts und verändert die Nützlichkeit der Antwort erheblich.

**Vorgabewert pro `type`.** Damit die Angabe keine zusätzliche Pflegelast erzeugt, steht im Vokabular je `type` ein Standardwert (etwa: `guideline` und `code-convention` verbindlich, `concept` und `faq` informativ, `styleguide` empfohlen). Die KI übernimmt ihn und weicht nur ab, wenn der Text es nahelegt; der Reviewer nickt meist nur ab.

**Die Werte selbst stehen nicht im Vokabular**, sondern hier im Format. Der Unterschied zu `type` und `tag`: Jene wachsen und brauchen deshalb eine Vorschlags- und Freigabewarteschlange; die drei Verbindlichkeitsstufen sind geschlossen und wachsen nie — wie `validity` und `classification` auch.

**KI-gesetzt, wie die anderen Schreibachsen.** Das ist die risikoärmste der sechs: Eine falsche Klassifizierung kann Vertrauliches in die Cloud tragen, ein falscher Status lässt geltendes Wissen aus dem Retrieval verschwinden, eine falsche Pflegezuständigkeit gibt Wissen aus der Hand — ein falscher `tier` verschiebt lediglich eine Rangfolge und einen Tonfall. Der Schaden ist schlechtere Relevanz, nicht Verlust oder Leck, und der Reviewer korrigiert ihn im normalen Durchgang.

**Das bleibt nur richtig, solange `tier` keine Zuständigkeit steuert.** Es liegt nahe, die Verbindlichkeit als Regler für die maschinelle Pflege zu verwenden — «Hintergrundwissen darf automatisch fortgeschrieben werden, Vorgaben nicht». Genau das ist der Grund, warum Achse 5 eigenständig ist: Ein `tier`, der über Zuständigkeit entscheidet, wäre keine risikoarme Angabe mehr, sondern eine Sicherheitsangabe in der Hand desjenigen, der sie selbst setzt. `tier` bedeutet Verbindlichkeit und nichts sonst; es fliesst in die Pflege nur als **Vorsicht** ein, nie als Erlaubnis (siehe [maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben)).

**Kein Automatismus bei Konflikten.** Ab Meilenstein 9 wird `tier` bei einem Faktenkonflikt *angezeigt* — «hier steht ein verbindlicher Standard gegen eine Empfehlung» —, aber nicht zur automatischen Auflösung verwendet. Verbindlichkeit sagt aus, wie ernst eine Aussage zu nehmen ist, nicht welche von zweien stimmt.

#### Achse 5 — Pflegezuständigkeit (`curation`)

Genau ein Wert pro Abschnitt. Pflichtfeld, Vorgabewert `human_only`.

| Wert             | Bedeutung                                                    |
| ---------------- | ------------------------------------------------------------ |
| `human_only`     | Jede Änderung ist ein menschlicher Akt. Sperrt zusätzlich als Abhängigkeit. |
| `human_on_doubt` | Automatische Änderungen sind im gesetzten Rahmen zulässig; bei Wirkverdacht wird eskaliert. |
| `ai_curated`     | Die Pflege läuft eigenständig; gemeldet werden nur Konflikte. |

**Warum das eine eigene Achse rechtfertigt.** Die Frage «wer pflegt das künftig?» stellt keine der anderen fünf, und sie ist zu allen orthogonal: Es gibt bestätigtes Wissen, das getrost automatisch aktuell gehalten werden darf, und ungeprüftes, das niemand ausser einem Menschen anfassen sollte. Sie ist ausserdem älter als jede Automatisierung — «diesen Abschnitt ändert nur die Rechtsabteilung» ist eine Zuständigkeitsaussage, die in jeder Wissensbasis Sinn ergibt.

**Der entscheidende Unterschied zum Vertrauensgrad ist die Zeitrichtung.** Der Vertrauensgrad blickt zurück: *Wer hat eingestanden, und wann?* Achse 5 blickt nach vorn: *Wer pflegt es weiter?* Die zweite aus der ersten abzuleiten wäre naheliegend und falsch — es hiesse, dass jede menschliche Bestätigung die maschinelle Zuständigkeit verkleinert und damit ausgerechnet Pflegefleiss bestraft. Getrennt geführt entscheidet der Mensch bewusst, wo seine Zuständigkeit endet, statt sie beiläufig auszudehnen.

**Der Mensch setzt sie, und zwar bei der ersten Prüfung.** Vorher steht sie auf `human_only`; ein Abschnitt, den nie jemand angesehen hat, ist niemals maschinell verwaltbar. Das schliesst den einzigen Weg, auf dem sich eine KI selbst Zuständigkeit verschaffen könnte: Sie wählt `type` und `tier` beim Anlegen selbst, aber beides kauft ihr nichts, weil die Zuständigkeit an einem Feld hängt, das sie nicht setzen darf, und an einer Prüfung, die sie nicht vornehmen kann.

**Verschärfen darf jeder, abschwächen nur der Mensch** — dieselbe Asymmetrie wie bei der Vertraulichkeit. In Richtung `human_only` ist der Wechsel jederzeit automatisch erlaubt; in Richtung Autonomie nie, auch nicht vorschlagsweise umgesetzt. Der Wechsel wird protokolliert.

**Der Deckel steht im Vokabular je `type`**, neben Prüfintervall und `tier`-Vorgabe: Wie viel Zuständigkeit ein Abschnitt dieser Art überhaupt erreichen darf (etwa `policy` keine, `guideline` begrenzt, `faq` und `concept` weitgehend). Weil `type`-Werte die Freigabe-Warteschlange durchlaufen, ist damit auch der Deckel menschlich freigegeben. Der Deckel begrenzt, der Review setzt.

**Ab wann sie wirkt.** Die Achse wird im MVP eingeführt, die maschinelle Pflege selbst kommt erst mit [Meilenstein 6](#meilenstein-6--maschinelle-pflege). Das ist bewusst so, aus demselben Grund wie bei der Klassifizierung: Das Feld ist jetzt billig und später teuer, und weil es beim Review gesetzt wird, wäre eine Nachrüstung gleichbedeutend damit, den ganzen bis dahin bestätigten Bestand noch einmal anzusehen. Bis Meilenstein 6 sind `human_on_doubt` und `ai_curated` erlaubte, aber wirkungslose Werte — ein Reviewer kann seine Absicht festhalten, ohne dass etwas geschieht. Der Editor weist das aus, damit die Einstellung nicht für eine bereits laufende Automatik gehalten wird.

#### Die Achsen sind orthogonal

Jede Kombination ist möglich und sinnvoll: `current` + `confirmed` ist die volle Wahrheit; `current` + `unconfirmed` gilt vermutlich, ist aber ungeprüft und wird markiert ausgeliefert; `superseded` + `confirmed` ist eine sauber bestätigte Ablösung; `superseded` + `unconfirmed` eine vorgeschlagene, noch nicht bestätigte. Die Verbindlichkeit läuft quer zu allen: Ein überholter verbindlicher Standard und eine geltende Hintergrundnotiz sind beide gewöhnliche Fälle.

Auch die Pflegezuständigkeit läuft quer: `confirmed` + `ai_curated` ist menschlich verantwortetes Wissen, dessen Aktualität automatisch gehütet wird; `unconfirmed` + `human_only` ist ein ungeprüfter Entwurf, den ausdrücklich niemand ausser einem Menschen anfassen soll. Beides sind gewöhnliche Fälle, keine Widersprüche.

### Der Retrieval-Modus-Schalter

Weil Vertrauen eine eigene Achse ist, wird der scheinbare Zielkonflikt zwischen «alles fliesst» (Alltag) und «nur Geprüftes» (Audit) zu einer Einstellung:

| Modus         | Liefert                                | Für                                    |
| ------------- | -------------------------------------- | -------------------------------------- |
| **permissiv** | bestätigt + markiert Unbestätigtes     | Alltag — nichts hält auf               |
| **strict**    | nur bestätigt (in dieser Fassung)      | Compliance, Audit, sicherheitskritisch |

Abschnitte in Quarantäne stehen in keinem Index und damit in keinem Modus. `superseded` und `retired` unterliegen zusätzlich dem Gültigkeitsfilter.

Der Schalter steht beim Menschen, nicht beim Agenten. Er wird aber **nicht als Einstellung in der Agenten-Oberfläche geführt, sondern an den Endpunkt gebunden** — aus einem praktischen Grund: Keine gängige Oberfläche bietet einen Ort für eine solche Einstellung, und keine reicht sie an einen MCP-Server weiter. Wer es trotzdem so beschreibt, verspricht einen Erweiterungspunkt, den es nicht gibt.

**Der Server läuft unter mehreren URLs, jede mit fest eingebackener Konfiguration. Die URL ist die Einstellung:**

```
/mcp/<raum>           Index dieses Vertrauensraums    permissiv
/mcp/<raum>-strict    Index dieses Vertrauensraums    nur bestätigt
```

Das sind nicht mehrere Server, sondern ein Prozess mit einer Konfiguration je Raum und Modus; die strict-Varianten werden nur dort gebraucht, wo ein Kunde sie verlangt.

In der Agenten-Oberfläche entsteht daraus je ein **Profil aus Modell, Endpunkt und Werkzeugsatz** — in der Referenz-Oberfläche ein Agent, in anderen Hosts das jeweilige Äquivalent. Für einen Kunden mit drei Räumen sieht die Auswahl so aus:

| Profil in der Auswahl   | Modell                  | MCP-Endpunkt       | Werkzeuge   |
| ----------------------- | ----------------------- | ------------------ | ----------- |
| taflux — im Haus        | lokal                   | `/mcp/haus`        | nur taflux  |
| taflux — im Haus, Audit | lokal                   | `/mcp/haus-strict` | nur taflux  |
| taflux — EU-Anbieter    | Anbieter unter Vertrag  | `/mcp/eu`          | + Web, Code |
| taflux — offen          | beliebiges Cloud-Modell | `/mcp/offen`       | + Web, Code |

Ein Kunde ohne besonderen Schutzbedarf führt genau einen Raum und sieht genau ein Profil. Das ist kein reduzierter Ausbau, sondern derselbe Mechanismus mit einer Zeile Zuordnung.

Der Nutzer wählt ein Profil — ein Klick, kein Neustart, alle Verbindungen laufen bereits. Das ist derselbe sichtbare Akt, der auch das Modell wählt, und damit dieselbe Logik wie bei der sichtbaren Modellwahl: Wer die Strenge des Retrievals verantwortet, muss sie auch sehen.

**Die Endpunkte unterscheiden sich im Werkzeugsatz, nicht nur im Index.** Welche Werkzeuge ein Endpunkt führt, gehört zu seiner Definition — siehe [Werkzeuge nach Modus](#werkzeuge-nach-modus). Die Schreib-Werkzeuge tragen dabei **beide** Seiten: `create_section` schreibt in den Arbeitsbaum, nicht in einen Index, und deshalb ist im Cloud-Profil geschriebenes Wissen sofort im vollen Index vorhanden und der lokalen Sitzung zugänglich. Die Trennung ist eine Lese-Eigenschaft, keine Schreib-Eigenschaft.

Dieser Schalter fällt fast gratis ab, sobald Achse 3 existiert — und ist das «leicht im Alltag, streng im Audit»-Verkaufsargument.

### Der Header konkret

Profil `taflux-okf/1`, ein Ausschnitt aus dem Demo-Repository (`bundles/foundation/spesen.md`, gekürzt):

```yaml
---
type: policy
title: Erstattung
status: stable
generated: { by: human:demo, at: 2026-06-01T09:00:19Z }
verified:
  - { by: human:demo, at: 2026-06-01T09:00:09Z }
stale_after: 2026-09-01T09:00:09Z
taflux:
  profile: taflux-okf/1
  classification: internal
  sections:
    - { id: sec-27f9fd, type: policy, validity: current, tier: binding, classification: internal, classification_confirmed_at: 2026-06-01T09:00:09Z, curation: human_only, review_interval: 3M, verified: [{ by: human:demo, at: 2026-06-01T09:00:09Z, hash: "sha256:7dcf…" }] }
    - { id: sec-d93457, type: policy, validity: superseded, superseded_by: sec-4293b1, retention: history, tier: binding, classification: internal, classification_confirmed_at: 2026-06-01T09:00:12Z, curation: human_only, verified: [{ by: human:demo, at: 2026-06-01T09:00:12Z, hash: "sha256:f31d…" }] }
    - { id: sec-4293b1, type: policy, validity: current, tier: binding, classification: internal, classification_confirmed_at: 2026-06-01T09:00:15Z, curation: human_only, verified: [{ by: human:demo, at: 2026-06-01T09:00:15Z, hash: "sha256:c4d9…" }], edges: [{ type: ersetzt, to: sec-d93457, state: confirmed }] }
---
```

**Dateiebene.** `type`, `title`, `description`, `tags` sind primär (`type` und `tags` aus dem Vokabular). `status`, `verified` und `stale_after` sind die [Faltung](#die-faltung-auf-die-datei). `generated` wird bei jedem Schreibvorgang gesetzt — `by` ist der Akteur des Vorgangs, `at` der Zeitpunkt — und nie aus `verified` abgeleitet. `sources` führt die Quelleinträge der Datei, auf die Abschnitte per `id` verweisen. Unter `taflux:` stehen das Profil, die abgeleitete Höchststufe `classification`, die Vorgaben `defaults` (`owner`, `review_interval`, `curation_cap`), beim Inbox-Eingang `proposed_location` und die Abschnittszeilen.

**Die Abschnittszeile**, eine je Überschrift mit ID, in der Reihenfolge der Überschriften und mit fester Schlüsselreihenfolge. Fehlende optionale Schlüssel werden weggelassen, nie leer geschrieben.

| Schlüssel | Pflicht | Inhalt |
| --- | --- | --- |
| `id` | ja | Abschnitts-ID, muss einer Überschrift entsprechen |
| `type` | nein | der kuratierte Typ des Abschnitts; trägt Prüfintervall und Pflegedeckel |
| `validity` | ja | Achse 1: `current \| superseded \| retired` |
| `superseded_by` | bei `superseded` | Abschnitts-ID oder `bnd_…:sec-…`; sonst verboten |
| `retention` | nein | Achse 2; verboten bei `current` |
| `tier` | ja | Achse 4 |
| `classification` | ja | Achse 0 |
| `classification_confirmed_at` | nein | nur serverseitig, nur durch menschlichen Akt |
| `curation` | ja | Achse 5 |
| `quarantine` | nein | `{ by, at, token }` eines blind geschriebenen Abschnitts |
| `owner`, `review_interval` | nein | sonst aus `defaults`, sonst aus dem `type` |
| `origin` | nein | `import` |
| `sources` | nein | `sources[].id` der Datei |
| `monitor` | nein | Kennung eines Wert-Monitors (Source Watcher) |
| `reopened` | nein | `{ at, reason }` |
| `verified` | nein | `[{ by, at, hash }]`; nur serverseitig |
| `last_change` | nein | `{ by, at, hash }`: wer den Inhalt (Text, Titel, Klassifizierung) zuletzt über taflux geändert hat, mit einer Prüfsumme dieses Inhalts; nur serverseitig. Mit `git_author: role` ein Pseudonym statt des Namens. Geht nicht in den OKF-Export. Für das Vier-Augen-Prinzip ([ADR 0020](adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md)) |
| `ai_review`, `frame` | nein | maschinelle Prüfung und Autonomie-Rahmen (Meilenstein 6) |
| `proposed_changes` | nein | `[{ key, from, to, reason, at }]` — offene Fragen einer Maschine an den Menschen |
| `edges` | nein | `[{ type, to, state, note? }]`, `type` aus dem geschlossenen Kantenvokabular; `note` eine Zeile, höchstens 200 Zeichen: warum die beiden zusammengehören |
| `previous` | nein | Commit, der den Text vor einer maschinellen Neufassung hält, bis ein Mensch beide verglichen hat |

**Kanonisch, deterministisch, byte-gleich.** Der Header wird ausschliesslich vom Serialisierer der Kern-Bibliothek geschrieben: Dateiebene im Blockstil, `sources`- und `verified`-Einträge je eine Flow-Zeile, je Abschnitt genau eine Flow-Zeile; Zeitstempel ISO 8601 mit `Z`, sekundengenau; Hashes in Anführungszeichen; keine Kommentare, weil sie keinen Round-Trip überlebten. Gleiche Daten ergeben byte-gleiche Ausgabe, und das Gate prüft genau das: Parsen und erneut Serialisieren muss den Header byte-gleich ergeben. Jede Handbearbeitung, die vom kanonischen Format abweicht, ist damit ein abgelehnter Commit — auch wenn sie inhaltlich harmlos wäre.

**Was Messung ist, steht nicht im Header.** Offene Fragen (`proposed_changes`), die maschinelle Prüfung (`ai_review`) und der Autonomie-Rahmen sind Zustand und stehen in der Abschnittszeile; Scores, Zähler und Drift gehen in den Index, nie in den Header.

### Erlaubte Übergänge

**Gültigkeit (Achse 1):**

| von \ nach   | `current` | `superseded` | `retired` |
| ------------ | --------- | ------------ | --------- |
| `current`    | –         | ✓            | ✓         |
| `superseded` | ✓*        | –            | ✓         |
| `retired`    | ✓*        | ✓*           | –         |

✓ regulär · – sinnlos · ✓* nur mit ausdrücklicher menschlicher Freigabe (Reaktivierung — Vorsicht, weil sonst Überholtes wieder als aktuell ausgeliefert würde).

**Vertrauen (Achse 3):** Der Vertrauensgrad ist abgeleitet und hat deshalb keine Übergänge, nur Ereignisse, die ihn bewegen:

| Ereignis | Wer | Wirkung |
| --- | --- | --- |
| Bestätigen (`confirm_section`, app-only) | nur ein Mensch | hängt `{ by: human:<Kennung der Person>, at, hash }` an ⇒ **bestätigt** |
| Text ändern | Mensch oder Agent | der Hash ändert sich ⇒ **bestätigt, nicht diese Fassung** bzw. **unbestätigt** |
| Wiedereröffnen (`reopened`) | interne Läufe: rollierender Zyklus, Source Watcher, Kaskade, Veraltungshinweis | eine ältere Bestätigung zählt nicht mehr ⇒ **unbestätigt**, bis jemand erneut bestätigt |
| Erneut prüfen lassen (`request_review`, app-only) | nur ein Mensch, namentlich (`by: human:<Kennung der Person>`) | wie Wiedereröffnen; etwa damit eine andere Person bestätigt. Im Editor im «⋯»-Menü eines bestätigten Abschnitts, bewusst unauffällig |
| Bestätigen bei offenem Widerspruch | — | verweigert, solange eine `widerspricht`-Kante (auch ein Vorschlag) den Abschnitt mit einem gültigen verbindet; aufzulösen mit `resolve_contradiction`. Nicht verweigert für eine Regel, die übergreifend gilt (`shared`), wenn die andere Seite in einem anderen Bundle liegt und nur dort gilt (`local`); sie trägt einen Hinweis ([ADR 0049](adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)). |
| Notiz einer Kante ändern (`set_relation_note`) | Mensch; ein Agent nur bei seinem eigenen Vorschlag | nichts, die Notiz gehört nicht zum geprüften Text. Ist eines der beiden Enden bestätigt, fragt der Editor beim Speichern, ob beide erneut geprüft werden sollen (Vorgabe: nein); ja ⇒ wie Wiedereröffnen, Grund `edge` |
| Erneuern (Meilenstein 6) | interner Lauf | hängt einen `process:`-Eintrag an; die Frist läuft weiter, die Stufe bleibt |

Bestätigen ist die häufige, nachgelagerte, **nicht-blockierende** Kuration. Sie geschieht bedarfsgetrieben (ein Konflikt zwingt dazu) oder über einen Prüf-Backlog — oder unmittelbar beim Anlegen, wenn ein Mensch die Einstufung gleich mit durchsieht. Eine Bestätigung wird nie entfernt oder geändert, nur ergänzt; das Gate prüft auch das.

**Vertraulichkeit (Achse 0):** Höherstufung jederzeit; Herabstufung nur durch den Menschen, protokolliert.

**Pflegezuständigkeit (Achse 5):** In Richtung `human_only` jederzeit, auch automatisch — restriktiv und damit unkritisch. In Richtung `human_on_doubt` oder `ai_curated` ausschliesslich durch einen Menschen, nur an einem Abschnitt, den schon einmal ein Mensch bestätigt hat, höchstens bis zum strengeren der Deckel aus `type` und `taflux.defaults.curation_cap`, und protokolliert. Auch als Vorschlag ist dieser Weg automatisch versperrt: Ein Vorschlag, der die eigene Zuständigkeit erweitert, ist der Anfang derselben Kette.

### Verzeichnisstruktur

Firmenwissen mischt zwei Achsen, die man nicht in *eine* Ordnerhierarchie zwingen sollte: **Geltungsbereich** (firmenweit vs. projektspezifisch) und **Typ** (Styleguide, OKR, Glossar …). OKF löst das elegant, weil es Verzeichnisstruktur, Kategorisierung und Beziehung trennt: Ordner sind für Menschen (Navigation), `type`/`tags` sind für Maschinen (Filter/Retrieval), Links sind für Beziehungen. Die Ordnerfrage muss also nicht perfekt gelöst werden.

**Physische Ablage: nach Geltungsbereich.** Das ist die Struktur, die zum Schreiben und Entfernen am natürlichsten passt — ein Projekt wird als Ganzes angelegt und archiviert. Sie trägt zugleich die Bundle-Grenze, aus der sich der Leserkreis ergibt.

*Seit 2026-11-23 (ADR 0036)* sagt ein Bundle auch ausdrücklich, ob seine Regeln nur in ihm gelten (`scope: local` im Manifest, etwa der eigene Styleguide eines Projekts) oder übergreifend (`scope: shared`, die Vorgabe). Seit 2026-11-27 ([ADR 0049](adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)) steht die Geltung nur am Bundle; eine Angabe an einem einzelnen Abschnitt wirkt nicht mehr. Widersprechen sich zwei Regeln aus verschiedenen Bundles, die beide nur in ihrem Bundle gelten, ist das kein Widerspruch: Beide gelten, jede in ihrem Bereich.

```
knowledge/                         (Behälterverzeichnis — selbst KEIN Bundle)
├── schema/                        # Vokabulare (kein Wissen, type: schema)
│   ├── vocabulary.md              #   erlaubte type-/tag-Werte
│   ├── relations.md               #   erlaubte Relationen (ab Meilenstein 9)
│   └── roles.md                   #   Lesegruppen und ihre Mitglieder
└── bundles/                       # jedes Kind ist genau ein Bundle
    ├── foundation/                # das wirklich Universelle: values.md, vision.md
    │   ├── .taflux.yaml           #   Manifest: Kennung, readers, Rollen
    │   ├── index.md               #   generierter Einstieg, deklariert die Formatversion
    │   ├── styleguides/           #   writing.md, code/…  — gewöhnliche Ordner
    │   └── glossary/              #   ein Konzept pro Begriff
    ├── internal/                  # firmenintern, ohne Gäste
    │   ├── .taflux.yaml           #   readers: [mitarbeitende]
    │   ├── guidelines/
    │   └── concepts/
    ├── rules/                     # quergeschnittene Regeln, für alle lesbar
    ├── artifacts/                 # Konventionen für Bauartefakte
    ├── alpha/                     # alles zu Projekt Alpha an einem Ort
    │   ├── .taflux.yaml           #   readers: [projekt-alpha]
    │   ├── arc42/                 #   ein Konzept pro arc42-Abschnitt
    │   ├── objectives/            #   Projekt-OKRs
    │   └── styleguide.md          #   Projekt-Abweichungen
    └── inbox/                     # Warteraum; enger Leserkreis, fail-closed
        └── .taflux.yaml           #   readers: [kuratoren]
```

Die Ordner **innerhalb** eines Bundles — `arc42/`, `guidelines/`, `glossary/` — sind gewöhnliche Navigationsordner. Sie tragen kein Manifest, keinen eigenen Leserkreis und keine Bedeutung für die Berechtigung. Nur wo der Leserkreis wechselt, entsteht ein neues Bundle, und dann liegt es **neben** den anderen, nicht in ihnen.

`schema/` liegt ausserhalb aller Bundles. Das kuratierte Vokabular ist Governance der Organisation, nicht Inhalt einer einzelnen Auslieferung; ein Empfänger bekommt es nicht mit, weil das Format Typwerte ohnehin nicht zentral registriert und von Consumern verlangt, unbekannte zu dulden.

Jede Wissensdatei ist eine einzelne `.md`; ihr Zustand steht in ihrem Header. Neben einer Datei darf nur die reservierte `<name>.facts.yaml` liegen (Fakten-Tripel ab Meilenstein 9).

**Andere Sichten sind Abfragen, keine Dateien.** Sichten nach Typ, Zielgruppe und Lebenszyklus entstehen zur Laufzeit: Suche und Listen im Editor filtern nach `type`, `tag` und Zustand; je Bundle schreibt der Server `index.md` (ADR 0042). Bis 2026-11-27 waren hier statisch erzeugte Sammlungen unter `_views/` vorgesehen; gebaut war nur ein Generator «nach Typ», nie aufgerufen, am 2026-11-27 entfernt.

Hier schliesst sich der Kreis zum Vokabular: Erst das kuratierte `type`/`tag`-Vokabular macht zuverlässige Filter möglich.

Und es trägt zwei weitere Nutzen, die leicht übersehen werden. **Am `type` hängt der Prüfrhythmus.** Weil die KI beim Schreiben den `type` setzt und der Reviewer ihn bestätigt, erbt jeder Abschnitt sein `review_interval`, ohne dass irgendwer eine Frist pflegen müsste — die Typisierung erledigt die Veraltungsvorsorge nebenbei. (Randfall: Ändert ein Reviewer den `type`, ändert sich das Intervall mit, und ein Abschnitt kann dadurch sofort überfällig werden. Unschädlich, aber es sollte niemanden überraschen.)

Und **am `type` hängt die Verbindlichkeits-Vorgabe** — `guideline` verbindlich, `faq` informativ. Beides zusammen macht die Typisierung zum zentralen Stellhebel des Systems: Ein einziger, ohnehin nötiger Wert bestimmt Filter, Prüfrhythmus und Verbindlichkeit. Hiesse `type` mal `styleguide`, mal `style-guide`, zerfiele die Gruppierung. Die Filter sind ein *direkter Nutzen* der Vokabular-Disziplin.

**Erzeugte Dateien gibt es nur innerhalb einer Bundle-Grenze.** `index.md` ist eine committete Datei; enthielte sie Inhalt aus einem anderen Bundle, trüge sie ihn in dessen Historie und wäre für jeden lesbar, der nur das eine Repo klonen darf — derselbe Umweg, den die [Löschsemantik](#löschen-heisst-aus-der-aktuellen-version-entfernen) beschreibt. Bundle-übergreifende Sichten sind deshalb keine Dateien, sondern **Abfragen zur Laufzeit**, berechnet gegen genau die Bundles, die der Anfragende sehen darf. Das löst zugleich zwei Nebenprobleme: Es gibt keinen Auslöser, der eine fremde Datei bei einer Änderung neu schreiben müsste, und keine Momentaufnahme über Repo-Grenzen, die es so nie gleichzeitig gab. Der Preis ist benennbar und klein — ohne die Anwendung ist der Git-Ordner pro Bundle browsbar, nicht firmenweit.

**Zwei Sonderfälle:**

- **OKRs sind zeitveränderlich** — das kollidiert mit «kuratiert und stabil». Das *Objective* und die *Definition* der Key Results gehören als Konzept ins Bundle; der *laufende Fortschrittswert* nicht (der lebt in einem Tracking-Tool).
- **arc42 ist selbst schon Struktur** — die zwölf Abschnitte bilden sich natürlich auf je ein Konzept ab (`type: arc42-section` + Abschnittsnummer). arc42s Architekturentscheidungen sind fast schon Fakten-Tripel in Prosaform — ein guter Andockpunkt für die strukturierten Aussagen aus Meilenstein 9.

Im Vokabular steht deshalb je `type` nicht nur der Wert selbst, sondern auch sein Vorgabe-`review_interval` und sein Vorgabe-`tier`.

**Beispiel-`type`-Vokabular** (in `schema/vocabulary.md`): `value`, `vision`, `okr`, `guideline`, `styleguide`, `glossary-term`, `faq`, `concept`, `arc42-section`, `ui-ux-principle`, `code-convention`, `service`. Dazu die beiden **reservierten** Werte `view` und `schema`, die ausschliesslich für generierte Sammlungen und Vokabulardateien verwendet werden und nie für Wissen.

### Bundles: Berechtigung, Zusammenhang und Vorrang

Das Bundle ist **die** Berechtigungsgrenze des Systems — es gibt keine zweite. Es ist zugleich Index-Raum, Auslieferungseinheit und Repo-Kandidat. Was ein Mensch sieht, bestimmt allein der Leserkreis des Bundles; wie Wissen über Bundle-Grenzen zusammenhängt, sagen Kanten zwischen Abschnitten. Beides ist streng getrennt: Eine Kante bewegt keine Berechtigung. *(Bis 2026-11-18 gab es dazu Inklusionen zwischen Bundles; sie sind entfallen, ADR 0017.)*

#### Bundles verschachteln nicht

Ein Ordner wird zum Bundle, indem er eine `.taflux.yaml` trägt. Ordner ohne Manifest sind Navigation für Menschen und sonst nichts. Und es gilt eine harte Regel:

> **Ein Verzeichnis ist entweder ein Bundle oder ein Behälter für Bundles, nie beides.**

Das ist keine Vereinfachung um ihrer selbst willen, sondern beseitigt eine Klasse von Problemen, statt sie zu verwalten. Ein Bundle liegt sonst im anderen, und dann ist die `index.md` des inneren aus Sicht des äusseren ein gewöhnliches Unterverzeichnis-Verzeichnis — dem das Format ausdrücklich kein Frontmatter erlaubt, während die Bundle-Wurzel genau dort ihre Formatversion deklarieren muss. Beides zugleich geht nicht. Flach entfällt der Fall: jedes Bundle ist für sich konform, und es aus dem Repo herauszuschneiden ist ein Verschieben, kein Nachbau.

Das entspricht auch dem, was das Format selbst tut: ein Bundle darf ein Unterverzeichnis eines grösseren Repositoriums sein, und die Referenz-Bundles liegen genau so — nebeneinander unter einem Behälterordner, der selbst keines ist.

**Ein Bundle wird dort aufgemacht, wo der Leserkreis wechselt**, nicht auf jeder Gliederungsebene. Ein Bundle je Ordner wäre unnötige Zersplitterung; jedes Bundle ist ein Repo-Kandidat.

#### Zwei Grenzen, die nicht dieselbe sind

`readers` wird von taflux durchgesetzt — für Retrieval, Verweise und Suche. Das ist eine **werkzeugtiefe** Grenze. Es ist keine Git-Grenze: Wer das Repositorium klonen darf, liest jedes Bundle darin, samt Historie. **Hart ist allein der Repo-Schnitt.**

Ein Behälter-Repositorium ist deshalb richtig für Bundles, deren Unterschied organisatorisch ist — `retail` und `wholesale`, beide intern, getrennt auslieferbar — und falsch in dem Moment, in dem eines wirklich für weniger Menschen gedacht ist. Das System sagt das beim Anlegen, und es verbietet es nicht: Es gibt legitime Zwischenzustände, allen voran die Tage vor einem geplanten Schnitt.

**Zwei Regler auf demselben Inhalt, die nie verschmelzen dürfen.** Das Bundle regelt, *wer* liest. Die [Klassifizierung](#achse-0--vertraulichkeit-classification) regelt, *welches Modell* verarbeiten darf. Ein Styleguide kann für alle lesbar und trotzdem `internal` klassifiziert sein — dann sieht ihn jeder Mitarbeiter, aber kein Cloud-Modell. Das sind zwei verschiedene Fragen an denselben Abschnitt, kein Widerspruch.

#### Der Leserkreis wird deklariert, nicht abgeleitet

Jedes Manifest nennt seine Lesegruppen, und zwar **verpflichtend**:

```yaml
# bundles/alpha/.taflux.yaml
bundle_id: bnd_7f3a91          # stabil, opak, überlebt jeden Umzug
readers:
  - projekt-alpha              # Pflichtangabe; `everyone` ist eine gültige Antwort
maintainers:
  - projekt-alpha              # dürfen ändern; ohne Eintrag niemand (ADR 0014)
confirmers:
  - projektleitung-alpha       # dürfen bestätigen; ohne Eintrag die maintainers
```

*Bis 2026-11-18* stand hier zusätzlich `operator: human:mmuster` (wem eine menschliche Prüfung zugeschrieben wird) und davor `includes`. Den `operator` gibt es nicht mehr: Bestätigt wird von der angemeldeten Person (ADR 0014). Includes sind entfallen (ADR 0017). Alle Rollen nennen Gruppen aus dem Identity Provider.

Ohne Vorgabewert zur Lesezeit: Wer die Datei in der Hand hält, versteht sie vollständig, ohne zusätzlich eine Rückfallregel kennen zu müssen. `everyone` ist eine gute Antwort — Arbeitszeitregelung, Styleguide und Glossar gehören in ein Bundle, das auch Auftragnehmer und Gäste lesen —, aber sie muss gegeben werden.

**Eine nicht deklarierte Gruppe enthält niemanden.** Fail-closed, weil ein Tippfehler Menschen aussperren muss und nie hereinlassen darf.

**Das Anlegen erzwingt die Angabe trotzdem nicht.** Wer ein Bundle aufmacht, kennt die Gruppen der Organisation oft noch nicht, und eine erzwungene Vermutung erzeugt einen erfundenen Gruppennamen — der niemanden enthält und das Bundle für keinen lesbar macht. Das ist schlechter als `everyone`, dessen Offenheit ohnehin durch den Kreis begrenzt ist, der das Repositorium klonen darf.

#### Keine Beziehung zwischen Bundles

*Entschieden 2026-11-18, ADR 0017.* Reale Organisationen sind ein Verband, kein Baum: `artifacts` soll für alle Entwicklungsprojekte gelten, aber nicht für die Buchhaltung. Das löst der Leserkreis, nicht eine Beziehung zwischen Bundles. Firmenweite Regeln liegen in einem Bundle, das alle lesen; Regeln für alle Entwicklungsprojekte in einem Bundle, das die Gruppen dieser Projekte lesen. Die Suche nimmt ohnehin jedes Bundle, das der Fragende lesen darf ([Pre-Filtering](#zugriffskontrolle-im-retrieval-pre-filtering-je-bundle)). Nichts muss kopiert werden.

Wie eine Projektregel mit einer allgemeinen zusammenhängt, sagt eine **Kante zwischen den beiden Abschnitten**: «verfeinert», wenn die Projektregel dieselbe Frage genauer beantwortet und beide gelten; «ausnahme_von», wenn sie der allgemeinen Regel für einen Fall widerspricht und ein Mensch entschieden hat, dass sie dort gilt (siehe [Vorrang](#vorrang-bei-widersprüchlichen-regeln)). Die Beziehung steht damit dort, wo sie gilt, statt pauschal zwischen zwei Bundles.

*Was bis 2026-11-18 galt:* Ein Bundle konnte andere **einschliessen** (`includes` im Manifest). Die Inklusion erweiterte den Suchraum einer Suche, die dort begann, bestimmte beim Widerspruch den Vorschlag, wer gewinnt, und erlaubte Verweise nur in eingeschlossene Bundles, deren Leserkreis den eigenen deckte; das Commit-Gate prüfte das. Keine dieser Regeln brauchte am Ende noch die Inklusion: Die Suche nimmt alle lesbaren Bundles, Vorrang gilt seit 2026-11-09 zwischen zwei Abschnitten, und die Verweisregel fällt mit dem Bedrohungsmodell (siehe [Verweise](#kennung-verweise-und-das-referrer-register)). Ein Manifest mit `includes` lädt weiter; der Schlüssel wirkt nicht.

#### Vorrang bei widersprüchlichen Regeln

Firmenweit gilt «Blau», Projekt Alpha schreibt «Grün». Das entscheidet kein Bundle, sondern ein Mensch, und das System hält die Entscheidung als Kante fest:

- **Zwischen Bundles gibt es keine Ordnung.** Keines ist «näher» oder «allgemeiner» als ein anderes. Sagt `rules` «Projektdokumente werden zehn Jahre aufbewahrt» und `artifacts` «Build-Artefakte werden nach 90 Tagen gelöscht», kann keine Regel entscheiden, ob ein Build-Artefakt ein Projektdokument ist — das ist eine Sachfrage. Eine feste Reihenfolge würde still einen Gewinner wählen und den anderen weglassen, also genau das tun, was USP 2 ausschliesst. Stattdessen werden **beide ausgeliefert, als widersprüchlich markiert und dem Reviewer vorgelegt**.
- **[`tier`](#achse-4--verbindlichkeit-tier) bestimmt, wie schwer die Entscheidung wiegt.** Ist eine der beiden Regeln `verbindlich`, ist eine Ausnahme dazu nur als bestätigte Entscheidung eines Menschen zulässig; der Editor sagt das beim Auflösen.
- **Eine genauere Regel ist keine Ausnahme.** Schreibt Alpha «Blau, im Kundenbereich dunkelblau», widerspricht das der Firmenregel nicht; es ist eine **Verfeinerung** (Kante «verfeinert», ADR 0018). Beide gelten, beide werden ausgeliefert, keine gewinnt.

*Bis 2026-11-18* bestimmte die Inklusionskante die Reihenfolge: Schloss A B ein, galt A als der lokale Zusammenhang und wurde als Gewinner vorgeschlagen. Mit den Inklusionen entfallen (ADR 0017).

**Vorrang gilt zwischen zwei Abschnitten, nicht zwischen Bundles allgemein** (entschieden 2026-11-09, [`entwurf/vorrang.md`](entwurf/vorrang.md)). Zwei Treffer aus verschiedenen Bundles handeln meist von verschiedenen Dingen; die Bundle-Regel über alle Treffer gelegt, würde eine Hotelregel «überstimmen», nur weil daneben eine Bahnregel steht. Dass zwei Abschnitte dieselbe Frage verschieden beantworten, erfährt das System erst über eine Kante: `widerspricht` (offen) oder `ausnahme_von` (entschieden, die Ausnahme hat Vorrang, wo sie gilt; *wann* sie gilt, steht in ihrem Text). Entscheiden tut ein Mensch (`resolve_contradiction`: Ausnahme, Ablösung oder «die Kante war falsch»); die Struktur sagt dabei nur, ob eine verbindliche Regel beteiligt ist. **Eine Ausnahme entsteht nur so**, beim Auflösen eines Widerspruchs (ADR 0018): Direkt lässt sich «ausnahme_von» nicht setzen, weil eine Ausnahme Vorrang trägt und automatische Pflege sperrt; wer nur genauer sagt, was gilt, setzt «verfeinert». Die Kante selbst sagt, welche Regel die Ausnahme ist; sie darf in beide Richtungen zeigen. *(Bis 2026-11-18 zeigte eine Ausnahme immer vom einschliessenden ins eingeschlossene Bundle; ADR 0017.)* Solange ein Widerspruch zwischen zwei gültigen Abschnitten offen ist, lässt sich keiner der beiden bestätigen. Ausnahme ([ADR 0049](adr/0049-projektregel-blockiert-keine-firmenregel-geltung-nur-am-bundle.md)): Gilt die eine Regel nur in ihrem Bundle und die andere übergreifend, und liegen sie in verschiedenen Bundles, blockiert der Widerspruch nur die Regel, die nur in ihrem Bundle gilt. Die übergreifende lässt sich bestätigen und trägt einen Hinweis. Suchtreffer sagen dem Agenten, wer gilt: bei einer Ausnahme die andere Seite und wer Vorrang hat, bei einem offenen Widerspruch «nicht entschieden, beide nennen». Welcher Kantentyp was bedeutet, steht im Vokabular als `role`.

#### Kennung, Verweise und das Referrer-Register

**Die Adresse eines Abschnitts enthält die stabile Bundle-Kennung, nicht den Pfad.** Ein Verweis über Dateigrenzen lautet `bnd_7f3a91:sec-b1e8d4`, einer in derselben Datei schlicht `sec-b1e8d4`. Ein Pfad wird nicht gespeichert: Er wäre nicht die Identität, und wäre er es, zerlegte die erste Umstrukturierung die Basis.

Aufgelöst wird das Billigste zuerst: dieselbe Datei, dann der Kennungs-Index (Abschnitts-ID → Datei), dann die Bundle-Kennung, sonst `dangling`. Weil kein Pfad gespeichert ist, hinterlässt ein Verschieben nichts zu reparieren: kein Commit, keine geänderte Datei — und keine entwertete Bestätigung. Ein einziges Verschieben darf nicht reihenweise Bestätigungen entwerten, die inhaltlich weiter gelten.

**Ein Verweis darf in jedes Bundle zeigen** (entschieden 2026-11-18, ADR 0017):

> Wer einen Verweis setzt, muss beide Enden lesen dürfen. Wer ein Ende nicht lesen darf, sieht den Verweis nicht, wohl aber, dass es ihn gibt: Zahl und Typ, nie Adresse, Titel oder Notiz.

Eine Kante verbindet nur zwei Kennungen und trägt eine Notiz; die Notiz ist Inhalt und bleibt verborgen. Dass es am anderen Ende etwas gibt, ist im Bedrohungsmodell «sensibel, nicht hochsensibel» kein Leck. Still weglassen würde USP 2 verletzen, alles zeigen den Inhalt verraten; Zahl und Typ sind der Weg dazwischen. Gezählt wird nur, was der Leserkreis weglässt. Was ein Vertrauensraum einem Modell nicht zeigt, liegt gar nicht in dessen Index und geht weiterhin nur ins Protokoll ([Auslieferungsbefund](#der-auslieferungsbefund)).

**Verweise, die taflux selbst umschreibt, sind strenger:** Beim Verschieben und Ablösen schreibt taflux Verweise anderer Notizen auf den neuen Ort um. Das geschieht nur, wo jeder Leser des Bundles, in dem der Verweis steht, dem Ziel folgen kann. Sonst würde ein Verweis im grösseren Bundle verraten, wohin Inhalt in ein kleineres ging — genau das, was der Platzhalter unten verhindert. Kanten, die von der Kopie wegführen (ihre eigenen, «ersetzt» zurück), kommen immer mit; sie verraten darüber nichts.

*Bis 2026-11-18 galt:* Ein Verweis durfte nur auf ein Bundle zeigen, das dieses Bundle ausdrücklich einschloss und dessen Leserkreis den eigenen deckte; begründet damit, dass Melden Existenz und Kennung verrate. Das widersprach dem eigenen Bedrohungsmodell und fiel mit den Inklusionen.

**Ablösen statt Verschieben** (entschieden 2026-11-09, gebaut 2026-11-11, `supersede_note`). Verschieben nimmt die Verweise mit; abgelehnt wird es, wenn nicht jeder Leser einer verweisenden Notiz dem neuen Ort folgen kann. Für diesen Fall gibt es eine Handlung: Die Notiz wird im Ziel neu angelegt — Text, Titel und die Metadaten jedes Abschnitts, neue Abschnitts-IDs, keine kopierte Bestätigung —, ausgehende Kanten kommen immer mit (wer ein Ende nicht lesen darf, sieht Zahl und Typ), Verweise anderer Notizen werden umgeschrieben, wo ihre Leser folgen können, alles in einem Commit. Die alte Notiz geht einen von zwei Wegen: *abgelöst* mit Zeiger auf die neue, wenn alle, die sie lesen, auch das Ziel lesen; sonst, weil das Ziel einen kleineren Leserkreis hat, als **Platzhalter ohne Inhalt** (Titel und Text ersetzt, ohne Kanten, ohne Zeiger) — Text oder Zeiger im grösseren Bundle würden zeigen, was es verlassen sollte. *(Bis 2026-11-18 gab es einen dritten Weg, «ausser Kraft» ohne Zeiger, für ein Bundle, das das Ziel nicht einschloss; ADR 0017.)* Löschen wurde verworfen: Jeder Verweis darauf zeigte still ins Leere. Der git-Verlauf behält den alten Text; der Platzhalter verbirgt ihn vor Baum und Index, nicht vor dem Verlauf. «Ablösen und bestätigen» bestätigt danach jeden neuen Abschnitt über `confirm_section`; wer den Text im Dialog gesehen hat, steht bewusst dafür ein. Dieselbe Regel gilt seit 2026-11-11 auch für Links im Text: Ein Link wird beim Verschieben nur umgeschrieben, wo jeder Leser folgen kann.

**Was bleibt, ist die Gegenrichtung:** Wird in `rules` ein Abschnitt auf `retired` gesetzt, weiss `rules` nichts von den Verweisen aus zwölf Projekten — einen Fremdschlüssel über Repo-Grenzen gibt es nicht. Innerhalb eines Bundles steht jede Kante an beiden Enden in einem Commit; darüber hinaus ist das unmöglich, denn man committet nicht in ein fremdes Repositorium. Dafür veröffentlicht jedes Bundle seine ausgehenden Verweise in einem **Referrer-Register**, und ein periodischer Lauf löst sie auf, repariert was der Kennungs-Index noch findet und meldet den Rest als Prüfvorgang. Das ist derselbe Mechanismus wie der [Source Watcher](#der-source-watcher-fremdänderungen-als-prüfereignis) — ein toter Verweis ist ein «die Quelle hat sich geändert»-Ereignis — und wird nicht zweimal gebaut.

#### Physischer Schnitt und Umzüge

**Bundles sind logisch, Repos sind physisch, und sie müssen sich nur dort decken, wo der Leserkreis wirklich enger wird.** Mehrere Bundles dürfen in einem Repositorium liegen, solange dieselben Menschen alles lesen dürfen; getrennt wird, sobald das nicht mehr gilt — siehe die beiden Grenzen oben.

**Ein Umzug ist ein gewöhnlicher Schreibvorgang, kein Sonderwerkzeug.** Eine Restrukturierung ist fast nie ein Umbenennen, sondern ein Neuschnitt — also: Abschnitt im Ziel-Bundle anlegen, Original auf `superseded` setzen und über `superseded_by` auf den neuen zeigen lassen. Damit folgen bestehende Verweise dem Zeiger, statt zu brechen; mehrere Dateien gehören in **einen** Commit, damit die Historie den Vorgang als einen Akt zeigt.

**Die eine Ausnahme in die andere Richtung:** Eine Notiz, auf die **nichts** zeigt, darf echt umziehen. Es kann nichts brechen, und ein Supersessions-Zeiger wäre reine Zeremonie — ein Grabstein, der den Inhalt weiterhin genau dort trägt, wo er weg sollte. Das ist der Ablege-Pfad aus der [Inbox](#die-inbox-warteraum-für-eine-bestätigung).

**Die Ausnahme in die erste Richtung:** Soll der Umzug den Leserkreis *verengen*, ist Supersession falsch — der zurückbleibende Zeiger trüge den Inhalt weiterhin im breiten Bundle. Dann wird echt gelöscht, und die Verweise brechen bewusst. Auch das wirkt nur nach vorn; die Grenzen dieser Korrektur stehen unter [Löschsemantik](#löschen-heisst-aus-der-aktuellen-version-entfernen).

------

## Retrieval

### Granularität: nach Überschriften chunken

Eine ganze OKF-Datei zu embedden ist zu grob — eine `styleguide.md` mit zehn Abschnitten ergäbe einen verwaschenen Durchschnittsvektor. **Chunk-Grenze sind die Markdown-Überschriften:** jeder Abschnitt wird ein eigener Chunk mit eigenem Embedding. Belegt: ein fokussierter 340-Zeichen-Chunk erreicht rund die 2,3-fache Ähnlichkeit gegenüber einem 1,5-KB-Mehrthemen-Dokument. *(Quelle vor Veröffentlichung nachtragen — es ist die einzige Kennzahl im Dokument ohne Beleg.)*

Das ist zugleich die Granularität der Abschnitts-IDs, des Zustands und (im Team-Betrieb) des Merges — **eine Einheit durch das ganze System.**

Jeder Chunk trägt seine **Herkunft** (Datei + Abschnitts-ID), damit Treffer rückverfolgbar sind und das Entfernen deterministisch bleibt. Zusätzlich lohnt es, die **Überschriften-Struktur separat zu indizieren** — das gibt dem Retrieval eine grobe «worum geht es in dieser Datei»-Ebene für navigationsartige Anfragen.

### Gewichtung: RRF statt fester Score-Formel

Die naive Idee `0.7 * cosine + 0.3 * keyword` hat ein Problem: BM25- und Cosine-Scores leben auf **unvergleichbaren Skalen**, feste Gewichte sind fragil. Der etablierte Standard ist **Reciprocal Rank Fusion**, die die beiden *Rang-Listen* statt der Roh-Scores kombiniert: `score = 1/(k + rang_fts) + 1/(k + rang_vektor)` (typisch `k=60`). Ein Chunk, der in beiden Listen oben steht, gewinnt.

Ergänzend zwei Hebel:

1. **Feld-gewichtetes BM25:** FTS5 kann Spalten unterschiedlich gewichten — `title` und `id` höher als der Body. (Der Default behandelt alle Spalten gleich; die Gewichtung wird explizit gesetzt.)
2. **Wertgewichtung:** Ein Auf- oder Abschlag nach `type` und `tier`, direkt als Custom-Scoring in SQLite. Damit rangiert bei ähnlich guter Passung der verbindliche Standard vor der Hintergrundinformation.

**Bewusst nicht gewichtet wird nach Nutzungshäufigkeit** — dazu unter [Verworfene Ansätze](#verworfene-ansätze).

### Auslieferungsumfang: Breite ist billig, Tiefe ist teuer

Weil die Abrufeinheit der Abschnitt ist und nicht das Dokument, ist das Retrieval hier von Haus aus sparsam: Verbreitete Systeme erweitern vom Treffer auf das **Elterndokument**, weil ein Ausschnitt ohne Kontext oft unverständlich ist — bei zwei Dokumenten mit je fünf Abschnitten gehen dann zehn Abschnitte raus statt der drei getroffenen. Diese Kosten entstehen hier gar nicht erst, weil Abschnitte für sich stehen und über ihre ID auffindbar sind.

**Ein Regler bleibt trotzdem sinnvoll, aber erst bei vielen Kandidaten.** Bei drei Treffern werden alle vollständig ausgeliefert — jede Staffelung spart dort wenig und riskiert eine zweite Abrufrunde. Oberhalb von etwa fünf Kandidaten kippt das Verhältnis: Dann gehen **Titelzeilen für alle** hinaus (Titel, Abschnitts-ID, eine Zeile Zusammenfassung, rund 15 Tokens pro Kandidat) und **Volltext nur für die besten zwei bis drei**. Der Agent sieht, was es sonst noch gibt, und lädt gezielt nach.

Der Grund ist eine simple Asymmetrie: Breite kostet 15 Tokens pro Kandidat, Tiefe rund 250. Also kauft man Breite grosszügig und Tiefe gezielt. Der angenehme Nebeneffekt ist, dass die Titelzeilenliste bei wachsender Wissensbasis nur langsam wächst, während eine flache Volltext-Liste die Wahl erzwingt zwischen «mehr Kandidaten, mehr Tokens» und «weniger Kandidaten, schlechtere Trefferquote».

**Dazu das Inhaltsverzeichnis des Herkunftsdokuments.** Zu jedem gelieferten Abschnitt gehört die Liste der Geschwister-Abschnitte seines Dokuments — nur Titel und Abschnitts-ID, keine Zusammenfassungen, und **höchstens einmal pro Dokument**, auch wenn mehrere seiner Abschnitte treffen.

Der Nutzen ist Orientierung zu einem Bruchteil der Kosten. Ein Treffer «Kilometerpauschale PKW» allein verrät dem Agenten nicht, dass er im Spesenreglement steht, neben «Verkehrsmittel», «Übernachtung» und «Bewirtung». Mit dem Verzeichnis sieht er es und kann gezielt per ID nachladen, statt eine neue semantische Suche abzusetzen. Rund zehn Tokens je Geschwister-Abschnitt, also etwa achtzig pro Dokument — gegenüber rund 2.500 für die vollständige Erweiterung auf zwei Elterndokumente.

Verzeichnis und Titelzeilenliste sind zugleich die Datengrundlage für das Vertrauenssignal (siehe unten): Steht weder unter den Kandidaten noch in den Verzeichnissen etwas Einschlägiges, lässt sich das melden, ohne je einen Volltext geladen zu haben.

### Filter vor der Relevanz

Vor jeder Rangfolge greifen die Zustandsfilter:

- **Bundle-Scope:** Gesucht wird ausschliesslich in den Bundles, die der Fragende lesen darf, bei jeder Anfrage frisch aufgelöst (ADR 0009; bis 2026-11-18 als `(eigenes Bundle ∪ eingeschlossene Bundles) ∩ Berechtigung` beschrieben, ADR 0017). Wie die Vertraulichkeit ist auch das kein Ausblenden nach der Suche, sondern eine Auswahl davor — siehe [Pre-Filtering](#zugriffskontrolle-im-retrieval-pre-filtering-je-bundle).
- **Gültigkeitsfilter:** `superseded` und `retired` werden nie stumm als aktuell ausgeliefert.
- **Vertrauensfilter:** je nach Modus (permissiv/strict).
- **Vertraulichkeit:** nicht als Filter, sondern über die Index-Zugehörigkeit — siehe [Vertraulichkeits-Routing](#vertraulichkeits-routing). Das ist der wichtigste Unterschied: Vertraulichkeit wird nie *gefiltert*, sie ist *abwesend*.

### Wenn nichts wirklich passt: das Vertrauenssignal

Ein Ähnlichkeits-Retrieval liefert **immer** eine Rangliste. Es gibt kein «keine Treffer» — der thematisch nächste Abschnitt landet auf Platz 1, auch wenn er die Frage gar nicht beantwortet. Ein Beispiel:

> **Frage:** «Wie hoch ist unser Kilometersatz für Bahnfahrten?» **Bester Treffer:** «Kilometerpauschale PKW: 0,70 CHF/km»

Ein starkes Modell erkennt, dass dieser Fakt die Frage nicht trägt. Drei Fälle bleiben trotzdem heikel:

- **Das lokale Modell.** Kleine Modelle weisen einen thematisch nahen, sachlich unpassenden Fakt deutlich schlechter zurück als Frontier-Modelle — und der souveräne Betrieb ist genau der Fall, für den dieses System gebaut ist.
- **Der Beinahe-Treffer.** Gäbe es einen Abschnitt «Spesenreglement, Verkehrsmittel», der Bahnfahrten *erwähnt*, aber `superseded` ist und dessen Nachfolger noch fehlt, wäre er einschlägig und trotzdem keine geltende Antwort. Das ist eine Zustandsfrage, keine Frage der Modellklugheit.
- **Die Nachweisbarkeit.** «Das System hatte keine geltende Regel dazu» ist ein protokollierbares Ereignis; «das Modell hat den Fakt für unpassend gehalten» ist es nicht — für USP 1 ein Unterschied.

**Die Lösung ist bewusst weich.** Das Retrieval liefert ein **Vertrauenssignal** mit: «bestes Ergebnis nur schwach passend, keine belastbare Regel gefunden». Es verweigert nicht, es informiert — die Entscheidung bleibt beim Modell, das den vollen Kontext der Anfrage kennt.

Das ist bewusst so gewählt, weil eine harte Verweigerung eine scharf kalibrierte Schwelle bräuchte: Zu streng eingestellt unterdrückt sie Antworten, die möglich gewesen wären, und der Nutzer erfährt nie, dass etwas da war. Das Signal umgeht diese Kalibrierungsfalle, ist auditierbar und kostet fast nichts. Für den strict-Modus lässt sich später eine harte Variante darauf aufsetzen, wenn ein Kunde sie verlangt.

Fachlich ist das dieselbe Haltung wie bei den ausgelassenen `secret`-Abschnitten (USP 2), nur für den anderen Fall: Dort wird etwas *zurückgehalten*, hier existiert *nichts* — beide Male ist eine sichtbare Lücke besser als eine plausible Erfindung.

### Fertige Bausteine

Das ist erprobte Infrastruktur; Eigenbau ist nur die Governance-Schicht darüber. Der Stack ist durchweg lokal, CPU-tauglich, eine SQLite-Datei:

- **`sqlite-vec`** — Vektorsuche als SQLite-Erweiterung, mit dokumentiertem Hybrid-Search-Beispiel (FTS5 + `vec0` + RRF).
- **`liamca/sqlite-hybrid-search`** — Referenz-Implementierung des RRF-Musters.
- **`fidx`**, **`dnomia-knowledge`** — fertige lokale Hybrid-Suchmaschinen (BM25 + Vektor + RRF in einer SQLite-Datei, Millisekunden-Latenz, kein LLM im Query-Pfad). Als Vorbild oder direkt nutzbar.
- **Embedder lokal:** Ollama (z. B. `nomic-embed-text`) oder ein ONNX-Modell wie Model2Vec für reine CPU-Nutzung.

> **Nachtrag (2026-11-14, entschieden):** Der Index kann wahlweise in **PostgreSQL mit pgvector** liegen (`TAFLUX_INDEX=postgres`, `TAFLUX_PG_URL`), mit demselben Vertrag und derselben Rangfusion; im Container-Betrieb (`compose.yaml`) ist das die Vorgabe, überall sonst bleibt es die SQLite-Datei. Je Vertrauensraum eine eigene Datenbank mit eigenen Zugangsdaten. Das ist der Zwischenschritt vor dem Team-Ausbau aus [`entwurf/datenbank-und-skalierung.md`](entwurf/datenbank-und-skalierung.md) (§10a dort), nicht dessen Umsetzung.

> **Nachtrag (2026-11-22):** SQLite ist seit 2026-11-20 entfernt; der Index liegt immer in PostgreSQL, und nur der Indexdienst schreibt ihn (ADR 0007). Daneben schreibt er das **Abschnittsverzeichnis** (im Code `catalog`), eine Tabelle je Notiz, Abschnitt, Kante und Begriff, aus dem der Editor seine Listen bekommt. Beide sind Zwischenspeicher aus git und jederzeit neu aufzubauen (ADR 0025); ein Konsistenz-Check vergleicht sie mit git (ADR 0027).

### Belegte Antworten

Jede Antwort führt die Abschnitte mit, aus denen sie stammt — als Titel plus Sprungmarke in den Editor. Der Nutzer sieht nicht nur *was* das System sagt, sondern *worauf* es sich stützt, und liest im Zweifel in einem Klick nach.

Das ist etwas anderes als das Ladeprotokoll: Dieses ist ein nachgelagerter Audit-Eintrag für den Prüfer, der Beleg ein Angebot an den Nutzer im Moment der Antwort. Beide gehören zu USP 1, bedienen aber verschiedene Personen zu verschiedenen Zeitpunkten.

**Zwei andere Mechanismen bleiben ohne Belege halb wirkungslos**, weshalb dies weniger ein eigenständiges Merkmal ist als die Anzeigeschicht für USP 2:

- Die Markierung «dieser Abschnitt ist ungeprüft» nützt wenig, solange nicht erkennbar ist, *welcher Teil* der Antwort daher stammt.
- Die Auslassungsmeldung («N Abschnitte ausgelassen») wirkt nur, wenn daneben sichtbar ist, worauf die Antwort stattdessen fusst.

**Der Aufbau ist praktisch schon vorhanden.** Das Retrieval liefert ohnehin `(Datei, Abschnitts-ID)` als Herkunft, die IDs sind stabil, und der Editor kann sie adressieren. Es fehlen nur drei Kleinigkeiten: die Herkunft im Rückgabeformat sichtbar durchreichen, eine Anweisung im Agenten-Skill («nenne zu jeder Aussage die Abschnitts-ID»), und ein Link-Schema, das aus einer ID eine Sprungmarke macht.

**Was bewusst nicht versprochen wird: dass ein Beleg die Aussage auch trägt.** Modelle zitieren nachweislich gelegentlich daneben — richtige Quelle, falsche Aussage. Das automatisiert zu prüfen hiesse, jede Aussage in einem zweiten Durchlauf gegen den zitierten Abschnitt nachzuverifizieren, mit demselben Zuverlässigkeitsproblem eine Ebene höher. Die ehrliche Zusage lautet deshalb **«in einem Klick nachprüfbar»**, nicht «garantiert belegt». Für dieses System genügt das, weil am Ende ohnehin ein Mensch prüft und nicht ein Zertifikat.

### Archiv neben kuratierter Basis: die Trennungsregel

Sobald ein Agent gleichzeitig diese Wissensbasis und einen zweiten MCP-Server auf das Bestandsarchiv des Kunden anspricht, entsteht eine neue Gefahr, und sie trifft USP 2 direkt: **Ein Archivtreffer darf nie wie eine geltende Firmenregel klingen.** Sonst hat der Kunde ein System gekauft, das ihm ein drei Jahre altes Dokument mit derselben Autorität vorlegt wie einen bestätigten Standard — also genau den Zustand, gegen den das ganze Produkt antritt.

Drei Regeln, die im Agenten-Skill stehen und nicht verhandelbar sind:

- **Herkunft immer benennen.** Antworten aus der kuratierten Basis werden mit Zustand, Verbindlichkeitsstufe und Prüfdatum ausgewiesen. Archivtreffer werden ausdrücklich als «aus dem Bestandsarchiv, ungeprüft, Stand unbekannt» gekennzeichnet.
- **Bei Widerspruch gilt die kuratierte Basis** — mit sichtbarem Hinweis auf die Abweichung, nie durch stilles Unterdrücken des Archivtreffers. Das ist dieselbe Haltung wie bei der ausgelassenen `secret`-Auslieferung: eine sichtbare Spannung ist besser als eine geglättete Antwort.
- **Keine Vermischung in einem Satz.** Ein Satz stützt sich entweder auf geprüftes Wissen oder auf das Archiv, nie auf beides gleichzeitig — sonst ist der Zustand der Aussage nicht mehr angebbar.

#### Zwei Zustände, ein Ort

Damit die Regel greift, muss klar sein, worauf sie sich bezieht. Es gibt **einen Ort** — das Repository — und darin **zwei Zustände**:

|                             | Zustand                                   | Wer verantwortet            |
| --------------------------- | ----------------------------------------- | --------------------------- |
| **(a) Übernommenes Wissen** | unbestätigt (`origin: import`), mit Herkunftszeiger in `sources` | noch niemand                |
| **(b) Kuratiertes Wissen**  | bestätigt                                 | die Firma, über den `owner` |

**Das sind nicht zwei Sammlungen, sondern zwei Zustände derselben.** Der Weg von (a) nach (b) ist die [Bestandsübernahme](#bestandsübernahme-import-ohne-prüfstau) — ein Mensch bestätigt, und aus ungeprüftem Import wird verantwortetes Wissen.

**Es gibt ausdrücklich keinen dritten Ort für fremdes Material.** Normen, Herstellerhandbücher, Gesetzestexte und Regelwerke gehen denselben Weg wie alles andere: Import. Der frühere Gedanke, sie als eigene Ablage in der Dokumentschicht der Agenten-Oberfläche zu führen, ist verworfen — Begründung unter [Verworfene Ansätze](#verworfene-ansätze). Die drei Gründe, die dagegen sprachen, tragen bei näherer Betrachtung nicht, und einer spricht sogar dafür:

- **Verantwortung.** Bestätigt wird nie der *Inhalt* einer Norm, sondern ihre Einstufung: Gilt diese Fassung noch? Ist sie für uns verbindlich oder informativ? Welche Stelle im Haus hat angeordnet, dass wir uns daran halten? Das sind echte Firmenentscheidungen mit internem Verantwortlichen — und eine Dokumentschicht kann sie nicht ausdrücken.
- **Kanten.** Eine Norm verweist auf eine Norm, ein Handbuch auf eine interne Regelung. Ausserhalb des Repos wären das tote Enden, und fremdes Material nähme an [USP 3](#die-fünf-usps) nicht teil — genau an der Fähigkeit, die den Bestand trägt.
- **Aktualität.** Nur was drin ist, kann herabgestuft werden. Erscheint eine Norm in neuer Fassung, wird daraus ein Prüfereignis mit Wirkungsradius: *Neue Fassung vorhanden — hier sind die vierzehn internen Regelungen, die darauf verweisen.* Ausserhalb des Repos merkt das niemand.

**Zwei Dinge bleiben trotzdem richtig und ändern sich nicht.** Erstens der Grenzfall, der weiterhin der wertvollste Inhalt ist: **die Schlussfolgerung aus fremdem Material** — «Norm X verlangt Y, deshalb machen wir Z.» Das ist eigene Verantwortung, ein gewöhnlicher Abschnitt mit Verweis auf die Quelle, und für die Wissensbasis oft mehr wert als der übernommene Volltext. Zweitens die **Lizenzverantwortung**: Sie liegt bei dem, der übernimmt, nicht beim System. Näheres unter [Bestandsübernahme](#bestandsübernahme-import-ohne-prüfstau).

**Fremde Dokumente laufen nicht im rollierenden Prüfzyklus mit.** Ihre Aktualität kommt vom Herausgeber, nicht von einem Kalender: Ein Wiedervorlage-Intervall auf einer Norm erzeugt Arbeit ohne Erkenntnis. Sie hängen stattdessen am [Source Watcher](#der-source-watcher-fremdänderungen-als-prüfereignis) und an ihrem Fassungsstand.

Das ist billig zu bauen und trotzdem der Punkt, an dem der Zweitkanal zum Archiv entweder den Nutzen verdoppelt oder das Kernversprechen zerstört. Umgekehrt gilt: Genau dieses Nebeneinander macht den Wert des Systems zum ersten Mal *vorführbar*. Dieselbe Frage, zweimal gestellt — aus dem Archiv kommen vierzig Treffer unbekannten Alters, aus der kuratierten Basis kommt eine Antwort mit Datum, Verbindlichkeitsstufe und benanntem Eigentümer.

### Einbindung: MCP-Server, nicht Skill

Faustregel: Ein **Skill** ist die *Wissensschicht* (wie geht der Agent an ein Problem heran), ein **Tool/MCP-Server** ist die *Ausführungsschicht* (etwas tatsächlich tun). Retrieval *tut etwas* → es gehört als Tool.

Konkret hat der MCP-Server mehrere Tools, eigenen State und soll auditierbar sein — genau die Kriterien, ab denen ein MCP-Server statt einer Tool-Zeile richtig ist. Bonus und zugleich USP 5: Er funktioniert mit jedem MCP-fähigen Agenten, nicht nur mit einem.

Ein *kleiner* begleitender Skill bringt dem Agenten bei, *wann* er das Retrieval nutzt. Skill = Verhalten, MCP = Fähigkeit.

### Konsultation sicherstellen

Eine Wissensbasis nützt nichts, wenn der Agent sie nicht fragt. Die Erwartung «er wird schon nachschlagen» trägt nicht: Modelle beantworten Wissensfragen bereitwillig aus dem Gedächtnis, wenn niemand sie zum Nachschlagen anhält.

**Eine harte Erzwingung ist nicht agent-unabhängig möglich.** MCP kennt keinen Mechanismus, ein Modell zu einem Werkzeugaufruf zu zwingen — die Entscheidung fällt in der Agentenschleife, und die gehört zum jeweiligen Agenten, nicht zu diesem System. Wer sie generell verspricht, verspricht etwas, das er nicht halten kann. Deshalb drei Stufen mit ehrlich verschiedener Verbindlichkeit:

| Stufe                           | Wirkung                                              | Reichweite                                                   |
| ------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------ |
| **Skill / Systemanweisung**     | «Bei Wissensfragen zuerst die Wissensbasis abfragen» | jeder MCP-fähige Agent, aber nicht garantiert                |
| **Hook der Agenten-Plattform**  | Aufruf wird vor der Antwort erzwungen                | zuverlässig, aber je Plattform verschieden — als Rezept dokumentiert, nicht gebaut |
| **Eigene Referenz-Integration** | Konsultation fest in der Antwortschleife             | garantiert, aber nur dort, wo die Schleife selbst gebaut wird |

**Zwei Nebenwirkungen, die das Systemdesign bestätigen.** Erzwungene Konsultation erzeugt viele Abfragen *ohne* guten Treffer — womit das [Vertrauenssignal](#wenn-nichts-wirklich-passt-das-vertrauenssignal) von einer Ergänzung zur Voraussetzung wird: Ohne es liefert jede beiläufige Frage den nächstbesten Abschnitt als vermeintliche Firmenregel. Und sie erhöht die Zahl der Retrieval-Aufrufe innerhalb einer einzigen Antwort, was die Entscheidung nachträglich stützt, die Vertraulichkeitsgrenze am Retrieval statt am Anfang der Anfrage zu ziehen.

**Sicherheits-Hinweis:** Lesende MCP-Server mit read-only-Rechten und auf das Wissensverzeichnis begrenzt betreiben; Tool-Allowlist für alles, was schreibt. Und: kein Tool, das die Git-Historie liest (siehe [Invarianten](#zwei-invarianten-die-diese-löschsemantik-tragen)).

------

## Wie Wissen entsteht

### Erfassen ist sofort, Prüfen ist später

Neues Wissen landet **sofort in der aktiven Basis** — auffindbar, nutzbar, aber ohne Bestätigung und deshalb als unbestätigt markiert. Die Bestätigung durch einen Reviewer ist ein späterer, nicht-blockierender Akt.

Das ist die zentrale Verfahrensentscheidung des Systems, und sie hat vier Konsequenzen:

- **Nichts geht verloren.** Es gibt keinen Ablageort für Entwürfe, in den niemand mehr hineinschaut. Wissen ist ab dem Moment des Schreibens auffindbar — markiert, aber verfügbar.
- **Die Prüfung wird bedarfsgetrieben statt zeremoniell.** Bestätigt wird, was gebraucht wird oder was in einen Konflikt gerät — nicht alles, sofort, als Bringschuld.
- **Die Hürde zum Beitragen ist niedrig.** Wer schreibt, blockiert niemanden und riskiert nichts. Sein Beitrag ist als ungeprüft erkennbar, wird niemandem als gesicherte Wahrheit untergeschoben und erreicht kein Cloud-Modell.
- **Die harten Garantien bleiben.** Der strict-Modus liefert in Audit-Kontexten ausschliesslich Bestätigtes, und der Cloud-Index enthält nur bestätigt klassifizierte Abschnitte.

Der menschliche Prüfschritt ist damit kein Tor am Eingang, sondern eine sichtbare Eigenschaft am Inhalt — und der Übergang `unconfirmed` → `confirmed` ist der Moment, in dem Wissen verbindlich wird.

**«Später» heisst nicht «zwingend später».** Wer im Editor schreibt und die vorgeschlagene Einstufung gleich durchsieht, darf im selben Vorgang bestätigen. Entscheidend ist nicht der Zeitpunkt, sondern zweierlei: dass die Bestätigung ein eigener menschlicher Akt *nach Sicht der Einstufung* ist, und dass ihr Ausbleiben den Schreibvorgang nicht aufhält.

### Die Inbox: Warteraum für eine Bestätigung

Der Ordner ist das Bundle, und das Bundle ist die Berechtigungsgrenze. **Die Ordnerwahl entscheidet damit, wer lesen darf** — eine Governance-Entscheidung, und die gehört dem Menschen.

Daraus folgt aber nicht, dass die Maschine schweigen soll. Sie später raten zu lassen, aus einem undifferenzierten Haufen, ist die schlechtere Hälfte des Handels: Dann wird die Inbox ein Sammelbecken, dem sich niemand stellt. Also wird **das Ziel beim Anlegen mitgegeben** und der Mensch **bestätigt nur noch**:

- Neu erzeugte und importierte Notizen landen **im Eingang ihres Ziel-Bundles** (`<Bundle>/inbox/`), mit dem Ziel in den Metadaten. Dort lesen sie genau die, die sie nach dem Ablegen ohnehin lesen. Jede Notiz darin kennt ihr Ziel bereits; Ablegen ist ein Klick, keine Entscheidung. *(Geändert 2026-11-17, [`entwurf/eingang-je-bundle.md`](entwurf/eingang-je-bundle.md). Vorher landete alles in einem einzigen Eingangs-Bundle; weit gelesen zeigte es die Notizen aller Projekte allen, eng gelesen verbarg es eine neue Notiz vor ihrer Verfasserin.)*
- Ein Ziel ist Pflicht. Nur Importe und Notizen in Quarantäne dürfen ohne Ziel kommen; sie landen im **allgemeinen Eingang**, einem eigenen Bundle `inbox` mit engem Leserkreis — nur wenige, fail-closed.
- Die Inbox ist **voll indiziert und auffindbar**. Kein Vorraum vor dem Index: Es gibt keinen Ablageort für Entwürfe, in den niemand mehr hineinschaut.
- Ihr Füllstand ist im Editor **dauerhaft sichtbar**, nicht als Abzeichen, das erscheint, wenn es zu spät ist. Eine Inbox, die still anwächst, ist genau die Entwurfsablage, die dieses System nicht baut.
- **Einordnen im Editor** (*seit 2026-11-14*): «Einordnen» auf der Startseite öffnet ein Fenster, das die Inbox Notiz für Notiz vorlegt — Titel (oder «ohne Titel»), Pfad, der Anfang des Textes und «Ansehen». Darunter jedes mögliche Ziel (Bundles und die Ordner darin, nicht das Bundle der Inbox) mit seinem Leserkreis; wo dieser vom Leserkreis der Inbox abweicht, steht «anderer Leserkreis». Das vorgeschlagene Ziel ist vorausgewählt, Ablegen bleibt ein Klick. Ein Ordner, den es noch nicht gibt, lässt sich eintippen. Danach kommt die nächste Notiz; «Überspringen» lässt eine warten; nach der letzten schliesst das Fenster. Eine Ablehnung steht im Fenster. Bei leerer Inbox ist der Knopf gesperrt, die Zeile mit dem Füllstand bleibt.

Sie heisst `inbox`. Nicht «Quarantäne» — der Begriff ist für PII-Treffer belegt, die gar nicht erst committet werden — und nicht «Draft».

**Ablegen ist ein echter Umzug, aber nur dort, wo einer gefahrlos ist.** Zeigt nichts auf die Notiz, kann nichts brechen; siehe [Physischer Schnitt und Umzüge](#physischer-schnitt-und-umzüge). Sobald etwas auf sie zeigt, wird der Umzug abgelehnt und der Supersessions-Pfad erklärt — und verengt das Ziel den Leserkreis, ist auch der falsch, dann wird gelöscht.

### Wem eine Prüfung zugeschrieben wird

Der Akteur wird serverseitig gesetzt — der MCP-Prozess ist `agent`, das Editor-Backend ist `human` —, und das ist eine Prozessgrenze, keine Benutzergrenze.

Für die Zuschreibung reicht das nicht: Das Format liest seine Vertrauensstufe an `verified[].by` ab, also daran, ob der Eintrag einen *Menschen* nennt. Ohne eine Angabe müsste die Bestätigung entweder einen erfundenen Namen schreiben — dann behauptet sie eine Prüfung, die niemand zuordnen kann, und die Stufe steigt auf diese Behauptung hin — oder einen anonymen Akteur, und ein vollständig geprüftes Bundle liest sich bei jedem Consumer als unbelegt. Beides still, beides falsch.

Deshalb bestätigt nur eine Person, die der Server kennt: angemeldet über den Identity Provider (ADR 0011, ADR 0014) oder, wer taflux allein betreibt, die Einzelperson aus der Konfiguration des Servers (ADR 0016). Ohne Person lehnt der Server ab.

- Es ist zugleich der Moment, in dem die *Behauptung* entsteht: Der Eintrag `{ by: human:<Kennung der Person>, at, hash }` wird in diesem Commit geschrieben und trägt die Zuschreibung von da an selbst. Der Export braucht nichts mehr nachzutragen.
- Die Regel sitzt in der Schreiboperation, nicht in der Oberfläche. Läge sie nur im Editor, wäre sie auf einem Weg durchgesetzt und auf dem anderen nicht — und eine Regel, die nur einen von zwei Wegen kennt, ist keine.

Bis 2026-11-18 stand hier ein `operator` in `schema/repo.md`. Jeder Mensch am Editor konnte ihn setzen; er war ein behaupteter Name, kein geprüfter. ADR 0014 hat ihn abgeschafft.

### Bestandsübernahme: Import ohne Prüfstau

Der Normalfall des Systems ist, dass Wissen einzeln entsteht. Es gibt aber einen zweiten, wirtschaftlich wichtigen Fall: Ein Kunde hat zwanzig Jahre Dokumente und will einen Teil davon als kuratierte Basis führen. Das ist eine einmalige Massenoperation, und sie bricht **drei** Mechanismen, die für den Einzelfall ausgelegt sind. Alle drei brauchen einen ausdrücklich anderen Pfad.

**Erstens: Importiertes geht nicht in den proaktiven Prüfbestand.** Der rollierende Prüfzyklus regelt seine eigene Herabstufungsrate über eine Backlog-Obergrenze — er regelt nicht, wie viel Unbestätigtes von aussen hereinkommt. Ein Import von 5'000 Abschnitten geht daran vollständig vorbei: Der Kunde öffnet die Ansicht *Zur Prüfung*, sieht 5'000 Einträge und öffnet sie nie wieder. Das ist wörtlich der Ausfall, vor dem dieses Dokument warnt — ein überfüllter Backlog wird ignoriert, und das Verfahren wird zur Fassade.

Die Regel lautet deshalb: **Importierte Abschnitte tragen eine Herkunftsmarkierung (`origin: import`) und erscheinen nicht in der Prüfansicht, bis das Retrieval sie trifft.** Sie liegen im Index, sind über das lokale Modell voll nutzbar, sind als importiert und ungeprüft markiert — und werden erst dann zur Bestätigung vorgelegt, wenn jemand tatsächlich eine Antwort auf sie stützt. Wer nach der Spesenregelung fragt, prüft die Spesenregelung; die 4'800 Abschnitte, nach denen nie jemand fragt, kosten niemanden eine Minute.

Das ist keine Ausnahme vom Prinzip, sondern seine konsequenteste Anwendung: Die Prüfung ist bedarfsgetrieben, und **Gebrauch entscheidet, was Prüfung verdient.** Die Herkunftsmarkierung fällt weg, sobald ein Mensch den Abschnitt bestätigt — ab dann ist er gewöhnliches kuratiertes Wissen und unterliegt dem normalen Prüfzyklus.

**Zweitens: Die Prüf-Kaskade ist während des Imports aus.** Sie vergleicht jeden neuen Abschnitt mit den ähnlichsten bestehenden — bei 5'000 auf einmal feuert sie kombinatorisch und erzeugt Zehntausende Meldungen. Stattdessen läuft **einmal nach dem Import ein Clustering** über den importierten Bestand: nicht 5'000 Einzelmeldungen, sondern Nester nahezu gleicher Aussagen, je Nest eine Entscheidung. Drei Fassungen desselben Reglements, alle `current` — das ist der Regelfall in einem gewachsenen Archiv, nicht der Ausnahmefall.

Der Nebennutzen ist beträchtlich: Der Lauf erzeugt einen **Befund** über den Bestand — wie viele Widerspruchsnester es gibt, wie viele Regelungen seit Jahren unberührt sind. Das ist ein Ergebnis, das ohne jede weitere Nutzung des Systems Wert hat.

**Drittens: PII ist beim Import eine Sperre, keine Warnung.** Zwanzig Jahre Projektdokumente enthalten Namen, Adressen und Telefonnummern, und ein Massenimport schriebe sie in eine Historie, die per Konstruktion nicht umgeschrieben wird. Beim manuellen Schreiben genügt eine Warnung, weil ein Mensch danebensitzt und entscheidet. Bei 5'000 Dateien sitzt niemand daneben.

Der Import-Pfad braucht deshalb **Quarantäne statt Warnung**: Was ein PII-Muster trifft, wird gar nicht erst committet, sondern landet in einer Ausschlussliste, die der Kunde durchsieht und einzeln freigibt oder verwirft. Damit ist der PII-Schutz aus Meilenstein 8 **Voraussetzung jedes Imports**, nicht eine spätere Ergänzung.

**Was aus den Quelldokumenten übernommen werden darf — und was nicht.** Viele Firmen stempeln ihre Dokumente («CONFIDENTIAL», «INTERN», Kopfzeilen-Klassifizierung). Solche Marker sind auswertbar, aber nur in eine Richtung:

- **Marker vorhanden → Klassifizierung setzen.** Das ist eine Höherstufung gegenüber dem Vorgabewert und damit restriktiv und unkritisch.
- **Marker fehlt → keine Vermutung.** Das Fehlen eines Stempels ist kein Beleg für Unbedenklichkeit; die meisten alten Dokumente sind schlicht nie markiert worden. Es gilt die Fail-closed-Regel.
- **Eine Bestätigung wird nie aus einem Dokument abgeleitet.** Ein Stempel sagt etwas über die *Vertraulichkeit* aus, nichts darüber, ob ein Mensch den Inhalt geprüft hat. Diese beiden Achsen dürfen hier nicht zusammenrutschen: Importiertes ist ausnahmslos `unconfirmed`.

**Die bestehende Architektur fängt den Rest ab, und zwar gratis.** Weil alles Importierte `unconfirmed` ist und Unbestätigtes nach der Fail-closed-Regel nie in den Cloud-Index kommt, ist ein importiertes Archiv von Tag eins über das lokale Modell voll nutzbar und für jedes Cloud-Modell unsichtbar — bis ein Mensch abschnittsweise etwas anderes entscheidet. Der Massenimport ist damit sicherheitstechnisch der harmloseste Weg, viel Wissen in das System zu bekommen.

**Eine Kopplung, die vertraglich gehört, nicht in den Code:** Die Importmenge muss zur zugesagten Prüfkapazität des Kunden passen. Wer 10'000 Abschnitte importiert und eine Stunde pro Woche prüft, hat kein kuratiertes Wissen gekauft, sondern einen grösseren Haufen Ungeprüftes.

**Die Konvertierung: fremdes Format wird Markdown, taflux schneidet die Abschnitte.** Übernommene Dokumente liegen als PDF, Word, Präsentation oder Scan vor, nicht als Markdown. Die Umwandlung übernimmt ein fertiges Dokumentenverstehen-Werkzeug (**Docling**, MIT-lizenziert, vollständig lokal lauffähig — die harte Bedingung für den geschlossensten Raum, an der die gehosteten Alternativen ausscheiden). Drei Festlegungen dazu:

- **Konvertiert wird mit dem bildverstehenden Modell, nicht mit der schnellen Layout-Pipeline.** Sie ist bei ungewöhnlichen Layouts deutlich robuster, und Laufzeit ist bei einem einmaligen Lauf kein Kriterium. Der zweite Weg existiert nicht als «schneller Modus», sondern als **Reproduzierbarkeit**: dieselbe Quelle nach einem Modellwechsel erneut konvertieren und alt gegen neu stellen.
- **Die Seitenreferenz ist Pflicht.** Ein bildverstehendes Modell erfindet plausibel, wo eine Layout-Pipeline sichtbar bricht: Statt einer erkennbar kaputten Tabelle entsteht eine saubere Tabelle mit einem falschen Wert. Deshalb trägt jeder übernommene Abschnitt den Rückweg auf Seite und Stelle des Quelldokuments. Ohne ihn kann ein Reviewer nicht prüfen, was er bestätigt — und die Bestätigung wäre wertlos.
- **Das Werkzeug konvertiert, taflux chunkt.** Die eingebauten Chunker der Konvertierungswerkzeuge werden bewusst nicht genutzt: Ihre Grenzen sind nicht stabil, und stabile Abschnitts-IDs sind die Voraussetzung für Referenzen, Abschnittszeilen und Löschsemantik. Gebraucht wird von der Konvertierung die **Überschriftenhierarchie**; das Zerlegen entlang der Überschriften bleibt Sache der Kern-Bibliothek.

Damit ist eine Konvertierung Modellausgabe, die anschliessend als Quelle committet wird — was nur deshalb vertretbar ist, weil der Importpfad ohnehin `origin: import`, keine Bestätigung und die bedarfsgetriebene Vorlage erzwingt. Diese Kopplung ist kein Zufall und darf nicht gelockert werden.

**Lizenzen sind Sache des Übernehmenden.** Wer ein fremdes Werk übernimmt — eine Norm, ein Herstellerhandbuch, ein Regelwerk —, verantwortet, ob er das darf. Das ist dieselbe Verantwortung wie beim Ablegen in einem Dokumentenmanagement, und das System übernimmt sie ausdrücklich nicht: keine Vorgabewert-Regel, keine Prüfung, keine Zusicherung. Was es tut, ist ein Hinweis am Übernahme-Übergang — *hochgeladene Dokumente werden mit KI verarbeitet und dauerhaft in einer Historie abgelegt; Lizenzbestimmungen beachten* — und derselbe Hinweis im rechtlichen Vorbehalt. Wer ein Werk nicht halten darf, hält stattdessen fest, was daraus für die Firma folgt; das ist ohnehin der bessere Inhalt einer kuratierten Basis.

**Jeder importierte Abschnitt trägt einen Herkunftszeiger** auf das Quelldokument — einen `sources`-Eintrag der Datei mit Dokumentkennung des Quellsystems, Fassung und einem Hash über den extrahierten Text unter `taflux:` (`doc`, `version`, `hash`), nie den Dateipfad im Klartext, weil Pfadnamen in Projektarchiven regelmässig Personennamen enthalten. Der Zeiger ist die Voraussetzung für alles Weitere.

### Recherche als Schreibvorgang

Öffentliches Wissen ergänzt Firmenwissen sinnvoll — der Web-Zugriff steht aber nur im Cloud-Profil zur Verfügung. Der Weg ist deshalb **sequenziell, nie gleichzeitig**: Recherchiert wird im Cloud-Profil, wo kein Geheimnis im Kontext liegt; was bewahrenswert ist, wird geschrieben; die lokale Sitzung liest es danach aus dem vollen Index.

**Das braucht keinen neuen Mechanismus.** Der Mensch entscheidet «das behalten wir», der Agent ruft über den Lern-Skill `create_section` auf und setzt Klassifizierung, Gültigkeit und Verbindlichkeit; eine Bestätigung schreibt er nicht. Der Review macht es cloud-fähig. Recherche ist ein Schreibvorgang, dessen Anlass eine URL statt eines Gesprächs war — und der Umweg über den bewussten Schreibvorgang ist nicht der Preis, sondern der Zweck: Statt eines flüchtigen Werkzeug-Ergebnisses, für das niemand geradesteht, entsteht ein belegter, geprüfter Abschnitt.

Ein `sources`-Eintrag der Datei hält die Herkunft fest — die URL in `resource`, darunter `taflux: { researched_at, query }` —, und der Abschnitt verweist mit `sources: [<id>]` darauf. Die Fragestellung (`query`) wird am ehesten vergessen und am schmerzlichsten vermisst — ohne die ursprüngliche Fragestellung lässt sich eine Recherche nicht wiederholen.

**Die abgerufenen Seiten werden nicht gespeichert.** Naheliegend wäre eine Kopie als Schutz gegen verschwindende Quellen; drei Gründe sprechen dagegen, und der letzte ist der harte: Es bläht das Repository, es erzeugt ein abgeleitetes Artefakt ohne Verantwortlichen — und es ist eine **urheberrechtliche Frage**, fremden Seiteninhalt dauerhaft in eine Historie zu schreiben, die ausdrücklich nicht umgeschrieben wird. Aufbewahrt werden URL, Abrufdatum und höchstens ein kurzes Zitat.

**Die Websuche selbst ist kein Bauteil dieses Systems.** Gängige Agenten-Oberflächen bringen Suchanbieter, Extraktion und Ergebnis-Neuordnung als Konfiguration mit, jeweils auch selbst betreibbar. Empfehlenswert ist, die Extraktion auf den Hauptinhalt zu begrenzen und Navigation, Fusszeilen und Werbung auszuschliessen — nicht aus Sicherheitsgründen, sondern weil rohes Seitenmaterial das Kontextbudget sprengt. Die Fähigkeit wird ausschliesslich im Cloud-Profil aktiviert.

### Der Source Watcher: Fremdänderungen als Prüfereignis

Wissen, das aus einem Bestandsdokument stammt, veraltet dort, wo es herkommt — und der Import ist einmalig. Der Source Watcher beobachtet die importierten Dokumente und führt Änderungen in das Prüfverfahren über. Er ist ausdrücklich **kein Konnektor**: Er überträgt nichts, er meldet. Bei einer Synchronisation bestimmt das Quelldokument den Zustand der Basis, und niemand entscheidet; hier erzeugt es ein Ereignis, und der Commit trägt den Namen eines Menschen. Auch das Leitprinzip bleibt gewahrt — der Vorschlag ist flüchtig und kein abgeleitetes Artefakt; abgeleitet und wegwerfbar bleiben nur Index, `index.md` und Verweisliste.

**Zwei Stufen, weil Beobachten und Verstehen völlig verschieden teuer sind.**

- **Stufe 1 — Metadaten, für \*alle\* Dokumente mit Herkunftszeiger.** Änderungszeitstempel und Delta-Abfragen der Quellsysteme, ohne Dokumentkonvertierung, ohne Embedding, ohne LLM. Ein Lauf über zehntausend Dateien ist eine Frage von Sekunden.
- **Stufe 2 — semantischer Diff und Änderungsvorschlag.** Teuer, deshalb bedarfsgetrieben: ausgelöst, wenn das Retrieval einen betroffenen Abschnitt trifft oder ein Reviewer ihn öffnet. Damit gilt dieselbe Regel wie beim Import — Gebrauch entscheidet, was Prüfung verdient.

**Die Herabstufung hängt nicht an Stufe 2 und nicht an einem Menschen.** Meldet Stufe 1 eine Änderung, werden die betroffenen Abschnitte sofort und maschinell wiedereröffnet (`reopened: { at, reason: source }`) und committet — dieselbe Asymmetrie wie überall im System: Herabstufen ist restriktiv und deshalb maschinell erlaubt, Bestätigen ist menschlich. Die Folgen treten damit ohne Wartezeit ein: Der Abschnitt verlässt nach der Fail-closed-Regel den Cloud-Index, bleibt lokal voll nutzbar und wird mit sichtbarem Vermerk ausgeliefert («Quelle am 3. August geändert, noch nicht nachgeführt»). Eine sichtbare Lücke statt einer stillen Falschauskunft.

**Was nur ein Vorschlag ist, bleibt einer.** Eine gelöschte Quelle ist ein Herabstufungsgrund und ein Vorschlag auf `retired` — nie ein automatischer Statuswechsel. Ein aufgeräumter Ordner ist keine Entscheidung, und wer das anders behandelt, lässt geltendes Firmenwissen verschwinden, weil jemand eine Ablage sortiert hat.

**Drei Vorkehrungen, ohne die der Source Watcher im Feld scheitert:**

- **Berührung ist keine Änderung.** Verschoben, umbenannt, neu berechtigt — der Zeitstempel bewegt sich, der Inhalt nicht. Verglichen wird deshalb ein Hash über den *extrahierten Text*, nicht über die Datei. Sonst bricht die Cloud-Basis über Nacht ein, weil jemand eine Bibliothek umgeräumt hat.
- **Obergrenze pro Lauf.** Überschreitet die Zahl der Herabstufungen einen Schwellwert, hält der Lauf an und meldet das dem Reviewer, statt still weiterzulaufen. Dieselbe Rückkopplung wie beim rollierenden Prüfzyklus, nur gegen einen Auslöser von aussen.
- **Die Kappungsregeln der Prüf-Kaskade gelten auch hier.** Sonst kehrt der Ausfall zurück, vor dem dieses Dokument durchgängig warnt: Ein überfüllter Prüfbestand wird ignoriert, und das Verfahren wird zur Fassade.

**Was der Source Watcher aus den Berechtigungen der Quelle liest — und was nicht.** Eine eng berechtigte Bibliothek ist ein Indiz für Vertraulichkeit, und dieses Signal wird ausgewertet, aber nur in eine Richtung und nur für eine Frage:

| Quelle                                                       | Signal | Wirkung                                          |
| ------------------------------------------------------------ | ------ | ------------------------------------------------ |
| Zugriff auf wenige benannte Gruppen beschränkt, Vererbung gebrochen | eng    | Klassifizierung wird höhergestuft (bis `secret`) |
| Für die ganze Organisation lesbar                            | breit  | keine Wirkung — **nie** eine Herabstufung        |
| Nachträglich enger berechtigt                                | eng    | Höherstufung plus Prüfvorlage                    |

Das ist dieselbe Regel wie bei den Klassifizierungs-Markern im Dokument («CONFIDENTIAL» in der Kopfzeile): auswertbar, aber nur höherstufend, und fail-closed, wo kein Signal vorliegt. **Es ist ausdrücklich keine Leseregel für Menschen.** Der Leserkreis folgt allein dem [Bundle](#bundles-berechtigung-zusammenhang-und-vorrang); die Klassifizierung entscheidet, welches *Modell* verarbeiten darf. Ehrlicher Vorbehalt: Dokumente sind oft eng berechtigt, weil sie unfertig sind, nicht weil sie geheim sind. Weil Höherstufung restriktiv ist, darf sie trotzdem automatisch laufen — der Preis ist unnötig lokale Verarbeitung, nicht ein Leck.

**Der Source Watcher darf nie mehr sehen als der Leserkreis seines Ziel-Bundle.** Ein Dienstkonto pro Bundle, gebunden an eine benannte Menge von Bibliotheken; übersteigt sein Sichtbereich den Bundle, verweigert der Source Watcher den Start. Damit ist der naheliegendste Leckweg — Inhalt aus einer eng berechtigten Quelle landet über den Umweg der Basis bei einem breiteren Leserkreis — **durch Konstruktion ausgeschlossen** statt durch eine Prüfregel. Dieselbe Denkweise wie beim `secret`-Schutz: Schutz durch Abwesenheit, nicht durch korrekten Regelcode. Welche Quellen in welchen Bundle übernommen werden, bleibt damit eine kuratorische Entscheidung mit Berechtigungswirkung — kein Massenzug über alles, was ein Dienstkonto zufällig erreicht.

**Die PII-Quarantäne läuft dauerhaft mit.** Was für den einmaligen Import gilt, gilt für jeden Lauf: Was ein PII-Muster trifft, wird nicht committet, sondern in die Ausschlussliste geschrieben. Der [PII-Schutz](#meilenstein-8--pii-schutz-und-bestandsübernahme) ist damit nicht das Gate eines einmaligen Vorgangs, sondern eine Betriebskomponente.

#### Überwachte Webquellen: Wert statt Diff

Für Webquellen ist die Stufe-1-Mechanik nicht nur anwendbar, sondern **besser** — weil sich statt eines Hashes ein *Wert* extrahieren lässt. Ein Hash meldet «etwas hat sich geändert»; ein Wert meldet «4.2 → 4.3». Das ist handlungsfähig, weitgehend fehlalarmfrei (der Werbeblock liegt nicht im Selektor), deterministisch aus der Quelle reproduzierbar — und formal bereits ein Tripel, also ein früher Anschluss an [Meilenstein 9](#meilenstein-9--governance-tiefe).

Die Extraktion folgt einer festen Rangfolge, und wer sie umdreht, kauft sich Wartungsaufwand:

1. **Strukturierte Quelle** — Feed, API, eingebettetes JSON. Übersteht Neugestaltungen der Seite.
2. **Textanker** — der Wert hinter einer Beschriftung. Beschriftungen überleben Neugestaltungen besser als Dokumentstrukturen.
3. **Struktur-Selektor** — funktioniert immer, hält am kürzesten.

**Gebaut wird das nicht selbst.** Für Einrichtung, Zeitplan, Abruf und Benachrichtigung gibt es ausgereifte quelloffene Werkzeuge mit visueller Selektor-Auswahl, selbst betreibbar. taflux konsumiert deren Benachrichtigung als Prüfereignis: Der Payload trägt `section_id`, Quelle sowie alten und neuen Wert; der Abschnitt wird auf `unconfirmed` gesetzt, committet und mit beiden Werten vorgelegt. In taflux entsteht dafür ein Webhook-Empfänger und das Feld `monitor` — keine Abruflogik, kein Zeitplaner, keine Browser-Automatisierung.

**Die Reihenfolge ist fest:** erst recherchieren, schreiben und prüfen — dann entscheidet ein Mensch, ob ein Wert darin überwacht gehört. Vorher existiert die `section_id` nicht, auf die sich der Monitor bezieht. Das ist kein Mangel, sondern die richtige Reihenfolge: Überwacht wird, was sich als bewahrenswert erwiesen hat.

**Vier Vorkehrungen, ohne die es im Feld scheitert:**

- **Ein leerer oder mehrdeutiger Treffer ist ein Fehler, kein Wert.** Niemals als «der Wert ist jetzt leer» auswerten — sonst stuft eine Neugestaltung über Nacht zwanzig Abschnitte herab.
- **Eine Plausibilitätsregel je Monitor** (muss wie eine Versionsnummer aussehen, Zahl in einem Bereich). Sie fängt den gefährlicheren Fall: Der Selektor trifft das falsche Element und liefert brav einen Unsinnswert.
- **Ein gebrochener Monitor stuft herab und meldet einen Betriebsfehler.** Er führt nie still den letzten bekannten Wert weiter.
- **Wenige, kuratierte Monitore.** Selektoren verrotten wie Ende-zu-Ende-Tests; die Grössenordnung sind Dutzende, nicht Hunderte.

**Die Melder-Linie gilt unverändert:** Der Monitor meldet einen Wert, er schreibt ihn nicht. Den neuen Wert committet ein Mensch. Andernfalls wäre es die fortlaufende Synchronisation, die dieses Dokument ausschliesst.

**Sprachregelung, die eingehalten werden muss.** Neu erfasstes Wissen ist **sofort** verfügbar — das ist eine Eigenschaft des Schreibwegs. Fremdänderungen werden **zeitnah** gemeldet, mit einem Restfenster in der Grösse des Abfragerhythmus; über Änderungsbenachrichtigungen der Quellsysteme schrumpft es auf Sekunden, verschwindet aber nie. Recherchiertes Wissen ist **so aktuell wie die letzte Recherche, mit sichtbarem Datum bei jeder Auslieferung** — bescheidener als die beiden anderen, und genau deshalb haltbar. Der Unterschied zum Status quo — dieselbe Regel bleibt jahrelang unbemerkt falsch — ist gross genug, dass er keine Übertreibung braucht. Wer hier mehr verspricht, verkauft eine Zusage, die der erste aufmerksame Kunde widerlegt.

### Veraltung: ereignisgesteuert, quellgesteuert, rollierend

Wissen veraltet auf drei verschiedene Arten, und sie brauchen drei verschiedene Mechanismen:

1. Ereignisgesteuert (der Regelfall), durch Schreibvorgang innerhalb taflux als Auslöser
2. Quellgesteuert, Schreibvorgang am Quelle als Auslöser
3. Rollierend, periodischer Lauf (Ablaufdatum)

Mit dem [maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben) kommt eine vierte hinzu, die als einzige **keinen Auslöser braucht**: die laufende maschinelle Prüfung des Bestands gegen sich selbst (`ai_review.status: conflict`), ergänzt um den [Veraltungshinweis](#der-veraltungshinweis-flüchtiges-wissen-ohne-ablage) als menschlich ausgelöstes Prüfereignis ohne Schreibvorgang. Beide zielen auf die stille Veraltung, die den drei anderen strukturell entgeht.

**Der Regelfall ist ereignisgesteuert.** Neues Wissen trifft ein, das älterem widerspricht oder ihm ähnelt — dann ist das ältere möglicherweise überholt. Dieser Fall wird beim Schreiben erkannt und dem Reviewer *zusammen mit dem neuen Abschnitt* vorgelegt: Er prüft nicht nur den Neuzugang, sondern auch die betroffenen bestehenden Abschnitte und entscheidet über deren Gültigkeit. Jede Prüfung hängt eine Bestätigung an `verified` an.

Das ist der Hauptmechanismus, und er ist stärker als das, was der Wettbewerb bietet: Guru erkennt Dubletten beim Schreiben, zieht aber keine verbundenen Karten in die Prüfung nach.

**Zwei Kappungsregeln, damit das Verfahren nicht an seinem eigenen Erfolg erstickt.** Zieht jeder neue Abschnitt beliebig viele alte in die Prüfung, wächst die Prüflast überproportional zur Schreiblast — und ein überfüllter Backlog wird ignoriert, womit das ganze Verfahren zur Fassade wird. Deshalb:

- **Mengenbegrenzung:** höchstens die *k* ähnlichsten Abschnitte, und nur oberhalb eines Ähnlichkeits-Schwellwerts. Beides konfigurierbar, Startwerte im Feld-Test kalibrieren.
- **Trennung nach Härte:** Ein **Widerspruch** (ab Meilenstein 9 deterministisch erkannt) ist hart und wird immer und vorrangig vorgelegt. Eine blosse **Ähnlichkeit** ist weich, wird nachrangig gelistet und darf bei Überlast zurückgestellt werden.

**Der zweite Fall ist stille Veraltung — und der Kaskaden-Mechanismus greift dort nicht.** Sein Auslöser ist immer ein Schreibvorgang *in der Basis*; wo keiner stattfindet, feuert er nie. Genau so verhält sich aber ein grosser Teil der realen Veraltung:

- Der Dienstleister, dessen Vertrag ausläuft — niemand schreibt «wir arbeiten nicht mehr mit denen».
- Das interne Werkzeug, das seit Monaten niemand mehr startet; der Abschnitt «So beantragst du Zugriff» bleibt `current` und `confirmed`.
- Die abgegebene Zuständigkeit. Niemand dokumentiert Abwesenheit.
- Die Rechtslage, die sich ausserhalb des Systems geändert hat.

Das Muster ist immer dasselbe: **Veraltung durch Abwesenheit eines Ereignisses** — und sie trifft ausgerechnet die Abschnitte, die niemand mehr anfasst, also jene, denen am wenigsten zu trauen ist, während sie das Gütesiegel `confirmed` tragen.

**Ein grosser Teil dieser Fälle hinterlässt trotzdem eine Spur — nur nicht in der Basis.** Der auslaufende Vertrag, die geänderte Zuständigkeit, die neue Fassung einer Richtlinie: In den Quelldokumenten des Kunden bewegt sich etwas. Der [Source Watcher](#der-source-watcher-fremdänderungen-als-prüfereignis) verwandelt genau das zurück in ein Ereignis und ist damit der zweite Mechanismus — **quellgesteuert**, mit demselben Ablauf wie der ereignisgesteuerte Fall, nur mit einem Auslöser von aussen.

**Recherchiertes Wissen ist ein eigener Fall — und zerfällt in zwei.** Wissen aus einer [Recherche](#recherche-als-schreibvorgang) altert anders als Firmenwissen, weil seine Quelle ausserhalb liegt und niemandem gehört:

- **Schlussfolgerungen (der Regelfall).** «Anbieter X unterstützt seit Version 4 kein LDAP mehr, deshalb migrieren wir auf Y» bleibt richtig, auch wenn die Herstellerseite einen Tippfehler korrigiert. Hier ist die URL ein **Beleg, kein Herkunftszeiger**: Es wird nicht abgefragt, und es trägt allein der rollierende Zyklus — mit verkürztem Vorgabeintervall für alles mit `source_url`. Das Verkürzen darf die KI setzen, weil es restriktiv ist; Verlängern bleibt menschlich. In der Prüfansicht sieht der Reviewer Recherchedatum und Fragestellung und wiederholt die Recherche.
- **Überwachte Werte (die Ausnahme).** Enthält ein Abschnitt einen Wert mit stabiler Form — Versionsstand, Preis, Ablaufdatum, Support-Status —, lohnt eine Überwachung. Sie ist ein eigener, bewusster Akt und läuft über den [Source Watcher](#überwachte-webquellen-wert-statt-diff).

Der Unterschied ist wichtig genug für eine Schreibregel: **Befund und Schlussfolgerung dürfen in einem Abschnitt stehen, aber der Abschnitt gilt dann als Schlussfolgerung** und altert nach deren Rhythmus. Wer den Befund gesondert überwachen will, trennt ihn ab.

**Für den Rest bleibt ein rollierender Prüfzyklus mit Rückkopplung.** Er ist der blinde Mechanismus für alles, was weder ein Schreibvorgang noch eine Quelländerung erwischt. Jeder Abschnitt trägt seine Bestätigungen und ein Prüfintervall, daraus ergibt sich `stale_after`. Ein periodischer Lauf nimmt die **ältesten abgelaufenen** Abschnitte, setzt `reopened: { at, reason: interval }`, committet das und legt sie damit dem Review vor. Bis ein Lauf ihn auswählt, bleibt ein überfälliger Abschnitt bestätigt und exportiert ein `stale_after` in der Vergangenheit. Ein Mensch bestätigt sie erneut — oder stellt fest, dass sie nicht mehr gelten.

Das ist bewusst eine echte Zustandsänderung und keine blosse Anzeige. Drei Gründe:

- **Sie ist im Audit sichtbar.** Eine Wiedereröffnung ist ein Commit mit Datum und Grund; eine Markierung im Retrieval hinterlässt keine Spur.
- **Sie hat Konsequenz.** Nach der Fail-closed-Regel verlässt der Abschnitt den Cloud-Index. Eine Markierung dagegen kann man ignorieren, und genau das passiert mit Hinweisen, die folgenlos bleiben.
- **Sie ist ehrlich.** Eine Bestätigung aus dem Jahr davor behauptet etwas, wofür niemand mehr geradesteht.

**Die Rückkopplung ist der entscheidende Teil.** Der Lauf arbeitet nicht «alle 14 Tage die 20 ältesten» ab, sondern nimmt **so viele der ältesten, dass der offene Prüfbestand eine Obergrenze nicht überschreitet**. Ohne diese Kopplung hätte das System einen Regelkreis ohne Rückführung: Läge die Herabstufungsrate dauerhaft über der Bestätigungsrate, wüchse der unbestätigte Bestand monoton, bis am Ende alles unbestätigt und der Cloud-Index leer wäre — ein stiller Ausfall von USP 2, ohne dass jemand einen Fehler gemacht hätte.

Mit der Kopplung reguliert sich der Zyklus selbst: Wird fleissig geprüft, läuft er zügig; wird wenig geprüft, staut sich nichts auf, sondern der Zyklus pausiert. Die Folge einer vernachlässigten Prüfung ist ein langsamerer Umlauf, nicht ein Zusammenbruch.

*Umsetzungsstand 2026-11-19 (ADR 0023):* Die Obergrenze gilt **je Bundle**, weil jedes Bundle eigene Bestätigende hat; ein Team, das nicht prüft, hält nur seinen eigenen Umlauf an. Gezählt wird, was der Zyklus selbst geöffnet hat und noch niemand bestätigt hat. Den Lauf startet der Server des Editors einmal täglich; von Hand mit `run_review_cycle` (admin).

**Das Prüfintervall gehört an den `type`, nicht an das System.** Ein Konfigurationswert oder ein Dienstleisterkontakt gehört quartalsweise angeschaut; Unternehmenswerte und arc42-Architekturentscheidungen stehen jahrelang richtig. Ein einziges globales Intervall erzeugt deshalb entweder unnötige Prüflast oder ist für das Volatile zu lang. Die Vorgabewerte stehen darum pro `type` im Vokabular (etwa: `service` und `guideline` drei Monate, `arc42-section` und `concept` zwölf, `value` und `vision` vierundzwanzig) und pro Datei (`taflux.defaults`) und pro Abschnitt überschreibbar.

**Mit dem [maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben) trägt derselbe Eintrag zwei weitere Vorgaben:** den Autonomie-Deckel — wie viel Pflegezuständigkeit ein Abschnitt dieser Art höchstens erreichen darf, etwa `policy` keine, `guideline` begrenzt, `faq` und `concept` weitgehend — und den Grenzwert der Erneuerungskette. Beide sind Vorgaben wie das Intervall; der Deckel kann je Datei weiter gesenkt werden, es gilt der strengere. Weil `type` und `tag` die [Freigabe-Warteschlange](#der-fluss) durchlaufen, ist damit auch der Deckel menschlich freigegeben.

**Was der Reviewer sieht.** Eine eigene Ansicht *Zur Prüfung*, sortiert nach Alter, filterbar nach fachlichem Eigentümer, mit einer Bestätigen-Aktion **pro Abschnitt**. Sie unterscheidet zwei Arten von Arbeit, weil sie unterschiedlich viel kosten:

- **Eine Maschine fragt etwas** (`proposed_changes` nicht leer) — sie will eine Achse ändern, die ihr nicht gehört, und der Wunsch wirkt bereits fail-closed. Steht **vor** allem anderen, weil dies der einzige Posten ist, der etwas *kostet*, solange er liegt: Der Abschnitt bleibt aus jedem filternden Raum draussen, bis jemand antwortet. Ein ignorierter Vorschlag ist kein wachsender Rückstau, sondern ein leiser Verlust an Reichweite.
- **Noch nie geprüft** (kein `human:`-Eintrag) — neu erfasstes Wissen, das inhaltlich durchgesehen werden muss.
- **Bestätigt, aber nicht für diese Fassung** (der Hash der Bestätigung passt nicht mehr zum Text) — jemand hat den Abschnitt nach der Bestätigung geändert. Das kostet ein Lesen, kein neues Urteil, und wer das nicht unterscheiden kann, prüft Inhalt neu, den schon jemand geprüft hat.
- **Wiedereröffnet** (`reopened` jünger als die letzte Bestätigung) — durch den Zyklus, eine Quelländerung oder einen Nachbarn; meist ein kurzer Blick mit der Frage «gilt das noch?».

Das braucht keinen zusätzlichen Zustandswert: Die Bestätigungen mit ihren Hashes, `reopened` und `proposed_changes` unterscheiden die vier Fälle bereits. Nur die Ansicht muss sie getrennt sortierbar machen.

**Erneutes Bestätigen muss Arbeit bleiben.** Es gibt bewusst **keine Sammelbestätigung** über den ganzen Bestand. Die Wiedervorlage zeigt den Abschnitt, und bestätigt wird einzeln, mit Datum protokolliert. Ebensowenig gibt es eine *unbemerkte* Bestätigung: Ein Speichern im Editor ist ein Speichern, kein Prüfvorgang, und schreibt keine Bestätigung. Die naheliegende Bequemlichkeit — «wer speichert, hat den Text ja gelesen» — wäre dieselbe Aufweichung ohne den Klick. Der Grund ist derselbe, aus dem andere Systeme den Vertrauenswert bei wiederholter Bestätigung nicht einfach hochschreiben: Ein reflexhafter Klick erzeugt einen künstlichen Vertrauens-Boden, und «bestätigt» verliert seine Bedeutung. Ein Gütesiegel, das man im Dutzend vergibt, ist keines.

**Eine Konsequenz, die der Kunde beim Einrichten verstehen muss.** Das Prüfintervall ist damit nicht nur ein Hygiene-Regler, sondern die **Drossel für die Cloud-Verfügbarkeit des Firmenwissens**: Wer prüft, arbeitet mit dem starken Modell auf breiter Basis; wer nicht prüft, arbeitet zunehmend lokal. Das ist ein wirksamer Anreiz zur Pflege und durchaus ein Verkaufsargument — aber es ist erklärungsbedürftig, sonst wundert sich der Kunde über eine schrumpfende Cloud-Basis. Die Intervall-Vorgaben gehören deshalb in das Einrichtungsgespräch.

**Der fachliche Eigentümer ist eine Rolle, kein Name.** Ein optionales Feld `owner` pro Abschnitt (oder pro Datei über `defaults`), das eine *Funktion* oder ein *Team* enthält — «Leitung Finanzen», «Team Plattform» —, niemals eine Person. Drei Gründe:

- **Ohne Adressaten wird der Prüfbestand nicht abgearbeitet.** Eine anonyme Warteschlange ist die zuverlässigste Art, ein Prüfverfahren scheitern zu lassen.
- **Ein Personenname wäre ein personenbezogenes Datum** und widerspräche direkt der [Abgrenzung](#keine-personenbezogenen-daten) dieses Systems.
- **Ein Personenname veraltet selbst.** Er wäre das erste Feld, das stillschweigend falsch wird, sobald jemand die Stelle wechselt — ausgerechnet im Mechanismus gegen Veraltung.

Was keinen Eigentümer hat, fällt an einen Vorgabewert pro Bundle.

### Maschinelle Pflege: Erneuern und Fortschreiben

Der rollierende Zyklus behandelt jeden Abschnitt gleich: Was abläuft, wird herabgestuft und vorgelegt. Das ist richtig für eine verbindliche Vorgabe und teuer für eine Begriffserklärung — und beide konkurrieren um dieselbe Person. Die Obergrenze des offenen Prüfbestands zählt Stück, nicht Bedeutung; also verdrängt Beiläufiges das Wesentliche, sobald der Bestand wächst.

Die Pflegezuständigkeit ([Achse 5](#achse-5--pflegezuständigkeit-curation)) löst das nicht dadurch, dass sie Verantwortung verschiebt, sondern dadurch, dass sie **Aufmerksamkeit umverteilt**. Wo ein Mensch es ausdrücklich erlaubt hat, übernimmt der Pflegelauf die Vorarbeit — Belege suchen, Widersprüche prüfen, Änderungen entwerfen —, und der Mensch entscheidet dort, wo eine Entscheidung nötig ist.

> **Der Mensch entscheidet, statt zu recherchieren und umzuschreiben.**
>
> **Routineprüfung wird vorbereitet, nicht abgeschafft. Entschieden wird nur noch, was menschliche Verantwortung berührt.**

Damit bleibt die Kernaussage des Produkts gültig, nur präziser: **menschlich kuratiert — was kuratiert werden soll.** Kuration *ist* die Entscheidung, was Aufmerksamkeit verdient; ein Verfahren, das alles gleich behandelt, kuratiert gerade nicht.

**Was hier steht und was nicht.** Die Achse und das Feld `ai_review` gehören zum [Datenmodell](#die-sechs-achsen) und stehen im MVP. Dieser Abschnitt beschreibt die Mechanik darauf — sie kommt mit [Meilenstein 6](#meilenstein-6--maschinelle-pflege) und ist die teure Hälfte.

#### Vier Grundsätze

Die ganze Mechanik lässt sich auf vier Sätze zurückführen, und die ersten drei sind Wiederverwendungen von Regeln, die das System bereits hat:

- **Sicherheit darf automatisch reduziert werden.** Wiedereröffnen eines bestätigten Abschnitts (`reopened`), Höherstufen der Vertraulichkeit, Zurückgeben eines Abschnitts an `human_only`, Eskalieren in die menschliche Warteschlange — restriktive Akte, jederzeit erlaubt.
- **Maschinelle Sicherheit darf automatisch erhöht werden.** `ai_review.status` darf auf `validated` gesetzt und ein `process:`-Eintrag an `verified` angehängt werden; damit verantwortet der Pflegelauf sein eigenes Urteil, und OKF liest es ehrlich als *machine-confirmed*.
- **Menschliche Sicherheit entsteht nie automatisch.** Ein `human:`-Eintrag in `verified` bleibt ausnahmslos ein menschlicher Akt.
- **Die Bedingungen der eigenen Zuständigkeit bleiben unantastbar.** Der vierte Satz ist der jüngste und der wichtigste: Er deckt `curation`, `tier`, den `type` und das Entfernen von Kanten in einem — alles Wege, auf denen sich ein Pflegelauf sonst schrittweise Spielraum verschaffen könnte, ohne je eine einzelne Regel zu brechen.

#### Der Befund und die Zusicherung

Die Mechanik schreibt in `ai_review` und als `process:`-Eintrag in `verified`, **nie** einen `human:`-Eintrag. Der Befund kennt vier Werte:

| `ai_review.status` | Bedeutung                                                    |
| ------------------ | ------------------------------------------------------------ |
| `validated`        | Geprüft, kein Widerspruch, Belege vorhanden                  |
| `uncertain`        | Die Gültigkeit liess sich nicht feststellen                  |
| `conflict`         | Widerspruch erkannt, der nicht automatisch aufgelöst werden darf |
| `unreviewed`       | Noch nicht maschinell geprüft                                |

Zusammen mit dem Vertrauensgrad ergeben sich die Fälle, die ein Nutzer an einer Antwort unterscheiden können soll: bestätigt + `validated` ist menschlich verantwortetes und maschinell nachgeprüftes Firmenwissen (*human-reviewed*); unbestätigt + `validated` ist maschinell geprüftes Ergänzungswissen (*machine-confirmed*); unbestätigt + `uncertain` ist ein Abschnitt, für den derzeit niemand einsteht.

**Der stille Gewinn ist bestätigt + `conflict`.** Der Fall stuft nichts herab und ändert nichts — er legt vor. Damit entsteht ein **vierter Veraltungsmechanismus** neben ereignis-, quell- und zeitgesteuert: der einzige, der ohne äusseren Auslöser arbeitet und damit die stille Veraltung erreicht, für die es per Definition kein Ereignis gibt. Ein Lauf, der bestätigte Abschnitte laufend gegeneinander prüft, findet den ausgelaufenen Vertrag, über den niemand geschrieben hat, weil er einer anderen Aussage widerspricht.

#### Zwei getrennte Rechte: Erneuern und Fortschreiben

Die Mechanik zerfällt in zwei Befugnisse mit sehr unterschiedlichem Risiko. Sie werden **getrennt konfiguriert**; sie zu vermischen ist der wahrscheinlichste Weg, dieses Konzept falsch zu bauen.

**Erneuern — die Frist läuft weiter, der Text bleibt unberührt.** Der Pflegelauf prüft, ob ein abgelaufener Abschnitt noch gilt, und setzt bei Befund `ai_review.status: validated` und hängt einen `process:taflux-renewal`-Eintrag mit dem Hash des unveränderten Texts an — daraus ergibt sich die neue Frist. Er schreibt kein Wort im Text und keinen `human:`-Eintrag.

Für die Vertraulichkeit ist das folgenlos, und die [Fail-closed-Regel](#achse-0--vertraulichkeit-classification) zeigt genau, warum: Bedingung 2 — ein Mensch hat die Klassifizierung gesehen — bleibt erfüllt, weil der Text unverändert ist. Bedient wird allein Bedingung 3: Der menschliche Eintrag zum selben Text gilt weiter, die Frist rückt mit dem Prozess-Eintrag vor. Gealtert war die Wahrheit, nicht die Vertraulichkeit.

> **Der Cloud-Index enthält nur, was ein Mensch mindestens einmal eingestuft hat. Die Pflege hält es aktuell; sie bringt es nicht hinein.**

**Fortschreiben — der Pflegelauf ändert Prosa.** Ungleich teurer, und hier bricht die obige Deckung: Der neue Satz ist nie von einem Menschen eingestuft worden. Bliebe der Abschnitt im Cloud-Index, wanderte maschinell erzeugter und maschinell klassifizierter Text in die Cloud — derselbe Weg, den die Fail-closed-Regel verschliesst, nur von hinten betreten. Deshalb verlässt ein fortgeschriebener Abschnitt den Cloud-Index bis zur nächsten menschlichen Sichtung.

**Für ein Bundle ohne Cloud-Weg ist dieser Preis gegenstandslos** — und das ist kein Randfall, sondern ein ganzes Kundensegment. Dort wirkt die Fortschreibung sofort und kostenlos. Wo ein Cloud-Weg besteht, ist der Austritt kein Verbot, sondern eine sichtbare Preisangabe, nach derselben Logik, mit der das Prüfintervall die Cloud-Verfügbarkeit drosselt.

#### Autonomie ist kein Geburtsrecht

Die naheliegende Steuerung — «`informational` darf automatisch gepflegt werden» — hat ein Loch, und zwar nicht bei der Herabstufung, sondern bei der **Erstzuweisung**. Die KI setzt `tier` selbst und wählt auch den `type`, aus dem der Vorgabewert stammt. Sie müsste nichts herabstufen; sie legt einen Abschnitt schlicht als `faq` an und steht damit im eigenen Zuständigkeitsgebiet. Eine Monotonieregel greift dort nicht, weil kein Wert gesenkt wurde. Und `type`-Werte sind nicht geordnet — es gibt keinen «strengeren Typ», gegen den sich vergleichen liesse.

Die Schliessung ist deshalb keine weitere Wertregel, sondern eine Zeitregel:

> **Ein Abschnitt wird maschinell verwaltbar erst, nachdem ein Mensch ihn mindestens einmal gesehen hat — er trägt mindestens einen `human:`-Eintrag.**

Damit ist gleichgültig, welchen `type` und welchen `tier` die KI beim Anlegen wählt: Sie kauft sich damit nichts. Neu Angelegtes geht in jedem Fall einmal durch die menschliche Hand — genau die Erstbestätigung, die das Verfahren trägt. Die Mechanik entlastet die *Pflege des Bestands*, nicht die *Aufnahme*; Neuzugänge landen ohnehin im Prüfbestand, die Regel kostet also nichts. Und sie ist dasselbe Feld, das die Cloud-Eignung steuert: eine Bedingung, zwei Wirkungen.

**Bei dieser Erstprüfung setzt der Mensch den Autonomie-Rahmen** — [Achse 5](#achse-5--pflegezuständigkeit-curation) zusammen mit der Liste der erlaubten Änderungsmerkmale (siehe unten). Er gilt in eine Richtung:

> **Spätere maschinelle Aktionen dürfen den Rahmen nur verkleinern, nie erweitern.**

**Der Rahmen hängt am Inhalt, nicht am Abschnitt.** Er wird mit einem Hash des zum Prüfzeitpunkt gesehenen Textes gespeichert. Weicht der Inhalt substanziell davon ab, fällt der Rahmen auf das Minimum zurück, bis ein Mensch erneut hinsieht. Ohne diese Bindung trüge ein einmal grosszügig freigegebener Abschnitt seine Autorisierung noch Jahre später, obwohl der Text inzwischen vollständig automatisch ersetzt wurde — Autonomie, die sich über ihre eigenen Änderungen selbst erneuert.

Der `curation_cap` je `type` begrenzt zusätzlich, wie weit ein Reviewer überhaupt gehen darf — der Deckel begrenzt, der Review setzt.

#### Die Autonomiegrenze: Wirkungsverdacht, später Wirkungsradius

Autonomie endet dort, wo menschliche Verantwortung beginnt — und zwar nicht nur beim geänderten Abschnitt selbst:

> **Wissen darf nur so lange autonom verwaltet werden, wie keine menschlich verantwortete Aussage davon abhängt. Sobald menschliche Verantwortung im Wirkungsradius liegt, endet die autonome Zuständigkeit.**

Das ist mehr als «Mensch im Loop»: Der Mensch sitzt nicht überall im Ablauf, seine Verantwortung zieht eine Grenze durch den Bestand.

**Die Grenze wird auf zwei Wegen ermittelt, und beide sind Veto-Systeme.** Sie beweisen nie, dass keine Abhängigkeit existiert; sie melden nur die, die sie finden. Ein Fund verbietet Autonomie sicher — ein Nicht-Fund erlaubt sie *möglicherweise*. Diese Asymmetrie ist konstitutiv und darf beim Implementieren nicht zu einer Freigabebedingung vereinfacht werden.

**Weg 1 — semantischer Wirkungsverdacht (ab Meilenstein 2 vorhanden).** Die Prüf-Kaskade sucht ohnehin die *k* ähnlichsten Abschnitte oberhalb eines Schwellwerts. Vor jeder autonomen Änderung wird derselbe Lauf als Veto ausgewertet: Findet er einen widersprechenden `human_only`-Abschnitt oder eine semantisch nahe `binding`-Aussage, die berührt wäre, ist die Änderung eskalationspflichtig. Kein neuer Unterbau, eine zweite Auswertung eines vorhandenen Laufs.

**Weg 2 — struktureller Wirkungsradius (ab Meilenstein 2).** Die [typisierten Kanten](#typisierte-kanten-das-netz-ab-meilenstein-2) liefern dieselbe Auskunft deterministisch und ohne Modellurteil — reine Graph-Traversierung. Verantwortung propagiert **entgegen** der Abhängigkeitsrichtung, aber nicht über alle Kanten gleich weit:

| Kante              | Propagation       | Sperrt bei                                      |
| ------------------ | ----------------- | ----------------------------------------------- |
| `H beruht_auf A`   | transitiv         | jedem `human_only` H                            |
| `H gilt_nur_mit A` | transitiv         | jedem `human_only` H                            |
| `H verfeinert A`   | transitiv         | jedem `human_only` H (ADR 0018)                 |
| `A betrifft H`     | **Tiefe 1**       | `human_only` H mit `binding` oder `recommended` |
| `H ausnahme_von A` | Tiefe 1           | **Veto, unabhängig vom `tier`**                 |
| `ersetzt`          | eigener Lifecycle | siehe autonome Ablösung unten                   |

**Warum die Typisierung nötig ist.** Liefe die Hülle unbegrenzt über alle Kanten, läge nach einigen Monaten fast jeder Abschnitt im Wirkungsradius irgendeines geschützten — der Modus stellte still seine Arbeit ein, ohne Fehler, mit korrekt arbeitender Logik. Dasselbe Muster wie ein Regelkreis ohne Rückführung. Deshalb: `beruht_auf` und `gilt_nur_mit` tragen Wahrheit und propagieren transitiv; `betrifft` trägt nur Aufmerksamkeit und darf Verantwortung nicht über beliebige Distanz übertragen. `ausnahme_von` ist die härteste Kante überhaupt — eine Regel zu ändern, zu der bestätigte Ausnahmen bestehen, ist der Fall, in dem menschliches Urteil am dichtesten und am wenigsten aufgeschrieben ist.

**Unbestätigte Kanten sperren mit.** Eine zusätzliche Kante ist restriktiv und damit unkritisch; die gefährliche Richtung ist die fehlende, gegen die allein Weg 1 hilft.

**Die Hülle wird gegen den Stand \*vor\* der Änderung berechnet.** Sonst entfernt ein Commit die Kante und vollzieht im selben Zug die Änderung, die sie verboten hätte.

**Kein semantisches Ermessen über die eigene Grenze.** Die Versuchung, das Modell beurteilen zu lassen, ob eine Änderung die verantwortete Aussage «tatsächlich beeinflusst», ist erheblich — und sie ist der eine Punkt, an dem dieses Modell brechen würde: Die Instanz, die urteilt, gewinnt durch das Urteil Handlungsfreiheit. Die Weite der Hülle wird deshalb strukturell (Kantentyp, Tiefe) und menschlich (Achse 5) festgelegt, nie zur Laufzeit erschlossen.

#### Was automatisch geändert werden darf: fünf Merkmale am Diff

Eine Einteilung in Änderungs*arten* — additiv, wertändernd, normativ, negierend — hält der Prüfung nicht stand: Die Klassen überlappen (jede Wertänderung ist auch ein Eingriff in Bestandstext), und die semantisch interessanten Grenzen sind sprachlich nicht zuverlässig zu ziehen. Doppelte Verneinung, Sprachwechsel, Vorschriften ohne Modalverb.

Stattdessen **unabhängige Merkmale, jedes einzeln am Diff ablesbar**. Der Rahmen nennt die erlaubten; die Regel ist eine Mengenprüfung statt einer Einordnung:

> **Jedes gesetzte Merkmal muss vom Rahmen gedeckt sein, sonst wird eskaliert.**

| Merkmal                  | Erkennung                                                 | Bewertung                      |
| ------------------------ | --------------------------------------------------------- | ------------------------------ |
| `löscht_bestand`         | Bestandstext ist verschwunden oder ersetzt                | rahmenpflichtig                |
| `ändert_werte`           | Zahl-, Datums-, Versions- oder Bezeichner-Token weicht ab | rahmenpflichtig                |
| `berührt_modalvokabular` | Modal- oder Ausnahmewortschatz berührt                    | **nur Eskalation, nie Rahmen** |
| `fügt_verweis_hinzu`     | Kante oder Markdown-Verweis ergänzt                       | still erlaubt, protokolliert   |
| `entfernt_verweis`       | Kante oder Markdown-Verweis entfernt                      | **immer menschlich**           |

**Warum die Merkmale trotz unvollständiger Detektoren tragen.** Jeder Detektor darf nur mitwirken, wenn seine Fehler einseitig ungefährlich sind:

- `löscht_bestand` ist rein mechanisch und praktisch fehlerfrei.
- `ändert_werte` hat Falsch-Negative — «drei Monate» → «sechs Monate» findet kein Token-Vergleich. Sie sind harmlos, weil jede verfehlte Wertänderung zwangsläufig `löscht_bestand` setzt: Einen Wert zu ändern heisst, den alten zu entfernen. Das Merkmal ist damit **kein Sicherheitsmechanismus, sondern eine Verfeinerung** — es erlaubt, enge Wertnachführung freizugeben, ohne allgemeines Umschreiben freizugeben.
- `berührt_modalvokabular` ist prinzipiell unvollständig: Wortlisten enden an der Sprachgrenze und am Fachjargon. Deshalb darf es **nie Teil eines Rahmens sein, sondern nur eskalieren**. Dann nützt jeder Treffer, und jeder Nicht-Treffer fällt auf die übrigen Regeln zurück. Die Liste steht pro Bundle im Vokabular und ist mehrsprachig vorbelegt.
- `entfernt_verweis` ist deshalb hart, weil eine entfernte Kante die Verantwortungshülle verkleinert — ein Abschnitt könnte sich sonst durch Löschen der eingehenden `beruht_auf`-Kante selbst befreien. Das ist der dritte Auftritt desselben Musters und fällt unter den vierten Grundsatz oben.

**Was die Merkmale nicht leisten.** Sie messen Eingriffstiefe, nicht Bedeutung. Der leere Merkmalssatz — die reine Ergänzung — ist mechanisch der sicherste Fall und semantisch der trügerischste: Ein angefügter Satz kann einer Regel eine Ausnahme hinzufügen, ohne ein einziges Zeichen zu löschen. Die semantische Absicherung leisten allein der menschliche Rahmen, die Kaskade und die Drift-Kappung. Wer die Merkmale für ein Bedeutungsurteil hält, baut sich genau das falsche Vertrauen ein.

**Eine Vorgabe-Regel dazu, damit sich nichts still öffnet:** Bei `tier: binding` und `recommended` darf die Erlaubnis für Ergänzungen **nicht aus dem `type`-Vorgabewert stammen**, sondern nur aus einem ausdrücklichen Akt an diesem Abschnitt. Der Reviewer kann sie jederzeit erteilen — er tut es dann bewusst und im Wissen um die Verbindlichkeit.

#### Kappungen

- **Erneuerungskette.** Ein Zähler pro Abschnitt hält fest, wie oft genau dieser Text maschinell weitergereicht wurde, seit ihn zuletzt ein Mensch gesehen hat. Der Grenzwert ist eine Vorgabe je `type`, wie das Prüfintervall. **Für einen bestätigten Abschnitt gilt ein fester Deckel, der nicht überschrieben werden kann:** Ein bestätigter Abschnitt, der zehnmal maschinell erneuert wurde, trägt ein Gütesiegel, für das seit Jahren niemand geradesteht.
- **Kumulierte Drift.** Gemessen wird die Abweichung vom Text der letzten menschlichen Bestätigung, nicht vom letzten Schritt. Über der Schwelle wird vorgelegt, egal wie harmlos der Einzelschritt war — sonst ergeben zehn einzeln unbedenkliche Ergänzungen einen Abschnitt, der mit dem bestätigten Text nichts mehr zu tun hat.

#### Der autonome Vollzug

Eine Änderung darf autonom vollzogen werden, wenn **alle** Bedingungen gelten:

1. Mindestens ein `human:`-Eintrag in `verified`.
2. Achse 5 erlaubt es, und der Inhalts-Hash des Rahmens passt noch.
3. Der `type`-Deckel deckt die eingestellte Autonomie.
4. Alle gesetzten Diff-Merkmale sind vom Rahmen gedeckt.
5. Es existiert mindestens ein Beleg, der jünger ist als die letzte menschliche Bestätigung.
6. Kein Widerspruch zu einem `human_only`-Abschnitt.
7. Kein `human_only` in der Verantwortungshülle, berechnet gegen den Vorzustand.
8. Die semantische Kaskade findet keinen menschlichen Wirkungsbereich.
9. Erneuerungskette und kumulierte Drift unterhalb der Schwelle.

Bedingung 5 ist bewusst binär. Eine abgestufte Beurteilung, ob «die Belege für diese Änderungsart ausreichen», wäre ein Modellurteil darüber, ob das Modell handeln darf — und im Nachhinein nicht überprüfbar. Ein Datumsvergleich ist beides nicht.

Scheitert eine Bedingung, gilt: **Die Sachfrage wird trotzdem gelöst; eskaliert wird nur die Verantwortungsauswirkung.** Der Lauf soll nicht so tun, als wüsste er die Antwort nicht. Der Unterschied ist gross:

> «Widerspruch gefunden, bitte prüfen.»

gegenüber

> «50 → 100 Benutzer ist anhand der Herstellerfassung 4.2 vom 12.06.2026 eindeutig. Ich habe die Änderung nicht vollzogen, weil `sec-architektur-17` (`human_only`, `binding`) über `beruht_auf` auf dieser Aussage steht. Die vorgeschlagene Fassung liegt bereit; mitzuprüfen sind `konfig-04` und `faq-19`.»

Das Zweite ist eine qualitativ andere menschliche Prüfung — genau die, für die die maschinelle Pflege Kapazität freimacht.

#### Zustand nach einer maschinellen Textänderung

Wird der Text eines bestätigten Abschnitts automatisch verändert, gilt die menschliche Bestätigung dem alten Text — der neue heisst von selbst «bestätigt, nicht diese Fassung». Die Bestätigung bleibt jedoch stehen, denn sie ist eine historische Tatsache, und `previous` zeigt auf den Commit mit dem ersetzten Text, bis ein Mensch beide verglichen hat:

```yaml
- { id: sec-4e3c62, validity: current, tier: recommended, classification: internal, classification_confirmed_at: 2026-05-12T09:00:00Z, curation: human_on_doubt, verified: [{ by: human:mmuster, at: 2026-05-12T09:00:00Z, hash: "sha256:a01c…" }, { by: process:taflux-maintenance, at: 2026-08-17T02:00:00Z, hash: "sha256:9b7e…" }], ai_review: { status: validated, checked_at: 2026-08-17T02:00:00Z, evidence: [quelle-a, quelle-b, sec-5d1e09], chain: 2 }, previous: 4f1c2a9e… }
```

Ausgeliefert wird daraus: **«KI-aktualisiert und validiert; menschlich zuletzt geprüft am 12.05.2026.»**

**Belege statt Score.** Eine Prozentzahl neben einem Wissensbaustein sieht aus wie eine Messung und ist keine — es gibt keinen Nenner, und niemand könnte sagen, was 100 % wären. Sie ist ausserdem das eine Feld, das ein Kunde im Streitfall vorhält («87 % und trotzdem falsch»). Ausgeliefert wird deshalb der Befund: *«3 Quellen, 4 verbundene Bausteine geprüft, keine Widersprüche, Quelle seit der letzten Prüfung unverändert.»* Überprüfbar, und es hält der Nachfrage stand. Ein interner Score darf die Warteschlange sortieren; angezeigt wird er nicht.

#### Autonome Ablösung

Autonome Kuration heisst notwendig, dass Bestehendes automatisch ausser Kraft gesetzt werden darf — heute ausdrücklich verboten. Die Aufweichung ist vertretbar, braucht aber ein Netz:

- **Ein maschinelles `superseded` trägt zwingend `superseded_by` und `retention`.** Damit ist der Vorgang eine Ablösung mit benanntem Nachfolger und benanntem Aufbewahrungszweck, kein stilles Verschwinden.
- **Ein autonomes `retired` gibt es nicht.** Ersatzloses Wegfallen ist eine Aussage über die Welt, nicht über zwei Texte.
- **Rücknahmeansicht.** Git kann zurückrollen, das ist nicht das Problem. Was fehlt, ist eine Liste: *«Maschinelle Änderungen der letzten 30 Tage»*, nach Wirkungsradius sortiert, mit Einzelrücknahme ohne Git-Kenntnisse. Ihr Wert liegt nicht in der technischen Umkehrbarkeit, sondern darin, dass ein Kunde sich traut, die maschinelle Pflege überhaupt zuzulassen.

#### Speicherung: Aussage ins Git, Messung in den Index

Der Befund ändert sich häufig und maschinell. Läge alles im Header, erzeugte jeder Prüflauf Commits über tausende Abschnitte, und die menschlichen Commits — der Audit-Trail — ersöffen darin.

- **Ins Git:** der Befund `ai_review.status`, aber nur bei Änderung; `curation`; jede Textänderung; jede Zustandsänderung.
- **In den Index:** Score, Zeitstempel, Belegzählung, Kettenlänge, Driftmass.

So steht in der Historie, was eine Aussage ist, und ausserhalb, was eine Messung ist.

#### Was gemessen werden muss

- **Anteil tatsächlich autonom verwaltbarer Abschnitte am Gesamtbestand, über die Zeit** — mit **Aufschlüsselung der Veto-Ursachen nach Kantentyp**. Sinkt der Anteil stetig, frisst die Verantwortungshülle die Pflege auf, still und ohne Fehler. Stammen 80 % der Sperren aus `betrifft`-Kanten, ist die KI zu freigiebig beim Kantenvorschlag — und das ist behebbar. Eine Warnlampe ohne Schalter dahinter nützt nichts.
- **Gewichteter Prüfbestand statt Stückzahl.** Nach der Umstellung besteht die Restwarteschlange überwiegend aus Widersprüchen, Quellmeldungen und bereichsübergreifenden Konflikten — jedes Element teurer als der Durchschnitt vorher. Zählt die Drossel weiter Stück, liefert sie nach der Entlastung mehr reale Last als davor.
- **Rücknahmequote maschineller Änderungen** — das einzige direkte Mass für die Trefferqualität.

#### Grenzen, die benannt bleiben

- **Der semantische Wirkungsverdacht ist schwächer als der strukturelle.** Eine fehlende Kante ist unsichtbar, eine fehlende Ähnlichkeit ebenso. Das Restrisiko sinkt mit der Dichte des Kantennetzes — der Graph ersetzt die Kaskade nicht, er verengt sie.
- **Bundles ohne Cloud-Weg bekommen die Fortschreibung am frühesten und haben das schwächste Modell dafür.** Die Widerspruchserkennung des lokalen Modells ist spürbar schwächer. Das ist kein Argument gegen das Vorziehen, aber eines für **engere Vorgabewerte des Rahmens in genau diesen Bundles**: standardmässig nur Ergänzungen, Wertnachführung als bewusste Freischaltung pro Abschnitt. Es sind zudem überproportional die Bundles der Berufsgeheimnisträger — für sie sind Rücknahmeansicht und Protokoll keine Beigabe, sondern die Eintrittskarte.
- **Der Mensch verliert den Beifang.** Beim Durchsehen beiläufigen Wissens fällt auf, dass es den erwähnten Dienstleister nicht mehr gibt — einer der wenigen Detektoren für stille Veraltung. Teilweise kompensiert die Eskalation, vollständig erst durch den [Veraltungshinweis](#der-veraltungshinweis-flüchtiges-wissen-ohne-ablage) unten.
- **Ob die Restwarteschlange als Wertschätzung ankommt, ist eine Hypothese.** Eine Liste, die nur noch aus strittigen Fällen besteht, ist bedeutsamer und anstrengender zugleich. Das gehört zu den [zu messenden sozialen Wirkungen](#mögliche-soziale-wirkung-des-reviews--ebenfalls-zu-messen), nicht in die USP-Liste.

### Der Veraltungshinweis: flüchtiges Wissen ohne Ablage

Die drei Veraltungsmechanismen haben eine gemeinsame Lücke: Die Kaskade braucht einen Schreibvorgang, der Source Watcher eine Quelländerung, der rollierende Zyklus wartet auf ein Datum. Wo Veraltung durch *Abwesenheit* entsteht, greift keiner rechtzeitig — und der `confirmed` + `conflict`-Befund oben findet nur, was sich als Widerspruch im Bestand niederschlägt.

Ein grosser Teil dieses Wissens ist im Haus vorhanden, nur nicht ablagefähig: «Wir haben den Vertrag mit X gekündigt», «Y macht das nicht mehr». Es ist flüchtig, oft personenbezogen und damit nach der [Abgrenzung](#keine-personenbezogenen-daten) ohnehin ausgeschlossen. Als Wissensbaustein will es niemand schreiben — als *Auslöser* ist es wertvoll.

**Ein eigenes MCP-Werkzeug nimmt genau das entgegen, speichert es nicht und gibt betroffene Abschnitte zurück.** Der Auslöser ist flüchtig, die Wirkung bleibt. Drei Regeln machen es sicher:

- **Es darf nur eskalieren, nie vollziehen.** Die Eingabe ist eine ungeprüfte Behauptung eines beliebigen Nutzers. Sie darf Abschnitte in die Warteschlange schieben und `ai_review.status` auf `uncertain` setzen — restriktiv, damit unkritisch. Sie darf niemals `superseded` setzen; sonst räumt ein Satz im Chat geltendes Firmenwissen ab.
- **Der Auslöser gehört ins Protokoll, nicht in die Basis, und ohne Wortlaut.** Vermerkt wird «ausgelöst durch Nutzerhinweis, Datum». Der Reviewer sieht den betroffenen Abschnitt und entscheidet an der Sache.
- **Es muss fast gratis sein, sonst nutzt es niemand.** Hier liegt der eigentliche Hebel: Der Agent hat bei jeder Antwort ohnehin Abschnitte im Kontext. Widerspricht eine beiläufige Nutzeräusserung einem *bereits abgerufenen* Abschnitt, schlägt er das Werkzeug von sich aus vor — «das widerspricht `service-12`, soll ich das zur Prüfung vormerken?». Kein zusätzlicher Abruf, keine zusätzlichen Kosten.

Damit wird aus jedem Gespräch ein passiver Sensor für stille Veraltung. Das ist mehr als Ersatz für den verlorenen Beifang: Der Beifang war zufällig und an eine Person gebunden, dieser Mechanismus ist systematisch und skaliert mit der Nutzung. Im [Wettbewerbsumfeld](#das-umfeld-ehrlich-betrachtet) ist kein System bekannt, das den Fall überhaupt adressiert.

### Die Rolle des Reviewers

Prüfen heisst nicht nur, einen einzelnen Abschnitt abzunicken. Der Reviewer hält die Basis **konsistent**, und das ist die eigentliche Wertschöpfung des Verfahrens:

- Er bestätigt oder korrigiert Inhalt und Klassifizierung des neuen Abschnitts.
- Er pflegt die **verbundenen** Abschnitte: Was durch das neue Wissen überholt ist, setzt er auf `superseded` und verknüpft es über `superseded_by`; was ersatzlos weggefallen ist, wird `retired` mit passendem Aufbewahrungszweck.
- Er entscheidet gemeldete Veraltungsverdachte und (ab Meilenstein 9) Faktenkonflikte.
- Er entscheidet **Quellmeldungen**: Hat sich ein Dokument geändert, aus dem ein Abschnitt stammt, sieht er den Abschnitt neben dem Diff der Quelle und entscheidet — unverändert gültig (bestätigen — ein neuer Eintrag in `verified`), inhaltlich nachzuführen (Änderung übernehmen) oder überholt (`superseded`).
- Er arbeitet den rollierenden Prüf-Backlog ab (siehe oben).

Damit das gelingt, muss er sehen, **was zusammenhängt** — deshalb zeigt der Editor zu jedem Abschnitt die verbundenen und ähnlichen Abschnitte an. Ohne diese Ansicht prüft er isoliert und übersieht genau die Widersprüche, deren Auffinden der Zweck des Systems ist.

Die Rolle kann eine Person sein oder ein Team; in grösseren Organisationen bietet sich eine fachliche Aufteilung nach Bereich an. Entscheidend ist nur, dass sie besetzt ist — ein System, in dem nie jemand bestätigt, sammelt unbestätigtes Wissen an und liefert im strict-Modus irgendwann nichts mehr.

**Ein Sonderfall: Widersprüche über Bundle-Grenzen.** Die Prüf-Kaskade läuft über den ganzen für sie sichtbaren Bestand — sonst entdeckte niemand den Widerspruch zwischen einer Projektregel und einer firmenweiten, also genau den Fall, für den das System gebaut ist. Die *Erkennung* braucht dafür keinen Menschen mit Vollzugriff: Der Indexer sieht ohnehin alles, weil er die Indizes baut. Nur der *Entscheid* braucht den Querblick, und er wird geteilt:

- **Die Sachfrage bleibt beim jeweiligen Eigentümer.** «Gilt mein Abschnitt noch?» lässt sich ohne Einblick in die Gegenseite beantworten, und das ist der Grossteil der Arbeit.
- **Die Auflösung des Widerspruchs geht an eine benannte Kurationsrolle** — wenige Personen mit bereichsübergreifender Leseberechtigung, deren Zugriffe über das ohnehin vorhandene Ladeprotokoll sichtbar sind. Ein protokollierter Sonderzugriff statt eines stillen Vollzugriffs; in ISO-27001-Umgebungen ein vertrauter Zuschnitt.
- **Priorisiert wird nach Härte:** harte Widersprüche auf `verbindlich` zuerst, blosse Ähnlichkeit über Grenzen hinweg zurückstellbar. Das sind die bestehenden Kappungsregeln mit einem zusätzlichen Kriterium.

### Der Fluss

1. **Schreiben.** Ein Mensch schreibt im Editor, oder der Agent destilliert per Lernbefehl aus einem Chat. Beide Wege gehen durch dieselben MCP-Tools und erzeugen einen Commit.
2. **Einstufen.** Klassifizierung ist Pflicht; `validity` ist `current`; `tier` kommt aus dem `type`-Vorgabewert. Die Einstufung stammt von der KI — auch dann, wenn ein Mensch die Prosa geschrieben hat. Im Editor kann der Mensch die Werte stattdessen selbst setzen oder die Vorschläge der KI korrigieren. `trust` steht zunächst immer auf `unconfirmed`.
3. **Commit-Gate.** OKF-Validator und Vokabular-Prüfung laufen; scheitern sie, wird nicht committet.
4. **Indizierung.** Chunking, Embedding, Volltext-Index, `index.md` und Verweisliste neu schreiben — beide Indizes (voll und cloud-gefiltert) konsistent.
5. **Bestätigen — jetzt oder später.** Mit aktivem [maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben) setzt der Mensch bei dieser Erstprüfung zusätzlich den Autonomie-Rahmen: `curation` und die Liste der Änderungsmerkmale, die an diesem Abschnitt automatisch vorgenommen werden dürfen. Vorher ist kein Abschnitt maschinell verwaltbar. Eine Bestätigung schreibt ausschliesslich ein Mensch, und die Stufe gilt erst als gesehen, wenn er sie beim Bestätigen vor sich hatte. Das darf unmittelbar vor dem Commit geschehen oder Wochen danach; die KI darf es nie. **Bestätigen ist optional:** Unbestätigtes Wissen ist über das lokale Modell sofort und vollständig nutzbar — es erreicht nur den Cloud-Index nicht.

Der Commit-Ablauf konkret: Jeder Schreibvorgang rechnet die abgeleiteten Felder neu, schreibt Text und Header in **einem** Commit, und vorher läuft das Gate — in dieser Reihenfolge, jeder Fehlschlag lehnt ab:

```
write_section / create_section / set_section_state / confirm_section über MCP
  → Commit-Gate:
    0. Pfad-Prüfung: liegt die Datei unter _views/ oder schema/?
       → nur OKF-Minimum prüfen
    1. OKF-Minimum: parsebares Frontmatter, nicht-leeres type
    2. keine *.meta.yaml im Baum
    3. Vokabular: type, tags, Kantentypen freigegeben?
    4. Schema taflux-okf/1: genau eine Zeile je Überschrift mit ID, keine
       Zeile ohne Überschrift, IDs eindeutig, Pflichtfelder, superseded_by
       und retention passend, sources-Verweise auflösbar
    5. kanonische Form: Parsen und erneut Serialisieren ergibt den Header
       byte-gleich
    6. Ableitungen: status, verified, stale_after, taflux.classification
       gleich der Neuberechnung
    7. Autorenschaft: neue human:-Einträge nur im Bestätigungsvorgang,
       process:-Einträge nur aus internen Läufen; keiner wird entfernt
       oder geändert
    8. Bundle-Regeln: Sichtbarkeit, Verweise (Inklusion bis 2026-11-18)
  → Commit
  → Index: Abschnitte zerlegen, Vektoren + FTS5, je Vertrauensraum
  → abgeleitete Dateien: index.md je Bundle, Referrer-Register
```

So gelangt nichts Unvalidiertes in die aktive Basis — und nichts, was ein fremder OKF-Consumer anders lesen würde als taflux.

### Veraltungsverdacht: erst LLM-gemeldet, später deterministisch

Beim Einspeisen neuen Wissens prüft ein LLM-Schritt gegen thematisch nahe Abschnitte und schlägt gegebenenfalls `superseded` vor. **Vorschlag, nie stilles Setzen.**

Das ist bewusst die billige Variante. Sie hält das Versprechen «meldet, wenn etwas dem alten Stand widerspricht» auch ohne die teure deterministische Engine — und wird in Meilenstein 9 durch diese ersetzt.

### Typisierte Kanten: das Netz ab Meilenstein 2

Kanten sind nicht Teil der teuren Governance-Hälfte, sondern ihr billiger Vorläufer — und sie tragen [USP 3](#die-fünf-usps). Der Unterbau ist ohnehin vorhanden: Der Referenzgraph existiert (`superseded_by`, Links), und die Vektorähnlichkeit liefert die Kandidaten.

Eine Kante steht **einmal**, in der Abschnittszeile ihres Ausgangs (`edges: [{ type, to, state, note? }]`): Typ, Ziel (`sec-…` in derselben Datei, `bnd_…:sec-…` über Dateigrenzen), Zustand (`proposed | confirmed | removed`) und, wenn jemand sie begründet hat, eine Notiz. Das Ziel speichert nichts; wer auf einen Abschnitt zeigt, beantwortet der Index, samt Notiz. Struktur (Eltern, Geschwister, vorher/nachher) und Erwähnungen im Text werden aus der Datei berechnet und nicht gespeichert. Das Typvokabular ist klein und geschlossen:

| Kante          | Bedeutung                                                   |
| -------------- | ----------------------------------------------------------- |
| `betrifft`     | Ändert sich dieser Abschnitt, gehört jener angesehen        |
| `ersetzt`      | Ablösung — deckungsgleich mit `superseded_by`               |
| `verfeinert`   | Diese Regel sagt dasselbe wie jene genauer; beide gelten    |
| `ausnahme_von` | Diese Regel hebt jene für einen Fall auf; nur beim Auflösen eines Widerspruchs |
| `gilt_nur_mit` | Ohne den Zielabschnitt ist diese Aussage unvollständig      |
| `beruht_auf`   | Leitet sich aus einem übernommenen oder fremden Dokument ab |
| `widerspricht` | Beide sagen zur selben Frage Verschiedenes; zu klären       |

Welcher Typ einen Widerspruch, eine Ausnahme, eine Ablösung oder eine Verfeinerung meint, steht im Vokabular als `role` (`contradiction`, `exception`, `supersedes`, `refinement`), höchstens ein Typ je Rolle. *Bis 2026-11-18* hiess `ausnahme_von` «schränkt jene ein oder hebt sie punktuell auf» und liess sich direkt setzen; «einschränken» ist aber meist eine Präzisierung ohne Widerspruch, und eine Ausnahme trägt Vorrang und sperrt die maschinelle Pflege. Seither gibt es dafür «verfeinert», und eine Ausnahme entsteht nur beim Auflösen eines Widerspruchs (ADR 0018). Die Namen bleiben frei. Ein Vokabular ohne Rolle wird weiter über das Synonym `contradicts` gelesen.

Vier Regeln, und alle folgen dem Muster des übrigen Systems:

- **Die KI schlägt Kanten vor, der Mensch bestätigt sie.** Eine unbestätigte Kante wirkt bereits, wird aber als Vorschlag ausgewiesen. Sie ist unkritisch, weil sie nur *hinzufügt*: im Retrieval den Suchraum, im [maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben) die Verantwortungshülle. Kritisch ist allein die Gegenrichtung — eine **entfernte** Kante verkleinert die Hülle und ist deshalb dort ein rein menschlicher Akt.
- **Eine Kante darf begründet werden.** Die Notiz ist eine Zeile, höchstens 200 Zeichen: warum die beiden zusammengehören, etwa «Intern gilt ab drei Stunden die erste Klasse; Klärung mit der Geschäftsleitung offen». Beim Agenten ist sie die Begründung seines Vorschlags, die der Prüfende liest. Die Notiz einer bestätigten Kante ändert nur ein Mensch, denn sie erklärt eine Verbindung, für die ein Mensch eingestanden ist. Sie gehört nicht zum geprüften Text: Wer nur die Notiz ändert, setzt keine Bestätigung zurück. Ist eines der beiden Enden bestätigt, fragt der Editor, ob beide erneut geprüft werden sollen; meist nicht, weil wer die Notiz schreibt, beide gerade gelesen hat.
- **Die Abweichung von einer Regel ist die wertvollste Kante und wird zuerst gesucht.** Sie ist der Fall, den ein Embedding strukturell verfehlt: Die abweichende Regel teilt oft kein einziges Wort mit der allgemeinen. Gilt beides, ist sie eine Verfeinerung (`verfeinert`); widerspricht sie, wird `widerspricht` gesetzt, und ein Mensch macht beim Auflösen daraus eine Ausnahme (`ausnahme_von`) — direkt setzen lässt sich diese nicht (ADR 0018).
- **Kanten dienen dem Retrieval \*und\* der Prüfung.** Im Retrieval wird der Treffer um seine Kantennachbarn erweitert (Titelzeilen, nicht Volltext — siehe [Auslieferungsumfang](#auslieferungsumfang-breite-ist-billig-tiefe-ist-teuer)). Bei einer Änderung liefert dieselbe Kantenmenge den Wirkungsradius: was mitangesehen werden muss. Im [maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben) kommt eine dritte Funktion hinzu — dieselbe Kantenmenge zieht die **Autonomiegrenze**, mit typisierter Propagation je Kantenart.

**Abgrenzung zu Meilenstein 9, damit die beiden Ebenen nicht verschwimmen:** Kanten sind eine Beziehung zwischen Abschnitten und dienen dem Finden. Tripel sind eine Aussage über Fakten und dienen dem deterministischen Widerspruch. Das eine ist billig und früh, das andere teuer und spät.

### Zwei Ebenen: Prosa und Prüf-Index (ab Meilenstein 9)

Nicht alles ist ein sauberes Tripel. «Timeout ist 30s» schon; «die Migration war kompliziert, weil mehrere Teams beteiligt waren» nicht — das ist Nuance. Darum hat jede Wissenseinheit zwei Ebenen: den vollen Fliesstext (für Menschen *und* für das semantische Retrieval) und eine begrenzte Menge extrahierter Tripel.

Die Tripel sind **nicht das Wissen** — sie sind der *Prüf-Index* über den harten, konfliktträchtigen Fakten. Nur auf dieser Ebene läuft die Konfliktprüfung; die Prosa bleibt ungeprüfte Nuance. Das entlastet auch den Lernschritt: nur harte Fakten ziehen, nicht den ganzen Text zerlegen.

Die Tripel leben in der reservierten `<name>.facts.yaml` neben der Datei, gebunden an die Abschnitts-ID — nie im Header (der ist für Metadaten *über* das Dokument, Tripel sind Inhalt) und nie im Fliesstext.

### Das Relations-Schema (ab Meilenstein 9)

Die deterministische Konfliktprüfung funktioniert nur, wenn «gleiche Relation» *zeichengleich* ist. Ein LLM formuliert aber variabel (heute `hat_timeout`, morgen `timeout_beträgt`). Lösung: ein **geschlossenes, aber wachsendes Vokabular** in `schema/relations.md`. Der Lernschritt darf nur aus freigegebenen Relationen wählen — findet er keine, *schlägt er eine neue vor*, die der Mensch freigibt.

Jede Relation trägt eine **Funktionalität**: `funktional = ja` heisst «max. ein Objekt pro Subjekt» (ein zweiter Wert ist ein Konflikt); `funktional = nein` heisst «mehrere Objekte legitim». Nur bei funktionalen Relationen ist «anderes Objekt» überhaupt konfliktfähig.

| Relation        | funktional? | Bedeutung                      |
| --------------- | ----------- | ------------------------------ |
| `hat_wert`      | ja          | ein Konfigurations-/Zahlenwert |
| `haengt_ab_von` | nein        | technische Abhängigkeit        |
| `gilt_fuer`     | nein        | Geltungsbereich                |

**Wildwuchs verhindern: erst Nachbarschaft, dann Neuvorschlag.** Der stille Tod des Systems wären Dubletten (`benoetigt_aktion_nach` / `erfordert_nach_ereignis` / `braucht_nach` — bedeutungsgleich, zeichenverschieden). Darum darf ein Neuvorschlag nie ohne die Frage «gibt es nicht schon etwas Passendes?» kommen: Der Agent zeigt zuerst semantisch ähnliche existierende Relationen mit Einschätzung, erst danach seinen Neuvorschlag.

Hier eine bewusste Arbeitsteilung — und der Grund, warum an *dieser* Stelle Embeddings erlaubt sind, obwohl sie für die Konfliktprüfung ausgeschlossen sind:

- **Semantische Ähnlichkeit schlägt vor.** Ihr Ergebnis wird vorgelegt und wirkt erst,
  wenn ein Mensch es bestätigt hat. Fehlgriffe durch semantische Ähnlichkeit kosten eine 
  zusätzliche menschliche Prüfung, nicht aber die Geltung.
- **Deterministischer Abgleich entscheidet.** Die Erkennung läuft ohne Menschen, bei jedem
  Schreibvorgang und über den ganzen sichtbaren Bestand, und sie wirkt sofort:
  Die betroffenen Abschnitte werden herabgestuft. Weil die Meldung wirkt, bevor jemand
  hinsieht, darf sie nicht an einem Schwellwert hängen. Die Auflösung / Bestätigung bleibt 
  ein menschlicher Entscheid: Der Mensch entscheidet, was gilt, das System entscheidet es nie.

Die Frage lautet nicht, ob ein Mensch beteiligt ist — das ist er immer —, sondern ob
eine Meldung wirkt, bevor der Mensch hinsieht. Was sofort wirkt, muss exakt sein; was nur
vorlegt, darf ähnlich sein.

### Konsistenzprüfung, deterministisch (ab Meilenstein 9)

**Warum der naheliegende Weg nicht reicht:** Embedding-Ähnlichkeit kann Widerspruch nicht von Duplikat trennen — ein Wertwechsel («Timeout 30s» → «Timeout 60s») ist textlich *ähnlicher* als eine blosse Umformulierung. Kein Ähnlichkeits-Schwellwert löst das.

Deshalb der strukturierte Weg: **gleiches Subjekt + gleiche funktionale Relation + anderes Objekt = Konflikt**, ohne LLM, ohne Schwellwert.

**Update vs. Konflikt.** Nicht jedes «anderes Objekt» ist ein Widerspruch — «Timeout war 30s, ist jetzt 60s» ist eine legitime Aktualisierung. Die Provenance-Zeit entscheidet: Ist der neue Fakt neuer und beansprucht Aktualität → **Aktualisierung** (der alte bekommt `valid_until`, der Abschnitt wird zu `superseded` vorgeschlagen, kein Alarm). Beanspruchen beide gleichzeitig Gültigkeit → **Konflikt gemeldet**, der Mensch entscheidet.

Bei einer *nicht*-funktionalen Relation wäre ein zweites Objekt gar kein Konflikt, sondern ein weiterer legitimer Eintrag.

**Der Preis:** Der Lernschritt muss die Tripel sauber extrahieren, und das Vokabular muss konsistent gehalten werden — sonst greift der Abgleich nicht. Dass selbst Systeme mit LLM-lastigem Ansatz bei ihren *präzisionskritischen* Relationen auf ein geschlossenes Set setzen, statt frei zu formulieren, ist die stärkste Bestätigung für dieses kontrollierte Vokabular.

------

## Der Editor

Der Editor löst vier verschiedene Probleme auf einmal — und ist deshalb keine Zugabe zum MCP-Server, sondern eine eigenständige Kernkomponente:

1. **Bedienoberfläche für die Abschnitts-Metadaten.** Die sechs Achsen über Dropdowns statt rohem YAML. Ohne diese Oberfläche wären Vertraulichkeit und Gültigkeit nur für Menschen pflegbar, die eine YAML-Datei ohne Angst öffnen — also für niemanden, der Firmenwissen beisteuern soll.
2. **Markdown-Bearbeitung.** Fett, kursiv, Listen, Links, Code — ohne Syntax lernen zu müssen.
3. **Commit ohne Git.** Speichern löst den Commit aus. Damit tragen auch Mitarbeitende bei, die nie `git commit` tippen werden — und genau die tragen oft das wertvollste implizite Wissen (USP 4).
4. **Der Arbeitsplatz des Reviewers.** Anzeige verbundener und ähnlicher Abschnitte, die Vorlage der durch neues Wissen betroffenen Abschnitte, und die Ansicht *Zur Prüfung* für das rollierende Prüfen.

Zur vierten im Detail: **Anzeige verbundener und ähnlicher Abschnitte.** Zu jedem geöffneten Abschnitt zeigt der Editor, was mit ihm zusammenhängt: die Referenzen (`superseded_by`, Links) und die semantisch nächsten Abschnitte aus dem Retrieval-Index.

**Die vierte Aufgabe ist die fachlich wichtigste**, auch wenn sie am unscheinbarsten klingt. Der Reviewer kann Konsistenz nur herstellen, wenn er sieht, was zusammenhängt: Ohne diese Ansicht prüft er jeden Abschnitt isoliert und übersieht genau die Widersprüche, deren Auffinden der Zweck des ganzen Systems ist. Bis Meilenstein 9 die deterministische Konfliktprüfung liefert, ist sie sogar der *einzige* Mechanismus, der Widersprüche sichtbar macht. Sie braucht keinen neuen Unterbau — Referenzgraph und Vektorähnlichkeit sind beide vorhanden —, sondern nur Abfrage und Darstellung.

**Bewusst dünn im Übrigen.** Schöne Editier-UX ist nicht der Differenzierer (die besetzt Notion). Der Editor existiert, um Text und Zustand pflegbar zu machen und Zusammenhänge zu zeigen, während Git im Hintergrund die Wahrheit und die Historie führt.

### Architektur: eigenständige App über MCP

**Getroffene Entscheidung:** Der Editor ist eine eigenständige Web-App, die *nicht* selbst in die Dateien schreibt, sondern alle Lese- und Schreiboperationen über den MCP-Server aufruft.

> **Nachtrag (2026-11-21, entschieden):** Der Editor liest beim Start keine Notiz und keine ganze Liste mehr. Listen (100 Zeilen je Seite), Zahlen der Startseite und die offene Notiz mit allem, was andere Notizen über sie speichern, kommen vom Server aus dem Abschnittsverzeichnis, über drei Werkzeuge nur für Menschen: `find_sections`, `directory_overview`, `note_context` (ADR 0024). Was nicht in git ist, steht in keiner Liste (Entscheid 34); eine Notiz, die an taflux vorbei geändert und nicht committet ist, zeigt der Editor mit Hinweis, und taflux schreibt nicht darüber, bis sie committet ist (ADR 0026). Ziel: jeder Schritt unter 100 ms bei 2 000 Notizen (ADR 0029).

Verworfen bleibt die **voll eigenständige App mit eigener Schreiblogik** — doppelter Wartungsaufwand, weil Schreib-, Commit- und Validierungslogik zweimal existieren müsste.

**Ebenfalls verworfen, aber nicht mehr aus demselben Grund: die Einbettung als Panel \*statt\* einer eigenen App.** Ein dokumentierter Erweiterungspunkt existiert inzwischen (siehe unten); die eigene App bleibt trotzdem, weil drei Dinge in einer Chat-Oberfläche nicht funktionieren: Die Ansicht *Zur Prüfung* ist eine Arbeitssitzung über Dutzende Abschnitte und keine Blase in einem Gesprächsverlauf; reines Bearbeiten von Metadaten würde an ein laufendes Sprachmodell gekoppelt, obwohl es eine Auswahlliste ist; und Schreibvorgänge liefen über das Backend eines Dritten, der damit in einem sicherheitsrelevanten Pfad sässe. Der Erweiterungspunkt wird deshalb **zusätzlich** genutzt, nicht ersatzweise.

Vier Schichten, klar getrennt:

- **Kern-Bibliothek (`knowledge-store`).** Reine Funktionen ohne UI: Datei lesen, Frontmatter von Body trennen, Body entlang der Überschriften in Abschnitte zerlegen, den Header kanonisch lesen und schreiben, Ableitungen rechnen, Abschnitt schreiben, Zustand setzen, committen. Diese Bibliothek wird für den Lern-Skill ohnehin gebraucht — der Editor ist nur ein zweiter Konsument.
- **MCP-Server.** Dünne Hülle, die ausgewählte Funktionen als MCP-Tools exponiert. Sowohl Agent als auch Editor rufen dieselben Tools — die Schreibregeln existieren genau **einmal**.
- **Panels.** Reine Darstellungs- und Interaktionskomponenten ohne Annahmen über Routing, globalen Zustand oder Anwendungskontext. Jedes bekommt zwei Funktionen injiziert — `callTool` und `readResource` —, sonst nichts.
- **Zwei Auslieferungswege.** Der eine ist die **Web-App**, in der die Panels mit einem eigenen Client hinterlegt werden. Der andere ist **MCP Apps**, wo dieselben Panels als `ui://`-Ressourcen im Host des Nutzers erscheinen und die beiden Funktionen dessen Brücke kapseln.

Diese Entkopplung ist genau das, was die «Git ist die Wahrheit»-Philosophie belohnt: Weil die Wahrheit im Dateisystem liegt und nicht in einem laufenden Prozess, dürfen mehrere Konsumenten unabhängig existieren, ohne einander zu kennen. Die Panel-Schicht setzt denselben Gedanken eine Ebene höher fort — weil ein Panel nichts über seinen Wirt annimmt, dürfen mehrere Wirte es zeigen.

#### MCP Apps: Panels in jedem Host

Der Erweiterungspunkt ist die offizielle MCP-Erweiterung für Oberflächen: Der Server deklariert ein Template als `ui://`-Ressource, der Host rendert es in einem abgeschotteten Rahmen, und die eingebettete Seite spricht über dasselbe Protokoll zurück wie jede andere MCP-Nachricht. **Jede aus einem Panel ausgelöste Aktion läuft damit über denselben Zustimmungs- und Audit-Pfad wie ein direkter Werkzeugaufruf** — was zum Vertrauensmodell dieses Systems passt und der Grund ist, warum der Weg überhaupt in Frage kommt.

Welche Ansichten geteilt werden, ist nicht Geschmack, sondern folgt aus dem, was die Brücke hergibt — Werkzeugaufrufe und Ressourcen-Lesen, kein Strom, keine dauerhafte Subskription, keine eigene Adresszeile:

| Ansicht                         | Auslieferung                                      |
| ------------------------------- | ------------------------------------------------- |
| Auslassungs-Markierung          | **beide** — reine Anzeige aus `structuredContent` |
| Zustandsanzeige, sechs Achsen   | **beide** — lesen, dann `set_section_state`       |
| Prüfvorlage nach Schreibvorgang | **beide** — Liste, Bestätigen, Ablösen            |
| «Hängt zusammen mit»            | **beide** — lesende Liste                         |
| Ansicht «Zur Prüfung»           | Code geteilt, nur in der Web-App gezeigt          |
| Markdown-Bearbeitung            | nur Web-App                                       |
| Drei-Spalten-Merge              | nur Web-App                                       |

Die vier beidseitigen sind zugleich die konzeptionell wertvollen: Sie machen USP 2 und USP 2 im Werkzeug des Kunden sichtbar, nicht nur in einer Oberfläche, die er zusätzlich öffnen müsste.

**Reihenfolge und Absicherung: Web-App zuerst, `ui://` zweitens.** Werden die Panels von Beginn an so gebaut, ist die Panel-Auslieferung eine Auslieferungs- und keine Architekturentscheidung — jederzeit umkehrbar, und tragfähig auch dann, wenn ein Zielhost die Erweiterung später oder gar nicht unterstützt. Die Disziplin kostet beim ersten Bau fast nichts und ist teuer nachzurüsten.

**Ein Zielhost zuerst.** Die Umsetzungen unterscheiden sich in Signierungsanforderungen, Anzeigemodi und Funktionsumfang. Weitere Hosts gelten als «vermutlich lauffähig, ungetestet», bis jemand sie prüft; eine vollständige Testmatrix zahlt niemand.

### Funktionsumfang

Was der Editor kann:

- **Getrennte Seiten: Suche → Ergebnisse → Notiz** (seit Meilenstein 4d, siehe [Seitenmodell](#seitenmodell-suche-ergebnisse-notiz)). Die Notizseite zeigt immer die ganze Notiz in Dateireihenfolge, Abschnittsüberschriften nach Ebene abgestuft (h1 deutlich grösser als h2, h2 als h3, ab h4 Textgrösse fett); ein Inhaltsverzeichnis als Overlay dient der schnellen Navigation. *Seit 2026-11-09:* Die Notiz öffnet zum Lesen, ohne Abschnitt in Arbeit (ausser in der Quarantäne; seit 2026-11-11 auch in der Prüfung, siehe Prüfblock); «Schliessen» oder Esc führen zurück zum Lesen. *Seit 2026-11-14* steht der Weg hinaus immer neben dem Hauptknopf: mit ungespeichertem Text «Abbrechen und schliessen», ohne «Schliessen» (neben «Gespeichert» bzw. «Bestätigen»); oben rechts bleibt nur ein unaufdringliches ×. *Seit 2026-11-13* ist das Lesen der Ruhezustand jeder Notiz: Auch «Speichern», «Speichern und bestätigen» und «Änderungen verwerfen» – *seit 2026-11-14* «Abbrechen und schliessen» – führen zurück zum Lesen (Verwerfen ohne Rückfrage; ⌘Z holt dann nichts mehr zurück), und «Details» an einem Abschnitt beendet die Arbeit an einem anderen (bei ungespeichertem Text mit der bekannten Rückfrage). Verlässt ein Abschnitt die Arbeit, klappen seine Details und sein Prüfblock wieder zu, ausser beim aktuellen Eintrag eines Prüflaufs. Die Ebenen zeigen nur noch die Überschriftengrössen; die Einrückung mit Linie (2026-11-09) ist zurückgenommen, sie las sich neben dem Streifen des Prüfblocks als weiterer Rahmen. Der Abschnitt in Arbeit zeigt seinen Ort («Notiz › Eltern ›»). Die Gliederung öffnet ein Knopf am rechten Ende der Kopfzeile (*seit 2026-11-13*; vorher neben dem Pfad, wo man ihn auf kleinen Bildschirmen nicht suchte); ab 1400 px Breite steht sie als Spalte neben der Notiz, auf Höhe der ersten Zeile der Notiz. Hat eine Notiz nur einen Abschnitt, gibt es weder Knopf noch Spalte (todo.md, Abschnitte M und N). *Seit 2026-11-13 (B2):* Über einer Notiz steht keine App-Leiste mehr, sondern eine Kopfzeile, die stehen bleibt: am Anfang der Zurück-Verweis, oder – bei einem direkten Link, wenn es kein Woher gibt – die Marke «taflux.» als Weg zur Startseite; dann die zwei Zeilen der Datei (Pfad und «Verschieben…», Titel oder «ohne Titel» und «Datei…»), mit Gliederungsspalte bündig über dem Text; am Ende Durchgang, Gliederungsknopf und die Knöpfe der App (Einstellungen, Sprache, Konto). Nach einem Sprung (Treffer aus der Liste, Prüflauf, Gliederung, Trefferleiste, Zurück) leuchtet am linken Rand des Abschnitts ein Streifen in der Akzentfarbe auf und verblasst; der Fokusrahmen um eine Überschrift, die die Seite fokussiert, entfällt (todo.md, Abschnitt N). *Seit 2026-11-14:* Die Sprache wählt ein Menü in der Leiste (jede Sprache in sich selbst benannt) statt eines Knopfs, der zur nächsten sprang; und solange das Suchpanel offen ist, tritt die Ergebnisliste dahinter verschwommen und abgedunkelt zurück (Stärke in `--search-backdrop-blur` und `--search-backdrop-dim`).
- Ein Markdown-Textfeld pro Abschnitt mit **Milkdown** als bevorzugter Komponente (WYSIWYG-nahes Markdown, für Nicht-Entwickler zugänglich, quelloffen). Kleines Markup (fett, kursiv, Link, Code) kommt gratis mit. Verworfen: **CodeMirror** (Roh-Editor, für Non-Devs zu technisch) und **tiptap** (die brauchbaren Features stecken in der kommerziellen Variante). Niemand baut 2026 einen Markdown-Editor von Grund auf.
- **Dropdowns für die sechs Achsen** — kein rohes YAML. Der Anwender wählt «Klassifizierung: [intern ▾]», «Gilt: [aktuell ▾]», dazu der abgeleitete Vertrauensgrad als Anzeige; das System serialisiert den Header.
- **Seitenleiste «Hängt zusammen mit»**: eingehende und ausgehende Referenzen, plus die semantisch nächsten Abschnitte aus dem Index, jeder mit Titel, Zustand und Sprungmarke.
- **Ansicht «Zur Prüfung»**: alle Abschnitte oberhalb der Altersschwelle sowie die noch nie geprüften, sortiert nach `last_reviewed`, filterbar nach `owner`, mit Bestätigen-Aktion **pro Abschnitt** — bewusst ohne Sammelbestätigung, damit erneutes Bestätigen eine Entscheidung bleibt und kein Reflex wird.
- **Prüfvorlage nach Schreibvorgängen**: die durch neues Wissen betroffenen bestehenden Abschnitte, Widersprüche vor Ähnlichkeiten.
- **Abschnitt hinzufügen** über einen Weg: «+ Abschnitt danach» und «+ Unterabschnitt» sichtbar in der Aktionsleiste und im Toolbar-Menü. Ein kurzer Dialog fragt Titel und Typ, der Text entsteht danach im selben Markdown-Editor; geschrieben wird erst beim Speichern (`create_section` mit `placement`). Klassifizierung und Typ werden vom Anker geerbt und angezeigt. Getippte Überschriften (`#` … `######`) werden abgelehnt, mit Hinweis auf diese beiden Wege; eingefügtes Markdown mit Überschriften führt beim Speichern zur Frage «als Abschnitt übernehmen» (`promote_heading`) — das ist zugleich das Teilen eines Abschnitts.
- Abschnitt als `retired` markieren.
- **Ruhend lesen, gezielt bearbeiten:** Ein Klick in den Text eines ruhenden Abschnitts zeigt einen Knopf «Bearbeiten» neben der Klickstelle; erst er nimmt den Abschnitt in Arbeit, mit der Schreibmarke an der Klickstelle und der Zeile auf gleicher Bildschirmhöhe. Überschrift und Stift nehmen direkt in Arbeit, Marke am Textanfang.
- **Ungespeicherter Text geht nie still verloren:** Jeder Weg aus dem Abschnitt in Arbeit — anderer Abschnitt, Suche, Zurück-Knopf, Kante, Verschieben, Abschnitt hinzufügen — fragt vorher (Speichern · Verwerfen · Weiter bearbeiten), als Modal, ohne die Seite zu verschieben.
- **Kästen der Notizseite als Modalfenster** (seit 2026-11-13): Überschrift bearbeiten, Kante hinzufügen, Notiz zur Kante, Widerspruch auflösen (auch aus dem Lesen, ohne Abschnitt in Arbeit), neuer Abschnitt, «Verschieben…» und «Vorgaben…». Vorher öffneten sie im Textfluss unter ihrem Knopf, bewusst ohne Überlagerung; auf einer langen Notiz schoben sie den Text weg und öffneten weit vom Blick. Das Fenster nennt, worum es geht (Abschnitt, Kante, wohin der neue Abschnitt kommt), weil die Seite dahinter liegt. Ein Klick daneben schliesst es nicht; Esc wie «Abbrechen», ausser beim neuen Abschnitt, dessen Text Esc sonst wegwürfe. Die Kästen in den Einstellungen bleiben im Fluss.
- Speichern löst still den Commit aus, mit sinnvoller Message («Runbook X aktualisiert, 14.07.»). Der Bearbeiter steht ohnehin im Autorfeld des Commits und wird nicht zusätzlich in den Text geschrieben.

Was der Editor **nicht** kann (bewusst):

- **Kein Abschnitts-Splitting mit ID-Umverteilung in der Roh-UI.** Das ist kein Rendering-Problem, sondern ein Referenz-Integritätsproblem: Wenn ein Anwender einen Abschnitt teilt, erbt welcher Teil die alte ID? Wohin zeigen dann die `superseded_by`-Referenzen, die Kanten und die Bestätigungen? Splitting läuft ausschliesslich über die kontrollierten MCP-Operationen.
- Kein WYSIWYG, kein kollaboratives Live-Editing, keine Kommentare.

### Seitenmodell: Suche, Ergebnisse, Notiz

*Entschieden 2026-10-02, gebaut in Meilenstein 4d. Bauvorlage mit allen Einzelheiten: `entwurf-seitenmodell.md` (nicht mehr im Repository).*

Bis Meilenstein 4c lebte der Editor auf einer Fläche: Trefferliste links, Notiz rechts. Das hatte einen strukturellen Fehler. Die Liste war gefiltert, die Notiz daneben ganz, jeder Abschnitt gleich gezeichnet — ein neuer Abschnitt nach einem h1 stand korrekt hinter dessen ganzem Block und sah aus wie «irgendwo unten angehängt». Einrückung nach Ebene wurde verworfen, weil sie in einer gefilterten Liste einen falschen Elternabschnitt behauptet.

**Die Entscheidung: getrennte Seiten.**

| Seite | Inhalt |
| --- | --- |
| Start | Kontextwahl, Suche, was wartet |
| Ergebnisse | Suche, Kontext, Filter; Treffer **nach Notiz gruppiert**; im Kontext «Zur Prüfung» die Warteschlange |
| Notiz | **die ganze Notiz in Dateireihenfolge**, ohne Seitenleiste und ohne Suchleiste; Zurück-Verweis je nach Herkunft; beim Lesen bleibt der Kopf stehen: eine Zeile mit Zurück-Verweis (oder der Marke, wenn es kein Woher gibt), den zwei Zeilen der Datei (Pfad und «Verschieben…», Titel und «Datei…»), Durchgang, Gliederungsknopf und den Knöpfen der App (*seit 2026-11-13*, B2; vorher stand die App-Leiste darüber, bis zum selben Tag glitt sie weg und beim Hochscrollen zurück) |

Was daraus folgt:

- **Die Hierarchie ist lesbar, ohne etwas zu behaupten.** Die Notizseite ist nie gefiltert; Überschriftengrössen sagen die Ebene, das Inhaltsverzeichnis zeigt die Einrückung — dort richtig, weil es immer die ganze Notiz zeigt.
- **Treffer-Leiste:** «Treffer 2 von 5 in dieser Notiz ↑↓», wenn man von der Suche kommt.
- **Prüf-Leiste:** «Prüfung 3 von 12 · ← Vorheriger · Nächster →» im Kontext «Zur Prüfung»; «Bestätigen» geht zum nächsten Eintrag, auch in eine andere Notiz. Prüfen bleibt eine Arbeitssitzung, kein Pendeln zwischen zwei Seiten.
- **Prüfen beim Lesen (Prüfblock, entschieden 2026-11-09, gebaut 2026-11-11).** Wer eine Notiz liest, bestätigt dort, mit einem Klick: Ein wartender Abschnitt steht als **Prüfblock** offen — Metadaten nur zur Anzeige (die Klassifizierung immer, weil Bestätigen die gesehene Stufe mitstempelt), Zusammenhang aus dem geladenen Bestand, offene Vorschläge von Agenten, die ersetzte Fassung, und die Knöpfe «Bestätigen» und «Bearbeiten». Prüfen heisst lesen und dafür einstehen oder korrigieren; darum bleibt die Arbeitsansicht einen Klick entfernt. Metadaten werden beim Lesen nie geändert. Bei offenem Widerspruch steht statt «Bestätigen» «Auflösen…», und ein rotes «!» im Dreieck markiert den Abschnitt in der Zeile unter dem Titel und in der Gliederung. Oben auf der Notiz stehen einmal ihre **Grundwerte** (je Achse der häufigste Wert, reine Anzeige, nichts Gespeichertes) und einmal, warum etwas wartet (mit Zahlen; «verstanden» kürzt auf die Zahlen, für die Sitzung des Tabs); am Abschnitt nur die Abweichung und ein kurzes Etikett. Ein **Fenster** hält fünf wartende Abschnitte offen, die übrigen zeigen nur ihr Etikett; ein bestätigter klappt zu, der nächste wartende nach ihm geht auf, die Zahl bleibt; vom Leser Zugeklapptes bleibt zu; der Fokus geht auf die Überschrift des nächsten offenen Blocks, nie auf dessen «Bestätigen», und der ganze Block kommt in den Blick. Im Prüflauf öffnet der Eintrag ebenfalls zum Lesen; dort ist nur er offen, mit «Bestätigen und weiter».
- **Kanten in andere Notizen sind Seitenwechsel**, mit Zurück.
- **Adressen und Browser-Zurück.** Jede Seite hat eine Hash-Route (`#/list/<kontext>`, `#/note/<abschnitts-id>`). Der Zurück-Knopf führt dorthin, wo man sich zu gehen entschieden hat — nicht durch jede Bewegung innerhalb einer Seite. Mit ungespeichertem Text fragt der Wächter auch am Zurück-Knopf. Der in diesem Konzept vorgesehene Deep Link in die Prüfansicht (Rückfall ohne MCP Apps) bekommt damit seine Grundlage.
- **Suchbegriffe stehen nicht in der URL.** Sie können selbst vertraulich sein, und URLs landen in Verlauf und Lesezeichen. Sie stehen im Verlaufseintrag und im **Sitzungsspeicher** des Tabs; kein `localStorage`, kein Cookie. Mit der Identitätsanbindung (Meilenstein 5) löschen An- und Abmelden diesen Speicher ausdrücklich.
- **Die Panels bleiben hostunabhängig.** Notiz-, Quarantäne- und Ergebnis-Panel kennen den Router nicht; die App-Hülle übersetzt ihre Absichten in Routen. Das Inhaltsverzeichnis ist Web-App-Komfort: Unter MCP Apps darf es fehlen, eigener Aufwand dafür wird nicht getrieben.

*Beim Bau entschieden (2026-10-03), Einzelheiten in der Bauvorlage:* Fenstertitel sind generisch («Alle Notizen — Ergebnisse — taflux», «Notiz — taflux») — Browser speichern Titel dauerhaft im eigenen Verlauf, darum nie Suchbegriff oder Notiztitel. Auch die letzten Suchbegriffe liegen nur im Sitzungsspeicher. Eine abgeschickte Suche mit genau einem Treffer öffnet ihn direkt. Prüf- und Quarantäne-Durchgang mit ← / →, Schlussmeldung zählt «anderswo bestätigt» getrennt. Treffer ↑↓ und Inhaltsverzeichnis scrollen nur; die Adresse nennt immer den Abschnitt in Arbeit. Tastatur: ⌘K führt von jeder Seite zur Suche; ein **Befehlsmodus** («/» am Feldanfang) wechselt Ansichten, startet Prüf- und Quarantäne-Durchgang und öffnet jede Kategorie der Einstellungen; Alt+↑/↓ (Treffer), Alt+I (Inhaltsverzeichnis), Esc verlässt den Text im Editor.

### Derselbe Zustand, verbal im Chat

Alles, was der Editor über Dropdowns macht, geht auch verbal: «Setz den Timeout-Abschnitt auf überholt, Nachfolger ist der neue Abschnitt» ist derselbe MCP-Aufruf. Der Agent formuliert dabei nach dem Muster «erst die beobachtete Änderung, dann der vorgeschlagene Schritt» — nie stilles Umsetzen.

### Referenz-Integration: eine empfohlene Oberfläche, keine zweite

Das System ist agent-unabhängig, aber ein Kunde will nicht zwischen fünf Möglichkeiten wählen. Deshalb gibt es **eine** empfohlene, dokumentierte Web-Oberfläche, in der die [Profile](#der-retrieval-modus-schalter), die Werkzeugverteilung und die Websuche eingerichtet sind. Anforderungen an sie:

- **Profile aus Modell, Endpunkt und Werkzeugsatz** als eine Einheit — sonst lässt sich die Vertraulichkeitsgrenze nicht an die Modellwahl binden.
- **Abwählbarer Funktionsumfang.** Jede Fähigkeit muss je Profil weglassbar sein. Was man nicht weglassen kann, zahlt man im Kontextbudget mit.
- **Websuche und Code-Ausführung** vorhanden oder konfigurierbar.
- **Anbindung an den Identitätsanbieter** für den [geteilten Betrieb](#meilenstein-5--geteilter-betrieb).
- **Eine austauschbare Retrieval-Schicht.** Siehe unten — dies ist das wichtigste Auswahlkriterium und zugleich das seltenste.

**Ein Ausschlusskriterium verdient eigene Erwähnung: Oberflächen mit eigener, nicht ersetzbarer Wissensschicht.** Wer ein Dokument in die eingebaute Wissensfunktion einer Oberfläche lädt, hat es an Kuration, Klassifizierung, Prüfzyklus und Vertraulichkeitsgrenze vorbeigeschleust; es liegt dann in einem Index, den dieses System weder kennt noch filtert. Das ist kein Ressourcen-, sondern ein Integritätsproblem, und es trifft den Kern des Produkts.

**Die Agent-Unabhängigkeit belegen dagegen MCP-Clients ohne eigene Wissensschicht** — Claude Desktop, Cursor, Continue. Sie kosten keinen Pflegeaufwand, zeigen USP 5 überzeugender als eine zweite gepflegte Oberfläche, und über [MCP Apps](#mcp-apps-panels-in-jedem-host) erscheinen dort auch die Panels.

### Die Dokumentschicht der Oberfläche: ersetzt statt geduldet

Die eingebaute Wissensfunktion einer Chat-Oberfläche ist die gefährlichste Komponente im ganzen Aufbau, weil sie genau das erzeugt, was dieses Produkt verhindern soll: eine gewachsene, unverantwortete Schattenwissensbasis neben der kuratierten Basis. Sie zu verbieten hilft nicht — Mitarbeitende laden Dateien hoch, weil es der naheliegendste Weg ist.

**Deshalb wird sie nicht abgeschaltet, sondern ersetzt.** Brauchbare Oberflächen führen ihre Retrieval-Schicht als eigenständigen Dienst hinter einer HTTP-Schnittstelle (in der Referenz-Oberfläche ein FastAPI-Dienst über PostgreSQL mit pgvector, eingebunden über eine einzige Konfigurationszeile). taflux implementiert dieselbe Schnittstelle. Damit laufen Upload, Indexierung und Abruf über die eigene Retrieval-Schicht, ohne dass die Oberfläche verändert wird — und ohne die dauerhafte Last, einen Fork gegen einen schnell laufenden Upstream nachzuziehen.

**Drei Eingriffstiefen, in dieser Reihenfolge:**

1. **Nur Konfiguration.** Profile je Endpunkt, Dateiupload in den taflux-Profilen abgeschaltet. Kostet nichts und reicht für den Einstieg.
2. **Dienst-Substitution.** taflux bedient die Retrieval-Schnittstelle der Oberfläche. Der Retrieval-Dienst selbst ist klein und klar abgegrenzt; ihn als Grundlage zu übernehmen und intern umzubiegen ist eine überschaubare Oberfläche.
3. **Fork der Oberfläche** — nur für vorher benannte Einzelfälle, und erst nachdem geprüft ist, ob [MCP Apps](#mcp-apps-panels-in-jedem-host) sie erledigen. Kandidaten sind die prominente Auslassungs-Markierung und das Unterbinden eines Profilwechsels mitten im Gespräch. Ein Fork des ganzen Clients macht aus taflux einen Chat-Client-Anbieter und beschädigt USP 5.

**Was ein Upload dann ist: Sitzungsmaterial.** Er wird über die taflux-Schicht indiziert, trägt die Vertraulichkeitsvorgabe seines Profils, ist nur in dieser Sitzung auffindbar und [läuft ab](#zwei-instanzen-kein-dauerhafter-nebenbestand). Er ist ausdrücklich **kein dritter Zustand** neben übernommenem und kuratiertem Wissen, sondern eine Werkbank. Die Regel, die daraus folgt, ist dieselbe wie überall im System und lässt sich in einem Satz erklären:

> **Was bleiben soll, wird als Abschnitt geschrieben.**

Damit ist der naheliegendste Governance-Leckweg nicht durch ein Verbot geschlossen, sondern durch Konstruktion — dieselbe Denkweise wie beim Vertraulichkeits-Routing.

### Zwei Instanzen, kein dauerhafter Nebenbestand

Die Profile aus dem [Vertraulichkeits-Routing](#der-retrieval-modus-schalter) lassen sich in einer Instanz konfigurieren. Für Kunden mit echtem `secret`-Anspruch ist die stärkere Form **zwei getrennte Instanzen** — und sie löst mehr als nur die Trennungsfrage:

|                                     | **secret**                           | **public**                       |
| ----------------------------------- | ------------------------------------ | -------------------------------- |
| Netz nach draussen                  | keins ausser taflux und Ablagesystem | Websuche, Cloud-Modell           |
| Index                               | voll                                 | gefiltert                        |
| Sitzungsdaten, Transkripte, Uploads | laufen ab                            | laufen ab                        |
| Hochgeladene Sitzungsdateien        | über taflux indiziert, laufen ab     | über taflux indiziert, laufen ab |
| Gedächtnis über Profilgrenzen       | aus                                  | aus                              |
| Subagenten über Profilgrenzen       | aus                                  | aus                              |

Die Trennung wird damit eine **Erreichbarkeitsfrage** statt einer Konfigurationsfrage: Keine Instanz kann das Modell oder den Endpunkt der anderen ansprechen, unabhängig davon, was jemand in der Oberfläche klickt.

**Der Ablauf von Sitzungsdaten trägt dabei mehr als jede Aufräumroutine.** Ein Nebenbestand ist deshalb gefährlich, weil er wächst, bleibt und irgendwann wie eine Wissensbasis benutzt wird — was regelmässig verschwindet, kann das nicht werden. Es ist eine Werkbank, kein Lager, und es erzwingt genau die Disziplin, die das Produkt verlangt: **Was bleiben soll, muss vorher als Abschnitt geschrieben werden.** Zugleich erledigt dieselbe Massnahme die Frage des [Transkriptspeichers](#der-transkriptspeicher-als-zweiter-ort).

Zwei Bedingungen, ohne die es nicht trägt. **Der Ablauf schützt nicht vor Exfiltration** — er räumt auf, was liegt, und verhindert nichts, was tagsüber hinausgeht; die Netzisolation bleibt die tragende Massnahme. Und **Sicherungen müssen ausgenommen sein**, sonst macht die nächtliche Sicherung den Ablauf rückgängig. Beides gehört in die Betriebsanleitung, weil es die Sorte Vorgabe ist, die ein Administrator aus guter Absicht verletzt.

**Der Zeitpunkt ist Inaktivität, nicht die Wanduhr.** Ein harter globaler Schnitt trifft die laufende Analyse um 19 Uhr und erzeugt genau das Verhalten, das man nicht will — Leute, die ihre Ergebnisse vorsichtshalber woandershin kopieren. Ablauf nach N Stunden ohne Aktivität, mit Vorwarnung.

**Der Preis ist Ergonomie:** zwei Anwendungen, ein falsches Lesezeichen, und der Nutzer wundert sich im Betrieb. Er fällt hier milder aus als bei zwei gleichartigen Oberflächen, weil sich die Instanzen sichtbar unterscheiden — die eine hat Dokumente, Werkzeuge und Websuche, die andere ist der Wissensassistent.

------

## MCP-Server-Design

Die drei heiklen Operationen — Löschen, Neu-Erstellen, Teilen — dürfen **nicht** über freies Editieren laufen, weil sie Abschnitts-IDs und deren Referenzen berühren. Sie werden als kontrollierte MCP-Tools implementiert, die ID-Vergabe und Referenzführung deterministisch übernehmen. Editor und Agent rufen dieselben Tools.

### Gemeinsame Konventionen

- **Adressierung:** über `bundle_id:section_id`, nie über Position, Überschrift oder Pfad. Die Bundle-Kennung ist stabil und opak; der Pfad reist als Hinweis mit, ist Anzeige und überlebt keine Reorganisation — geht er verloren, wird er aus dem Kennungs-Index repariert.
- **ID-Vergabe:** **serverseitig** (z. B. `sec-` + Hash), nie vom Client vorgegeben. Verhindert Kollisionen und hält den Client dumm.
- **Referenz-Integrität:** Vor jedem Löschen oder Ersetzen prüft der Server, welche anderen Abschnitte per `superseded_by` (und ab Meilenstein 9: welche Tripel) auf die betroffene ID zeigen. Sind es welche, wird die Operation **nicht still** ausgeführt, sondern meldet die hängenden Referenzen zurück.
- **Atomarität:** Jede Operation ist ein einzelner Commit. Entweder alle Teilschritte gelingen, oder nichts wird geschrieben. Text und Header stehen in derselben Datei und werden im selben Commit geschrieben: Prosa und Zustand geraten nie auseinander.
- **Rückgabe:** betroffene `section_id`s und Commit-Referenz, damit der Client seine Ansicht aktualisieren kann.
- **Rückgabe zweigleisig: Text \*und\* `structuredContent`.** Jedes Werkzeug liefert neben dem Text, den das Modell liest, dieselbe Information strukturiert. Der Textteil ist die Rückfallebene, der strukturierte Teil die Grundlage jedes [Panels](#mcp-apps-panels-in-jedem-host) — und der Unterschied zwischen einer Anzeige, die das Modell wiedergeben *kann*, und einer, die gerendert *wird*. Das betrifft alle Werkzeuge, nicht nur die panel-tragenden, und ist früh billig und später ein Umbau.
- **Zustand übernehmen:** Bei Teilungen übernehmen neue Abschnitte Klassifizierung, Gültigkeit und Verbindlichkeit des Ursprungs; eine Bestätigung übernehmen sie nicht, weil den neuen Abschnitt noch niemand geprüft hat.
- **Keine Historien-Tools.** Der Server exponiert grundsätzlich kein Werkzeug, das vergangene Commits liest.
- **Kein Schreiben über die Sichtgrenze.** Jede Operation wird gegen den aufgelösten Suchraum der Sitzung geprüft; ein Agent kann nicht in einen Bundle schreiben, den sein Mensch nicht lesen darf.

### Lese-Tools

`list_notes`, `read_note`, `read_section`, `search_knowledge` — letzteres mit den Parametern für Modus (permissiv/strict) und Gültigkeitsfilter. **Der Modus ist keine freie Wahl des Agenten.** Seine Untergrenze steht im [Endpunkt](#der-retrieval-modus-schalter), den der Mensch über die Profilwahl bestimmt; der Parameter am Werkzeug darf sie höchstens **verschärfen** (permissiv → strict), nie lockern. Und er kann sie nicht lockern, weil ein strict-Endpunkt das Unbestätigte gar nicht ausliefert — es ist eine Eigenschaft der Verbindung, keine Prüfung einer Behauptung. Andernfalls wäre der strict-Modus im Audit-Kontext eine Bitte an das Modell statt einer Zusage an den Prüfer.

*Nur für Menschen, für den Editor (seit 2026-11-21):* `find_sections`, `directory_overview`, `note_context` (aus dem Abschnittsverzeichnis, ADR 0024), `list_inbox` (die Notizen im Eingang, seit 2026-11-23; Agenten erfahren den Eingang weiter über `list_review_queue`) und `check_consistency` (vergleicht Suchindex und Abschnittsverzeichnis mit git, meldet nur Zahlen, ADR 0027).

### Schreib-Tools

**`write_section`** — der Alltagsfall. Ersetzt den Body eines Abschnitts; ID bleibt.

**`set_section_state`** — setzt eine oder mehrere der sechs Achsen. Validiert die erlaubten Übergänge (siehe Tabellen oben) und verweigert unzulässige Wechsel mit Begründung. Herabstufungen der Klassifizierung werden zusätzlich protokolliert — auch dann, wenn sie nur relativ zur Datei-Vorgabe erfolgen.

**`delete_section`** — entfernt einen Abschnitt aus einer Datei.

- **Eingabe:** `file`, `section_id`, optional `force`.
- **Verhalten:** Prüft zuerst eingehende Referenzen. Existieren welche und `force` ist nicht gesetzt, wird **nicht gelöscht**, sondern die Liste der referenzierenden Abschnitte zurückgegeben, damit der Mensch entscheidet. Ohne offene Referenzen oder mit `force` wird entfernt und committet, inklusive der Abschnittszeile und der Einträge in `<name>.facts.yaml`.
- **Abgrenzung zu `retired`:** Löschen heisst *aus der aktuellen Version entfernt* — der Inhalt ist für jedes Retrieval unerreichbar, steht aber weiter in der Historie. `retired` heisst *aufbewahrt, gilt nicht mehr*.
- **Rückgabe:** entfernte `section_id` und Commit-Ref — oder die Liste offener Referenzen.

**`create_section`** — legt einen neuen Abschnitt an.

- **Eingabe:** `file`, `title`, `body`, optional `after_section_id` mit `placement` (`sibling`, Vorgabe, oder `child`), `classification` (sonst übernommen vom Anker, sonst die höchste Stufe der Datei, sonst `internal`; ein Agent darf nur höher einstufen), `type`. `validity` ist `current`, `tier` und `curation` kommen aus den Vorgaben. Eine Bestätigung entsteht hier nie; ein Mensch bestätigt danach mit `confirm_section` oder speichert mit «Speichern und bestätigen».
- **Verhalten:** Serverseitige ID-Vergabe, Einfügen an der gewünschten Position, Abschnittszeile anlegen (Stufe, Verbindlichkeit und Pflege übernommen), Commit. **Die Überschriftenebene leitet der Server ab**, nie der Aufrufer: `sibling` erhält die Ebene des Ankers, `child` eine tiefer; beide landen **hinter dem Teilbaum des Ankers** — direkt nach seinem eigenen Text eingefügt, würde ein Geschwister die bestehenden Unterabschnitte des Ankers still zu seinen eigenen machen. Ein unbekannter Anker wird abgelehnt (`section_not_found`), statt still ans Ende gehängt; ein Unterabschnitt unter h6 ebenfalls (`heading_level_range`). Ohne Anker: Ebene 2 am Ende.

> **Stand 2026-10:** `split_section` ist im Code entfernt (`mcp-server/src/tools/sections.ts`). Teilen heisst eine Überschrift schreiben, und das deckt `promote_heading` mit denselben Regeln für Mensch und Agent ab; der Editor bietet kein eigenes «Teilen» mehr an. Der folgende Entwurf ist als Begründung stehen geblieben.

**`split_section`** — teilt einen Abschnitt durch **Duplizieren**. Das Original behält Titel, ID und Inhalt zunächst unverändert; das Duplikat erhält neuen Titel und neue ID. Anschliessend werden beide Abschnitte inhaltlich angepasst.

**Warum dieser Ansatz:** Er ist der einzige, der die Referenz-Integrität **ohne Sonderfälle** wahrt. Weil das Original seine ID behält und nur *ergänzt* wird, zeigen alle bestehenden Referenzen weiterhin auf einen gültigen Abschnitt. Es gibt keine «welcher Teil erbt die ID?»-Frage und keine verwaisten Referenzen. Rein additiv, nicht-destruktiv.

- **Schritt 1 (der Tool-Aufruf):** Duplikat mit neuer ID und neuem Titel anlegen; Inhalt 1:1 übernehmen; Klassifizierung, Gültigkeit und `tier` vom Original übernehmen, keine Bestätigung. Ein Commit.
- **Schritt 2 (nachgelagert, nicht Teil dieses Tools):** Mensch oder LLM bearbeiten beide Abschnitte über `write_section`.

**Warum als zwei Schritte:** Die ID-erzeugende, referenz-kritische Operation ist deterministisch und sicher; die inhaltliche Bearbeitung ist die alltägliche, nicht-kritische Operation, die ohnehin existiert. So bleibt die riskante Operation minimal.

**Verworfene Alternativen:** *Löschen + zwei neue Abschnitte* — destruktiv, die Original-ID verschwindet und alle eingehenden Referenzen müssen manuell umgebogen werden. *Original in-place ändern + einen neuen Abschnitt anlegen* — überschreibt den Original-Inhalt und mischt die riskante ID-Operation mit dem alltäglichen Editieren.

### Zusammenspiel mit dem Editor

Der Editor bietet «Abschnitt teilen» als Aktion an und ruft im Hintergrund `split_section`. Nach dem Aufruf lädt er beide betroffenen Abschnitte aus der Rückgabe neu und öffnet sie zur Nachbearbeitung.

------

## Vertraulichkeits-Routing

Dieser Mechanismus löst den scheinbaren Zwang «entweder Frontier-Qualität *oder* Souveränität» auf, indem jeder Abschnitt nur in den Retrieval-Indizes existiert, die seine Stufe erlaubt, und der ungefährliche Rest kostenoptimiert über den offensten Raum läuft.

**Der Grundbegriff ist der Vertrauensraum, nicht das Paar «lokal/Cloud».** Ein Vertrauensraum ist ein Index plus die Endpunkte, die ihn ansprechen. Er erreicht ausschliesslich seinen eigenen Index. Wie viele Räume es gibt, entscheidet der Kunde:

| Kunde                           | Räume                                                        |
| ------------------------------- | ------------------------------------------------------------ |
| ohne besonderen Schutzbedarf    | einer                                                        |
| mit Geschäftsgeheimnissen       | zwei — im Haus / offen                                       |
| mit abgestufter Anbieterpolitik | drei — im Haus / europäischer Anbieter unter Vertrag / offen |
| mit mehreren Rechtsräumen       | so viele, wie seine Richtlinie verlangt                      |

**Zwei Dinge werden dabei streng getrennt, und diese Trennung ist die Voraussetzung dafür, dass ein Anbieterwechsel billig bleibt:**

- **`classification` ist eine geordnete Stufenskala am Wissen.** Sie sagt, wie schutzbedürftig ein Abschnitt ist — nicht, wer ihn verarbeiten darf.
- **Die Zuordnung Stufe → Raum → Anbieter ist eine Kundenrichtlinie.** Eine Tabelle mit wenigen Zeilen, einmal gesetzt, jederzeit änderbar. Wechselt der Anbieter, wird ein Index neu gebaut; kein Abschnitt wird angefasst.

Eine Erlaubnisliste je Abschnitt («darf zu Anbieter A, nicht zu B») ist ausdrücklich ausgeschlossen — Begründung unter [Verworfene Ansätze](#verworfene-ansätze).

Im weiteren Text stehen «lokal» und «Cloud» als der häufigste Fall zweier Räume. Alles Gesagte gilt unverändert für drei oder mehr.

**Zwei Achsen, zwei Werkzeuge, in fester Reihenfolge:** zuerst die *physische* Vertraulichkeitsgrenze (getrennte Indizes), dann — nur im cloud-erlaubten Raum — die *policy-basierte* Kostenoptimierung. Vertraulichkeit und nötige Modellstärke sind verschiedene Fragen und werden nicht in ein Werkzeug gepresst.

**Was dieser Mechanismus ausdrücklich nicht regelt: den Leserkreis.** Die Klassifizierung beantwortet «welches Modell darf das verarbeiten», nicht «welcher Mensch darf das lesen». `secret` heisst «verlässt das Haus nie», nicht «nur für die Geschäftsleitung» — jeder mit Zugang zum [Bundle](#bundles-berechtigung-zusammenhang-und-vorrang) sieht den Abschnitt im Editor. Die beiden Regler liegen auf demselben Inhalt und dürfen nie verschmelzen: Wer sie zusammenzieht, hat entweder eine Vertraulichkeitsstufe, die Menschen aussperrt und dabei unvollständig ist, oder eine Berechtigung, die über die Modellwahl entscheidet und dabei fehlerhaft wird.

### Warum Retrieval-Filterung statt eines externen Proxys

Der erste Reflex war, das Routing über einen externen Proxy *unterhalb* der Modellwahl zu erzwingen. Das funktioniert, hat aber zwei Nachteile: Der Proxy sieht **jeden** Prompt im Klartext (inklusive `secret`), ist damit selbst die attraktivste Angriffsfläche; und sein `secret`-Schutz ist **policy-basiert** — eine Regel, die buggen kann —, nicht physisch.

Der bessere Weg verlegt die Grenze an das **Retrieval** und macht sie zu einer *physischen Abwesenheit*: Der geheime Inhalt ist im Cloud-seitigen Index gar nicht vorhanden. Kein Proxy, der jeden Prompt sieht; keine Regel, die buggen kann; und — entscheidend bei einem Agenten — **loop-sicher**.

### Durchsetzung am Retrieval, nicht am Anfrage-Anfang

Der naheliegende, aber **falsche** Ansatz wäre, die Anfrage *einmal am Anfang* zu klassifizieren und dann zu routen. Das versagt, weil ein Agent in seinem Loop *nachträglich* weitere Retrieval-Calls absetzen kann. Eine anfangs harmlose, ins Cloud-Modell geroutete Anfrage könnte im dritten Durchlauf einen `secret`-Abschnitt nachziehen — das Anfangs-Gate hätte korrekt entschieden und trotzdem geleakt.

> **Die Klassifizierung einer Agenten-Anfrage ist keine Eigenschaft des ersten Moments, sondern des gesamten Loops.**

Genau hier trennt sich der Ansatz vom publizierten Stand der Technik: SecMulti-RAG (arXiv 2504.13425) klassifiziert die Anfrage und überspringt bei erkannter Vertraulichkeit die externe Stufe — ein Anfangs-Gate mit genau dieser Schwäche.

Deshalb sitzt die Grenze **am Retrieval-Server, bei jeder einzelnen Abschnitts-Auslieferung**, über getrennte Indizes je Vertrauensraum:

- **Der geschlossenste Raum** — enthält *alle* Abschnitte inkl. `secret`. Wird nur vom Modell angesprochen, das der Kunde für diese Stufe zugelassen hat.
- **Jeder offenere Raum** — enthält die Abschnitte oberhalb seiner Stufe **gar nicht**, und ebenso wenig Abschnitte mit noch unbestätigter Klassifizierung. Aus derselben klassifizierten Quelle gebaut, beides wird beim Indexieren ausgelassen.

Die Indizes stehen damit zueinander in Teilmengenbeziehung. Das kostet Speicher und sonst nichts: Jeder Index bleibt deterministisch aus dem Arbeitsbaum reproduzierbar, wie das [Leitprinzip](#leitprinzip) es verlangt.

Der Schutz ist damit eine **Abwesenheit**, keine prüfende Regel. Ein Cloud-Loop kann beliebig viele Retrieval-Calls absetzen und findet nie, was nicht da ist. Es gibt keinen «nach der Entscheidung»-Zeitpunkt mehr, an dem etwas durchrutschen könnte.

**Warum getrennte Indizes statt einer Zugriffsprüfung.** Ein einzelner Index mit der Regel «liefere `secret` nur an berechtigte Aufrufer» wäre schwächer, weil er voraussetzt, dass der Server *fälschungssicher weiss*, wer fragt — ein Feld im Request, das man setzen kann, genügt nicht. Getrennte Indizes als getrennte Endpunkte mit getrennten Rechten eliminieren die Frage: Der offenere Endpunkt *kann* Geschütztes nicht ausliefern, weil er es nicht hat, egal was der Aufrufer behauptet.

### Zwei Ebenen: harte Grenze plus proaktive Führung

- **Ebene 2 (tragend, hart) — getrennte Indizes.** Verhindert das *Entweichen*. Physisch, loop-sicher, unabhängig von Nutzer- oder Modellverhalten. **Die Sicherheit ruht allein hierauf.**
- **Ebene 1 (ergänzend, weich) — proaktive Anfangs-Klassifizierung.** Berührt die Anfrage schon am Anfang erkennbar `secret`, wird der Nutzer **automatisch ins lokale Modell geführt**, *bevor* er im Cloud-Modus zu arbeiten beginnt. Fängt den häufigen *versehentlichen* Fall ab, ohne dass der Nutzer merken muss, dass Geheimes im Spiel ist.

**Warum beide, und warum sie sich nicht widersprechen:** Ebene 1 ist *unzuverlässig* als Sicherheit, weil sie den Loop-Verlauf nicht vorhersehen kann. Deshalb darf die Sicherheit nie auf ihr beruhen — das tut sie auch nicht. Ebene 1 ist reine Unfallvermeidung: Sie reduziert, wie oft ein Nutzer überhaupt in die Situation gerät, in der Ebene 2 eingreifen muss. Zusammen decken sie *Entweichen* (Ebene 2) und *Unachtsamkeit* (Ebene 1) ab — keine allein tut das.

### Sichtbare Modellwahl, sichtbare Auslassung

Über Ebene 1 hinaus **wählt der Nutzer sichtbar** Cloud oder lokal — kein heimliches Umschalten (USP 1). Konkret wählt er ein [Profil](#der-retrieval-modus-schalter), und weil Modell und Endpunkt darin gebündelt sind, ist die Modellwahl zugleich die Indexwahl: Cloud → gefilterter Index, lokal → voller Index. Es gibt keinen Zwischenzustand, in dem das eine gewechselt wäre und das andere nicht.

**Sichtbare Markierung der Auslassung — nie stilles Beschneiden.** Lässt eine Auslieferung relevante Abschnitte aus, erfährt der Nutzer das: «N relevante Abschnitte ausgelassen (vertraulich) — für die vollständige Antwort ins lokale Profil wechseln.» Der Nutzer *sieht*, dass etwas fehlt, und entscheidet.

##### Der Auslieferungsbefund

Die naheliegende Umsetzung — den Befund in das Werkzeug-Ergebnis legen, das der Agent erhält — ist die falsche. Sie öffnet ein **Existenz-Orakel**: Ein Cloud-Agent könnte systematisch Fragen stellen und aus «0 oder 2 ausgelassene Treffer» den Geheimbereich kartieren. Und sie schwächt den Mechanismus selbst: Fragt der Codepfad, der eine Cloud-Anfrage bedient, den vertraulichen Index ab, degradiert die Sicherheitseigenschaft von der *Abwesenheit des Inhalts* auf *korrekten Regel-Code* — genau die Verschiebung, die dieser Entwurf ablehnt.

Die ebenso naheliegende Gegenmassnahme — im Zweifel nichts melden — ist aber genauso falsch. Wer eine Auslassung verschweigt, lässt den Nutzer auf einer Faktenlage handeln, die er für vollständig hält. Das ist die plausibel-falsche Antwort auf beschnittener Grundlage, und die ist in aller Regel teurer als ein Bit Information beim Modellanbieter.

Deshalb ist der Befund ein eigenes, adressierbares Objekt mit einer **abgestuften Offenlegung**.

**Wie er entsteht.** Jede Auslieferung erhält eine opake `delivery_id`. Ein **strikt getrennter Auslassungsprüfer** beantwortet parallel genau eine Frage und gibt niemals Inhalt zurück, sondern ausschliesslich `{ausgelassen: true, grund: "classification", anzahl: 2}`. Das Ergebnis wird serverseitig an der `delivery_id` abgelegt.

**Gegen welchen Bestand gerechnet wird.** Der Prüfer läuft gegen die **Berechtigungssicht des Nutzers**, nie gegen den ganzen Bestand. Die Meldung lautet also: «2 Abschnitte, die *Sie* sehen dürfen, dieses Modell aber nicht.» Was ausserhalb der Berechtigung des Nutzers liegt, bleibt still abwesend. Ohne diese Einschränkung würde aus einem Modell-Orakel ein Autorisierungs-Orakel, und das wäre erheblich schlimmer. *Seit 2026-11-18 mit einer eng gefassten Ausnahme für Kanten* ([Verweise](#kennung-verweise-und-das-referrer-register), ADR 0017): An einem Abschnitt, den der Nutzer lesen darf, wird gezählt, wie viele Kanten welchen Typs in Bundles führen, die er nicht lesen darf. Das ist kein freies Orakel: Gefragt werden kann nur nach Abschnitten, die man ohnehin sieht, und die Antwort nennt weder Ort noch Inhalt. Bis dahin hiess es hier «dieselbe Regel wie bei Verweisen über Bundle-Grenzen».

###### Die Offenlegungsmatrix

«Auslassung» ist nicht eine Sache, sondern vier mit sehr unterschiedlichem Geheimhaltungsbedarf. Wie viel gemeldet wird, ist deshalb eine Funktion aus **Grund** und **Kanal**, nicht eine Pauschalregel. Vier Stufen:

| Stufe  | Bedeutung                                                    |
| ------ | ------------------------------------------------------------ |
| **L0** | nichts — nur der konstante Satz und die `delivery_id`        |
| **L1** | nur Existenz («möglicherweise unvollständig — lokal prüfen») |
| **L2** | Existenz, Anzahl und Grund                                   |
| **L3** | zusätzlich Kennung und Zeiger auf den Abschnitt              |

| Auslassungsgrund                               | Modellsichtbarer Kanal | Menschlicher Kanal (Panel, Editor) | Ladeprotokoll |
| ---------------------------------------------- | ---------------------- | ---------------------------------- | ------------- |
| Vertrauensgrad (ungeprüft)                     | L3                     | L3                                 | L3            |
| Gültigkeit (abgelöst)                          | L3                     | L3                                 | L3            |
| Vertraulichkeit — Raum **ohne** Filter (lokal) | L3                     | L3                                 | L3            |
| Vertraulichkeit — Raum **mit** Filter (Cloud)  | **L0–L2, Richtlinie**  | L2                                 | L3            |
| Widerspruch mit verborgener Seite              | **L0–L2, Richtlinie**  | L2                                 | L3            |
| Berechtigung (Bundle)                       | L0                     | **L0**                             | L3            |

Zwei Eigenschaften tragen die Tabelle. Die **modellsichtbare Spalte ist eine Funktion des Vertrauensraums**, die **menschliche Spalte eine Funktion der Berechtigung** — beide also abgeleitet, nicht eingestellt. Und nur **zwei Zeilen** sind überhaupt Richtlinie; alles Übrige ist nicht falsch konfigurierbar, weil es gar keinen Konfigurationspunkt hat.

> **Nachtrag zur Richtlinienzelle.** Die beiden Richtlinienzeilen liessen ursprünglich nur `{L0, L1}` zu: «Cloud-Raum plus Offenlegung» sollte gar kein darstellbarer Zustand sein. Sie sind auf `{L0, L1, L2}` erweitert worden, damit ein Betreiber Anzahl und Grund freigeben kann — Herleitung, Preis und Gegenargumente in [Betriebshandbuch §5.6](betriebshandbuch.md#56-offenlegung-von-auslassungen-an-das-modell). Die Vorgabe ist **L2** (seit 2026-09-16, vorher L0; [Betriebshandbuch, «Warum L2 die Vorgabe ist»](betriebshandbuch.md#warum-l2-die-vorgabe-ist)): Erst der *Grund* sagt dem Nutzer, dass die vollständige Antwort im lokalen Profil liegt; ein Hinweis, aus dem keine Handlung folgt, wird nach dem dritten Mal überlesen. Manchmal verrät schon der Hinweis «hier wurde etwas zurückgehalten» zu viel. In einer Kanzlei etwa ist «1 Abschnitt zu diesem Namen zurückgehalten» bereits die Auskunft, die geschützt werden soll. Dann schaltet der Betreiber diesen Hinweis für den betreffenden Raum ab. Dazu trägt er in der Wissensbasis, in der Datei `schema/trust-spaces.md`, beim Eintrag dieses Raums die Zeile `disclosure: L0` ein. Danach bekommt das Modell in diesem Raum nach jeder Suche denselben festen Satz, Zeichen für Zeichen gleich, ob etwas zurückgehalten wurde oder nicht. Das Modell kann daraus also nichts ablesen. Der Mensch sieht im Editor weiterhin, was zurückgehalten wurde. Ein unlesbarer Wert gilt als L0, nie als die gesprächigere Vorgabe: Ein Tippfehler darf einen Endpunkt nicht mehr verraten lassen, als der Betreiber geschrieben hat. Die Zelle bleibt die *einzige*, an der überhaupt geschraubt werden kann.
>
> Der Satz «abgeleitet, nicht eingestellt» gilt weiterhin für die Ableitung selbst: Die Stufe hängt am Vertrauensraum, und die Richtlinie steht an genau einem Ort, `schema/trust-spaces.md`. Ein Versuch, sie zusätzlich je Bundle einstellbar zu machen, ist zurückgenommen worden — die Meldung gilt der *Antwort*, und eine Antwort lässt sich den Bundles nicht zurechnen, aus denen sie schöpft.

Die letzte Zeile ist die einzige ohne jede Offenlegung, auch gegenüber dem Menschen. Sie folgt der Bundle-Regel, nach der ein Verweis auf Unsichtbares gar nicht erst entstehen darf: Melden verriete Existenz und Kennung an jemanden, der beides nicht wissen darf.

###### Drei Beispiele

**Spesenpauschale, Cloud-Profil, ungeprüfter Nachbar.** Gefunden werden eine bestätigte Regel (`internal`) und ein `unconfirmed` Vorschlag für einen neuen Satz. Grund: Vertrauensgrad → **L3 überall.** Der Abschnitt liegt ohnehin im Cloud-Index und wird markiert ausgeliefert; es gibt nichts zu verbergen. Das Modell erfährt: *«Ein weiterer Abschnitt zu diesem Thema ist unbestätigt: [ID], vorgeschlagen am …»* — die deklarative Auslieferung aus [USP 2](#die-fünf-usps) in Reinform.

**Kündigungsfristen, Cloud-Profil, `secret` Zusatzvereinbarung.** Die Standardregel ist `internal` und wird geliefert; eine `secret` Sondervereinbarung für eine einzelne Person existiert im Cloud-Index physisch nicht. Grund: Vertraulichkeit im gefilterten Raum. → **Mensch L2:** «1 Abschnitt, den Sie sehen dürfen, dieses Modell aber nicht — Grund: vertraulich. Im lokalen Profil vollständig beantworten.» → **Modell L0** in der Vorgabe; **L1** bei erlaubter Richtlinie: «Möglicher Widerspruch — lokal prüfen.» → **Protokoll L3**, mit Abschnitts-ID, für den Auditor.

**Aufbewahrungsfrist, deterministischer Widerspruch mit verborgener Seite.** `internal` sagt «Projektdokumente werden zehn Jahre aufbewahrt», `secret` sagt «Mandatsakten Kanzlei Z: Löschung nach Mandatsende». Die Konflikt-Engine aus Meilenstein 9 erkennt das Paar, aber eine Seite ist im Cloud-Raum nicht vorhanden. Die verborgene Seite selbst ist nie nennbar — **L1 aber schon:** *«Zu dieser Regel besteht möglicherweise eine abweichende Festlegung, die dieses Modell nicht sehen darf.»* Der Nutzer weiss genug, um lokal nachzusehen; der Anbieter erfährt ein Bit. Ist die Richtlinie strikt, bleibt es **L0 im Modellkanal** und wandert in den **Sitzungszähler** (siehe unten).

**Zum Kontrast:** Sitzt ein Abschnitt in `geschaeftsleitung` und der Nutzer in `vertrieb`, ist die Antwort in **beiden** Kanälen L0 — auch der Mensch erfährt nichts.

###### Wie viel das Orakel wirklich wert ist

Drei Gründe, warum L1 in vielen Häusern vertretbar ist. Der Befund wird gegen die Berechtigungssicht gerechnet, also erfährt ein **Mensch** nur von Material, das er ohnehin sehen dürfte — für ihn ist das Orakel leer. Der einzige echte Empfänger ist das Cloud-Modell und über es der Anbieter, der die Anfrage bereits hat; der Zugewinn ist genau ein Bit. Und **Abtasten ist sichtbar**: Jede Auslieferung mit Auslassung wird protokolliert, zweihundert Sondierungsanfragen stehen im Nachweis-Export. Ein Orakel, dessen Benutzung im Audit auftaucht, ist ein schwaches Orakel.

Was bleibt: Ein Bit pro frei wählbarer Anfrage ist effizientes Abtasten, und für Berufsgeheimnisträger kann schon die *Existenz* eines Mandats geschützt sein — Art. 321 StGB schützt nicht nur den Inhalt. Deshalb ist die Offenlegung eine **Kundenentscheidung je Vertrauensraum mit benannten Folgen**.

> **Nachtrag zur Vorgabe.** Dieser Absatz schloss ursprünglich mit «die Vorgabe ist fail-closed», also L0. Die Vorgabe ist auf **L2** gedreht worden. Der Grund ist nicht die Zahl, sondern der mitgelieferte *Auslassungsgrund*: «zurückgehalten wegen Vertraulichkeit» sagt dem Nutzer, dass das lokale Profil die Antwort hat, während «da könnte etwas fehlen» ihn raten lässt und nach dem dritten Mal überlesen wird. Berufsgeheimnisträger sind der Fall, für den `disclosure: L0` da ist — sie sind die Ausnahme und nicht die Vorgabe, denn deren Bedrohungslage zum Normalfall zu machen liess jede gewöhnliche Installation den Preis dafür zahlen, dass eine Antwort vollständig aussah und es nicht war. Ein *unlesbarer* Wert gilt weiterhin als L0: Ein Tippfehler darf den Endpunkt nicht lauter machen, als der Betreiber geschrieben hat.

**Der Sitzungszähler als Mittelweg.** Statt zu unterdrücken lässt sich **entkoppeln**: Der Hinweis geht nicht in die Antwort, sondern als Zähler in die Sitzung — «diese Sitzung enthielt 3 Auslieferungen mit möglichen Auslassungen». Die Abtastbandbreite sinkt damit von einem Bit *pro gewählter Anfrage* auf eine Zahl *pro Sitzung*, während der Nutzer die Information rechtzeitig bekommt. Für eine Kanzlei ist das der richtige Vorgabewert, für ein gewöhnliches KMU der Sofort-Hinweis.

###### Drei Lesepfade

1. **App-only Panel.** `get_delivery_status(delivery_id)` trägt `visibility: ["app"]`. Das Panel zeigt die menschliche Spalte der Matrix neben der Modellantwort; das Modell bekommt das Werkzeug nicht einmal angeboten.
2. **Ansicht «Auslieferungen» im Web-Editor.** Derselbe Befund erscheint in einer Live-Liste. Der Kanal ist als Mensch authentifiziert, nicht als Modell, und funktioniert in jedem Host.
3. **Ladeprotokoll und Nachweis-Export.** Der Befund wird protokolliert, unabhängig davon, ob jemand hingesehen hat — L3 in allen Zeilen. Damit trägt [USP 1](#die-fünf-usps) die Zusage auch im schlechtesten Degradationsfall.

**Was der modellsichtbare Teil in den L0-Zeilen enthält.** Einen **konstanten** Satz plus die `delivery_id`. Die `delivery_id` wird bei **jeder** Auslieferung ausgegeben, auch wenn nichts ausgelassen wurde: Würde sie nur im Auslassungsfall erscheinen, wäre schon ihr Vorhandensein ein Bit. Ein konstanter Satz trägt null Bit. Jede zählende oder begründende Variante in einer L0-Zeile öffnet das Orakel wieder — auch als Freitext, auch als `structuredContent`, das nichts anderes ist als ein regulärer, maschinenverwertbarer Teil des Werkzeug-Ergebnisses.

##### Endpunkt-Profile

Nicht jeder KI-Client unterstützt MCP Apps. Der naheliegende Ausweg — ein zweiter, textueller MCP-Server — wäre ein Verstoss gegen [«Ein Endpunkt darf nur beschränken, nie erweitern»](#leitprinzip): Ein Server ist eine Konfigurationsentscheidung, kein Sicherheitsperimeter, und wer den schwächeren erreicht, umgeht den stärkeren. Ein modellsichtbares `confirm_section` an einem zweiten Endpunkt macht den Satz «kein Agent verfügt über ein Werkzeug dafür» schlicht falsch — und öffnet Prompt-Injektionen die Tür.

**Die Lösung ist kein zweiter Server, sondern dieselbe Instanz unter einem Fähigkeitsprofil.** Eine Codebasis, eine Werkzeug-Registry. Jedes Werkzeug trägt dort drei Angaben: seine `visibility`, ob es **schreibt**, und welche **Offenlegungsstufe je Auslassungsgrund** es liefern darf. Ein Endpunkt wird mit einem Profil instanziiert, das die Registry filtert.

Das **lesende Profil** ist damit exakt beschreibbar: keine schreibenden Werkzeuge, ein Vertrauensraum, Offenlegung nach der Matrix — und statt einer Bestätigung eine token-gebundene Editor-URL zum Lösen des Konflikts. Es kann anzeigen und hinweisen, mehr nicht.

Drei Eigenschaften folgen daraus, und sie entkräften den Einwand gegen zwei Codebasen vollständig:

- Es gibt keinen Handler, den jemand «vom einen zum anderen kopieren» könnte — es gibt nichts zu kopieren.
- Eine **CI-Zusicherung** prüft maschinell: *Die Menge der schreibenden Werkzeuge unter dem lesenden Profil ist leer.* Eine Zeile, kein Review-Ritual.
- Ein Audit-Pfad statt zwei; die Profilkennung steht am Ereignis.

**Und die Offenlegungsregel wird nicht konfiguriert, sondern aus dem Vertrauensraum abgeleitet.** «Cloud-Raum plus Offenlegung von Vertraulichkeits-Auslassungen» ist damit kein Zustand, den man falsch einstellen kann — er ist nicht darstellbar. Dasselbe Muster wie beim Index: Der Schutz beruht darauf, dass etwas nicht existiert, nicht darauf, dass jemand es richtig einstellt.

Ein Nebengewinn, der die Naht bestätigt: Ein rein lesendes Profil ist genau das, was ein Kunde für eine weniger vertrauenswürdige Umgebung ohnehin braucht — zwei unabhängige Rechtfertigungen für dieselbe Konstruktion.

> **Was trotzdem stehen bleibt:** Sobald zwei Endpunkte erreichbar sind, ist die Sicherheitseigenschaft die des schwächeren. Das Profil macht die Differenz klein, deklariert und maschinell geprüft — es beseitigt sie nicht. Der Betrieb eines lesenden Profils im Cloud-Raum gehört als bewusste Entscheidung in die Betriebskonfiguration (`compose.yaml`, begründet in [`betrieb-container.md`](betrieb-container.md) §9 «Der Cloud-Dienst ist schreibbar»), nicht in die Vorgabe.

> **Abgestuft, wie überall:** Garantiert ist der Befund dort, wo die Antwortschleife selbst gebaut wird. In fremden Hosts bleiben das lesende Profil, der Editor und das Protokoll — die Zusage hält, der Weg ist länger.

**Als Text ist diese Markierung eine Bitte, als Panel eine Zusage.** Gibt der Server sie nur im Textteil des Werkzeug-Ergebnisses zurück, hängt es am Modell, ob der Nutzer sie je zu sehen bekommt. Über [MCP Apps](#mcp-apps-panels-in-jedem-host) wird sie stattdessen aus `structuredContent` als eigenes Element gerendert — unabhängig davon, was das Modell daraus macht. Der Textteil bleibt als Rückfallebene für Hosts ohne Panel-Unterstützung.

Das ist die eine nicht verhandelbare Ergänzung zur reinen Modellwahl — ohne sie wüsste der Nutzer nicht, dass seine Cloud-Antwort auf unvollständiger Basis steht.

##### Nur-Schreib-Endpunkt und Quarantäne

Dies ist die Ausbaustufe für **Modus (b2)** aus der [Wertleiter](#drei-umsetzungsmodi--eine-wertleiter-kein-baukasten) — der Fall, in dem nicht nur ein Modell, sondern der **schreibende Client selbst** als nicht vertrauenswürdig gilt. Sie gehört nicht in die Standard-Erzählung; wer die zugrunde liegende Frage nicht stellt, braucht sie nie. Aber sie folgt zwingend aus demselben Prinzip wie der Rest des Systems, und deshalb steht sie hier.

**Das Problem, das RBAC nicht löst.** Gängige KI-Clients lassen sich nicht so einrichten, dass ein lokaler Betrieb erzwungen bleibt — ein Client kann jederzeit vom lokalen auf ein Cloud-Modell wechseln, und die Fähigkeit hängt am Nutzer, nicht am Zugang. Solange der Client die Modellwahl kontrolliert, ist «der Nutzer wählt sichtbar lokal» keine Garantie mehr. Daraus folgt die einzige tragfähige Antwort: **Wenn der Abfluss nicht am Modell verhindert werden kann, wird er an der Quelle verhindert — beim Lesen.** Was ein Client nie lesen konnte, kann er nicht hinaustragen, gleich welches Modell er wählt. Dasselbe Prinzip wie beim gefilterten Index, eine Ebene höher: nicht «das Geheimnis ist nicht im Index dieses Modells», sondern «dieser Endpunkt hat gar kein Lesewerkzeug».

**Kein zweiter Server — ein Profil aus derselben Instanz.** Wie bei den [Endpunkt-Profilen](#endpunkt-profile) ist die Lösung kein separater Prozess (ein Server ist eine Konfiguration, kein Perimeter), sondern dieselbe Werkzeug-Registry unter einem Fähigkeitsprofil, per Start-Parameter instanziiert. Im Nur-Schreib-Profil ist das Retrieval-Werkzeug gar nicht registriert. Die gespiegelte [CI-Zusicherung](#endpunkt-profile) prüft maschinell: *Die Menge der lesenden Werkzeuge unter dem Nur-Schreib-Profil ist leer.*

**Die drei Rollen.** Damit vervollständigt sich die Profilmatrix um eine Zeile:

| Rolle | liest | schreibt (OKF + Metadaten) | `confirm`/commit | wer nutzt es |
| ----- | ----- | -------------------------- | ---------------- | ------------ |
| **taflux-Client** (vertrauenswürdig, hinter Firewall; lokal / Firmen-Cloud / vertrauenswürdiger Provider) | ja | ja | nein → reicht an Editor | lesendes Vollprofil |
| **Fremd-Client** (nicht vertrauenswürdig) | **nein** | ja, blind | nein | Nur-Schreib-Profil |
| **Editor** (Mensch) | ja | ja | **ja — einziger Ort** | app-only Ebene |

Die vierte denkbare Bedingung — «wenn dem Client vertraut wird, darf er lesen und schreiben, nur nicht bestätigen» — ist damit kein Sonderfall, sondern die Wahl des lesenden Vollprofils. `commit`/`confirm` bleibt in jedem Fall app-only und menschlich.

**Was «blind schreiben» heisst — und was es nicht heilt.** Der Input ist freier Output eines nicht vertrauenswürdigen Modells («fasse den Chat zusammen und leg ihn ab»); der Server persistiert ihn als OKF plus Metadaten. «OKF» ist die Speicherform, kein Inhaltsfilter. Strukturelle Manipulation schliesst das [Commit-Gate](#erzwingung-auf-der-producer-seite-als-commit-gate) aus; **semantische Falschheit bleibt möglich** — OKF-konformer, schema-valider und dennoch gelogener Inhalt ist schreibbar. «OKF-valide» ist nicht «ungefährlich».

**Der eigentliche Angriff — und warum blosses Markieren nicht genügt.** Ein blind geschriebener `unconfirmed`-Abschnitt mit eingebetteter Prompt-Injektion würde vom vertrauenswürdigen *lesenden* Client später ins Retrieval gezogen — schliesslich ist «unbestätigt heisst nicht unsichtbar, sondern markiert» der Kern von [USP 2](#die-fünf-usps). Der Cloud-Schutz hielte, aber die **Integritätsgrenze fiele**: ein nicht vertrauenswürdiger Schreiber erreichte den vertrauenswürdigen Leser über die Wissensbasis als Transportweg. Die Lösung darf `unconfirmed` nicht einfach unterdrücken (das zersägte USP 2 und [USP 4](#die-fünf-usps)) — sie muss die **Herkunft** treffen.

**Die Antwort: Quarantäne als Vorgabezustand des Blind-Schreibens.** Was über den Nur-Schreib-Endpunkt hereinkommt, landet in **Quarantäne** — für kein Retrieval und keine KI sichtbar, auch nicht für den lesenden Client. Der Schreibbefehl quittiert mit einer token-gebundenen **Editor-URL** (auf Wunsch als QR-Code), und der Nutzer muss direkt danach in den Editor. Dort gibt es genau drei Ausgänge:

| Akt | Bedeutung im Editor | Ergebnis | Gewicht |
| --- | ------------------- | -------- | ------- |
| **Befreien** | «kein Angriff, kein Müll» | Quarantäne → `unconfirmed` (normal, markiert) | Sichtung |
| **Commit** | volle Prüfung | → `confirmed` (Autor, Geltung, Verantwortung) | Geltung ([USP 1](#die-fünf-usps)) |
| **Verfall** | nichts tun | nach Frist gelöscht (aus Arbeitsbaum; Historie bleibt) | — |

**Befreien ist nicht Bestätigen.** Ein befreiter Abschnitt ist wieder ganz normal `unconfirmed` und durchläuft später den echten Review mit Dublettenwarnung und Wirkungsradius. Die Quarantäne-Freigabe filtert nur Angriffe und Müll; sie ersetzt nicht die inhaltliche Prüfung. «Kein Angriff» und «gilt» dürfen nicht vermischt werden — sonst entstünde genau das reflexhaft vergebene Gütesiegel, das der Entwurf überall ausschliesst.

**Warum das trägt, und was es kostet.** Der Injektionsweg ist durch Abwesenheit geschlossen, nicht durch eine Prüfregel: Der vergiftete Text erreicht kein Modell, nur ein Zähler und ein Editor-Link erreichen den lesenden Client — und die sind app-generiert. Der Mensch sieht den Inhalt zuerst, im Editor, wo kein Agent im Loop Werkzeuge aufruft. USP 2 bleibt, weil nichts *still* beschnitten wird — die Lücke erscheint laut, als Aufgabe («1 Abschnitt in Quarantäne → Editor»). Ehrlich zu benennen bleibt: Für diesen Kanal ist die sonst tragende **Entkopplung von Schreiben und Prüfen bewusst aufgehoben** — blind schreiben erzeugt keinen Bestand, sondern eine Aufgabe. Deshalb braucht die Quarantäne eine **Verfallsfrist**: Schreibt ein Fremd-Client autonom im Loop, wartet kein Mensch am Editor, und ohne Frist würde die Quarantäne zur Halde statt zur Schleuse. Zusätzlich empfiehlt sich eine **Kontingentgrenze je Client**, damit «schreiben dürfen» nicht «den Prüfbestand fluten dürfen» wird.

> **Der Satz dazu:** *Ein nicht vertrauenswürdiger Client kann schreiben, aber sein Geschriebenes existiert für das System nicht, bis ein Mensch es im Editor aus der Quarantäne holt.*

### Was im lokalen Modus fehlt

Nach all den Einschränkungen bleibt genau **eine** übrig, und sie ist konstruktiv unvermeidbar:

> Im geschlossensten Raum gibt es keinen Weg nach draussen. Alles Externe muss vorher hereingeholt und beim Hereinholen als Wissen [übernommen](#bestandsübernahme-import-ohne-prüfstau) werden.

Konkret bedeutet das: keine Recherche, kein Abruf einer URL, keine Prüfung, ob es eine neuere Fassung gibt. Und über die Modellwahl: Das lokale Modell ist kleiner, was bei Synthese über viele Abschnitte und beim Formulieren spürbar wird.

**Nicht eingeschränkt** sind dagegen alles Lesende auf dem vollen Index, alles Schreibende — der lokale Modus ist voll geschäftsfähig, was oft übersehen wird —, Code-Ausführung ohne Netz, Dokumentanalyse und Orchestrierung innerhalb des Profils.

Der Fall «geheimes Firmenwissen mit öffentlichem Kontext zusammenbringen» braucht damit zwei Sitzungen und einen Schreibvorgang dazwischen. Das ist der Umweg — und zugleich der Grund, weshalb `research_query` und `researched_at` im Schema stehen.

**Die Grenze gehört sichtbar gemacht, nicht stumm gelassen.** Wer im lokalen Modus an eine Sperre stösst und nicht versteht, warum, erzeugt eine Supportanfrage. Eine Zeile in der Systeminstruktion genügt, damit das Modell erklärt statt bloss abzulehnen: «Im lokalen Modus habe ich keinen Webzugriff. Wechsle für die Recherche ins Cloud-Profil, halte das Ergebnis als Abschnitt fest, dann kann ich hier damit arbeiten.» Dieselbe Designentscheidung wie bei der Auslassungs-Markierung.

**Die Sprachregelung dazu:** Der lokale Modus ist kein eingeschränkter Cloud-Modus. Er ist der einzige Modus, in dem das Geheime überhaupt sichtbar ist — und er kann alles, was dafür nötig ist.

### Der geheimnisfreie Cloud-Weg

Wählt der Nutzer das Cloud-Modell und werden Abschnitte ausgelassen, hat er zwei Wege:

- **(a) ins lokale Modell wechseln** — voller Index, vollständige Antwort.
- **(b) die Frage geheimnisfrei umformulieren** — so allgemein, dass die geheimen Abschnitte nicht nötig sind.

Die stille «entferne Vertrauliches und antworte trotzdem»-Variante ist **bewusst verworfen** — sie unterschöbe dem Modell eine unvollständige Faktenlage und erzeugte eine plausibel-falsche Antwort.

**Optionaler Umformulierungs-Assistent.** Ein **lokales** LLM kann einen konkreten, geheimnisfreien Vorschlag machen. Zwei Regeln sind zwingend: Es läuft lokal (es sieht ggf. Geheimes) und sein Vorschlag geht nie direkt an die Cloud; und der Vorschlag ist eine **neue Anfrage** gegen den gefilterten Index. Die Prüfung «paraphrasiert dieser Text geheime Fakten?» ist **nicht deterministisch** — sie braucht eine lokale LLM-Prüfung mit Ähnlichkeitssuche gegen `secret`-Abschnitte (später: `secret`-Fakten). Ehrlich: eine **Komfort-Hilfe mit Restrisiko**, kein garantierter Filter.

### Kostenoptimierung im Cloud-Raum

Innerhalb des cloud-erlaubten Verkehrs übernimmt **CascadeFlow** die Modellstärke-Entscheidung: billiges Modell zuerst, Eskalation bei Bedarf.

**Achse 1 — Vertraulichkeit (physisch).** «Darf das in die Cloud?» Entscheidet über die Index-Zugehörigkeit. Gehört **nicht** an CascadeFlow.

**Achse 2 — nötige Modellstärke (policy-basiert).** «Braucht diese Aufgabe ein starkes Modell?» Eine öffentliche, aber schwierige Analyse gehört ans starke Modell; eine triviale Umformulierung ans billige.

**Wichtig — CascadeFlows Compliance-Gating ist Netz, nicht tragende Grenze.** CascadeFlow bewirbt Modell-Allowlists und Compliance-Features. Das ist eine In-Process-Policy-Prüfung im selben Prozess wie die Credentials — nützlich als zusätzliches Netz, aber **nicht** die tragende `secret`-Grenze. Die Versuchung, «CascadeFlow macht das secret-Gating gleich mit», ist die Falle: Sie ersetzte die physische Grenze durch eine Policy-Grenze.

### Der `classify`-Endpunkt

Die Klassifizierung lebt pro Abschnitt an der Quelle. Der `classify`-Schritt liest sie und entscheidet beim **Index-Bau**, ob ein Abschnitt in den Cloud-Index aufgenommen wird.

Konsequenz für den MCP-Server: Der `classify`-Pfad ist ein **schneller, Git-freier Index-Lookup** und wird als **HTTP-Endpunkt** gebaut, nicht als sprachspezifischer Import — so kann derselbe Dienst vom Agenten-Setup, von CascadeFlow und bei einem späteren Plattformwechsel von einem anderen Gate identisch aufgerufen werden. Diese eine Entscheidung sichert den Grossteil der Wiederverwendung bei einem etwaigen Wechsel.

**Audit-Log:** Jede ausgelassene Auslieferung und jede Modellwahl wird protokolliert.

### Werkzeuge nach Modus

Die Vertraulichkeitsgrenze bestimmt nicht nur, *welches Wissen* ein Profil sieht, sondern auch, *welche Werkzeuge* es führt:

| Profil    | taflux-Index | Web-Zugriff  | Code-Ausführung          | Dokumente, Orchestrierung |
| --------- | ------------ | ------------ | ------------------------ | ------------------------- |
| **lokal** | voll         | **gesperrt** | erlaubt, **netzwerklos** | erlaubt, profilintern     |
| **Cloud** | gefiltert    | erlaubt      | erlaubt                  | erlaubt, profilintern     |

**Die Grenze ist der ausgehende Netzverkehr, nicht der Funktionsumfang.** Das ist eine wichtige Präzisierung, weil sich zwei verschiedene Sorgen leicht vermengen: *Exfiltration* — Inhalt verlässt das Haus — und *Governance* — neben der kuratierten Basis wächst ein ungeregelter Zweitbestand. Nur die erste rechtfertigt eine Sperre im lokalen Profil. Ein lokaler Orchestrator, der lokale Subagenten ruft, von denen keiner Netzzugang hat, ist ein geschlossenes System; ein vertrauliches Dokument in einer Sitzung des lokalen Profils zu analysieren, ist kein Leck, weil nichts das Haus verlässt. Die Governance-Frage wird nicht durch Verbote gelöst, sondern durch [ablaufende Sitzungsdaten](#zwei-instanzen-kein-dauerhafter-nebenbestand).

**Warum der Web-Zugriff im lokalen Profil gesperrt ist.** Es ist dasselbe Argument wie bei der [Durchsetzung am Retrieval](#durchsetzung-am-retrieval-nicht-am-anfrage-anfang), nur auf den ausgehenden statt den eingehenden Kanal angewendet: **Die Suchanfrage selbst ist die Exfiltration.** Hat das Modell im dritten Durchlauf einen `secret`-Abschnitt gelesen, ist die daraus formulierte Anfrage aus dem Geheimnis abgeleitet. Niemand hat vertrauliche Inhalte «mitgesendet», und trotzdem steht das Wesentliche im Anfrageprotokoll eines Dritten. Eine Regel «die Anfrage darf nichts Geheimes enthalten» verlangt vom Modell ein Urteil über den eigenen Kontext — genau die Konstruktion, die dieses Kapitel verwirft.

Zwei Verschärfungen kommen hinzu. Der **Rückkanal** ist ebenso kritisch: Eine abgerufene Seite landet im selben Kontext wie geheimes Wissen, und eine Prompt-Injection darin kann Inhalte in den nächsten Abruf kodieren. Und der konzeptionelle Verlust wiegt am schwersten — mit einem Web-Werkzeug im lokalen Profil wäre der Schutz keine *Abwesenheit* mehr, sondern eine prüfende Regel, die buggen kann.

**Durchgesetzt wird das durch Abwesenheit:** Der Web-Anbieter steht in der Werkzeugliste des lokalen Profils nicht drin. Kein Schalter, keine Regel.

**Zwei weitere Wege nach draussen sind zu schliessen, weil sie nicht wie Netzverkehr aussehen:**

- **Subagenten dürfen die Profilgrenze nie überschreiten.** Die aufrufbare Menge ist gleichseitig: lokal ruft lokal, Cloud ruft Cloud. Beide Kreuzungen sind gefährlich, in verschiedene Richtungen — ein lokaler Agent, der einen Cloud-Subagenten ruft, übergibt eine aus dem Geheimnis abgeleitete Aufgabenbeschreibung; ein Cloud-Agent, der einen lokalen Subagenten ruft, bekommt dessen Ergebnis als Klartext in einen Kontext, der auf einem fremden Modell läuft. Lässt sich die aufrufbare Menge nicht je Agent begrenzen, bleibt nur beidseitig abzuschalten.
- **Nutzergebundene Gedächtnisfunktionen gehören beidseitig aus**, sofern sie sich nicht profilgebunden konfigurieren lassen. Sie sind der einzige Mechanismus in der ganzen Kette, in dem Inhalt *automatisch* die Profilgrenze überquert, ohne dass ein Mensch etwas tut: Ein aus einer lokalen Sitzung abgeleiteter Merksatz steht am nächsten Tag im Systemprompt der Cloud-Sitzung. Die umgekehrte Richtung ist kein Leck, widerspricht aber dem Leitprinzip — unkontrolliertes Fremdmaterial im Kontext einer Sitzung, die belegt antworten soll.

**Code-Ausführung ist ein anderer Fall.** Sie ist kein Ausgangskanal, solange die Sandbox keinen Netzzugang hat — und über geheimen Daten durchaus nützlich: eine Konfiguration parsen, zwei Werte vergleichen, eine Tabelle auswerten. Die Regel ist eine Zeile Betriebskonfiguration: ausgehender Verkehr gesperrt, Ausnahme allein der lokale MCP-Endpunkt. Wo eine Oberfläche Werkzeugaufrufe *innerhalb* der Sandbox erlaubt, gilt dieselbe Allowlist — steht dort ein Web-Werkzeug, ist der Ausgangskanal durch die Hintertür wieder da.

**Der Bedarf, den die Sperre erzeugt, wird nicht ignoriert, sondern verlagert:** siehe [Recherche als Schreibvorgang](#recherche-als-schreibvorgang).

### Durchsetzung in der Agenten-Oberfläche: drei Ebenen

Die Zusage «der Schutz ist eine Abwesenheit» gilt uneingeschränkt für den **Index**: `secret` steht im Cloud-Index nicht, und kein Aufruf kann es dort finden. Sie gilt **nicht automatisch für den Weg dorthin**. Welches Modell an welchem Endpunkt hängt, ist eine Eigenschaft der Agenten-Oberfläche, und die ist konfiguriert, nicht konstruiert. Diese Unterscheidung gehört offen benannt, weil sonst eine Betriebsvoraussetzung unausgesprochen bliebe.

**Vorbeugend — das Profil-Bündel schliessen.** In der Voreinstellung gängiger Oberflächen ist das Bündel aus Modell und Endpunkt auflösbar: über eine freie Modellauswahl, über Presets und Parameter, über Query-Parameter in der URL, oder über ein Menü, in dem MCP-Server ausserhalb eines Profils an ein beliebiges Modell gehängt werden. Fünf Einstellungen schliessen das (Bezeichnungen nach LibreChat, sinngemäss auf andere Hosts übertragbar):

1. Profile erzwingen, Preset-Werte nicht überschreibbar (`modelSpecs.enforce`)
2. keine freie Modellauswahl (`interface.modelSelect: false`)
3. keine Presets, keine Parameter (`interface.presets`, `interface.parameters`)
4. **Lese-, nicht Bearbeitungsrechte** an den Profilen — sonst sind Modell und Werkzeugliste sichtbar *und* änderbar
5. taflux-Endpunkte nicht im Server-Menü des Chat-Bereichs (`chatMenu: false`)

Dazu: **Profile werden zentral bereitgestellt**, die Erstellung eigener Profile ist rollengebunden. Wer selbst welche baut, kann ein Cloud-Modell mit dem vollen Endpunkt kombinieren.

Diese fünf verhindern, dass jemand die falsche Kombination **herstellt**. Davon zu unterscheiden sind die Massnahmen, die verhindern, dass Inhalt eine korrekte Kombination **überquert** — kreuzende Subagentenaufrufe, profilübergreifendes Gedächtnis und dauerhafte Sitzungsdaten (siehe [Werkzeuge nach Modus](#werkzeuge-nach-modus) und [Zwei Instanzen](#zwei-instanzen-kein-dauerhafter-nebenbestand)). Beide Gruppen gehören in den Wirkungstest, aber als getrennte Prüffragen.

Alle fünf sind serverseitig; ein einzelner Nutzer kann keine davon umlegen. Aber Konfiguration versagt auf drei Arten, von denen keine «Nutzer klickt falsch» heisst: **stiller Verfall beim Upgrade** — ein umbenannter Schlüssel oder ein Tippfehler wirft in YAML keinen Fehler, sondern lässt den offenen Vorgabewert gelten; **Verstecken statt Ablehnen** — ob der Server eine Anfrage mit abweichendem Modell auch zurückweist, ist eine andere Frage als ob die Oberfläche das Bedienelement zeigt; und der **später ergänzte Server**, bei dem Punkt 5 vergessen wurde.

**Prüfend — der Wirkungstest.** Deshalb wird nicht die Konfiguration verglichen, sondern ihre Wirkung: ein Dutzend Aufrufe, die alle fehlschlagen müssen. Cloud-Modell gegen den vollen Endpunkt; Modellüberschreibung bei aktivem Profil; taflux-Server im Chat-Menü sichtbar; Profilanlage als gewöhnlicher Nutzer. Läuft bei jedem Deployment und nächtlich. Ein Konfigurationsvergleich fängt nur den absichtlichen Eingriff, dieser Test auch Umbenennung, Tippfehler und nicht durchgesetzte Oberflächeneinstellung. Es ist dasselbe Muster wie das [Commit-Gate](#meilenstein-2--mvp), das die OKF-Konformität nicht durch Lesen der Schemadatei prüft, sondern indem ein Bundle tatsächlich importiert, indiziert und abgefragt wird.

**Aufdeckend — das Ladeprotokoll.** Mit Endpunkt und Modell je Sitzung liefert es die Aussage, die ein Prüfer braucht und die kein Konfigurationsvergleich hergibt: *In keiner Sitzung mit einem Cloud-Modell wurde je ein `secret`-Abschnitt ausgeliefert.* Belegmaterial statt Argumentation.

**Für Kunden, die die Grenze nicht konfigurierbar haben wollen: zwei getrennte Instanzen** der Agenten-Oberfläche — eine erreicht nur das lokale Modell und den vollen Endpunkt, die andere nur den Cloud-Anbieter und den gefilterten. Dann ist die Trennung eine Erreichbarkeitsfrage. Das ist eine Option, keine Voraussetzung, und sie kostet Ergonomie: zwei gleich aussehende Anwendungen, ein falsches Lesezeichen, und der Nutzer wundert sich im Betrieb.

### Die Grenze des Schutzes: Versehen vs. Vorsatz

Kein technisches Gate hindert einen *bewussten* Insider: Er wählt das lokale Modell, liest den geheimen Klartext und schickt ihn selbst mit eigenem Cloud-Key raus. Das ist prinzipiell so — wie kein DLP-System das Abfotografieren eines Dokuments verhindert.

Das Entscheidende und ehrlich Verkaufbare: **Das System zieht die Grenze zwischen Versehen und Vorsatz.** Das *versehentliche* Leck wird auf zwei Ebenen verhindert. Das *vorsätzliche* Leck wird nicht unmöglich gemacht, aber durch das Audit-Trail **sichtbar und nachweisbar**. Bei Berufsgeheimnisträgern zählt oft genau das: nicht die technische Unmöglichkeit, sondern die klare, protokollierte Grenze zwischen «das System hat es zugelassen» und «der Mensch hat sie bewusst überschritten».

#### Der Transkriptspeicher als zweiter Ort

Liest das lokale Modell einen `secret`-Abschnitt und antwortet darüber, steht geheimer Inhalt anschliessend **im Transkript** der Agenten-Oberfläche — in deren Datenbank und, bei aktivierter Verlaufssuche, in deren Suchindex. Beides kennt keine Klassifizierung, kein Prüfintervall und keine Aufbewahrungsregel.

Das ist keine Verletzung von «verlässt das Haus nie» — beides läuft selbst gehostet. Es ist etwas anderes: **Der Inhalt verlässt den regierten Raum.** Mit zwei Folgen. Die [Löschzertifikate](#meilenstein-7--nachweis-messung-nutzungssignale-und-manipulationssichere-quittungen) werden unvollständig, wenn ein Abschnitt aus dem Repo entfernt wird und derselbe Inhalt in Transkripten weiterlebt. Und der Leserkreis endet an der Unterhaltung: Wer ein Transkript einsehen kann, sieht, was der Fragende sehen durfte.

Das gilt für **jede** Agenten-Oberfläche, nicht für eine bestimmte — Verläufe zu speichern ist ihre Normalfunktion. Begrenzt wird es durch [ablaufende Sitzungsdaten](#zwei-instanzen-kein-dauerhafter-nebenbestand), womit das Restrisiko auf ein benennbares Zeitfenster schrumpft statt offen zu bleiben. Zwei Betriebsdetails entscheiden über die Wirksamkeit: Gelöscht wird über die Anwendung, nicht über die Datenbank — sonst bleiben verwaiste Sucheinträge stehen, die den zu löschenden Inhalt enthalten und wie gelöscht aussehen. Und das [Ladeprotokoll](#meilenstein-3--betriebsreife) hält fest, welche Abschnitte in welcher Sitzung geladen wurden, sodass sich beim Löschen gezielt nachfassen lässt.

**Die ehrliche Sprachregelung:** Die Zusagen dieses Systems gelten für die Wissensbasis. Was ein Mensch in einer Unterhaltung erfahren hat, ist danach in dieser Unterhaltung — wie in einer E-Mail oder einem Notizbuch.

#### Der Administrator

**In dieselbe Kategorie fällt der Administrator**, der die Profil-Bindung aus dem vorigen Abschnitt absichtlich aufhebt. Er ist kein neuer Schwachpunkt, sondern derselbe: ein Mensch mit Berechtigung und Absicht. Der Unterschied zum Anwender ist, dass sein Eingriff im Wirkungstest auffällt und im Ladeprotokoll steht.

### Risiken und offene Machbarkeitsfragen

- **Klassifizierungs-Korrektheit ist der eigentliche Single Point of Failure.** Der Cloud-Index ist nur so gut wie die Klasse, nach der er gefiltert wird. Ein als `internal` fehlklassifizierter `secret`-Abschnitt landet im Cloud-Index — allerdings erst, nachdem ein Mensch die Fehlklassifizierung bestätigt hat, denn Unbestätigtes bleibt lokal. Der Review ist damit die eigentliche Schutzschicht, nicht die Erstklassifizierung durch die KI. Deshalb ist die Klassifizierungs-Disziplin — und später eine Ähnlichkeits-Warnung (ein `public`-Abschnitt nah an `secret`-Clustern → Alert) — wichtiger als der Filter-Code selbst. Der «99,9 %»-Trost (ein einzelner geleakter Abschnitt ist ohne Kontext oft begrenzt verwertbar) gilt für *diffuses* Wissen, **nicht** für konzentrierte Kronjuwelen.
- **Die Herabstufung einer Datei-Vorgabe ist die riskanteste Einzeloperation.** Wird `defaults.classification` gesenkt, ändert sich in einem Zug die effektive Klassifizierung *aller* Abschnitte ohne eigenen Wert. Der Editor löst das nicht still aus, sondern zeigt die Liste der betroffenen Abschnitte und verlangt eine Bestätigung — analog zur Referenzprüfung beim Löschen.
- **Fehlklassifizierung ist nur begrenzt reparabel.** Wird ein `secret`-Inhalt versehentlich als `internal` committet, ist er bis zur Korrektur im Cloud-Index gewesen. Die Korrektur entfernt ihn aus dem Index; in der Git-Historie bleibt er. Das ist die bewusst akzeptierte Konsequenz der Löschsemantik — und ein weiterer Grund, warum die Klassifizierungs-Disziplin am Eingang wichtiger ist als jede nachgelagerte Reparatur.
- **Gutes lokales Modell nötig.** Weil `secret`-Antworten nur mit dem vollen lokalen Index möglich sind, braucht es ein brauchbares lokales Modell. Es muss nicht Frontier-Qualität haben, weil es auf einer geprüften Wissensbasis arbeitet (USP 2).
- **Index-Synchronität.** Beide Indizes werden aus derselben klassifizierten Quelle gebaut und müssen bei jeder Änderung konsistent nachgezogen werden. Der Cloud-Index darf nie *vor* der Klassifizierung gebaut werden (fail-closed). Zu beachten: Auch eine **Bestätigung** (`unconfirmed` → `confirmed`) verändert die Cloud-Index-Zugehörigkeit und muss eine Reindexierung auslösen — nicht nur inhaltliche Änderungen. Dasselbe gilt für eine Änderung an `defaults`.
- **Haftung.** «Auf eigene Gefahr» entlastet gegenüber dem zustimmenden Kunden, **nicht** gegenüber Dritten, und bei grober Fahrlässigkeit nur beschränkt. Als «informierte, protokollierte Nutzerentscheidung» formulieren.
- **Offene Verifikationen vor der Zusage:** (1) Kann das Retrieval-/MCP-Setup so aufgesetzt werden, dass Cloud- und lokaler Index über *getrennte Endpunkte mit getrennten Rechten* laufen? (2) Bindet die gewählte Chat-UI die Modellwahl so an den Index, dass ein Cloud-Modell zwingend den gefilterten Index spricht? (3) Läuft die CascadeFlow-Integration im Cloud-Pfad — kleiner Machbarkeitstest, kein Vertrauensvorschuss.
- **Zusatzabhängigkeit CascadeFlow.** MIT-lizenziert und quelloffen (passt zu USP 5), aber eine weitere Abhängigkeit im Kosten-Routing-Kern. «Einkaufen statt bauen» ist für ein kleines Team meist richtig; die Sicherheits-Entscheidung bleibt bewusst ausserhalb.

------

## Team-Betrieb

Bis hierher ist das System eine Einzelplatz- bis Kleinteam-Lösung: ein Repo, ein Branch, direkte Commits, SQLite-Index, voller lokaler Index und lokales Modell auf einer Maschine. Für 2–5 Desktops ist das nicht nur tragbar, sondern *ideal*: physische Geheimhaltung pro Gerät, keine zentrale kompromittierbare Stelle, trivialer Betrieb.

Sobald mehrere Menschen unabhängig beitragen, ändert sich das an vier Stellen.

### Was sich ändert

| Aspekt                | Einzelnutzer             | Team                                         |
| --------------------- | ------------------------ | -------------------------------------------- |
| Quelle der Änderungen | KI + eigener Editor      | KI + mehrere Menschen, über taflux direkt auf `main` |
| Wahrheit              | Git (lokal)              | Git (zentral, mehrere Repos möglich)         |
| Index                 | SQLite + `sqlite-vec`    | PostgreSQL + pgvector (geteilt)              |
| Zusammenführung       | entfällt                 | nur für Änderungen von aussen: Pull Requests, gemergt von einem maintainer |
| Konfliktlösung        | entfällt                 | abschnittsweise, LLM-unterstützt (nur Prosa) |
| Zugriffskontrolle     | entfällt                 | rollenbasiert über Repo-/Bundle-Grenzen   |
| Cloud-Zugang          | eigener Key pro Maschine | zentraler Gateway                            |

Der rote Faden: Mehrere Menschen schreiben über taflux direkt auf `main`; taflux prüft Rolle und Schreibregeln vor jedem Commit und merkt beim Speichern, wenn jemand anderes den Abschnitt inzwischen geändert hat ([ADR 0019](adr/0019-schreiben-im-team-direkt-auf-main.md)). Der Git-Branch-/PR-Workflow bleibt für Änderungen, die an taflux vorbei entstehen. *(Bis 2026-11-18 stand hier: Mehrquelligkeit wird über den bewährten Git-Branch-/PR-Workflow gelöst. Verworfen, weil jede Änderung bis zum Merge unsichtbar bliebe und jemand laufend mergen müsste; die Aufgaben des Merge sind anders gelöst, siehe ADR 0019.)*

### Rollenmodell

**Eine Identität, ein Autorisierungsmodell.** Authentifiziert wird gegen den Identitätsanbieter des Kunden (OIDC, wahlweise SAML) — kein eigener Nutzerbestand. Autorisiert wird ausschliesslich über den [Bundle](#bundles-berechtigung-zusammenhang-und-vorrang), dessen Leserkreis im Manifest steht und dessen Gruppen aus dem Verzeichnisdienst aufgelöst werden. Es gibt bewusst keine zweite, gespiegelte Rechtebuchhaltung; wo Fremdsysteme im Spiel sind, wird ihre Zugriffslage als Vertraulichkeitssignal ausgewertet, nie als Leseregel.

Darüber liegen Rollen je Bundle, jede als Liste von Gruppen aus dem Identitätsanbieter ([ADR 0014](adr/0014-rollen-je-bundle.md)):

- **reader** — darf das Bundle lesen (Liste `readers` im Manifest).
- **maintainer** — darf im Bundle schreiben, ändern, löschen, umstrukturieren und einen Pull Request von aussen mergen, wenn er in jedem berührten Bundle maintainer ist (Liste `maintainers`).
- **confirmer** — darf im Bundle bestätigen (Liste `confirmers`; fehlt sie, bestätigen die maintainer).
- **admin** — verwaltet das Repository: Bundles, Rollen, Vokabular, Index. Liest und ändert Wissen nur, wo er selbst reader oder maintainer ist (Liste `admins` in `schema/repo.md`).
- **KI** — handelt höchstens mit den Rollen ihrer Person, schreibt aber nie eine Bestätigung. Der Mensch bestätigt.

*(Bis 2026-11-18 standen hier vier Rollen, an Git-Rechte gekoppelt: Repo-Owner (mergt, löst Konflikte, gibt frei), Contributor (eigener Branch, Pull Requests), Kuration und KI. Mit ADR 0019 ist «Contributor» der maintainer; der «Repo-Owner» ist aufgeteilt auf maintainer (ändern, mergen), confirmer (bestätigen) und admin (verwalten). Die **Kuration** — wenige Personen, die über Bundle-Grenzen lesen dürfen, protokolliert, allein für Widersprüche über Bundle-Grenzen — ist nicht gebaut und vorerst zurückgestellt: [`further_dev/kuration.md`](further_dev/kuration.md).)*

**Die Bundle-Grenze ist fein genug zu schneiden.** Ein Bundle pro Vertraulichkeitskreis — firmenweit, intern, Bereich, Projekt —, nicht ein Bundle pro Firma. Das ist keine Organisationsfrage, sondern die Bedingung dafür, dass die Berechtigung überhaupt trägt.

**Das zugrunde gelegte Bedrohungsmodell bleibt «sensibel, nicht hochsensibel»:** Metadaten wie Datei- oder Ordnernamen und die blosse *Existenz* gesperrter Informationen gelten nicht als Leak; feingranulares Filtern *innerhalb* eines Bundle ist nicht nötig. Für hochsensible Kontexte (Need-to-know auf Existenzebene) wäre ein anderes Modell nötig.

### Zugriffskontrolle im Retrieval: Pre-Filtering je Bundle

Das Embedding-Retrieval kennt keine Berechtigungen — die Berechtigung darf also **nicht** erst *nach* der Suche filtern, das würde gesperrtes Wissen bereits in den Kandidatenraum holen.

- Jedes Bundle bekommt einen eigenen **Index-Räume** in pgvector, adressiert über seine stabile Bundle-Kennung — nicht über den Pfad, damit ein Umzug keine Index-Migration auslöst.
- Der Suchraum einer Anfrage sind die Bundles, die der Fragende lesen darf, **bei jeder Anfrage frisch aufgelöst** (ADR 0009). Die Leserkreise kommen aus den Manifesten, die Gruppen aus den Verzeichnisgruppen des angemeldeten Menschen. *(Bis 2026-11-18 stand hier `(eigenes Bundle ∪ eingeschlossene Bundles) ∩ Berechtigung`; Inklusionen sind entfallen, ADR 0017. Eine Suche nur in einem gewählten Bundle: [`further_dev/suchraum-herkunft.md`](further_dev/suchraum-herkunft.md).)*
- Berechtigung wird damit **strukturell** («welchen Index sehe ich überhaupt») statt **filternd** («was blende ich aus»). Ein vergessener Filter kann nicht leaken, wenn das gesperrte Wissen gar nicht im angefragten Bundle liegt.
- Weil die Auflösung bei jeder Anfrage geschieht, gilt ein geänderter Leserkreis ab der nächsten Anfrage, ohne Neuaufbau des Index.

Re-Ranking ist hier *kein* Sicherheitswerkzeug — es ist ein Relevanz-Werkzeug und läuft zu spät. Sicherheit gehört *vor* das Retrieval. Dasselbe Prinzip wie beim Vertraulichkeits-Routing, eine Ebene höher.

### Warum PostgreSQL + pgvector

Der Wechsel ist **nicht** durch Skalierung motiviert (ein kuratiertes System bleibt klein), sondern durch **geteilten Zugriff über mehrere Instanzen**: firmenweites Wissen einmal indizieren, viele Instanzen lesen — mit *einem* konsistenten Stand statt N synchron zu haltenden SQLite-Dateien.

Das Kernprinzip bleibt: **Git ist die Wahrheit, die DB ist ein abgeleiteter, wegwerfbarer Index.** Entfernen im Alltag ist ein `DELETE WHERE source_id = …` plus Re-Embed; im Notfall wird die DB komplett verworfen und deterministisch neu gebaut.

### Schreib- und Merge-Workflow

Entschieden in [ADR 0019](adr/0019-schreiben-im-team-direkt-auf-main.md):

**Alles, was durch taflux geht, kommt direkt auf `main`.** Editor, Agenten über MCP und der Ablauf der Quarantäne schreiben über den taflux-Server. Er prüft vor jedem Commit die Rolle der Person und führt das Commit-Gate durch; ein Write Lock ordnet die Schreibvorgänge nacheinander ([ADR 0006](adr/0006-schreiben-nacheinander-sperre-je-repository.md)). Was eine Person speichert, sehen die anderen sofort.

**Speichern merkt, wenn der Abschnitt inzwischen geändert wurde.** Wer speichert, schickt den Text mit, von dem er ausgegangen ist. Hat jemand anderes den Abschnitt inzwischen gespeichert, schreibt taflux nichts, und der Editor zeigt beide Fassungen nebeneinander. Die Person speichert ihre bewusst über die andere, übernimmt die gespeicherte oder bearbeitet weiter. Unterschiede, die nur aus der Schreibweise von taflux kommen (Zeilenenden, `*` statt `-` in Listen), zählen nicht.

**Branch Protection** ist ein Einstellungshäkchen, kein Eigenbau: In Forgejo darf nur das Dienstkonto des taflux-Servers auf `main` pushen. So kann niemand an den Rollen vorbei ins Wissen schreiben.

**Änderungen von aussen kommen als Pull Request.** Wer mit einem git-Programm oder in der Weboberfläche von Forgejo ändert, öffnet einen Pull Request. Mergen darf, wer in jedem berührten Bundle maintainer ist; der Merge passiert nicht automatisch, und der taflux-Server führt ihn durch das Commit-Gate. Ein Pull Request bringt keine Bestätigung mit: Jeder Abschnitt, den er ändert, kommt als `unconfirmed` an und wird danach im Editor bestätigt.

*(Bis 2026-11-18 stand hier: «Branches + Pull Requests statt Locking», jeder arbeitet auf seinem Branch, und erst der bewusste Merge des Repo-Owners löst Commit-Gate und Neuindizierung aus. Verworfen für ein leichtgewichtiges Team: Jede Änderung bliebe bis zum Merge unsichtbar, und eine Person müsste laufend mergen. Bestätigen ist seither ein eigener Schritt je Abschnitt (ADR 0014), Ungeprüftes kommt nicht in den Raum `cloud`, und `main` lässt sich auch ohne Pull Requests schützen.)*

### Konfliktlösung — zwei getrennte Ebenen

Der zentrale Design-Punkt: **Text-Konflikte und Fakten-Konflikte sind verschiedene Probleme.**

Seit [ADR 0019](adr/0019-schreiben-im-team-direkt-auf-main.md) entsteht ein Merge nur noch bei einem Pull Request von aussen; «die Person, die mergt» ist dort ein maintainer der berührten Bundles. Wo unten «Repo-Owner» steht, ist diese Person gemeint.

**Fakten-Ebene: deterministische Visualisierung, kein LLM** (ab Meilenstein 10, weil sie die Tripel voraussetzt). Konflikte werden auf Fakten- statt Datei-Ebene erkannt und fachlich visualisiert statt als roher Merge-Marker:

```
KONFLIKT auth-service.hat_wert:
  Branch A (Alice, 2026-07-10):  timeout = 30s
  Branch B (Bob,   2026-07-12):  timeout = 60s
  → Welcher Wert gilt? [A] [B] [beide historisch markieren]
```

Der Repo-Owner *entscheidet inhaltlich* — das LLM fasst hier **nichts** an. Ein Faktenwiderspruch ist keine Formulierungsfrage; ein LLM würde beide Werte womöglich in einen glatten Satz giessen und den Widerspruch *verstecken* statt lösen. **Regel: Tripel niemals per LLM mergen.**

**Prosa-Ebene: abschnittsweiser Drei-Spalten-Merge, LLM-unterstützt.** Nur hier hilft das LLM. Zwei Mechanismen halten die Drift klein:

*Abschnittsweise statt dokumentweise.* Merge-Einheit ist der Überschriften-Block — dieselbe Granularität wie Chunking und Abschnitts-IDs. Der Reviewer sieht kleine, überprüfbare Einheiten; das LLM darf nur *diesen einen Abschnitt* anfassen; die meisten Abschnitte kollidieren ohnehin nicht.

*Drei-Spalten-Ansicht pro kollidierendem Abschnitt:*

```
Abschnitt "## Betrieb"          [ nur bei Kollision ]
┌─ (a) Original ─┬─ (b) neu (Branch) ─┬─ (c) LLM-Merge-Vorschlag ─┐
│ läuft auf      │ läuft auf Linux,   │ läuft auf Linux, braucht  │
│ Linux          │ braucht 2GB RAM    │ mind. 2GB RAM             │
└────────────────┴────────────────────┴───────────────────────────┘
   Repo-Owner: [übernehmen] [korrigieren] [Basis wählen: (a)/(b)]
```

**Basis-Dokument festlegen** ist der wichtigste Zuverlässigkeits-Hebel: «Nimm (a) als Grundlage und arbeite die Ergänzung aus (b) ein» ist eine *kontrollierte Ergänzung* (wenig Drift) statt eines *kreativen Neu-Merges* (hohes Drift-Risiko).

**Prüfen, dann committen.** Das LLM schlägt vor, der Repo-Owner bestätigt oder korrigiert. Das LLM hat nie das letzte Wort. Weil ein Mensch ohnehin prüft, reicht ein kleines lokales Modell.

**Der Merge ist kein Bestätigungsvorgang mehr** ([ADR 0019](adr/0019-schreiben-im-team-direkt-auf-main.md), Punkt 3): Ein Pull Request bringt keine Bestätigung mit, jeder Abschnitt, den er ändert, kommt als `unconfirmed` an. Was folgt, galt bis 2026-11-18 und bleibt als Begründung stehen, weil dieselben drei Regeln für jede Ansicht gelten, in der bestätigt wird:

~~**Der Merge ist ein Bestätigungsvorgang.**~~ Der Repo-Owner sieht das zusammengeführte Ergebnis, wählt die Basis und korrigiert — inhaltlich derselbe Akt wie jede andere Bestätigung. Damit das trägt, gelten drei Regeln:

- **Die Ansicht zeigt die sechs Achsen, nicht nur Prosa.** Bestätigen heisst im ganzen System «ein Mensch hat die Einstufung gesehen»; eine reine Textgegenüberstellung erfüllt das nicht.
- **Basis wählen erlaubt die Bestätigung, den LLM-Vorschlag übernehmen nicht.** Spalte (a) oder (b) ist von einem Menschen geschriebener Text; Spalte (c) ist neu komponiert und hat noch niemand verantwortet. Wären beides derselbe Knopf, hätte das LLM über einen reflexhaften Klick bestätigtes Firmenwissen geschrieben — dieselbe Entwertung, die auch die Sammelbestätigung erzeugt. Unverändert übernommene LLM-Vorschläge bleiben deshalb `unconfirmed`.
- **Nicht kollidierende Abschnitte behalten ihren Zustand.** In einem PR mit dreissig geänderten Abschnitten kollidieren vielleicht zwei; die Bestätigung der übrigen reist mit ihrem Commit und wird durch einen Merge nicht ungültig.

~~Damit ist zugleich das **Vier-Augen-Prinzip zwischen zwei Menschen** verankert, ohne dass es eine Zusatzregel bräuchte: Der Contributor legt `unconfirmed` an, der Repo-Owner bestätigt beim Merge.~~ Seit ADR 0019 entsteht das Vier-Augen-Prinzip nicht mehr von selbst. Es gilt, wo im Bundle der Schalter `four_eyes` an ist ([ADR 0020](adr/0020-vier-augen-prinzip-zuletzt-geaendert-von.md)): Wer den Inhalt eines Abschnitts (Text, Titel, Klassifizierung) zuletzt geändert hat, darf ihn nicht bestätigen; Speichern und Bestätigen in einem Schritt geht dort nicht. Wer zuletzt geändert hat, steht in der Abschnittszeile (`last_change`), mit einer Prüfsumme des Inhalts. Passt sie nicht mehr, oder hat die Datei Änderungen, die nicht committet sind, weiss taflux den Verfasser nicht sicher und lehnt jede Bestätigung ab, bis jemand den Abschnitt über taflux speichert.

**Der stille Konflikt ist der gefährlichere — und er gehört nicht hierher.** Ändert Alice Abschnitt A und Bob Abschnitt B, und widersprechen sich beide Aussagen, merged Git sauber und keine Merge-Ansicht zeigt etwas. Diesen Fall fängt die Prüf-Kaskade, die deshalb ausdrücklich **auch auf Merge-Commits** feuert. Der Merge ist der Moment, in dem zwei unabhängig entstandene Stände erstmals aufeinandertreffen.

### Team-Skalierung des Cloud-Zugangs

Die Index-basierte `secret`-Lösung ist zunächst eine Einzelplatz-Lösung. Im Team bricht das an drei Stellen:

- **Key-Verteilung.** Jeder Desktop bräuchte einen eigenen Cloud-Key — verstreut auf N Maschinen, praktisch nicht rotierbar und nicht widerrufbar, wenn jemand geht.
- **Durchsetzungs-Konsistenz.** Die Index-Filterung läge in der lokalen Konfiguration jedes Desktops; ein falsch gebauter Cloud-Index auf *einer* Maschine, und die physische Grenze ist dort weg.
- **Zentrales Audit.** Der Compliance-Bericht kann nicht entstehen, wenn die Entscheidungen verteilt fallen.

**Die Lösung: Cloud-Zugang zentralisieren, `secret`-Pfad dezentral lassen.** Was zentralisiert werden muss, ist der **Cloud-Key und die Cloud-Durchsetzung** — *nicht* der `secret`-Schutz. Und weil `secret` per Definition gar nicht in die Cloud geht, braucht es den zentralen Gateway nie. Der Gateway sieht per Konstruktion nur `public`/`internal` — den ungefährlichen Verkehr. Er ist damit *nicht* die klartext-sehende Angriffsfläche, vor der bei einem `secret`-Proxy zu warnen wäre.

- **`secret`-Grenze bleibt dezentral und physisch.** Jeder Desktop (oder ein lokaler Inferenz-Server im Haus) behält den vollen lokalen Index und sein lokales Modell. Ein zentraler Punkt für `secret` wäre ein Rückschritt.
- **Cloud-Zugang wird zentralisiert.** Ein einziger, beim Kunden betriebener **Cloud-Gateway** (LiteLLM in seiner *richtigen* Rolle) hält den *einen* Cloud-Key, setzt team-weite Regeln durch (Rolle → erlaubte Modelle, Budget, Rate-Limits) und schreibt das zentrale Audit.

Das löst Key-Verteilung, Konsistenz und Audit auf einen Schlag. Wichtig zur Einordnung: Das ist **nicht** die verworfene Verwendung von LiteLLM als `secret`-Gate (die war policy-basiert und klartext-sehend), sondern der Cloud-Zugangs- und Kostenkontroll-Gateway für den nicht-geheimen Verkehr — genau das, wofür LiteLLM gebaut ist.

**Die scharfe Grenze, die nie verwischt werden darf:** Zentralisiert wird der Cloud-Zugang, **niemals der `secret`-Pfad.** Der Moment, in dem jemand vorschlägt, «der Einfachheit halber» auch den geheimen Verkehr durch den Gateway zu leiten, ist der Moment, in dem die physische Grenze gegen eine Policy-Grenze getauscht wird.

**Deployment-Variante für KMU:** Ein einziger lokaler Inferenz-Server im Haus (kräftige Maschine mit Ollama *plus* Cloud-Gateway), auf den alle Desktops zugreifen. Dann ist die `secret`-Grenze einmal im Haus physisch gezogen. Welche Variante besser ist, hängt an der Hardware-Realität des Kunden — eine Deployment-Entscheidung, keine Architektur-Grundsatzfrage.

### Ausblick: Verhältnis zur Ausführungsschicht

Dieses Dokument beschreibt eine Wissensbasis, keine Ausführungsumgebung. Was ein Agent mit dem Wissen *tut*, gehört in den Agenten — bei Hermes ist die Ausführungsschicht bereits vorhanden. Die Grenze ist Absicht und wird gehalten.

Ein Ausblick lohnt trotzdem: Weil die Klassifizierung pro Abschnitt vorliegt, kann sie nicht nur steuern, welches Modell antwortet, sondern auch, **wo eine Aufgabe ausgeführt wird** — was `secret` berührt, läuft zwingend lokal, samt dem Agenten. Das ist die naheliegende Fortsetzung von USP 2, und Plattformen ohne Klassifizierung pro Wissenseinheit können sie nicht nachbauen.

Dazu eine Trennung, die ausgesprochen sein muss: Die Wissensbasis bleibt agent-unabhängig (USP 5); die integrierte Erfahrung aus Wissen, Ausführung und Freigabe ist ein Vorteil der eigenen Referenz-Integration. Dieselbe Abstufung wie bei [Konsultation sicherstellen](#konsultation-sicherstellen) — als Fähigkeit überall, garantiert nur dort, wo die Antwortschleife selbst gebaut wird.

------

<a id="tfx-ebee3be"></a>
## Roadmap

Die Roadmap ist so geschnitten, dass **Kern-Bibliothek und MCP-Server das Fundament** sind — jede spätere Oberfläche und jede spätere Fähigkeit dockt daran an, ohne Grundlegendes umzubauen. Die Reihenfolge folgt dem Umsatzpfad, nicht der technischen Bequemlichkeit, und ist mit dem Businessplan identisch.

**Zu den Aufwandsschätzungen:** Alle Zahlen gehen von einem kleinen Team (1–2 Personen) aus, das durchgängig mit KI-Coding-Assistenz arbeitet und **bestehende Bausteine nutzt** statt selbst zu bauen: fertige Markdown-/Frontmatter-Parser (gray-matter, unified/remark), Git-Bibliotheken (isomorphic-git / simple-git), ein MCP-SDK, `sqlite-vec` + Ollama fürs Retrieval, Milkdown für den Editor. Angaben in **Personen-Wochen (PW)** kalendarischer Arbeit inkl. Test und Doku, bewusst konservativ.

Faustregel: Je mehr eine Aufgabe «Standard-Glue-Code» ist, desto stärker der KI-Hebel; je mehr sie «das eigene Datenmodell korrekt halten» heisst, desto weniger.

### Übersicht

| #                                   | Inhalt                                                       | Lizenz und Produkt                                           | Aufwand (PW)   |
| ----------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ | -------------- |
| 1                                   | Fundament: Kern-Bibliothek + MCP-Grundgerüst                 | frei, dauerhaft OSI-konform                                  | ~2–3           |
| 2                                   | MVP: sechs Achsen, Retrieval, **Editor**, OKF-CI             | frei, dauerhaft OSI-konform                                  | ~6,5–9         |
| 3                                   | Härtung, Feld-Test, Vertrauenssignal, Prüfzyklus             | frei, dauerhaft OSI-konform                                  | ~3–4,5         |
| 4                                   | **Bundles, Adressierung, Inbox, OKF-Export** — *erledigt*     | frei, dauerhaft OSI-konform                                  | ~3–4           |
| 4b                                  | Vertraulichkeits-Routing                                     | frei, dauerhaft OSI-konform                                  | ~3–4,5         |
| 4d                                  | **Seitenmodell des Editors**: Suche → Ergebnisse → Notiz, Adressen, Inhaltsverzeichnis — **gebaut 2026-10-03** | frei, dauerhaft OSI-konform                                  | ~2–3           |
| **Summe: taflux Core, vollständig** |                                                              |                                                              | **~19,5–28,5** |
| 5                                   | Geteilter Betrieb: Identitätsanbindung, Postgres, PR-Fluss mit Drei-Spalten-Merge, Gateway | **taflux Team**, frei nach 12 Monaten je Fassung             | laufend |
| 6                                   | Maschinelle Pflege: Erneuern, Fortschreiben, Veraltungshinweis | **taflux Team**, frei nach 12 Monaten je Fassung             | ~5–8           |
| **Summe: erste bezahlbare Fassung** |                                                              |                                                              | **~30,5–45** |
| 7                                   | Nachweis, Messung, Nutzungssignale, hash-verkettete Quittungen mit externem Anker | in **taflux Team** enthalten; als **taflux Audit** auch auf Core aufsetzbar | ~2,5–3,5       |
| 8                                   | PII-Schutz, Bestandsübernahme, Erschliessungslauf            | in **taflux Team** enthalten; als **taflux Migration** auch auf Core aufsetzbar | ~2,5–4         |
| 9                                   | Governance-Tiefe: Fakten-Tripel, Konflikt-Engine             | **taflux Team**                                              | ~6–10          |
| 10                                  | Faktenkonflikte im Merge                                     | **taflux Team**                                              | ~0,5–1         |
| 11                                  | Source Watcher: Fremdänderungen als Prüfereignis             | **taflux Migration**, setzt Team voraus                      | ~3–5           |
| 12                                  | Bestandsbefund: Widersprüche im übernommenen Bestand         | **taflux Migration**, setzt Team voraus                      | ~1–1,5         |
| **Summe: alle Meilensteine**        |                                                              |                                                              | **~45,5–69** |

> **Stand der Umsetzung.** Meilenstein 1–3 sind gebaut. Meilenstein 4 wurde **umgeschnitten**: Statt des ursprünglich geplanten Vertraulichkeits-Routings enthält er die Bundle-Mechanik, die vorher unter Meilenstein 5 stand — Bundles mit Manifest und Leserkreis, Adressierung über die Bundle-Kennung samt automatischer Reparatur, Inbox mit Ablege-Fluss, Sichtbarkeitsregel und Referrer-Register, Vorrang über Inklusion (beides seit 2026-11-18 entfallen, ADR 0017), Vokabular-Verwaltung, Drei-Spalten-Merge und der OKF-Export. Sie wurde vorgezogen, weil Adressierung und Berechtigungsgrenze unter allem liegen und ein späterer Umbau erheblich teurer gewesen wäre. **Der nächste Schritt ist Meilenstein 4b, das Vertraulichkeits-Routing.** Meilenstein 5 verliert damit die Bundle-Mechanik und behält Identität, Postgres, PR-Fluss und Gateway; sein Aufwand sinkt entsprechend.
>
> Was aus dem vorgezogenen Teil noch fehlt, ist die *Anbindung an eine Identitätsverwaltung*: Lesegruppen sind deklarier- und prüfbar, ihre Mitglieder sind heute die beiden serverseitig gesetzten Akteure. Das ist genau der Teil, der ohnehin in Meilenstein 5 gehört.

> **Nachtrag 2026-11-27 ([ADR 0052](adr/0052-apache-2-0-fuer-das-ganze-repository.md)):** taflux steht vollständig unter der Apache License 2.0. Die Spalte «Lizenz und Produkt» in der Übersicht, die Absätze zum Lizenzmodell darunter und die Stellen in den Entscheidungen zur Reihenfolge, die von einer Bezahlgrenze oder einer bezahlbaren Fassung sprechen, beschreiben das frühere gestufte Modell und gelten nicht mehr. Wie taflux Geld verdient, ist offen; die Lizenz regelt es nicht.

**Das Lizenzmodell in drei Sätzen.** taflux Core (Meilenstein 1–4b) ist dauerhaft frei und deckt den vollständigen Einzelplatz ab. Meilenstein 5–6 sind zunächst bezahlt und fallen zwölf Monate nach der Veröffentlichung *jeder Fassung* in dieselbe freie Lizenz — die erste Welle ist damit Einzelplatz, die zweite Einzelplatz plus kleine Teams. Ab Meilenstein 9 bleibt die Grenze bestehen: Die deterministische Governance-Tiefe und alles, was darauf aufbaut, sind die dauerhafte Bezahlfassung.

**Warum diese Grenze nichts künstlich beschneidet.** Nach dem Fristablauf von Meilenstein 6 fehlt dem freien Stand nur der Prüf-Index samt der Logik darauf: Fakten-Tripel, deterministische Konflikt-Engine, Faktenkonflikte im Merge, deterministischer Bestandsbefund. Das ist keine gesperrte Fähigkeit, sondern eine zusätzliche Qualitätsstufe — bis dahin trägt der LLM-gemeldete Veraltungsverdacht aus Meilenstein 2 dieselbe Zusage nicht-deterministisch. Der ehrliche Satz lautet: *Deterministische Widerspruchserkennung ist die Ausbaustufe, nicht der Normalbetrieb.*

**Zwei Aufsätze statt einer Stufenleiter.** *taflux Audit* (Meilenstein 7) braucht nur das Ladeprotokoll aus Meilenstein 3 und ist deshalb auch auf einem Einzelplatz sinnvoll — der Berufsgeheimnisträger mit Ein-Personen-Kanzlei ist der Archetyp des Käufers und hat keinen Mehrbenutzerbetrieb. *taflux Migration* ist geteilt: Import, PII-Quarantäne und Erschliessungslauf (Meilenstein 8) laufen auf Core; Source Watcher und Bestandsbefund (Meilenstein 11–12) setzen Dienstkonten pro Bundle und damit Team voraus. Das gehört so ins Angebot, sonst wird einem Core-Kunden ein Teil verkauft, den er nicht betreiben kann.

**Installation und Betrieb sind eine Leistung, keine Bezahlschranke vor Dokumentation.** Der Docker-Weg ist frei und dokumentiert. Verkauft werden gepflegte Helm-Charts und Ansible-Rollen, ein geprüfter Bare-Metal-Pfad, ein zugesagter Upgrade-Pfad und ein Ansprechpartner. Das trifft die einzige strukturelle Schwäche der souveränen Wettbewerber — Self-Hosting als dauerhafte Verpflichtung statt als Häkchen — ohne Wissen hinter eine Schranke zu stellen, die ohnehin umgangen und weitergegeben würde.

**Was das Lizenzmodell kostet.** Zwei Lizenzzonen im selben Repository, mit einem Umwandlungsdatum je Fassung. Das ist dauerhafte Pflegearbeit und gehört ins Commit-Gate, sonst driftet es. Und es ist eine bewusste Aussage, keine Nebenwirkung: Mit dem Fristablauf von Meilenstein 5 wird die Auflösung des Suchraums frei — also der Sicherheitskern von [USP 2](#die-fünf-usps). Das ist konsistent, weil der Schutz auf der Abwesenheit des Inhalts beruht und nicht auf der Geheimhaltung des Codes.

**Sieben Entscheidungen bestimmen diese Reihenfolge:**

- **Alles bis Meilenstein 4b ist dauerhaft frei** und bildet taflux Core, den vollständigen Einzelplatz-Stand — Editor und Prüfmechanik inklusive. Zunächst ist der Mehrbenutzerbetrieb die Bezahlgrenze; nach Ablauf der Umwandlungsfrist wandert sie auf die Governance-Tiefe. Beide Grenzen sperren keine vorhandene Fähigkeit, sondern trennen Ausbaustufen ab.
- **Der geteilte Betrieb steht früh**, weil vor ihm niemand ein Abonnement lösen kann. Er deckt ab, was ein Zehn-Personen-Kunde tatsächlich braucht: Postgres mit Bundle-Vorfilterung, PR-Fluss mit manuellem Merge und zentraler Gateway.
- **Die Bundle-Mechanik steht vollständig und früh**, Berechtigungsgrenze und (bis 2026-11-18, ADR 0017) Inklusion zusammen. Nicht wegen des Aufwands — die Inklusion allein war eine Mengenvereinigung —, sondern weil beides in der Auflösung des Suchraums sitzt, an der jede Vertraulichkeitsdurchsetzung hängt. Diese Stelle einmal richtig zu bauen ist erheblich billiger, als sie später umzubauen; genau deshalb wurde sie in Meilenstein 4 vorgezogen, statt sie unter der Identitätsanbindung mitlaufen zu lassen.
- **Der Drei-Spalten-Prosa-Merge gehört ebenfalls in Meilenstein 5**, obwohl er dort teuer ist. Er ist nicht die bequemere Variante der Konfliktauflösung, sondern **der Ort, an dem beim Merge bestätigt wird**: Ohne ihn löst der Repo-Owner Konfliktmarker in einem Texteditor auf, sieht dabei keine Einstufung und kann folglich nichts bestätigen. Für eine Zielgruppe, die ausdrücklich kein Git können muss, ist ein Konfliktmarker keine Unbequemlichkeit, sondern eine Sperre. *(Seit 2026-11-18, ADR 0019: Ein Merge entsteht nur noch bei einem Pull Request von aussen und bestätigt nichts; der Drei-Spalten-Merge ist dort die Ansicht für Konflikte.)*
- **Die Governance-Tiefe steht spät.** Sie ist die teure Hälfte und liegt nicht auf dem Umsatzpfad; bis dahin trägt der LLM-gemeldete Veraltungsverdacht aus Meilenstein 2. Die Meilensteine 9 und 11 setzen sie voraus und folgen deshalb danach.
- **Die maschinelle Pflege gehört in die erste bezahlbare Fassung.** Fachlich wartet sie auf nichts mehr: Sie braucht den rollierenden Prüfzyklus aus Meilenstein 3 und die beiden Veto-Wege — semantische Prüf-Kaskade und typisierte Kanten —, die beide aus Meilenstein 2 stammen. Die deterministische Konflikt-Engine aus Meilenstein 9 verschärft sie später, ermöglicht sie aber nicht. Zwei Gründe halten sie trotzdem hinter Meilenstein 5: Sie schreibt Commits, läuft im geteilten Betrieb also durch den PR-Fluss *(seit 2026-11-18, ADR 0019: durch taflux direkt auf `main`, als unbestätigte Änderung)*, und ihre Vorlage-Ansicht ist derselbe Drei-Spalten-Merge, in dem bestätigt wird — davor gebaut, müsste beides zweimal gebaut werden. Und sie ist genau das Merkmal, das ein Abonnement trägt; als Teil des freien Core wäre sie verschenkt. Nicht verhandelbar ist, dass Rücknahmeansicht und Kennzahlen **mit** ihr kommen: Ohne sie läuft die Pflege ohne Sichtbarkeit, und das wäre der falsche Handel.
- **Der Preis dieser Einordnung ist benannt:** Die erste bezahlbare Fassung wird um rund 5–8 Personenwochen teurer. Wird das Geld vorher knapp, lässt sich nach Meilenstein 5 verkaufen und die Pflege als erstes Ausbau-Merkmal nachliefern — diese Wahl bliebe in der umgekehrten Reihenfolge nicht offen.
- **Meilenstein 8 wird nicht von der Technik terminiert, sondern vom Verkauf.** Ohne PII-Sperre darf keine Bestandsübernahme stattfinden; steht ein Übernahmeprojekt an, wird er sofort vorgezogen. Dasselbe gilt für die Meilensteine 10 und 11, die auf ihm aufsetzen. Das Vorziehen ist dabei billiger geworden, seit importierte Abschnitte einer eigenen Prioritätsklasse im rollierenden Zyklus beitreten statt rein trefferbasiert vorgelegt zu werden: Meilenstein 8 braucht die Nutzungssignale aus Meilenstein 7 nur noch für die Feinsortierung innerhalb der Klasse und funktioniert ohne sie vollständig.

### Meilenstein 1 — Fundament

*Ziel: Eine Operation funktioniert Ende-zu-Ende über MCP.*

- `knowledge-store`-Bibliothek: Datei lesen, Frontmatter/Body trennen, Abschnitte entlang Überschriften parsen, stabile IDs vergeben/lesen, Header lesen/schreiben, Abschnitt schreiben, committen.
- Git-Anbindung (ein Branch, direkter Commit — keine PRs).
- MCP-Grundgerüst mit Lese-Tools (`list_notes`, `read_note`, `read_section`) und einem Schreib-Tool (`write_section`).
- **Verifikation:** Ein Agent kann über MCP einen Abschnitt lesen und ändern.

***Aufwand: ~2–3 PW.*** Parsing, Serialisierung und Git-Anbindung sind gelöste Probleme. Der eigentliche Denkanteil ist das stabile ID-Schema und das saubere Abschnitts-Parsing — hier lohnt sich Sorgfalt, weil alles Spätere darauf aufbaut.

### Meilenstein 2 — MVP

*Ziel: taflux Core — der vollständige Einzelplatz-Stand, der frei veröffentlicht wird.*

- Alle sechs Achsen im OKF-Header (Profil `taflux-okf/1`), eine Zeile je Abschnitt; Vertrauen abgeleitet aus `verified` je Abschnitt; `tier` mit Vorgabewerten je `type`; Vorgaben werden beim Anlegen übernommen, nicht vererbt; `review_interval` und `owner` im Schema (die Zyklus-Logik darauf folgt in Meilenstein 3).
- **`taflux demo`:** erzeugt aus einer Fixture-Beschreibung über die regulären Schreibpfade ein vollständiges Demo-Repository; dieselbe Ausgabe ist das Golden-Fixture der CI.
- MCP-Tools `set_section_state` (mit Übergangsvalidierung), `delete_section`, `create_section`, `split_section`.
- Retrieval: lokaler Embedder (Ollama) + `sqlite-vec` + FTS5 + RRF; Gültigkeitsfilter; Strict-/Permissiv-Schalter, an die menschliche Sitzungseinstellung gebunden; gestaffelter Auslieferungsumfang (Titelzeilen ab etwa fünf Kandidaten, Volltext für die besten); Wertgewichtung nach `type` und `tier`.
- **Belegte Antworten:** Herkunft im Rückgabeformat, Zitieranweisung im Agenten-Skill, Sprungmarke in den Editor.
- **Commit-Gate mit CI-geprüfter OKF-Interoperabilität:** OKF-Validator plus Vokabular-Prüfung (mit Ausnahme der Pfade `_views/` und `schema/`), und ein CI-Lauf, der einen Beispiel-Bundle lintet, indiziert und abfragt und ihn durch einen unabhängigen OKF-Consumer prüft, geschrieben gegen den angepinnten Spezifikationstext ([`okf/okf-v0.2.md`](okf/okf-v0.2.md)). Dazu die Prüfung, dass die abgeleiteten Felder im Header der Faltung aus [Die OKF-Abbildung](#die-okf-abbildung) entsprechen — sie werden bei jedem Schreibvorgang im selben Commit neu gerechnet und dürfen nie davon abweichen. Bewusst früh, weil ein später entdeckter Konformitätsbruch jedes bereits geschriebene Bundle beträfe.
- **Konsultation sicherstellen:** Skill-Anweisung für beliebige Agenten, feste Konsultation in der Referenz-Integration, Hook-Rezepte als Dokumentation.
- **Trennungsregel** für das Nebeneinander mit einem Bestandsarchiv im Agenten-Skill.
- LLM-gemeldeter Veraltungsverdacht (kein Determinismus): Vorschlag, nie stilles Setzen.
- View-Generator (gebaut, nie angeschlossen, am 2026-11-27 entfernt).
- **Web-Editor:** Notizliste, Markdown-Feld pro Abschnitt, Dropdowns für die sechs Achsen, Speichern → Commit, Seitenleiste «Hängt zusammen mit» (Referenzen + semantisch ähnliche Abschnitte). **Die Ansichten werden als adapter-fähige Panels gebaut** — reine Komponenten mit injiziertem `callTool`/`readResource`. Das kostet hier fast nichts und ist später teuer nachzurüsten.
- **Rückgabeformat zweigleisig:** jedes Werkzeug liefert Text *und* `structuredContent`. Voraussetzung für jedes spätere Panel; nachträglich ein Umbau über alle Werkzeuge.
- Die Herkunftsangaben im Schema: `sources`-Einträge mit `taflux: { doc, version, hash }` für Importe und `taflux: { researched_at, query }` für Recherchen, dazu `monitor`.

***Aufwand: ~6,5–9 PW.*** Grob: MCP-Abschnittsoperationen mit Referenzprüfung ~1,5–2 PW (hier steckt die eigentliche Sorgfalt); Retrieval mit Filtern ~1–1,5 PW (viel Standard-Glue, hoher KI-Hebel); Drei-Ebenen-Logik mit Aggregation und Herabstufungsprüfung ~0,25–0,5 PW; LLM-Veraltungsverdacht ~0,5 PW; belegte Antworten ~0,25 PW; Commit-Gate mit OKF-CI ~0,5 PW; Konsultationssicherung und Trennungsregel ~0,25 PW; Milkdown-Editor ~1,5–2 PW (Milkdown liefert den Kern, die Arbeit ist die MCP-Anbindung und Zustandslogik); zweigleisiges Rückgabeformat und Panel-Zuschnitt ~0,5–1 PW; Ähnlichkeits- und Referenzanzeige ~0,5–1 PW.

### Meilenstein 3 — Härtung und Feld-Test

*Ziel: taflux Core ist veröffentlichungsreif.*

- Fehler- und Konfliktbehandlung beim Commit (zwei Schreiber gleichzeitig).
- Ladeprotokoll und Transparenz (welches Wissen wann geladen) — die Rohaufzeichnung; die Exporte darauf folgen in Meilenstein 7. **Je Sitzung werden Endpunkt und Modell mitgeschrieben**; ohne diese beiden Felder ist die aufdeckende Kontrolle aus dem [Vertraulichkeits-Routing](#durchsetzung-in-der-agenten-oberfläche-drei-ebenen) nicht möglich.
- Erste Kundeninstallation, Feedback zu Editor-Ergonomie, Statusfluss und Prüfaufwand.
- **Vertrauenssignal im Retrieval:** «bestes Ergebnis nur schwach passend» statt stillschweigend den nächstbesten Treffer als Antwort zu liefern.
- **Dublettenwarnung beim Schreiben:** dieselbe Ähnlichkeitsliste wie in der Prüf-Kaskade, nur bereits dem Autor gezeigt («das steht so ähnlich schon in X»), damit die Dublette gar nicht erst entsteht.
- **Prüf-Kaskade und rollierender Prüfzyklus:** Vorlage der betroffenen Abschnitte nach jedem Schreibvorgang (mit Mengenbegrenzung und Härte-Trennung); Auswertung der Bestätigungen und der typabhängigen Intervalle zu `stale_after` (die Felder stehen seit Meilenstein 2); der periodische Lauf mit Backlog-Obergrenze; Ansicht «Zur Prüfung» im Editor.
- **Erstinstallations-Erlebnis:** der Weg vom Klonen bis zum ersten sinnvollen Treffer, getestet an Menschen, die das System nicht gebaut haben.

***Aufwand: ~3–4,5 PW***, davon ein nennenswerter Teil kein Code, sondern Installation, Beobachtung, Feedback-Einarbeitung. Feld-Test-Zeit lässt sich nicht wegoptimieren. Das Vertrauenssignal ist ein Schwellwert plus ein Rückgabefeld (~0,25 PW); Prüf-Kaskade, Prüfzyklus und Prüfansicht ~0,75–1,25 PW, wobei der Unterbau — Ähnlichkeitssuche und Referenzgraph — aus Meilenstein 2 bereits steht.

### Meilenstein 4 — Bundles, Adressierung, Inbox, OKF-Export *(erledigt)*

*Ziel: Die Berechtigungsgrenze und die Adressierung stehen, bevor irgendetwas darauf aufbaut.*

Vorgezogen aus dem ursprünglichen Meilenstein 5. Beides liegt unter allem: Eine Adresse, die den ersten Umzug nicht überlebt, zerlegt den Graphen, und eine Berechtigungsgrenze, die später eingezogen wird, muss durch jede Operation nachgezogen werden.

- **Bundles** mit `.taflux.yaml`: opake Kennung, verpflichtender Leserkreis, Inklusionen (seit 2026-11-18 entfallen, ADR 0017); der `operator` in `schema/repo.md` (seit 2026-11-18 entfallen, ADR 0014). Bundles verschachteln nicht; ein Verzeichnis ist entweder Bundle oder Behälter.
- **Generierte `index.md`** je Bundle, die die Formatversion deklariert — und sonst nichts im Frontmatter trägt.
- **Adressierung über `bundle_id:section_id`**, ohne gespeicherten Pfad; Auflösung über dieselbe Datei, den Kennungs-Index und die Bundle-Kennung, sodass ein Verschieben nichts zu reparieren hinterlässt.
- **Inbox** als eigenes Bundle mit engem Leserkreis: Ziel beim Anlegen mitgegeben, Ablegen in einem Klick, echter Umzug nur ohne eingehende Verweise.
- **Sichtbarkeitsregel** im Commit-Gate (seit 2026-11-18 entfallen: Verweise dürfen in jedes Bundle zeigen, ADR 0017) und **Referrer-Register** je Bundle samt Auflösungslauf.
- **Vorrang** über die Inklusionskante plus `tier` (seit 2026-11-09 nur noch Vorschlag, seit 2026-11-18 entfallen); Gleichrangiges wird beidseitig ausgeliefert und markiert.
- **Herkunftsmarkierung** `origin: import` samt Prüfansicht, die Importiertes zurückhält, und ein Herkunftszeiger ohne Pfad im Klartext.
- **Vokabular-Verwaltung** im Editor: Nutzungszahlen, Zusammenführen mit Vorschau, Entfernen nur bei Nichtnutzung.
- **Drei-Spalten-Merge** für Maschinenvorschläge, absatzweise übernehmbar.
- **OKF-Export** als Kommandozeilenwerkzeug: Übersetzung des Vertrauenszustands, nie zurückcommittet.

***Aufwand: ~3–4 PW.***

### Meilenstein 4b — Vertraulichkeits-Routing

*Ziel: Der Mechanismus hinter USP 2 — der einzige Teil, den kein Wettbewerber hat.*

Der Mechanismus baut nur auf der Klassifizierung aus Meilenstein 2 auf, nicht auf den Fakten aus Meilenstein 9, und ist deshalb hier schon vollständig baubar.

- Ein Index je Vertrauensraum aus derselben klassifizierten Quelle, ausgeliefert über **je zwei Endpunkte** (permissiv/strict). Zwei Räume sind der Regelfall, drei kosten eine Konfigurationszeile.
- Substitution der Retrieval-Schicht in der Referenz-Oberfläche, damit Uploads nicht an der Kuration vorbeilaufen ([Details](#die-dokumentschicht-der-oberfläche-ersetzt-statt-geduldet)).
- **Profile in der Referenz-Oberfläche** samt der fünf Einstellungen, die das Bündel aus Modell und Endpunkt schliessen, und rollengebundener Profilerstellung.
- **Wirkungstest**: ein Dutzend Aufrufe, die fehlschlagen müssen, bei jedem Deployment und nächtlich.
- `classify` als HTTP-Endpunkt, fail-closed.
- Ebene 1: proaktive Anfangs-Klassifizierung mit Führung ins lokale Modell.
- Sichtbare Modellwahl und sichtbare Auslassungs-Markierung.
- CascadeFlow-Integration für die Kostenachse.
- Audit-Log.
- Optional: Umformulierungs-Assistent (lokales LLM + Ähnlichkeitsprüfung).
- **Vertrauensraum-Filter im Bundle-Export.** Der [OKF-Export](#die-okf-abbildung) steht seit Meilenstein 4, kennt aber die Vertrauensräume noch nicht. Ein Bundle, das einen Vertrauensraum verlässt, ist eine Auslieferung wie jede Antwort: Die konservative Faltung läuft über die in dieser Sicht sichtbaren Abschnitte, ein Zusatzschlüssel nennt Zahl und Grund der Auslassungen, und der Export erzeugt einen Audit-Eintrag wie jede Modellwahl. Ohne diese Regel hätte der sauberste Mechanismus des Entwurfs eine Hintertür über den Dateipfad.

***Aufwand: ~3–4,5 PW.*** Der Aufbau der zwei getrennten Indizes plus Endpunkt-Auswahl ~1–1,5 PW — der eigentliche Sicherheitskern; die Endpunkt-Bindung ist dabei billiger als eine Durchreichung durch die Oberfläche, weil kein Erweiterungspunkt gebaut wird. Profil-Einrichtung und Wirkungstest ~0,25–0,5 PW. `classify`-Logik ~0,5 PW. Auslassungs-Markierung und Modellwahl-UI ~0,5 PW. CascadeFlow wird grossenteils *eingekauft* statt gebaut: Integration plus Observe-Modus zum Kalibrieren ~0,5–1 PW. Das lesende [Endpunkt-Profil](#endpunkt-profile) samt CI-Zusicherung ~0,25–0,5 PW — als zweiter Server wären es eher 1,5–2 PW plus dauerhafte Doppelpflege zweier Sicherheitssemantiken.

> **Meilenstein 1–4 ergeben zusammen taflux Core: ~14,5–21,5 PW.** Ohne Abstriche benutzbar, aber noch nicht verkaufbar — das wird es mit Meilenstein 5.

### Meilenstein 4d — Seitenmodell des Editors

*Entschieden 2026-10-02; Bauvorlage `entwurf-seitenmodell.md` (nicht mehr im Repository), Übergabe `taflux-ms4d-uebergabe.md` (nicht mehr im Repository). **Gebaut 2026-10-03**; was beim Bau dazu entschieden wurde, steht im Abschnitt [Seitenmodell](#seitenmodell-suche-ergebnisse-notiz).*

**Warum jetzt, vor Meilenstein 5:** Meilenstein 5 bringt Identität, Rollen und den PR-Fluss mit Drei-Spalten-Merge — alles Ansichten, die eine Adresse brauchen und in ein Seitenmodell gehören, nicht in eine weitere Spalte neben einer Trefferliste. Danach umzubauen hiesse, sie zweimal zu bauen. Und die gefilterte Liste neben der ganzen Notiz erzeugt heute schon Fehlbilder der Hierarchie (siehe [Seitenmodell](#seitenmodell-suche-ergebnisse-notiz)).

- **Routen und Verlauf:** Hash-Routen, `pushState`/`replaceState` nach festen Regeln, Browser-Zurück und -Vorwärts, Wächter für ungespeicherten Text auch am Zurück-Knopf; Zustand im Verlaufseintrag und im Sitzungsspeicher, Suchbegriffe nie in der URL.
- **Ergebnisseite:** Treffer nach Notiz gruppiert; Warteschlange «Zur Prüfung» und Quarantäne als Kontexte.
- **Notizseite:** ganze Notiz, ohne Seitenleiste und Suchleiste, Zurück-Verweis je nach Herkunft.
- **Treffer-Leiste** («Treffer 2 von 5 ↑↓»), **Prüf-Leiste** («Prüfung 3 von 12», Bestätigen → nächster Eintrag), **Inhaltsverzeichnis** als Overlay.
- **Browser-Tests über die ganze App** (Gerüst-Ansicht `?view=app`), womit auch die App-Wege des Wächters erstmals getestet sind.

**Nicht enthalten:** Inhaltsverzeichnis unter MCP Apps; Routen für die Einstellungen; Deep-Link-Token für die Prüfansicht (kommt mit `open_review`, nutzt aber die hier gebauten Routen).

**Abnahme:** die Pflichtfälle aus `entwurf-seitenmodell.md` §8 grün; alle bestehenden Unit- und Browser-Tests grün; kein Suchbegriff in `location.href`.

***Aufwand: ~2–3 PW.*** Routen und Wächter am Zurück-Knopf ~0,5 PW (riskantester Teil); Ergebnis- und Notizseite ~1 PW (grösster Teil, Umbau von `App.tsx`); Leisten und Inhaltsverzeichnis ~0,5–1 PW; Tests über die ganze App ~0,5 PW.

### Meilenstein 5 — Geteilter Betrieb

*Ziel: taflux Team — die erste bezahlbare Fassung. Alles, was mehrere Menschen gleichzeitig bedient.*

- **Berechtigung an echte Menschen binden:** Die Bundle-Mechanik steht seit Meilenstein 4 — Manifest, stabile Kennung, verpflichtender Leserkreis (die Inklusionskanten samt Prüfung im Commit-Gate sind seit 2026-11-18 entfallen, ADR 0017). Was hier dazukommt, ist die Anbindung an den Identitätsanbieter des Kunden (OIDC) und die Ableitung der Lesegruppen-Mitglieder aus Verzeichnisgruppen. Bis dahin sind die Mitglieder die beiden serverseitig gesetzten Akteure. Seit ADR 0014 wird eine Prüfung der angemeldeten Person zugeschrieben (oder der Einzelperson, ADR 0016); den `operator` gibt es nicht mehr.
- **Wissen zentralisieren:** PostgreSQL/pgvector, Auflösung des Suchraums bei jeder Anfrage, Schreiben direkt auf `main` mit Prüfung «inzwischen geändert», Pull Requests nur für Änderungen von aussen, gemergt von einem maintainer (ADR 0019); Rollen je Bundle (ADR 0014). *(Bis 2026-11-18: Branch- und PR-Workflow mit manuellem Merge durch den Repo-Owner, Rollenverwaltung inklusive der Kurationsrolle. Die Kuration ist zurückgestellt.)*
- **Über Grenzen hinweg:** bundle-übergreifende Sichten als Laufzeitabfrage statt als generierte Datei, Prüf-Kaskade über den sichtbaren Bestand mit Priorisierung nach Härte — und ausdrücklich auch auf Merge-Commits, weil dort zwei unabhängig entstandene Stände erstmals aufeinandertreffen.
- **Konfliktauflösung als Bestätigungsvorgang:** abschnittsweiser Drei-Spalten-Prosa-Merge mit LLM-Vorschlag und Basis-Dokument-Wahl, mit den sechs Achsen in der Ansicht. Basis (a) oder (b) wählen erlaubt die Bestätigung im selben Vorgang; die unveränderte Übernahme des LLM-Vorschlags (c) bleibt `unconfirmed`.
- **Cloud-Zugang zentralisieren:** Cloud-Gateway beim Kunden mit dem *einen* Key, Rollen-/Budget-Regeln, zentrales Audit. Die `secret`-Grenze bleibt dezentral und wird ausdrücklich *nicht* über diesen Gateway geführt.

***Aufwand: laufend nachgeführt, keine feste Zahl.*** Die Schätzung wird im Entwurf ([`entwurf/meilenstein-5.md`](entwurf/meilenstein-5.md), §0) laufend nachgeführt.

**Bewusst ohne Faktenkonflikte.** Die deterministische Visualisierung widersprüchlicher Fakten im Merge steht in Meilenstein 10, weil sie die Tripel aus Meilenstein 9 voraussetzt. Bis dahin trägt der Prosa-Merge den Kollisionsfall und die Prüf-Kaskade den stillen Fall — zwei unabhängig geänderte Abschnitte, die sich inhaltlich widersprechen, ohne dass Git etwas bemerkt. Das ist die gefährlichere der beiden Konfliktarten, und sie wird von keiner Merge-Ansicht erfasst, sondern von der Kaskade.

### Meilenstein 6 — Maschinelle Pflege

Vollständig beschrieben unter [Maschinelle Pflege](#maschinelle-pflege-erneuern-und-fortschreiben). Hier nur der Lieferumfang:

- **Ergänzung am Datenmodell:** Achse 5 und `ai_review` stehen bereits aus dem MVP; hier kommen der Autonomie-Rahmen mit Inhalts-Hash und der Kettengrenzwert im `type`-Vokabular dazu.
- **Erneuern:** Prüflauf über abgelaufene Abschnitte, Fristverlängerung ohne Textzugriff, Bedienung von Fail-closed-Bedingung 3.
- **Fortschreiben:** die fünf Diff-Merkmale, Prüfung gegen den Rahmen, Verantwortungshülle über Kaskade und typisierte Kanten, autonome Ablösung mit Nachfolger und Aufbewahrungszweck.
- **Sichtbarkeit:** Rücknahmeansicht «maschinelle Änderungen der letzten 30 Tage» mit Einzelrücknahme, Belegdarstellung statt Score, die drei Kennzahlen.
- **Veraltungshinweis:** MCP-Werkzeug für flüchtiges Wissen ohne Ablage, plus proaktiver Vorschlag des Agenten bei Widerspruch zu einem bereits abgerufenen Abschnitt.

***Aufwand: ~5–8 PW.*** Die Diff-Merkmale und der Prüflauf sind billig; die Arbeit steckt in der Rahmen-Mechanik, der Hüllenberechnung mit Vorzustand und der Rücknahmeansicht. Der Veraltungshinweis ist mit ~0,5 PW der günstigste Teil und der mit dem besten Verhältnis.

**Abhängigkeiten:** Meilenstein 2 (Kanten, Kaskade), Meilenstein 3 (Prüfzyklus) und Meilenstein 5 (PR-Fluss und Drei-Spalten-Merge als Schreib- und Vorlagepfad). Nutzungssignale aus Meilenstein 7 verbessern die Priorisierung, sind aber keine Voraussetzung. Tripel aus Meilenstein 9 schärfen die Widerspruchserkennung, ersetzen sie nicht.

### Meilenstein 7 — Nachweis, Messung, Nutzungssignale und manipulationssichere Quittungen

*Ziel: Regulierte Kunden adressierbar machen — und Zahlen statt Argumente haben.*

Beides sollte **vor dem breiten Markteintritt** liegen: Gegen ein Wettbewerbsprodukt mit veröffentlichten Zahlen hilft kein Argument, und ohne Nachweis-Exporte fehlt regulierten Kunden genau das, wofür sie zahlen.

- **Nachweis-Exporte** auf Basis des Ladeprotokolls aus Meilenstein 3: Audit-Berichte über Freigaben, Klassifizierungswechsel, Modellwahl und ausgelassene Auslieferungen — darunter der Nachweis, dass in keiner Sitzung mit einem Cloud-Modell je ein `secret`-Abschnitt ausgeliefert wurde. Löschzertifikate. Berichte auf Rollen- und Teamebene — **nie auf Personenebene**; die Git-Bearbeiterdaten sind allein für den Audit-Trail zugelassen, nicht für Beitragsauswertung.
- **Reproduzierbarer Retrieval-Benchmark**, gemessen werden Trefferquote, Staleness und Tokens pro Anfrage. Bewusst **gegen einen etablierten Benchmark** statt gegen einen selbstgebauten Korpus: Ein selbst entworfener Test überzeugt niemanden, der ihn nicht selbst entworfen hat. **Die Wahl ist offen** — `LongMemEval` (500 kuratierte Fragen, fünf getrennte Fähigkeitsdimensionen inklusive Abstention), `LoCoMo` (1.540 Fragen, mehrsitzungs-Recall) oder `BEAM` (1 bis 10 Millionen Tokens, produktionsnahe Grössenordnungen). Erste Einschätzung: LongMemEval passt am besten, weil es Wissensaktualisierung und Abstention getrennt bewertet — beides Kernfähigkeiten dieses Systems.
- **Ein Anteil locker formulierter Anfragen** gehört in jedem Fall dazu: Dort liegt der belegbare Vorsprung des Hybrid-Retrievals gegenüber keyword-basierten Wettbewerbern, und ohne diesen Anteil bleibt er unsichtbar.
- **Nutzungssignale:** Zählung, welche Abschnitte wie oft ausgeliefert werden. Zwei unmittelbare Anwendungen — die Prüfansicht priorisiert häufig genutzte Abschnitte vor selten genutzten, und selten oder nie ausgelieferte Abschnitte werden als Kandidaten für Bereinigung sichtbar. Bewusst nur Zählung pro Abschnitt, ohne Bezug zu Personen oder Anfragen.

**Manipulationssichere Quittungen.** Die Audit-Ereignisse werden hash-verkettet — jedes Ereignis über das vorhergehende und den eigenen Datensatz, verkettet über Metadaten und Inhalts-Hash, **nie über den Inhalt selbst**, damit gelöschte Inhalte die Kette nicht brechen. Dazu ein **externer Anker**: Der Kettenkopf wird periodisch an ein Ziel geschrieben, das der Kunde bestimmt. Ohne Anker beweist die Kette nichts gegen den Betreiber — genau das ist die Lücke bei den geprüften Nachbarn, die Hash-Ketten bereits haben. Die Ereignisse existieren aus den Meilensteinen 2, 3 und 4; neu sind Verkettung, Anker und das Prüfwerkzeug.

***Aufwand: ~2,5–3,5 PW.*** Nachweis-Exporte ~0,5–1 PW (das Ladeprotokoll steht seit Meilenstein 3, es ist Aggregation und Ausgabe). Nutzungssignale ~0,5 PW (ein Zähler im Retrieval, eine Sortierung in der Prüfansicht). Der Benchmark ~1–1,5 PW, je nach gewähltem Datensatz und dem Aufwand, ihn auf die eigene Bundle-Struktur abzubilden — die eigentliche Arbeit steckt in dieser Abbildung, nicht in der Messung.

### Meilenstein 8 — PII-Schutz und Bestandsübernahme

*Ziel: Personenbezogene Daten aus der Basis halten — und den Massenimport erst dadurch überhaupt zulässig machen.*

**Vom Verkauf terminiert, nicht von der Technik.** Ein Massenimport ohne PII-Sperre schreibt Namen und Kontaktdaten in eine Historie, die nicht umgeschrieben wird. **Dieser Meilenstein ist Voraussetzung des ersten Importprojekts** und wird vorgezogen, sobald ein solches ansteht — unabhängig von seiner Position in der Reihenfolge.

*Teil A — PII am Schreib-Übergang (Warnung):*

- Regexbasierte Erkennung für das Billige und Zuverlässige: E-Mail-Adressen, Telefonnummern, IBAN, Sozialversicherungsnummern.
- Optional ein lokales Modell für Personennamen im Fliesstext.
- Der Editor markiert die Stelle beim Speichern; der Lernschritt meldet sie im Vorschlag.
- **Warnung, keine Sperre.** Der Nutzer entscheidet; die Warnung wird protokolliert. Beim manuellen Schreiben ist das angemessen, weil ein Mensch danebensitzt.

*Teil B — PII im Import (Quarantäne):*

- Dieselbe Erkennung, aber als **harte Sperre**: Betroffenes wird nicht committet, sondern in eine Ausschlussliste geschrieben, die der Kunde durchsieht und einzeln freigibt oder verwirft.
- Bericht über die Quarantäne als Teil der Import-Übergabe.

*Teil C — der Import-Pfad selbst:*

- Übernahme aus einem Bestandsarchiv (Dokumentkonvertierung, Abschnittsbildung, ID-Vergabe, Abschnittszeilen mit Herkunftszeiger).
- Auswertung vorhandener Klassifizierungs-Marker, **nur höherstufend**; ohne Marker gilt fail-closed. Eine Bestätigung wird nie abgeleitet — Importiertes ist ausnahmslos unbestätigt.
- Herkunftsmarkierung `origin: import` plus **Herkunftszeiger** (Dokumentkennung, Fassung, Hash über den extrahierten Text — nie der Dateipfad im Klartext); Prüf-Kaskade während des Imports deaktiviert; importierte Abschnitte bleiben aus der proaktiven Prüfansicht, bis das Retrieval sie trifft.
- Auswertung der Zugriffslage der Quelle als Vertraulichkeitssignal, **nur höherstufend** — nie als Leseregel für Menschen.
- Einmaliger **Clustering-Lauf** über den importierten Bestand, der Nester nahezu gleicher Aussagen statt Einzelmeldungen erzeugt, plus Befundbericht. Entschieden wird je Nest in derselben Drei-Spalten-Ansicht wie beim Merge (Meilenstein 5) — die Spalten sind hier Nest-Mitglieder statt Zweige, die Aufgabe ist dieselbe: mehrere fast identische Fassungen nebeneinander, ein Konsolidierungsvorschlag, die Wahl der Basis.

*Teil D — der Erschliessungslauf:*

Der Gegenentwurf zur Verifikation eines Fremddokuments an Ort und Stelle. Statt eine Datei als Ganzes für gültig zu erklären, wird sie zerlegt und jeder Abschnitt einzeln beurteilbar gemacht; die Quelle bleibt danach ausschliesslich Auslöser. Der Lauf folgt strikt der Dreiteilung aus [Wer den Vertrauenszustand setzt](#wer-den-vertrauenszustand-setzt):

- **Abgeleitet und voll wirksam:** Abschnittsgrenzen und IDs, `origin`, Herkunftszeiger mit Fassung und Hash, `tags`, `tier` aus dem `type`-Vorgabewert, `classification` nur höherstufend, Alter aus dem Quellsystem. **Es entsteht keine Bestätigung** — eine auf das Importdatum behauptete eine Prüfung, die nie stattgefunden hat, und der rollierende Zyklus rechnete ab da mit einer Falschangabe. `type` wird nur gesetzt, wo Ordnerlage, Dokumentklasse oder Vorlage es tragen.
- **Vorgeschlagen und additiv wirksam:** typisierte Kanten, Nestzugehörigkeit, Ablösekandidaten, Widerspruchspaare. Sie erweitern den Kandidatenkreis und füllen die Konsolidierungsansicht, verschmelzen aber nichts und setzen keinen Status.
- **Maschinell entschieden nur bei Byte-Identität.** Deduplikation identischer Fassungen ist kein Urteil. Alles darüber — auch «nahezu gleich» — ist ein Vorschlag mit Basiswahl.
- **Es entsteht ausnahmslos keine Bestätigung.**

**Der Lauf heisst bewusst nicht «Verifikation».** Was er erzeugt, ist ein Befund mit Vorbelegung und Vorschlägen, kein Vertrauenszustand. Den Begriff des Wettbewerbers zu übernehmen und ihm eine andere Bedeutung zu geben, wäre im Verkaufsgespräch nicht zu halten.

**Kostenhinweis fürs Angebot:** Der Lauf ist LLM-gestützt und arbeitet über Material, dessen Einstufung noch nicht steht. Fail-closed heisst deshalb: **Er läuft vollständig lokal**, bis die Klassifizierung vorliegt. Das ist eine Grössenordnung, die in ein Übernahmeangebot gehört, nicht eine Nebenbemerkung.

**Wer den Bedarf einrichtet — niemand, weil der Mechanismus schon existiert.** Importierte Abschnitte treten dem rollierenden Prüfzyklus aus Meilenstein 3 bei, in einer eigenen Prioritätsklasse mit eigener Obergrenze. Die Reihenfolge fällt aus Achsen, die ohnehin da sind: `tier` und `type` (der stärkste Hebel, weil die Vorgabewerte im Datenmodell stehen), Nest-Härte (ein deterministischer Widerspruch schlägt drei Umformulierungen), ein Faktor je Bundle als einzige konfigurierte Grösse, und die Nutzungshäufigkeit **als Sortierung innerhalb der Klasse, nie als Tor**. `classification` ist kein Auswahlkriterium, sondern eine harte Bedingung: Was nicht bestätigt ist, erreicht den Cloud-Index ohnehin nicht.

> **Damit fällt die frühere Regel, importierte Abschnitte rein trefferbasiert vorzulegen.** Sie war als Stauvermeidung nachvollziehbar, entsprach aber genau der Mechanik, gegen die hier argumentiert wird — und hätte im Migrationsfall die Mehrheit des Bestands betroffen. Prioritätsklasse plus Obergrenze leisten dasselbe, erreichen aber auch die stille Betriebsanweisung, die niemand abfragt.

**Was dieser Befund leistet — und was nicht.** Die Nester entstehen über Ähnlichkeit. Das findet die drei Fassungen desselben Reglements zuverlässig, aber nicht den Widerspruch, der sich nicht ähnlich liest: «Aufbewahrung 10 Jahre» gegen «Löschung nach 90 Tagen». Die Zusage lautet hier deshalb **Ähnlichkeitsbefund**; der **Widerspruchsbefund** folgt in [Meilenstein 12](#meilenstein-12--bestandsbefund), sobald die Tripel stehen. Diese beiden im Angebot zu vermischen hiesse, bei der Übernahme etwas zu versprechen, das erst später gehalten wird.

***Aufwand: ~2,5–4 PW.*** Teil A ~0,5–1 PW (Regex trivial, Namenserkenner ist Integration). Teil B ~0,25 PW, wenn A steht. Teil C ~1–1,75 PW — die Dokumentkonvertierung wird eingekauft, die Nest-Ansicht steht aus Meilenstein 5, die Arbeit steckt in Abschnittsbildung, Herkunftsführung und dem Clustering-Lauf. Teil D ~0,5–1 PW, weil Ähnlichkeitssuche, Kantenvorschlag und Prüfzyklus bereits stehen — neu sind die Vorbelegungsregeln, die Prioritätsklasse und die Disziplin, `type` und jede Bestätigung leer zu lassen, wo kein Signal sie trägt.

### Meilenstein 9 — Governance-Tiefe

*Ziel: Widersprüche deterministisch finden statt sie zu vermuten.*

- Fakten-Tripel pro Abschnitt in der reservierten `<name>.facts.yaml`, Vertrauensgrad pro Fakt.
- Deterministische Konflikt-Engine (gleiches Subjekt + funktionale Relation + anderes Objekt, ohne LLM).
- Relations-Vokabular mit Vorschlag-und-Freigabe; Vokabel-Queue (`blocked`).
- Ereignisgetriebene Kuration ersetzt den LLM-Veraltungsverdacht aus Meilenstein 2.
- Ausbau des Umformulierungs-Assistenten: Die Ähnlichkeitsprüfung stützt sich nun auf `secret`-Fakten statt nur auf Abschnitte.
- Die Prüf-Kaskade wird schärfer: Statt Ähnlichkeit meldet nun der deterministische Abgleich, welche Abschnitte ein neues Wissen betrifft.

**Die Konfliktmeldung unterliegt der [Offenlegungsmatrix](#die-offenlegungsmatrix).** Ein Widerspruchspaar, bei dem eine Seite im aktiven Vertrauensraum nicht existiert, wird dem Modell nicht mit Inhalt gemeldet, aber je Richtlinie als L1 — «zu dieser Regel besteht möglicherweise eine abweichende Festlegung, die dieses Modell nicht sehen darf». Unterdrücken wäre die schlechtere Wahl: Der Nutzer handelte dann auf einer Faktenlage, die er für vollständig hält.

***Aufwand: ~6–10 PW.*** Die teure Hälfte. Tripel-Extraktion (LLM-gestützt, aber deterministisch reproduzierbar zu halten) und die Konflikt-Engine sind konzeptionell anspruchsvoll — der KI-Hebel ist auf die Implementierung beschränkt, das Design ist menschliche Kopfarbeit. Breite Spanne, weil viel vom Extraktions-Ansatz und der Vokabular-Disziplin abhängt.

**Spät, aber nicht optional.** Bis hierher trägt der LLM-gemeldete Veraltungsverdacht aus Meilenstein 2 — er hält das Versprechen «meldet, wenn etwas dem alten Stand widerspricht», nur eben nicht-deterministisch. Das genügt für den Alltag und nicht für die Zusage gründlicher Konsistenz.

### Meilenstein 10 — Faktenkonflikte im Merge

*Ziel: Beim Zusammenführen den Widerspruch zeigen, statt ihn in einen glatten Satz zu giessen.*

- Deterministische Fakten-Konfliktvisualisierung im Merge: gleiches Subjekt, funktionale Relation, abweichendes Objekt — mit beiden Werten, beiden Autoren, beiden Daten und einer Entscheidung der Person, die mergt (bis 2026-11-18: «des Repo-Owners»; ADR 0019).
- Das LLM fasst hier nichts an. **Tripel werden niemals per LLM gemergt**; es würde beide Werte zu einer plausiblen Formulierung verschmelzen und den Widerspruch verstecken statt lösen.

***Aufwand: ~0,5–1 PW.*** Ein kleiner Meilenstein, weil beide Hälften bereits stehen: die Konflikt-Engine aus Meilenstein 9 und die Merge-Oberfläche aus Meilenstein 5. Hier kommt nur die Faktenspalte dazu.

### Meilenstein 11 — Source Watcher

*Ziel: Wissen, das ausserhalb driftet, wird zu einem Prüfvorgang statt zu einer stillen Falschauskunft.*

Setzt Meilenstein 8 voraus (Herkunftszeiger, PII-Quarantäne) und gewinnt erheblich mit Meilenstein 9: Mit Tripeln wird «hat sich fachlich etwas geändert» ein deterministischer Abgleich statt einer LLM-Einschätzung über Prosa-Diffs.

- **Stufe 1** — Metadaten-Beobachtung aller Dokumente mit Herkunftszeiger über Delta-Abfragen; Vergleich des Texthashes, damit blosse Berührung keine Änderung auslöst.
- **Web-Variante der Stufe 1**: Wert-Monitore über ein quelloffenes Fremdwerkzeug, das Einrichtung, Zeitplan und Abruf übernimmt; in taflux entsteht nur ein Webhook-Empfänger und das Feld `monitor`. ~0,25 PW statt eines eigenen Abrufpfads.
- **Automatische Herabstufung** der betroffenen Abschnitte mit Obergrenze pro Lauf und Meldung an den Reviewer statt stiller Massenherabstufung; Reindexierung beider Indizes.
- **Stufe 2** — semantischer Diff und Änderungsvorschlag, ausgelöst durch Retrieval-Treffer oder das Öffnen im Editor.
- **Prüfansicht** mit Diff der Quelle neben dem Abschnitt; drei Aktionen: unverändert bestätigen, Änderung übernehmen, überholt setzen.
- **Gelöschte Quelle** als Herabstufung plus Vorschlag auf `retired`, nie als automatischer Statuswechsel.
- **Dienstkonto pro Bundle**, gebunden an eine benannte Menge von Quellen, mit Verweigerung des Starts bei zu weitem Sichtbereich.
- Auswertung nachträglich verengter Zugriffslagen als Höherstufungssignal plus Prüfvorlage.

Das Ergebnis wird nicht nur intern geführt, sondern zusätzlich als `sources[].last_modified` in den Header geschrieben. Damit sieht auch ein fremder OKF-Consumer, dass die Quelle sich bewegt hat — der Wächter wird zur portablen Aussage statt zu einem Innenleben.

***Aufwand: ~3–5 PW.*** Stufe 1 mit Delta-Abfragen und Hashing ~0,75–1 PW (die Quellsysteme liefern die Mechanik). Herabstufungspfad mit Notbremse und Reindexierung ~0,5 PW, weil er auf dem rollierenden Prüfzyklus aufsetzt. Stufe 2 ~1–2 PW, stark abhängig davon, ob Meilenstein 9 bereits steht. Prüfansicht mit Diff ~0,75–1 PW.

**Der Vertriebswert liegt vor dem technischen.** Er beantwortet den häufigsten Einwand — «wir haben doch schon SharePoint» — mit einem Mechanismus statt mit einem Argument, und er macht aus dem schwächsten Punkt des Verfahrens, der stillen Veraltung, den sichtbarsten Beleg für USP 2.

### Meilenstein 12 — Bestandsbefund

*Ziel: Im übernommenen Bestand die Widersprüche finden, die sich nicht ähnlich lesen.*

Der Ähnlichkeitsbefund aus Meilenstein 8 findet Dubletten und Neufassungen. Er findet nicht die Regelung, die einer anderen sachlich widerspricht, ohne ihr zu gleichen — und das ist in einem gewachsenen Archiv der teuerste Fund. Mit den Tripeln aus Meilenstein 9 wird daraus ein deterministischer Abgleich.

- Tripel-Extraktion über den übernommenen Bestand, in Läufen mit Fortschritt und Wiederaufnahme statt in einem Durchgang.
- Nestbildung nach deterministischem Widerspruch statt nach Ähnlichkeit; Vorlage in derselben Konsolidierungsansicht.
- **Befundbericht als eigenständige Leistung:** wie viele Widerspruchsnester, wie viele Regelungen seit Jahren unberührt, welche Bereiche am dichtesten betroffen sind.

**Kein Import-Pfad, sondern ein Lauf über den Bestand.** Wenn dieser Meilenstein greift, ist das Archiv längst übernommen — teilweise bestätigt, teilweise überarbeitet, teilweise `superseded`. Der Lauf muss deshalb mit vorhandenem Zustand umgehen und darf ihn nicht überschreiben: Er erzeugt Vorlagen, keine Statuswechsel. Das ist technisch etwas anderes als eine Erweiterung des Importskripts.

Kommerziell ist das der angenehmere Zuschnitt: Ein Import ist ein einmaliges Projekt, ein Befund ist wiederholbar — und richtet sich an Kunden, die bereits zahlen.

**Auch hier gilt die [Offenlegungsmatrix](#die-offenlegungsmatrix):** Ein Befundpaar über eine Vertrauensraumgrenze hinweg erscheint im Bericht des Menschen vollständig (L2/L3 nach seiner Berechtigung), im modellsichtbaren Kanal höchstens als L1.

***Aufwand: ~1–1,5 PW.*** Die Engine steht aus Meilenstein 9, die Ansicht aus Meilenstein 5, die Extraktion aus Meilenstein 9. Die Arbeit steckt im Lauf über grosse Bestände mit Wiederaufnahme und im Bericht.

### Zu den Zahlen

Die Aufwände sind Planungsgrössen, keine Zusagen. Die realistische Bandbreite hängt stark von Vorerfahrung mit MCP- und Git-Internals ab — und von der Disziplin, den Scope nicht heimlich wachsen zu lassen.

**Roter Faden:** Was in Meilenstein 1–2 als MCP-Operation definiert wird, bleibt in allen späteren gültig. Das Vertraulichkeits-Routing konsumiert nur die Klassifizierung über denselben MCP-Server; der geteilte Betrieb ändert *wo* geschrieben wird (Branch statt direkt) und zentralisiert den *nicht-geheimen* Cloud-Zugang, ohne die dezentrale `secret`-Grenze anzutasten. Der Editor merkt von alldem nichts.

------

## Verworfene Ansätze

**Fremde Memory-Systeme als Backend.** Die verfügbaren Memory-Provider sind für ein *benachbartes* Problem gebaut — episodisches Gesprächsgedächtnis, das *automatisch* speichert. Sie zu integrieren hiesse, gegen ihre Kern-Designentscheidung anzukämpfen: Auto-Speicherung abschalten, Graph-Löschung nachrüsten, Vergessens-Verhinderung umgehen. Konkret geprüft und verworfen:

- **Hindsight** — bester Recall, aber Knowledge-Graph plus Synthese-Schritt machen gezieltes Entfernen abgeleiteter Daten strukturell fast unmöglich.
- **yantrikdb** — sein Konflikt-Feature ist attraktiv, aber es ist auto-speicherndes episodisches Memory; die Kernautomatik müsste abgeschaltet werden.
- **Verlustfreie Kontext-Systeme** — per Design *nie vergessend*; das Gegenteil dessen, was hier gebraucht wird.
- **PoC-Memory-Plugins** — richtige Löschphilosophie, aber in-memory und für Gespräche statt kuratierte Dateien gebaut.

**Reiner LLM-Weg zur Widerspruchssuche.** Flexibel, aber nicht-deterministisch: übersieht und halluziniert Konflikte. Für Meilenstein 2 als *Verdachtsmeldung* akzeptabel, für gründliche Konsistenz verworfen.

**Embedding-Ähnlichkeit zur Widerspruchssuche.** Strukturell untauglich: Cosine kann Widerspruch nicht von Duplikat trennen — ein Wertwechsel ist *ähnlicher* als eine Umformulierung.

**Retrieval komplett selbst bauen.** Unnötiges Neuerfinden; Embedder plus `sqlite-vec` sind erprobt. Eigenbau nur für die Governance-Schicht darüber.

**Hierarchische, verschachtelte Bundles.** Ursprünglich war ein Bundle ein Pfad, der Leserkreis wurde abwärts vererbt (`read(projekte/alpha) ⟹ read(projekte) ⟹ read(/)`), und der Vorrang fiel aus der Verzeichnistiefe. Verworfen zugunsten flacher Bundles, aus drei Gründen. **Erstens Konformität:** Ein Bundle im Bundle heisst, dass die `index.md` des inneren aus Sicht des äusseren eine gewöhnliche Unterverzeichnis-Index-Datei ist — der das Format kein Frontmatter erlaubt, während die Bundle-Wurzel dort ihre Formatversion deklarieren muss. Beides zugleich ist unmöglich; das Format selbst legt Bundles deshalb nebeneinander unter einen Behälterordner. **Zweitens war die Vererbung nur eine Abkürzung:** Die tragende Bedingung war immer «jeder Leser des einschliessenden Bundles muss das eingeschlossene ohnehin lesen dürfen», und bei Vorfahren war sie durch die Vererbung automatisch erfüllt. Flach bleibt genau diese Bedingung übrig — dieselbe Regel, nur ausgesprochen. **Drittens die abwärts gerichtete Verengung:** Sie schützte davor, dass ein eng berechtigter Teilbaum über einen weiten Klon gelesen wird. Ohne Verschachtelung gibt es diesen Durchgriff nicht; die Regel schützte den Baum, und ohne Baum braucht es sie nicht. Was verloren geht, ist die Spezifität aus der Verzeichnistiefe — ersetzt durch die Inklusionskante, die dieselbe Beziehung ausdrückt und dabei im Manifest sichtbar und im Gate prüfbar ist.

**Bundles über generierte Sicht-Bundles kombinieren.** Erwogen als Ersatz für die Inklusion: Ein Bauartefakt fasst mehrere Bundles zusammen und trägt ein Manifest, das Herkunft und Leserkreis der Lieferung festhält. Verworfen, weil es das Problem verschiebt statt es zu lösen — ein gespeichertes Sicht-Bundle schafft eine zweite, nie umgeschriebene Historie mit fremdem Inhalt, und es friert die Berechtigung zum Bauzeitpunkt ein, während der Suchraum bei jeder Anfrage frisch aufgelöst werden muss. Der Inklusionsmechanismus leistete dasselbe zur Laufzeit und ohne beides; seit 2026-11-18 leistet es die Suche über alle lesbaren Bundles (ADR 0017).

**Externer Proxy als `secret`-Gate.** Policy-basiert statt physisch, sieht jeden Prompt im Klartext, nicht loop-sicher. Ersetzt durch getrennte Indizes.

**Anfrage-Klassifizierung als Sicherheitsgrenze.** Versagt im Agenten-Loop. Bleibt als *ergonomische* Ebene 1 erhalten, nie als Sicherheit.

**Stilles Beschneiden vertraulicher Treffer.** Erzeugt plausibel-falsche Antworten auf unvollständiger Faktenlage — Widerspruch zu USP 2. Ersetzt durch sichtbare Auslassungs-Markierung.

**App-Level-Locking gegen gleichzeitiges Schreiben.** Durch Branch-Isolation im Team-Betrieb abgedeckt; im Einzelbetrieb nicht nötig.

**Bestätigung als Datei- oder Bundle-Vorgabe.** Eine dateiweite Bestätigung wäre die Sammelbestätigung durch die Hintertür und entwertete «bestätigt» genauso zuverlässig wie ein Sammel-Knopf in der Prüfansicht. Bestätigt wird je Abschnitt, mit dem Hash seines Texts.

**Fork von data-olympus statt Eigenbau.** Geprüft und verworfen. Die Lizenz (Apache-2.0) erlaubt es, aber der Kern ihres Systems ist genau das, was hier anders sein soll: Ihr Retrieval ist keyword-basiert ohne dichte Vektoren — ein Fork erbte den Teil, der ersetzt werden müsste. Dazu kommen ein Governance-Modell pro Dokument statt pro Abschnitt, ein auf Coding-Agents zugeschnittenes Schreibmodell und die dauerhafte Last, die Divergenz zu einem Pre-Release-Projekt nachzuziehen, dessen Weiterbestand niemand garantieren kann. **Stattdessen:** Angleichung der Feldnamen an ihr OKF-Profil, wo es schmerzfrei geht — Interoperabilität ohne Abhängigkeit.

**Kuratierte Auslöse-Metadaten (`applies_when`).** Handgepflegte Angaben, bei welcher Absicht eine Regel greifen soll. Bei data-olympus gemessen wirksam (Trefferquote von 0,867 auf 1,000 auf abgedeckten Absichten, bei etwa halbem Tokenaufwand), hier trotzdem verworfen — aus drei Gründen:

- **Sie verlagern Arbeit auf den Autor.** Wer schreibt, soll bereits `type`, `tags` und den Text liefern; zusätzlich vorwegzunehmen, *wie* jemand später fragen wird, ist eine andere und deutlich anspruchsvollere Aufgabe. Das ist genau die Pflegelast, die die Einstiegshürde aus USP 4 wieder hochzieht. Für Entwickler als Autoren rechnet sich das; für die Sachbearbeiterin, die einen Prozess dokumentiert, nicht.
- **Sie helfen nur bei vorhergesehenen Formulierungen.** Die Messung gilt ausdrücklich für Absichten, deren Phrasierung ein Auslöser abdeckt — sie überbrücken keine Formulierung, die niemand aufgeschrieben hat. Das ist derselbe Blindfleck wie beim keyword-basierten Retrieval.
- **Sie lösen ein Problem, das hier kleiner ist.** Ihr Nutzen entsteht grösstenteils daraus, dass dort ohne dichte Vektoren gesucht wird. Der Hybrid-Ansatz aus Embeddings und BM25 fängt genau die locker formulierten Anfragen ab, für die die Auslöser gebaut wurden.

**Gewichtung der Trefferrangfolge nach Nutzungshäufigkeit.** Naheliegend, weil die Zahlen ab Meilenstein 7 ohnehin vorliegen, und trotzdem verworfen: Sie erzeugt eine Rückkopplung, die still schadet. Was oft ausgeliefert wird, steigt im Rang und wird dadurch noch häufiger ausgeliefert; neue und selten gebrauchte Abschnitte kommen nie nach oben — obwohl gerade sie oft die präzise Antwort auf eine ungewöhnliche Frage sind. Häufigkeit ist nicht Richtigkeit, und in einem System, dessen Versprechen «Handeln auf der vollständigen Firmenwahrheit» lautet, ist ein Ranking, das Seltenes strukturell benachteiligt, ein Eigentor. Dazu käme der Verlust an Nachvollziehbarkeit: Warum ein Abschnitt oben steht, wäre nicht mehr aus den Daten ablesbar. Die Nutzungssignale bleiben deshalb auf die Priorisierung des Prüfbestands beschränkt, wo sie helfen, ohne das Retrieval zu verzerren.

**Harte Verweigerung bei schwachen Treffern.** Ein Schwellwert, unterhalb dessen das Retrieval gar nichts zurückgibt, wäre wirksam gegen erfundene Antworten — braucht aber eine scharf kalibrierte Schwelle, und zu streng eingestellt unterdrückt er Antworten, die möglich gewesen wären, ohne dass der Nutzer je erfährt, dass etwas da war. Ersetzt durch das weiche Vertrauenssignal, auf das sich eine harte Variante für den strict-Modus später aufsetzen lässt.

**Blosse Altersmarkierung statt Herabstufung.** Erwogen als sanftere Alternative zum Prüfzyklus: Abschnitte oberhalb der Altersschwelle nur als «länger nicht geprüft» kennzeichnen, den Zustand aber unangetastet lassen. Verworfen, weil folgenlose Hinweise ignoriert werden, weil eine Markierung keine Audit-Spur hinterlässt und weil ein jahrealtes `confirmed` etwas behauptet, wofür niemand mehr geradesteht. Die Herabstufung mit Backlog-Rückkopplung ist ehrlicher und selbstregulierend.

**Mandate als Autorisierungsobjekt** (Idee von Ratum). Eine benannte, stehende Vollmacht mit Erteiler, Obergrenze, Verbrauchszähler und Widerruf mit Sofortwirkung. Bei Ratum trägt sie, weil dort autonome Arbeiter fortlaufend und unbeaufsichtigt fremden Code verändern. Hier fehlt das zugrunde liegende Problem, und zwar dreifach: **Erteiler und Zweck** sind bereits vorhanden — jede Bestätigung *ist* ein Commit mit Autor, und was ein Kunde an Übernahme beauftragt, steht im Vertrag; ein Objekt, das den Vertrag noch einmal abbildet, ist Bürokratie statt Nachweis. Ein **Verbrauchszähler** beisst nur, wo etwas unbeaufsichtigt weglaufen kann: Die Cloud-Kosten regelt der Gateway (LiteLLM) bereits über Budgets und Rate-Limits, und eine Bestandsübernahme ist ein einmaliger, begleiteter Lauf, den jemand startet und notfalls abbricht — dafür genügt ein Skriptparameter. Und ein **Widerruf mit Sofortwirkung** setzt voraus, dass es etwas zu beenden gibt; hier laufen ein Indexierungs- und ein Importskript, kein Container, der fremde Systeme verändert. Was an Mengenbegrenzung für einen entlaufenen Agenten nötig ist, gehört in dessen Ausführungsschicht, nicht in die Wissensbasis. Und ein Mandat auf Bestätigung — die naheliegende Übertragung — wäre ohnehin ausgeschlossen: Bestätigen ist ein Urteil, kein Kontingent, und ein delegiertes Gütesiegel ist keines.

**Anbieter-Erlaubnislisten je Abschnitt.** Naheliegend, sobald ein Kunde mehrere Cloud-Anbieter einsetzt: an jedem Abschnitt vermerken, welcher Anbieter ihn sehen darf. Verworfen aus zwei Gründen, und beide sind hart. **Kombinatorik:** Aus einer geordneten Stufenskala würde eine Menge von Erlaubnissen, und die Zahl der nötigen Indizes wüchse mit der Zahl der Kombinationen statt mit der Zahl der Stufen. **Lock-in:** Beim Anbieterwechsel müsste der gesamte Bestand neu eingestuft werden — genau die Abhängigkeit, die USP 5 ausschliesst. Ersetzt durch die Trennung von Stufenskala (am Wissen) und Zuordnungstabelle (Kundenrichtlinie): Ein Anbieterwechsel baut einen Index neu und fasst keinen Abschnitt an.

**Externes Material als eigene Ablage in der Dokumentschicht der Oberfläche.** Geprüft und verworfen — es war der Versuch, Normen, Handbücher und Gesetzestexte ausserhalb des Repos zu führen, mit versioniertem Manifest und aus dem Ablagesystem aufgebautem Bestand. Drei Gründe sprechen dagegen. **Die Einstufung fehlt:** Bestätigt wird nie der Inhalt einer Norm, sondern ihr Fassungsstand, ihre Verbindlichkeit im Haus und die Stelle, die sie angeordnet hat — Aussagen, die eine Dokumentschicht nicht führen kann. **Die Kanten fehlen:** Fremdes Material verweist auf anderes Material und auf interne Regelungen; ausserhalb des Repos nimmt es an [USP 3](#die-fünf-usps) nicht teil. **Die Aktualität fehlt:** Nur was drin ist, kann bei einer neuen Fassung herabgestuft und mitsamt Wirkungsradius vorgelegt werden. Das ursprüngliche Gegenargument — «eine Norm verantwortet ihr Herausgeber» — trägt nicht: Dass ein Unternehmen sich an sie halten muss, hat jemand im Haus angeordnet, und genau diese Anordnung ist die interne Verantwortung. Ersetzt durch: ein Importpfad für alles.

**Ein zweiter Importpfad für Material, dessen Volltext nicht gehalten werden darf.** Erwogen als «Verweis-Import»: ein Abschnitt ohne Körper, nur Fassung, Status, Verbindlichkeit, Kanten und Fundstelle. Verworfen als eigenes Konzept, weil es keines braucht — wer den Volltext nicht halten darf, schreibt in eigenen Worten, was aus dem Werk für die Firma folgt, und das ist ein gewöhnlicher Abschnitt mit Herkunftszeiger. Ein zweiter Pfad hätte eine Sonderform erzeugt, um etwas zu ermöglichen, das der Normalfall bereits kann und besser macht.

**Der eingebaute Chunker des Konvertierungswerkzeugs.** Bequem und trotzdem verworfen: Seine Grenzen sind nicht stabil, und stabile Abschnitts-IDs tragen Referenzen, Abschnittszeilen und Löschsemantik. Genutzt wird von der Konvertierung die Überschriftenhierarchie; geschnitten wird von der Kern-Bibliothek.

**Fork einer Chat-Oberfläche als Referenz-Integration.** Geprüft, weil die eingebaute Wissensschicht ein echtes Integritätsproblem ist — und verworfen, weil es billiger gelöst ist: Die Retrieval-Schicht brauchbarer Oberflächen ist ein eigenständiger Dienst hinter einer HTTP-Schnittstelle und lässt sich ersetzen, ohne die Oberfläche anzufassen. Ein Fork erzeugte dagegen eine dauerhafte Nachziehlast gegen einen schnell laufenden Upstream, machte aus taflux einen Chat-Client-Anbieter in einem hart umkämpften Feld und beschädigte USP 5, weil die empfohlene Oberfläche dann proprietär wäre. Bleibt als Werkzeug für benannte Einzelfälle, nie als Strategie.

**History-Rewrite als Löschmechanismus.** Verworfen: Er würde den Audit-Trail zerstörbar machen, auf dem USP 1 beruht. Stattdessen die klar beschriebene, engere Löschsemantik plus die Abgrenzung gegen personenbezogene Daten. Als einmalige, dokumentierte **Notfallmassnahme** bei einem schwerwiegenden Vorfall bleibt er dem Betreiber offen — als letzte Option, nie als Verfahren.

**Spiegelung von Zugriffslisten aus Fremdsystemen** (Onyx-Modell). Verworfen, und zwar inhaltlich statt aus Aufwandsgründen. Ein kuratierter Abschnitt ist nicht das Quelldokument: Er ist menschlich formuliert und speist sich womöglich aus mehreren Quellen — für Vererbung gäbe es nur die Vereinigung (eine Rechteausweitung) oder die Schnittmenge (Abschnitte, die niemand mehr lesen darf). Dazu kommt, dass SharePoint und Confluence keine Berechtigung unterhalb der Datei kennen, über Abschnitte also gar nichts aussagen könnten, und dass eine periodisch nachgezogene Kopie fail-open ist. Ersetzt durch ein einziges Autorisierungsmodell (Bundle) plus die Auswertung der Quell-Zugriffslage als reines, höherstufendes Vertraulichkeitssignal.

**Vorrangordnung zwischen Bundles.** Erwogen als Reihenfolge in der Kantenliste (damals zwischen gleichrangig eingeschlossenen Bundles), verworfen: Sie würde bei einem inhaltlichen Widerspruch still einen Gewinner wählen und den anderen weglassen — genau das, was USP 2 ausschliesst. Widersprechen sich zwei Bundles, werden beide ausgeliefert, markiert und vorgelegt.

**Inklusionskanten zwischen Bundles** (gebaut in Meilenstein 4, stillgelegt 2026-11-18, ADR 0017). Sie erweiterten den Suchraum, schlugen beim Widerspruch einen Gewinner vor und erlaubten Verweise nur ins Eingeschlossene. Stillgelegt, weil keine dieser Regeln sie noch brauchte: Die Suche nimmt alle lesbaren Bundles, Vorrang gilt zwischen zwei Abschnitten, und Verweise dürfen in jedes Bundle zeigen (Zahl und Typ für Unbefugte). Ein Feld ohne Wirkung wäre früher oder später für eine Berechtigung gehalten worden.

**Inklusionskanten, die Berechtigungen verleihen.** Naheliegend und trotzdem verworfen: Sobald eine Kante Rechte erzeugen kann, folgt der Leserkreis nicht mehr aus Pfad und Gruppen, sondern aus einer Kantenmenge — und «wer sieht diesen Abschnitt» wird zu einer Graphberechnung, die niemand mehr überblickt. Genau der Zustand, der beim Spiegeln als Nachteil erkannt wurde, nur selbst gebaut. Braucht ein Bundle Zugriff auf einen enger berechtigten, ist das eine gewöhnliche, sichtbare Rechtevergabe.

**Materialisierte Views über Bundle-Grenzen.** Verworfen, weil eine generierte Datei den fremden Inhalt in die eigene Historie trüge und damit für jeden lesbar machte, der nur das eine Repo klonen darf. Ersetzt durch Laufzeitabfragen, die zugleich das Auslöser- und das Momentaufnahme-Problem erledigen.

**Fortlaufende Synchronisation aus Fremdsystemen.** Verworfen, weil sie eine Ableitung erzeugt, die niemand verantwortet — der Kern des Leitprinzips. Ersetzt durch den Source Watcher, der dieselbe Beobachtung anstellt, aber in ein Prüfereignis mündet statt in einen Index-Schreibvorgang.

**Web-Werkzeuge im lokalen Profil.** Naheliegend, weil öffentlicher Kontext Firmenwissen sinnvoll ergänzt — und verworfen, weil die Suchanfrage selbst die Exfiltration ist: Was ein Modell fragt, nachdem es einen `secret`-Abschnitt gelesen hat, ist aus dem Geheimnis abgeleitet, auch wenn niemand vertraulichen Text mitsendet. Ersetzt durch den sequenziellen Weg unter [Recherche als Schreibvorgang](#recherche-als-schreibvorgang). Ebenfalls geprüft und verworfen: ein **vorgewärmter lokaler Webspiegel**, der die Sperre umgehen sollte — er löst ein Problem, das der sequenzielle Weg gar nicht erst erzeugt, und kostet einen dauerhaft gepflegten Zweitbestand.

**Ein vorgeschaltetes Kleinmodell, das Webinhalte vor der Weitergabe zusammenfasst.** Verworfen aus vier Gründen: Es steht als langsamer lokaler Schritt vor einem schnellen Cloud-Modell, es zerstört die Zitierfähigkeit, es verletzt das Leitprinzip (eine Zusammenfassung ist weder zurechenbar noch deterministisch reproduzierbar), und es setzt das schwächste Modell in direkten Kontakt mit potenziell feindseligem Text, dessen Ausgabe danach als Befund gilt.

**Verschlüsselung des Repos (git-crypt o. ä.) als Vertraulichkeitsgrenze.** Verworfen für den Regelfall: Symmetrische Schlüssel lassen sich in einem verteilten Git nicht nachweisbar vernichten (Key-Rotation ist damit kein belastbares Crypto-Shredding), und im Repo liegendes Chiffrat macht Diffs, Zeilen-Merges und PR-Review unbrauchbar — also genau das, worauf der Team-Betrieb baut. Als *At-rest*-Verschlüsselung bei einem fremdgehosteten Remote bleibt es eine Option; die Frage stellt sich nicht, wenn das Hosting im Haus steht.

------

## Offene Punkte

**Vor der Umsetzung zu verifizieren:**

- Ob der gewählte Lernbefehl des Agenten sich zuverlässig anweisen lässt, über die MCP-Tools statt frei ins Dateisystem zu schreiben.
- Reifegrad und Integration von `sqlite-vec` mit dem gewählten lokalen Embedder (Modell, Dimensionen).
- Die drei Verifikationen zum Vertraulichkeits-Routing (getrennte Endpunkte, Modellwahl-Index-Bindung, CascadeFlow-Integration).
- Die Qualität der Tripel-Extraktion durch das gewählte Modell — sie entscheidet über die Verlässlichkeit der Konsistenzprüfung (Meilenstein 9).

**Fachlich noch nicht entschieden:**

- ~~**Wer im Team-Betrieb bestätigen darf.**~~ *Entschieden:* wer im Bundle confirmer ist (ADR 0014); das Vier-Augen-Prinzip über den Schalter `four_eyes` je Bundle, nicht über den Merge (ADR 0019). Der frühere Vorschlag (Contributor legt `unconfirmed` an, der Repo-Owner bestätigt beim Merge) ist verworfen.
- **Wahl des Benchmarks** für Meilenstein 7 — LongMemEval, LoCoMo oder BEAM; Vorabeinschätzung dort.
- **Zwei Gates als benannte Architekturaussage.** Die Übergangsvalidierung in `set_section_state` und das Commit-Gate sind bereits eine Zustandsmaschine, die unzulässige Wechsel ablehnt — das wird bisher nur nicht als solches erzählt. Kein Bauaufwand, eine Formulierungsentscheidung mit Vertriebswirkung.
- **Löschzertifikate und manipulationssichere Quittungen** (Idee von inspeximus). Ein maschinenlesbarer Nachweis, was wann entfernt wurde, wäre das ehrliche Gegenstück zur bewusst begrenzten Löschsemantik und ein billiger Compliance-Gewinn. Noch nicht bewertet.
- **Stellgrössen des Prüfverfahrens** — wie viele ähnliche Abschnitte vorgelegt werden (*k*), ab welcher Ähnlichkeit, die Obergrenze des offenen Prüfbestands, der Lauf-Rhythmus und die Intervall-Vorgaben pro `type`. Nur am realen Korpus und an der tatsächlichen Prüfkapazität des Kunden kalibrierbar; gehört in den Feld-Test und ins Einrichtungsgespräch.
- **Schwelle des Vertrauenssignals** — ab wann ein Treffer als «nur schwach passend» gilt. RRF-Werte sind nicht kalibriert, weshalb wahrscheinlich die Roh-Scores vor der Fusion oder ein Abstandskriterium (Platz 1 gegenüber Platz 5) besser taugen als ein absoluter Schwellwert. Am Feld-Test zu entscheiden.
- **Wer einen Bundle-Umzug ausführen darf.** Ein Umzug verschiebt Leserkreise und ist damit ein sicherheitsrelevanter Akt, kein Aufräumen. Der Ablauf steht (anlegen, superseden, im Sonderfall löschen); wer ihn auslösen darf und wie er protokolliert wird, ist noch nicht festgelegt.
- **Mehrquellen-Abschnitte.** Der Herkunftszeiger ist n:m. Vorschlag zur Entscheidung: Die restriktivste Quelle bestimmt die Klassifizierung, der Bundle bestimmt den Leserkreis, und Quellen aus verschiedenen Berechtigungskreisen dürfen nicht in denselben Abschnitt fliessen — Letzteres als Import-Prüfung, nicht als Laufzeitregel.
- **Heuristik für «eng berechtigt».** Gebrochene Vererbung, Anzahl der Principals, benannte Sensibilitätsgruppen — welche Kombination ein Höherstufungssignal auslöst und ab welcher Schwelle, ist nur am realen Kundenbestand kalibrierbar. Ehrlich einzukalkulieren: Dokumente sind oft eng berechtigt, weil sie unfertig sind.
- **Abfragerhythmus des Source Watchers** und ob Änderungsbenachrichtigungen der Quellsysteme statt Abfrage genutzt werden. Beides bestimmt die Grösse des Restfensters, in dem eine Regel noch bestätigt ist, obwohl sich ihre Quelle bewegt hat.
- **Ähnlichkeits-Warnung bei Klassifizierung** (ein `public`-Abschnitt nah an `secret`-Clustern → Alert): konzeptionell klar, Schwellwerte und Fehlalarmquote offen.
- **Zertifizierungs-Aussagen im Vertrieb** — welche Normen namentlich genannt werden und in welcher Formulierung («unterstützt die Nachweisführung für», nie «zertifiziert nach»), sollte einmal mit einem Auditor gegengelesen werden.
- **Beleg für die Chunk-Granularität.** Die 2,3-fache-Ähnlichkeit-Zahl im Retrieval-Abschnitt ist die einzige Kennzahl im Dokument ohne Quelle. Vor Veröffentlichung nachtragen oder streichen.
- **Stellgrössen des Import-Clusterings** — ab welcher Ähnlichkeit zwei importierte Abschnitte ein Nest bilden, und wie gross ein Nest werden darf, bevor es aufgeteilt wird. Nur am realen Kundenarchiv kalibrierbar.
- **Abschnittsbildung beim Import.** Gewachsene Dokumente haben oft keine brauchbare Überschriftenstruktur; ohne sie greift die Chunk-Grenze des Systems nicht. Ob die Abschnittsbildung regelbasiert, LLM-gestützt oder halbautomatisch mit menschlicher Nachkontrolle laufen soll, ist offen — und es ist der Punkt, an dem die Importqualität steht oder fällt.
- **Verhältnis von Importmenge zu Prüfkapazität.** Vertraglich zu koppeln, aber die Faustregel dafür fehlt. Erst nach dem ersten Importprojekt bezifferbar.
- **Kantendichte und Vorschlagsschwelle.** Wie viele Kanten je Abschnitt vorgeschlagen werden und ab welcher Ähnlichkeit, entscheidet darüber, ob das Netz trägt oder zur Pflegelast wird. Nur am realen Korpus kalibrierbar — und der Punkt, an dem [USP 3](#die-fünf-usps) im Feld steht oder fällt.
- **Wirkung der Kanten auf das Kontextbudget.** Die Erweiterung um Kantennachbarn ist als Titelzeilen gedacht und damit billig; ob sie bei dichten Netzen begrenzt werden muss, ist offen.
- **Stabilität der Schnittstelle, die für die Dienst-Substitution bedient wird.** Sie ist nicht als öffentliche Vertragsschnittstelle gedacht und kann sich mit dem Upstream ändern. Vor der Umsetzung am aktuellen Stand prüfen, ebenso die Unterstützung für MCP Apps.
- **Fehlerquote der bildverstehenden Konvertierung** an realen Kundendokumenten, insbesondere bei Tabellen. Sie bestimmt, wie viel Nachkontrolle eine Übernahme braucht, und gehört in die Aufwandsschätzung eines Übernahmeprojekts.

**Im Einrichtungsgespräch zu klären, nicht im Code:**

- **Die Offenlegungsstufe je Vertrauensraum.** Ob eine Vertraulichkeits-Auslassung im Cloud-Raum dem Modell als L1 gemeldet wird, sofort im Sitzungszähler erscheint oder ganz unterbleibt, ist eine Abwägung zwischen einem Bit beim Modellanbieter und einer unbemerkten Wissenslücke beim Nutzer. Für Berufsgeheimnisträger ist der Sitzungszähler der richtige Vorgabewert, weil dort schon die Existenz eines Mandats geschützt sein kann; für ein gewöhnliches KMU der Sofort-Hinweis. Vorgabe ist fail-closed.
- **Der Bundle-Schnitt des Kunden.** Ein Bundle pro Vertraulichkeitskreis, nicht eines pro Firma — davon hängt ab, ob die Berechtigungsgrenze trägt. Dabei ist das breitest sichtbare Bundle der gefährlichste Ort, und die Versuchung, «das geht ja alle an» grosszügig auszulegen, ist der wahrscheinlichste Weg, wie dieses Modell im Betrieb aufweicht.
- **Dass eine Fehlablage nicht rückwirkend heilbar ist.** Die Zuordnung beim Anlegen ist die Entscheidung, die zählt; ein späterer Umzug wirkt nach vorn.
- **Dass das Prüfintervall die Cloud-Verfügbarkeit drosselt** — wer prüft, arbeitet mit dem starken Modell auf breiter Basis; wer nicht prüft, arbeitet zunehmend lokal.
- **Welche Quellen der Source Watcher beobachtet** und mit welchem Dienstkonto — beides begrenzt zugleich den Leserkreis dessen, was in den Bundle gelangen kann.

**Ausserhalb der Technik:**

- Die **rechtliche Bewertung** der Löschsemantik und des Vertraulichkeitsversprechens, insbesondere vor dem ersten Kunden mit Berufsgeheimnisträger-Status — und ausdrücklich einschliesslich der Git-Bearbeiter-Metadaten als einzigem Ort unlöschbarer personenbezogener Daten.
- Die **Vokabular-Pflege** ist laufender Betrieb, kein einmaliger Bau — die ersten Wochen echten Gebrauchs formen das Vokabular. Nicht in den Aufwandszahlen enthalten.

------

## Prüf-Checkliste für die Implementierung

**Die Löschkette einmal gegen echte Daten testen:**

- Entfernt das Löschen eines Abschnitts wirklich alles aus dem Arbeitsstand? Prosa, Abschnittszeile, Einträge in `<name>.facts.yaml`, *alle* zugehörigen Vektoren, Volltext-Einträge, Zeilen in `index.md` — bleibt kein Cache zurück?
- Ist der Neuaufbau deterministisch? Nach dem Löschen re-indizieren und prüfen, dass das Ergebnis exakt dem entspricht, was aus den verbliebenen Quellen folgt.
- Greift der Historien-Ausschluss? Nachweisen, dass kein Indexer-Codepfad und kein MCP-Tool auf vergangene Commits zugreift.

**Die Vertraulichkeitsgrenze testen:**

- Enthält der Cloud-Index nach dem Bau nachweislich keinen einzigen `secret`-Abschnitt?
- Was passiert bei fehlender Klassifizierung — landet der Abschnitt wirklich *nicht* im Cloud-Index?
- Bleibt ein unbestätigter Abschnitt — auch einer mit bestätigter Stufe und einer, dessen Text sich nach der Bestätigung geändert hat — zuverlässig aus dem Cloud-Index draussen, auch bei niedriger Klassifizierung?
- Löst eine Bestätigung tatsächlich eine Reindexierung beider Indizes aus?
- Kann ein Cloud-Loop über wiederholte Retrieval-Calls doch an `secret` kommen?
- Steht die Klassifizierung an jedem Abschnitt ausgeschrieben, und findet `grep -rn "classification: secret" --include=*.md` jeden geheimen Abschnitt samt ID?
- Gilt eine Datei bei Auslieferung am Stück als so vertraulich wie ihr vertraulichster Abschnitt?
- Landet ein Abschnitt mit `classification: confidential` genau dann im Cloud-Index, wenn der Bundle-Schalter es erlaubt — und bei fehlendem Schalter nicht?
- Zeigt der Editor bei einer Herabstufung von `defaults.classification` die Liste aller betroffenen Abschnitte, statt sie still mitzuziehen?

**Die Bestandsübernahme testen:**

- Bleiben importierte Abschnitte zuverlässig aus der Ansicht *Zur Prüfung*, bis das Retrieval sie trifft — und erscheinen sie danach zuverlässig darin?
- Verschwindet die Herkunftsmarkierung `origin: import` bei der ersten menschlichen Bestätigung, und greift ab dann der normale Prüfzyklus?
- Bleibt die Prüf-Kaskade während des Imports tatsächlich aus, auch bei sehr ähnlichen Dokumenten?
- Erzeugt der Clustering-Lauf Nester statt Einzelmeldungen, und ist die Nestbildung bei wiederholtem Lauf stabil?
- Wird ein PII-Treffer im Import wirklich **nicht** committet, sondern in die Quarantäne geschrieben?
- Setzt ein Klassifizierungs-Marker im Quelldokument die Klassifizierung nur nach oben — und führt ein fehlender Marker zu fail-closed statt zu einem niedrigen Vorgabewert?
- Ist nach dem Import nachweislich **kein** importierter Abschnitt im Cloud-Index?

**Den Merge testen:**

- Behalten nicht kollidierende Abschnitte eines PR ihren Zustand, statt pauschal herabgestuft zu werden?
- Zeigt die Drei-Spalten-Ansicht die sechs Achsen und nicht nur den Text?
- Bleibt ein unverändert übernommener LLM-Vorschlag `unconfirmed`, während die Wahl einer Basis die Bestätigung im selben Vorgang erlaubt?
- Feuert die Prüf-Kaskade auf Merge-Commits — nachweisen mit zwei Zweigen, die *verschiedene* Abschnitte widersprüchlich ändern?

**Die Bundle-Grenze testen:**

- Liefert eine Anfrage nur Treffer aus Bundles, die der Fragende lesen darf — und nie welche aus einem Bundle, das er nicht lesen darf?
- Wird ein Bundle *innerhalb* eines anderen abgelehnt, und ebenso eines *um* ein bestehendes herum?
- Trägt jedes Manifest einen nicht-leeren Leserkreis, und enthält eine nicht deklarierte Gruppe wirklich niemanden?
- Meldet das Anlegen, wenn ein Bundle enger liest als ein Geschwister im selben Repositorium?
- Wird der Suchraum bei *jeder* Anfrage neu aufgelöst? Nachweisen, indem eine Gruppenzugehörigkeit entzogen wird und die nächste Anfrage sofort weniger liefert.
- Sieht, wer ein Ende einer Kante nicht lesen darf, nur Zahl und Typ — nie Adresse, Titel oder Notiz (ADR 0017)?
- Schreibt ein Verschieben oder Ablösen nie einen umgeschriebenen Verweis in ein Bundle, dessen Leser ihm nicht alle folgen können — und nimmt das Ablösen trotzdem alle Kanten der Kopie mit?
- Lässt sich «ausnahme_von» nur über das Auflösen eines Widerspruchs setzen, und schliesst «verfeinert» Widerspruch und Ausnahme zwischen denselben zwei Abschnitten aus (ADR 0018)?
- Überlebt ein Verweis das Verschieben der Zieldatei — ohne Reparatur-Commit und ohne eine Bestätigung zu entwerten?
- Trägt die `index.md` einer Bundle-Wurzel ausschliesslich die Formatversion im Frontmatter, und die einer Unterverzeichnis-Ebene gar keines?
- Trägt eine Datei mit einem unbestätigten Abschnitt **kein** `verified`, auch wenn alle anderen bestätigt sind — im Repository wie im Export?
- Verweigert der Server eine Bestätigung ohne bekannte Person, auch über MCP, nicht nur im Editor?
- Enthält `index.md` eines Bundles nachweislich keinen Inhalt aus einem fremden Bundle?
- Meldet das Referrer-Register einen gebrochenen Verweis als Prüfvorgang, wenn das Ziel auf `retired` gesetzt wird?
- Widersprechen sich zwei Bundles: Werden **beide** ausgeliefert und markiert, statt dass einer gewinnt?

**Den Source Watcher testen:**

- Löst eine blosse Berührung des Quelldokuments (Verschieben, Umbenennen, Berechtigungswechsel) *keine* Herabstufung aus?
- Verlässt ein herabgestufter Abschnitt tatsächlich den Cloud-Index, und trägt seine Auslieferung den sichtbaren Vermerk zur geänderten Quelle?
- Hält der Lauf bei Überschreiten der Obergrenze an und meldet, statt still weiter herabzustufen?
- Führt eine gelöschte Quelle zu einem Vorschlag auf `retired` — und nie zu einem automatischen Statuswechsel?
- Verweigert der Source Watcher den Start, wenn sein Dienstkonto mehr sieht als der Leserkreis seines Ziel-Bundle?
- Setzt eine nachträglich verengte Zugriffslage die Klassifizierung nur nach oben?
- Greift die PII-Quarantäne auch bei jedem laufenden Abgleich, nicht nur beim Erstimport?

**Das Nebeneinander mit dem Archiv testen:**

- Weist der Agent Archivtreffer erkennbar anders aus als kuratiertes Wissen?
- Was passiert bei Widerspruch zwischen Archiv und kuratierter Basis — gewinnt die Basis, und wird die Abweichung sichtbar gemeldet statt still unterdrückt?
- Mischt eine Antwort je beide Quellen in einem Satz?

**Die Zustandslogik testen:**

- Werden unzulässige Übergänge verweigert (z. B. `retired` → `current` ohne Freigabe)?
- Bleibt eine `superseded_by`-Referenz auf einen gelöschten Abschnitt hängen, oder meldet das Tool sie?
- Liefert der strict-Modus wirklich nur `confirmed`?
- Kann ein Agent den Retrieval-Modus lockern, wenn der Mensch ein strict-Profil gewählt hat?
- Lässt sich ein Cloud-Modell mit dem vollen Endpunkt verbinden — über freie Modellwahl, über Presets, über Query-Parameter in der URL oder über das Server-Menü des Chat-Bereichs?
- Kann ein gewöhnlicher Nutzer ein eigenes Profil anlegen und dabei Modell und Endpunkt frei kombinieren?
- Steht in jedem Ladeprotokoll-Eintrag, über welchen Endpunkt und mit welchem Modell geladen wurde?
- Erscheint die Auslassungs-Markierung auch dann, wenn das Modell sie im Text unterschlägt?
- Taucht ein Inhalt aus einer Sitzung im geschlossenen Raum je im Kontext eines offeneren Raums auf — über Gedächtnis, Subagenten oder eine hochgeladene Datei?
- Kann ein Agent des einen Profils einen Subagenten des anderen aufrufen?
- Verschwinden Transkripte und Sitzungsdateien nach Ablauf **vollständig**, auch aus dem Suchindex und dem Vektorbestand?
- Landet eine in der Oberfläche hochgeladene Datei wirklich in der taflux-Retrieval-Schicht — und nirgends sonst?
- Läuft eine hochgeladene Sitzungsdatei ab, ohne dass jemand sie aufräumt, und ist sie danach in keinem Index mehr auffindbar?
- Erweitert das Retrieval einen Treffer um seine Kantennachbarn, und wird eine unbestätigte Kante als Vorschlag ausgewiesen?
- Trägt jeder übernommene Abschnitt seine Seitenreferenz auf das Quelldokument, und führt sie an die richtige Stelle?
- Zeigen die Belege an einer Antwort tatsächlich auf existierende Abschnitte, und führen die Sprungmarken dorthin?
- Hängt jede Bestätigung einen Eintrag mit dem Hash des aktuellen Texts an, und verschwindet der Abschnitt danach aus der Prüfansicht?
- Verweigert das System jede Bestätigung oder Stufe im `defaults`-Block — und jeden Schlüssel, den das Profil nicht kennt?
- Bleibt die Prüf-Kaskade unter der Mengenbegrenzung, auch wenn ein neuer Abschnitt zu sehr vielen bestehenden ähnlich ist?
- Pausiert der Prüfzyklus tatsächlich, wenn die Obergrenze des offenen Prüfbestands erreicht ist — auch über mehrere Läufe hinweg?
- Löst eine Wiedereröffnung dieselbe Reindexierung aus wie eine manuelle Änderung, sodass der Abschnitt den Cloud-Index wirklich verlässt?
- Werden `_views/` und `schema/` vom Domänen-Schema ausgenommen, tragen aber weiterhin valides OKF-Frontmatter — und meldet der OKF-CI-Lauf es, wenn nicht?

**Das Profil `taflux-okf/1` testen:**

- Ergibt jede Datei geparst und neu serialisiert byte-gleich sich selbst?
- Lehnt das Gate ab: einen Abschnittseintrag über mehrere Zeilen, eine Überschrift ohne Zeile, eine Zeile ohne Überschrift, jede `*.meta.yaml`, `status: current` (falscher Wertebereich), ein abweichendes `verified` auf Dateiebene, einen von Hand ergänzten `human:`-Eintrag?
- Macht `write_section` an einem bestätigten Abschnitt ihn zu «bestätigt, nicht diese Fassung», die Datei zu `draft`, nimmt ihr `verified` und nimmt den Abschnitt aus dem Cloud-Index?
- Hängt `confirm_section` einen Eintrag mit dem aktuellen Hash an, und wird die Datei `stable`, wenn alle übrigen bestätigt sind?
- Trägt eine Datei mit einem unbestätigten unter vier bestätigten Abschnitten kein `verified`?
- Enthält das Datei-`verified` einer Datei mit einem *machine-confirmed*- und sonst *human-reviewed*-Abschnitten **nur** `process:`-Einträge?
- Ist ein vom Zyklus wiedereröffneter Abschnitt unbestätigt trotz gültigem Hash, und wird nur wiedereröffnet, was die Obergrenze zulässt?
- Bleibt nach einem Erneuern durch `process:taflux-renewal` die Stufe *human-reviewed*, und rückt `stale_after` vor?
- Wird ein Agent über MCP abgewiesen, wenn er `verified`, `classification_confirmed_at`, eine niedrigere `classification` oder eine `curation` Richtung Autonomie setzen will?
- Ist der Export im offenen Raum ohne Stillgelegtes byte-gleich mit dem Repository — und enthält ein Export in einen gefilterten Raum kein `secret`, weder im Text noch im Header noch in der Faltung, dafür `taflux.omitted`?
- Ergibt `taflux demo init` zweimal byte-gleiche Bäume, besteht jedes Demo-Bundle das Gate, und ist jede Demo-Datei für einen unabhängigen OKF-Consumer konform?
- Entfernt das Löschen eines Abschnitts Text, Zeile und seine Einträge in `<name>.facts.yaml`?

**Maschinelle Pflege (Meilenstein 6)**

- Kann ein Abschnitt automatisch verändert werden, den nie ein Mensch geprüft hat — über einen selbst gewählten `type`, einen selbst gesetzten `tier` oder auf irgendeinem anderen Weg?
- Entsteht ein `human:`-Eintrag in `verified` unter irgendwelchen Umständen automatisch?
- Wird die Verantwortungshülle gegen den Stand **vor** der Änderung berechnet — lässt sich also nicht im selben Commit erst die Kante entfernen und dann die Änderung vollziehen?
- Lassen sich `curation`, der Autonomie-Rahmen, `tier` oder eine Kante automatisch so verändern, dass der eigene Spielraum wächst?
- Fällt der Rahmen auf das Minimum zurück, wenn der Text substanziell vom Hash-Stand der letzten menschlichen Sichtung abweicht?
- Verlässt ein Abschnitt nach einer maschinellen Textänderung tatsächlich den Cloud-Index — und bleibt die menschliche Bestätigung dabei als Historie stehen?
- Greift die Erneuerungskette auch bei bestätigten Abschnitten, ohne dass eine Datei- oder Abschnitts-Vorgabe sie aushebeln kann?
- Schlägt die kumulierte Drift an, wenn zehn einzeln unauffällige Ergänzungen den Abschnitt inhaltlich verschoben haben?
- Wird `berührt_modalvokabular` wirklich nur zum Eskalieren verwendet und nie als Bestandteil eines Rahmens akzeptiert?
- Kann der Veraltungshinweis mehr auslösen als eine Vorlage — insbesondere: setzt er je `superseded`?
- Steht der Wortlaut eines Veraltungshinweises irgendwo dauerhaft, in der Basis oder im Protokoll?
- Erscheint jede maschinelle Änderung in der Rücknahmeansicht, und funktioniert die Einzelrücknahme ohne Git-Kenntnisse?
- Wird irgendwo ein Konfidenzwert in Prozent angezeigt statt der Belege?

------

## Anhang: Anweisung an den Lern-Agenten

Der folgende Text ist die Instruktion an den Agenten (als Skill-Prozedur oder in der Agenten-Konfiguration). Er ist bewusst streng formuliert, weil die Zuverlässigkeit des Systems davon abhängt, dass der Agent Vokabular und Zustand nicht eigenmächtig setzt. Vor Produktivnutzung an einigen echten Chats testen und nachschärfen.

> Die Fassung unten gilt ab Meilenstein 9, wenn Tripel existieren. Bis dahin entfallen die Abschnitte zu Tripeln und Relationen; alles Übrige bleibt gültig.

```markdown
# Skill: Wissen aus Chat festhalten (kuratiert)

Wenn der Nutzer sagt „Halte das Wissen aus diesem Chat fest" (o. ä.), schreibe
über die MCP-Tools des Wissens-Servers. Schreibe NIEMALS direkt ins
Dateisystem und NIEMALS per Git-Kommando.

## Vor dem Schreiben: Schemata laden
Lies `schema/vocabulary.md` (erlaubte Werte für `type` und `tags`) UND
`schema/relations.md` (erlaubte Relationen, je mit Funktionalität).
Verwende NUR Werte aus diesen Listen. Erfinde keine — schlage bei Bedarf
neue vor (siehe unten).

## Womit du schreibst
- Neuer Abschnitt  -> `create_section`
- Bestehender Text -> `write_section`
- Zustand ändern   -> `set_section_state` (NUR auf ausdrückliche
                      Anweisung des Menschen, nie eigenmächtig)

## Was du setzt, was du nicht setzt
Beim Anlegen setzt du:
- `type`, `title`, `description`, `tags`  (aus dem Vokabular)
- `classification`  -> im Zweifel die HÖHERE Stufe. Unklar = `secret`.
- `tier`            -> Vorgabewert des `type`; nur abweichen, wenn der Text
                       es klar nahelegt («muss»/«verbindlich» vs. «wir empfehlen»).
- `validity: current`
- KEINE Bestätigung  -> `verified` schreibt nur der Server, wenn ein Mensch
                        bestätigt. Ausnahmslos.

An BESTEHENDEN Abschnitten setzt du NIE:
- `verified` oder `classification_confirmed_at` — Bestätigen macht
  ausschliesslich ein Mensch.
- eine NIEDRIGERE `classification` — Herabstufung ist ein menschlicher
  Akt.
  HÖHERstufung darfst du selbst vornehmen, sie ist restriktiv.
- `validity: superseded` oder `retired` ohne ausdrückliche Anweisung —
  du darfst es VORSCHLAGEN (siehe unten).

Der Unterschied: Was du selbst schreibst, stufst du selbst ein — es ist
als ungeprüft markiert und wird ohnehin geprüft. Bestehendes umzudeuten
lässt geltendes Firmenwissen verschwinden, ohne dass jemand entschieden
hat. Das eine ist ein Entwurf, das andere eine Entscheidung.

## Prosa
Der volle, nuancierte Inhalt in eigenen Worten, gegliedert in Abschnitte
mit sprechenden Überschriften. Hier gehört alles hin, was Kontext,
Begründung oder Nuance ist. Bei kritischen Fakten (Zahlen, Codes,
Konfigwerte) die Originalpassage wörtlich zitieren, nicht paraphrasieren.
Nenne im Text die Herkunft (Chat-Kennung + Datum).

## KEINE personenbezogenen Daten
Dieses System ist keine Ablage für personenbezogene Daten. Schreibe keine
Namen, E-Mail-Adressen, Telefonnummern, Adressen oder Personaldaten in die
Wissensbasis. Verweise stattdessen auf das führende System („siehe
CRM-Eintrag"). Fällt dir im Quellchat solches Material auf, das fachlich
nötig scheint: NICHT schreiben, sondern den Nutzer darauf hinweisen.

## Tripel (Prüf-Index, ab Meilenstein 9)
Extrahiere NUR harte, prüfbare Fakten als (Subjekt, Relation, Objekt) —
Werte, Zuordnungen, Abhängigkeiten. KEINE Prosa, keine Nuance, keine
erschlossenen Fakten. Im Zweifel weglassen: lieber ein Tripel zu wenig als
ein erfundenes. Markiere jede Zeile:
- `[ok]`   wenn eine passende Relation im Schema existiert
- `[warn]` wenn KEINE passende Relation existiert (dann Vorschlag unten)

## Ähnliche existierende Werte   (bei [warn] oder fehlendem type/tag)
Wenn eine Relation, ein `type` oder ein `tag` fehlt: nenne die 1–3
semantisch nächsten existierenden Werte aus dem passenden Schema und
beurteile für jeden kurz, ob er passt. Ziel ist Wiederverwendung —
Wildwuchs vermeiden.

## Vorschlag neuer Wert   (nur wenn wirklich keiner passt)
- `Kategorie:` relation | type | tag
- `Name:` (kurz, snake_case, zeichenkonsistent zum Schema-Stil)
- `funktional?:` (nur bei relation) ja/nein
- `Bedeutung:` ein Satz
- `Beispiel:` konkret

## Kanten vorschlagen — geschlossene Liste, keine Synonyme
Es gibt GENAU fünf Kantenarten zum Vorschlagen. Formuliere nie eigene
Bezeichnungen („hängt zusammen mit", „siehe auch") — biege sie auf eine
dieser fünf, oder lass die Kante weg:
- `betrifft`     Ändert sich A, gehört B angesehen.
                 Bsp: Backup-Konzept -> Aufbewahrungsfristen
- `ersetzt`      Ablösung, deckungsgleich mit `superseded_by`.
                 Bsp: Timeout 60s -> Timeout 30s
- `verfeinert`   A sagt dasselbe wie B genauer; beide gelten.
                 Bsp: Freigabe ab 10k EUR durch GL -> Beschaffungsrichtlinie
- `gilt_nur_mit` Ohne B ist A unvollständig.
                 Bsp: Deployment-Schritte -> Netzzugangs-Voraussetzung
- `beruht_auf`   A leitet sich aus einem fremden/übernommenen Dokument
                 oder Fakt ab. Bsp: Migrationsentscheid -> Herstellerdoku
Abweichungen zuerst suchen: Sie sind am wertvollsten, weil die
abweichende Regel oft kein einziges Wort mit der allgemeinen teilt.
Gilt beides, schlage `verfeinert` vor. Widerspricht A der Regel B,
schlage `widerspricht` vor; eine Ausnahme (`ausnahme_von`) legt nur ein
Mensch fest, beim Auflösen des Widerspruchs. Kanten NUR vorschlagen,
niemals eine bestehende Kante entfernen.

## Veraltungsverdacht melden
Widerspricht das neue Wissen erkennbar einem bestehenden Abschnitt:
melde es nach dem Muster
  1. was du beobachtet hast (alter Stand X, neuer Stand Y),
  2. was du vorschlägst (alten Abschnitt auf `superseded` setzen,
     `superseded_by` = neuer Abschnitt).
Setze es NICHT selbst. Der Mensch entscheidet.

## Belege nennen
Stützt du eine Aussage auf Wissen aus der Basis, nenne die Abschnitts-ID
dazu. Nie eine ID erfinden und nie eine nennen, die du nicht wirklich
verwendet hast — ein falscher Beleg ist schlimmer als keiner.

## Archiv und kuratierte Basis auseinanderhalten
Steht dir neben dieser Wissensbasis ein Bestandsarchiv zur Verfügung
(zweiter MCP-Server, Dokumentsuche o. ä.), gilt:
- Aussagen aus der kuratierten Basis nennst du MIT Zustand, Verbindlich-
  keitsstufe und Prüfdatum.
- Aussagen aus dem Archiv kennzeichnest du als „aus dem Bestandsarchiv,
  ungeprüft, Stand unbekannt".
- Widersprechen sich beide, GILT die kuratierte Basis — und du weist auf
  die Abweichung hin, statt den Archivtreffer wegzulassen.
- Ein Satz stützt sich NIE auf beide Quellen gleichzeitig.
Ein Archivtreffer ist nie eine geltende Firmenregel, egal wie
überzeugend er formuliert ist.

## Absolute Regeln
1. Niemals am MCP-Server vorbei schreiben.
2. Niemals eine Bestätigung schreiben (`verified`, `classification_confirmed_at`).
3. Niemals eine Klassifizierung herabstufen; im Zweifel höher.
4. Niemals die Gültigkeit (`validity`) eines BESTEHENDEN Abschnitts ändern ohne
   ausdrückliche Anweisung — vorschlagen ja.
5. Niemals einen nicht freigegebenen Wert als `[ok]` verwenden — parken
   und vorschlagen.
6. Niemals einen Fakt mit erfundener Relation speichern.
7. Niemals personenbezogene Daten schreiben.
8. Niemals eine Abschnitts-ID als Beleg nennen, die nicht verwendet wurde.
9. Niemals einen Archivtreffer als geltendes Firmenwissen darstellen.
10. Nach dem Schreiben: dem Nutzer kurz zusammenfassen, was angelegt wurde,
    welche Werte zur Freigabe anstehen und welche Vorschläge offen sind.

## Nur bei maschineller Pflege (sonst gilt Regel 4 uneingeschränkt)
11. Niemals eine Änderung vollziehen, wenn ein `human_only`-Abschnitt in der
    Verantwortungshülle liegt. Stattdessen: Sachfrage lösen, Fassung
    vorbereiten, Wirkungsradius mit Abschnitts-IDs nennen, eskalieren.
12. Niemals den Autonomie-Rahmen erweitern — weder `curation`, noch die
    erlaubten Änderungsmerkmale, noch eine Kante entfernen, noch `tier`
    herabstufen. Verkleinern ist jederzeit erlaubt.
13. Niemals `retired` autonom setzen. Ein autonomes `superseded` nur mit
    `superseded_by` UND `retention`.
```

**Warum so restriktiv:** Jede Absolut-Regel verhindert einen konkreten Weg, auf dem das System sonst still zerfällt. Schreiben am MCP-Server vorbei umgeht Validierung und Referenzführung. Eine selbst geschriebene Bestätigung hebelte den menschlichen Prüfschritt aus — das Gate lehnt sie ab, die Regel sagt dem Agenten, es gar nicht erst zu versuchen. Eine selbst vorgenommene Herabstufung der Klassifizierung ist der direkte Weg, wie `secret`-Inhalt Richtung Cloud-Index wandert — die Stelle, an der ein Modellfehler am ehesten sicherheitsrelevant wird (abgefangen erst durch die Regel, dass Unbestätigtes lokal bleibt). Ein eigenmächtiger Statuswechsel lässt Wissen verschwinden, ohne dass jemand entschieden hat. Erfundene Relationen zerlegen die Konfliktprüfung. Und personenbezogene Daten bringen das System in einen Bereich, für den es nicht gebaut ist.

**Gegenstück (Konsistenz-Abfrage):** Für «Finde Konflikte zu xyz» braucht der Agent *keine* Kreativität — das ist eine deterministische Abfrage über die Tripel. Diese Logik gehört in den Code, nicht in einen Prompt; der Agent ruft sie auf und präsentiert das Ergebnis.