# Entwurf: Ordner und Bundles verwalten

*Entwurf vom 2026-12-14, aus einem Gespräch mit dem Nutzer. Gebaut wird
alles in einem Auftrag, nicht in Stufen. Die Regeln für den Server kommen
beim Bau in einen neuen ADR (voraussichtlich ADR 0088).*

<a id="tfx-3321786"></a>
## 1. Ziel

Die Kategorie «Einstellungen → Bundles» wird eine Verwaltung der Ordner:

- jede Person sieht den Baum der Bundles und Ordner, aufklappbar, mit
  einem Filter oben;
- wer in einem Bundle Notizen ändern darf (Maintainer), legt dort
  Unterordner an, verschiebt Notizen, benennt Ordner um, legt sie
  zusammen und löst sie auf;
- ein Admin legt Bundles an, benennt sie um und löscht ein leeres;
- jede Zeile hat **ein** Menü «…» statt mehrerer Knöpfe;
- Eingang und Einordnen stehen nicht mehr hier: Dafür gibt es die
  Startseite.

<a id="tfx-3ebfdea"></a>
## 2. Ausgangslage (im Code nachgesehen)

<a id="tfx-4366af5"></a>
### 2.1 Was die Kategorie heute zeigt

`../../../packages/editor/src/panels/BundleTree.tsx`:

- alle Bundles und Ordner untereinander, jede Zeile mit dem ganzen Pfad,
  nichts aufklappbar. Im Bundle `fachwissen` der Demo sind das über 60
  Zeilen;
- bei jedem Bundle «+ Ordner» (nur für Admins, sonst ausgegraut) und
  «Prüfen…» (nur Admins);
- darunter den Eingang mit den wartenden Notizen und «Einordnen».

<a id="tfx-d21e197"></a>
### 2.2 Ein leerer Ordner existiert nicht

git speichert keine leeren Verzeichnisse. Ein gewöhnlicher Ordner (ohne
`.taflux.yaml`) besteht nur, solange eine Datei darin liegt. «+ Ordner» mit
der Wahl «gewöhnlicher Ordner» schreibt darum heute nichts: Der Editor
zeigt nur die Meldung, der Ordner entstehe mit der ersten Notiz, und im
Baum ist danach nichts zu sehen (`NewFolderDialog`). Leer sein kann nur ein
**Bundle**: Es hat `.taflux.yaml` und `index.md`, aber keine Notiz.

<a id="tfx-00ff0d1"></a>
### 2.3 Rechte

- Ein Bundle anlegen darf nur ein Admin (`roles.ts`,
  `create_bundle: { need: "admin" }`). Bundles werden nicht
  verschachtelt.
- Eine Notiz anlegen oder verschieben darf, wer im Bundle Maintainer ist.
  Ein Unterordner in einem Bundle entsteht mit einer Notiz; er gehört also
  zum Maintainer. Im Editor ist «+ Ordner» aber nur für Admins bedienbar.
  Umgekehrt kann ein Admin ohne Leserecht den Knopf drücken, obwohl er im
  Bundle keine Notiz schreiben darf.
- Ein Admin sieht jedes Bundle mit Pfad und Lesegruppen, aber nicht, was
  darin liegt (ADR 0014). Gewöhnliche Ordner in einem Bundle, das er nicht
  lesen darf, liefert ihm der Server gar nicht
  (`operations/bundles.ts`, `folderShown`): Ein Ordnername kann den Inhalt
  verraten.

<a id="tfx-9ba0481"></a>
### 2.4 Was der Server beim Verschieben schon kann

`file_note` («aus dem Eingang einordnen») verschiebt jede Notiz an jeden
Ort, nicht nur aus dem Eingang (`operations/inbox.ts`, `fileNoteOp`). Der
Editor benutzt es auch in «Verschieben…» einer Notiz (`MoveNote.tsx`).
Dabei:

- entsteht ein neuer Ordner von selbst; sein Name wird nach der Regel für
  neue Namen geprüft (ADR 0063, `assertNewFolderNames`);
- bekommen Verweise anderer Dateien auf die Notiz und die eigenen Links
  der Notiz im selben Commit die neue Adresse (`retargetIncoming`);
- wird abgelehnt, wenn am Ziel eine gleichnamige Datei liegt
  (`file_target_exists`) oder wenn eine verweisende Datei die neue Adresse
  nicht sehen dürfte;
- kommen Abschnitte zurück in die Prüfliste, deren Bestätigung an einem
  umgeschriebenen Link hing (`reopened`).

Es verschiebt aber eine Notiz je Aufruf, in einem Commit je Notiz, ohne
Vorschau und ohne «Rückgängig». Für jede Notiz liest es alle Notizen des
Repositorys, um Verweise zu finden.

<a id="tfx-4b5f0ba"></a>
### 2.5 Wie Verweise gespeichert sind

- **Kanten** speichern ihr Ziel mit der Kennung des Bundles,
  `bnd_…:sec-…` (`formatTo`, `knowledge-store/src/relations.ts`). Sie
  bleiben gültig, wenn eine Notiz innerhalb ihres Bundles verschoben oder
  das Bundle umbenannt wird.
- **Links im Text** auf eine Notiz im selben Bundle sind relativ zur
  Wurzel des Bundles, `/ordner/notiz.md#sec-…` (`linkHref`). Sie müssen
  beim Verschieben innerhalb eines Bundles umgeschrieben werden, beim
  Umbenennen des ganzen Bundles nicht. Links in ein anderes Bundle haben
  die Form `bnd_…:sec-…` und bleiben.
- **Abgeleitete Dateien** eines Bundles (`index.md`, das Register der
  ausgehenden Verweise `.taflux-referrers.yaml`) erzeugt der Server bei
  jedem Schreiben neu (`bundle-registry.ts`).
- **Die Policy der Kantenvorschläge** nennt Bundles mit ihrer Kennung; den
  Pfad trägt sie nur zum Lesen. Eine Kennung, die die Bundle-Karte nicht
  kennt, macht die Policy unlesbar (ADR 0087, Punkt 6).

<a id="tfx-2774268"></a>
## 3. Der Baum

<a id="tfx-5745077"></a>
### 3.1 Aufbau

- Jede Zeile zeigt nur ihren eigenen Namen, nicht den ganzen Pfad. Die
  Einrückung zeigt, wo der Ordner liegt; der ganze Pfad steht im
  Tooltip.
- Vor dem Namen ▸ oder ▾ zum Auf- und Zuklappen, dann das Zeichen der Art:
  ◆ Bundle, ▫ gewöhnlicher Ordner.
- Hinter dem Namen die Zahl der Notizen (beim Bundle ohne Leserecht «—»,
  wie heute) und beim Bundle die Lesegruppen.
- Beim Öffnen ist die oberste Ebene aufgeklappt, alles darunter zu.
- Ein aufgeklappter Ordner zeigt zuerst seine Unterordner, dann seine
  Notizen (Titel, darunter klein der Dateiname), je 50, mit «Weitere 50»
  darunter. Die Notizen liest der Editor erst beim Aufklappen
  (`list_notes` mit `prefix`).
- Die Ordner des Eingangs (`…/inbox`) erscheinen nicht. Sie bleiben im
  Repository; der Eingang hat seinen Weg über die Startseite.
- Ordner ausserhalb aller Bundles, die zu Bundles führen (etwa
  `projekte`), erscheinen als ▫ mit ihren Bundles darunter, wie heute.

<a id="tfx-2026b19"></a>
### 3.2 Kopf der Kategorie

Über dem Baum, in einer Zeile:

- **Filter «Ordner filtern»:** durchsucht die Namen aller Ordner und
  Bundles, auch der zugeklappten. Gezeigt werden die Treffer mit allen
  Ordnern darüber, aufgeklappt; der getroffene Teil des Namens ist
  hervorgehoben. Notizen durchsucht der Filter nicht: Dafür gibt es die
  Suche.
- **Schalter «Leere Bundles zeigen»**, voreingestellt an. Er betrifft nur
  Bundles ohne Notiz, weil es leere gewöhnliche Ordner nicht gibt
  ([2.2](#tfx-d21e197)). Voreingestellt an, damit ein eben angelegtes
  Bundle nicht verschwindet.
- **«+ Neues Bundle»**, nur für Admins (für alle anderen ausgegraut, mit
  Tooltip «nur Admins»).

Die Zeile «Baumform geprüft — keine Probleme» und die Befunde zur
Baumform bleiben über dem Baum, wie heute.

<a id="tfx-5944f4d"></a>
### 3.3 Das Menü «…»

- Jede Zeile wird beim Darüberfahren hervorgehoben, damit klar ist, zu
  welcher Zeile das Menü gehört.
- Das «…» erscheint beim Darüberfahren und wenn die Zeile den
  Tastaturfokus hat; auf Geräten ohne Darüberfahren (CSS
  `@media (hover: none)`) ist es immer sichtbar.
- Das Menü ist ein Menü von Ark UI (`Menu`): mit Pfeiltasten bedienbar,
  Escape schliesst es.
- Es zeigt nur, was die Person an dieser Stelle darf. Ein Eintrag, der nur
  im Moment nicht geht (etwa «Löschen» bei einem Bundle mit Notizen),
  steht ausgegraut da, mit dem Grund im Tooltip.

| Zeile | Einträge | wer |
| --- | --- | --- |
| Bundle | Unterordner anlegen…, Notizen auswählen | Maintainer |
| Bundle | Umbenennen…, Löschen | Admin |
| Bundle | Prüfen…, Rollen… | Admin |
| Ordner in einem Bundle | Unterordner anlegen…, Notizen auswählen, Umbenennen…, Zusammenlegen mit…, Auflösen | Maintainer des Bundles |
| Ordner ausserhalb der Bundles | Neues Bundle hier…, Umbenennen… | Admin |

«Rollen…» wechselt in die Kategorie «Rollen je Bundle» und wählt dort das
Bundle. Ein Admin ohne Leserecht bekommt in einem Bundle nur «Prüfen…»,
«Rollen…», «Umbenennen…» und «Löschen»: Unterordner gehören zum
Maintainer.

<a id="tfx-7702616"></a>
## 4. Notizen verschieben

<a id="tfx-5b00c2f"></a>
### 4.1 Auswählen

- Wer im Bundle Maintainer ist, sieht vor jeder Notiz eines aufgeklappten
  Ordners ein Kästchen. Alle anderen sehen die Notizen ohne Kästchen.
- Sobald etwas angekreuzt ist, erscheint unten im rechten Teil des Dialogs
  eine Leiste: «3 ausgewählt · Verschieben nach… · Auswahl aufheben».
- Angekreuzt werden kann nur innerhalb **eines** Bundles. Kreuzt die
  Person eine Notiz in einem zweiten Bundle an, fragt der Editor, ob die
  bisherige Auswahl aufgehoben werden soll.
- «Notizen auswählen» im Menü eines Ordners kreuzt alle Notizen des
  Ordners an, mit denen seiner Unterordner, auch die, die noch nicht
  geladen sind. Die Leiste sagt das: «alle 214 in arbeitsschutz».

<a id="tfx-3968f0f"></a>
### 4.2 Ziel wählen

«Verschieben nach…» öffnet ein Formular im Dialog (kein zweites Fenster):

- ein Baum mit den Ordnern **desselben Bundles**, mit Filter;
- in jeder Zeile «+ Neuer Ordner hier»: Name eintippen, und der neue
  Ordner wird das Ziel. Der Name wird beim Tippen nach ADR 0063 geprüft;
- «Vorschau» führt weiter ([4.3](#tfx-840cf4b)).

Für ein anderes Bundle gibt es weiter «Verschieben…» an der einzelnen
Notiz (`MoveNote.tsx`, `supersede_note`): Dort ändert sich, wer die Notiz
lesen darf, mit den Warnungen, die das braucht.

<a id="tfx-840cf4b"></a>
### 4.3 Vorschau

Vor jedem Verschieben, auch einer einzelnen Notiz, fragt der Editor den
Server, was geschähe (`dry_run`), und zeigt es in Sätzen:

- «12 Notizen von `arbeitsschutz/alt` nach `arbeitsschutz/neu`.»
- «In 4 anderen Notizen werden Links auf die neue Adresse umgeschrieben.»
- «3 Abschnitte müssen danach neu bestätigt werden.» mit ihren Titeln,
  aufklappbar.
- «Der Ordner `arbeitsschutz/alt` ist danach leer und verschwindet.»

Geht etwas nicht, steht es dort mit Grund, und «Verschieben» ist
ausgegraut. Erst «Verschieben» schreibt.

<a id="tfx-8b31889"></a>
### 4.4 Rückgängig

Nach dem Verschieben zeigt eine Meldung «12 Notizen verschoben» mit
«Rückgängig». Es verschiebt alle zurück, in einem Commit, mit
Vorschau wie jedes Verschieben. Es geht nur, solange sich keine der
Notizen seither geändert hat; der Server prüft das mit dem Fingerprint
jeder Notiz, wie beim gleichzeitigen Bearbeiten (ADR 0019). Die Meldung
bleibt stehen, bis die Person sie schliesst oder etwas anderes tut.

<a id="tfx-276bf87"></a>
### 4.5 Umbenennen, Zusammenlegen, Auflösen, Unterordner anlegen

Alle vier sind ein Verschieben mit vorgegebenem Ziel; der Editor rechnet
die Paare aus, der Server prüft sie:

| Handlung | was verschoben wird | Ziel |
| --- | --- | --- |
| Umbenennen… | alle Notizen des Ordners mit Unterordnern | neuer Name, Unterordner bleiben |
| Zusammenlegen mit… | alle Notizen des Ordners mit Unterordnern | ein gewählter Ordner desselben Bundles, Unterordner bleiben |
| Auflösen | alle Notizen des Ordners mit Unterordnern | der Ordner darüber, Unterordner bleiben |
| Unterordner anlegen… | gewählte Notizen des Ordners | `ordner/neu` |

«Unterordner anlegen…» fragt den Namen und bietet zwei Wege:
«Notizen hineinverschieben» (Kästchen bei den Notizen des Ordners, dann
Vorschau) und «Erste Notiz anlegen» (Titel, dann öffnet sich die neue
Notiz). «Anlegen» bleibt ausgegraut, bis eines von beiden gewählt ist: Ein
Ordner ohne Notiz kann nicht entstehen ([2.2](#tfx-d21e197)).

Liegt am Ziel schon eine Datei mit demselben Namen, wird **alles**
abgelehnt, und die Vorschau nennt beide Dateien. Es gibt keine
automatische Umbenennung: Ein still entstandenes `regel-2.md` findet
später niemand.

<a id="tfx-2aa4705"></a>
### 4.6 Kein Drag & Drop

Ein versehentliches Fallenlassen ist schnell passiert, und mit der
Tastatur ist Drag & Drop kaum bedienbar. Ankreuzen und «Verschieben
nach…» leisten dasselbe. Verworfen.

<a id="tfx-9b998ab"></a>
## 5. Bundles umbenennen und löschen

<a id="tfx-f6bd215"></a>
### 5.1 Umbenennen

«Umbenennen…» eines Bundles oder eines Ordners ausserhalb der Bundles
(nur Admin) verschiebt alle Dateien darunter an den neuen Pfad, in einem
Commit:

- die Kennung jedes Bundles bleibt; Kanten und Links in andere Bundles
  bleiben gültig ([2.5](#tfx-4b5f0ba));
- Notizen in einem Eingang, deren vorgeschlagener Ort (`proposed_location`)
  im alten Pfad liegt, bekommen den neuen;
- der neue Pfad wird geprüft wie beim Anlegen: Namen nach ADR 0063, nicht
  in einem anderen Bundle, kein Bundle darin, noch nicht vorhanden;
- abgelehnt werden: der allgemeine Eingang und die eigenen Bereiche
  (`bereiche/…`, ADR 0078), deren Pfad taflux selbst festlegt.

Die Vorschau sagt, welche Bundles welchen neuen Pfad bekommen und wie
viele Notizen im Eingang einen neuen vorgeschlagenen Ort.

<a id="tfx-54f46bf"></a>
### 5.2 Löschen

«Löschen» gibt es nur für ein Bundle ohne Notiz (nur Admin). Es entfernt
`.taflux.yaml`, `index.md`, das Register und einen leeren Eingang, in einem
Commit. Steht das Bundle in einer Liste der Policy der Kantenvorschläge,
wird es im selben Commit daraus entfernt; sonst wäre die Policy danach
unlesbar ([2.5](#tfx-4b5f0ba)). Der Editor fragt vorher: «Bundle
`projekte/alt` löschen? Die Geschichte bleibt in git.» mit «Löschen» und
«Abbrechen».

Wer ein Bundle mit Notizen loswerden will, verschiebt die Notizen zuerst
in andere Bundles (an der einzelnen Notiz, [4.2](#tfx-3968f0f)).

<a id="tfx-ba1c180"></a>
## 6. Die Werkzeuge des Servers

Neue Werkzeuge, nur für Menschen. Ihre Eingabeschemata sind Zusagen an
den Aufrufer (`../../arbeitsweise.md`, «Sicherheitskritische Stellen»);
wer handelt und wann, setzt der Server selbst.

- **`move_notes`**: Eingabe eine Liste von Paaren `{ from, to }` (Datei
  zu Datei), `dry_run`, und je Datei der Fingerprint, den die Person sah.
  Regeln:
  - alle Dateien und alle Ziele im selben Bundle (`move_notes_other_bundle`);
  - der Dateiname bleibt gleich, nur der Ordner ändert sich; Notizen
    umbenennen ist nicht Teil davon;
  - nicht aus einem Eingang und nicht in einen Eingang: Das ist
    Einordnen (`file_note`);
  - kein Ziel existiert schon, keine zwei Paare mit demselben Ziel;
  - neue Ordnernamen nach ADR 0063;
  - Rolle Maintainer im Bundle (`roles.ts`);
  - alles oder nichts, ein Commit; die Verweise werden einmal für alle
    Notizen gesucht, nicht je Notiz;
  - Antwort: die verschobenen Notizen mit ihren neuen Fingerprints (für
    «Rückgängig»), die Zahl der umgeschriebenen Dateien, die Abschnitte,
    die neu bestätigt werden müssen, die Ordner, die leer werden; bei
    `dry_run` dasselbe ohne Commit und dazu je Paar, was nicht geht.
- **`rename_bundle_folder`** (Admin): Eingabe der alte und der neue Pfad,
  `dry_run`. Regeln wie in [5.1](#tfx-f6bd215).
- **`delete_bundle`** (Admin): Eingabe die Kennung des Bundles. Regeln
  wie in [5.2](#tfx-54f46bf).

Jedes der drei schreibt eine Zeile ins Audit-Log. `file_note` bleibt, wie
es ist.

<a id="tfx-3d9c04e"></a>
## 7. Was beim Bau zu prüfen ist

Im Code noch nicht nachgesehen, vor dem Bau zu klären:

- ob der Indexdienst eine verschobene Datei als «gelöscht und neu»
  einliest und die Vektoren aus dem Embedding Cache holt;
- welche Dateien unter `.taflux/` (Prüfliste, Betriebsmeldungen,
  Quarantäne) Pfade speichern, die beim Verschieben veralten, und ob das
  schadet;
- ob `list_notes` mit `prefix` bei 1726 Notizen schnell genug ist oder
  eine Grenze und eine Fortsetzung braucht;
- ob die Rechte im Editor (`bundle-rights.ts`) schon sagen, ob die
  Person in einem Bundle Maintainer ist (`may_change`), für die Kästchen
  und das Menü.

<a id="tfx-c41e8a2"></a>
## 8. Was nicht gebaut wird

- **Leere gewöhnliche Ordner** (mit einer Markierungsdatei): Das änderte
  die Regeln des Bundle-Baums, und jede solche Datei wäre eine Datei ohne
  Wissen im Repository. Verworfen; ein Ordner entsteht mit seiner ersten
  Notiz oder durch Verschieben.
- **Drag & Drop** ([4.6](#tfx-2aa4705)).
- **Verschieben zwischen Bundles in einem Zug:** Es ändert, wer die
  Notizen lesen darf. Bleibt bei der einzelnen Notiz.
- **Notizen umbenennen** (der Dateiname): nicht verlangt.
- **Ein Bundle mit Notizen löschen.**
- **Eingang und Einordnen in dieser Kategorie** (Startseite).

<a id="tfx-e7a95d3"></a>
## 9. Tests (Stolperdrähte)

- Server: `move_notes` verschiebt alles oder nichts (ein Paar mit
  bestehendem Ziel → keine Notiz bewegt, kein Commit); ein Paar in ein
  anderes Bundle wird abgelehnt; aus und in einen Eingang abgelehnt;
  `dry_run` schreibt nichts und meldet dasselbe wie danach das Schreiben;
  Links im selben Bundle zeigen danach auf die neue Adresse, Kanten
  bleiben unverändert; ein Fingerprint, der nicht mehr stimmt, lehnt ab.
- Server: `rename_bundle_folder` behält die Kennung, lehnt allgemeinen
  Eingang und eigene Bereiche ab, schreibt `proposed_location` um;
  `delete_bundle` lehnt ein Bundle mit Notizen ab und entfernt ein leeres
  aus der Policy im selben Commit (die Policy bleibt lesbar).
- Rechte: Maintainer ohne Admin darf `move_notes`, nicht
  `rename_bundle_folder`; Admin ohne Maintainer-Rolle umgekehrt.
- Editor: Filter zeigt Treffer mit den Ordnern darüber; `…/inbox`
  erscheint nicht; kein Eingang in der Kategorie; ein Admin ohne
  Leserecht sieht im Menü eines Bundles keinen «Unterordner anlegen…»;
  «Anlegen» eines Unterordners bleibt ohne Notiz ausgegraut; Vorschau
  vor jedem Verschieben; «Rückgängig» verschiebt zurück.
- e2e: Notizen ankreuzen, in einen neuen Ordner verschieben, Rückgängig.

<a id="tfx-2bc09c8"></a>
## 10. Entscheide beim Bau

Beim Bau so umgesetzt, wo der Entwurf es nicht genauer sagte
([ADR 0088](../../adr/0088-notes-move-within-a-bundle-bundles-renamed-and-deleted-by-admins.md)):

- **«Erste Notiz anlegen»** schreibt zwei Commits derselben Person: Die
  neue Notiz entsteht im Eingang des Bundles, mit dem neuen Ordner als
  vorgeschlagenem Ort (ADR 0013), und wird gleich danach dorthin
  eingeordnet (`file_note`). So bleibt die Regel «eine neue Notiz wartet
  im Eingang» unberührt, und der Ordner entsteht trotzdem sofort.
- **«Zuletzt geändert» bleibt beim Verschieben**, wo sich der Text nicht
  ändert. Ohne Vorkehrung hätte der Server jeden Abschnitt einer
  verschobenen Notiz als «geändert von der Person, die verschiebt»
  gestempelt: eine Änderung, die niemand gemacht hat, und unter der
  Vier-Augen-Regel hätte diese Person die Abschnitte danach nicht mehr
  bestätigen dürfen. `file_note` stempelt heute noch so.
- **Beim Öffnen** sind die Zeilen der obersten Ebene zu sehen, alle
  zugeklappt.
- **Der allgemeine Eingang** (ein Bundle) bleibt als Zeile stehen, ohne
  «Unterordner anlegen…», «Umbenennen…» und mit ausgegrautem «Löschen».
- **«Leere Bundles zeigen»** blendet ein Bundle aus, das keine Notiz
  enthält, auch nicht in seinen Ordnern und seinem Eingang.

<a id="tfx-7fc5cfb"></a>
### 10.1 Noch nicht wie im Entwurf

- **«Rollen…»** wechselt in die Kategorie «Rollen je Bundle», wählt dort
  das Bundle aber nicht vor: Die Kategorie hat dafür noch keinen Eingang.
- **Kein e2e-Test** für das Verschieben: Die Tests des Editors gehen den
  ganzen Weg mit einem vorgetäuschten Server, die Tests des Servers das
  Verschieben selbst.
