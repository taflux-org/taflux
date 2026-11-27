# Geparkt: Bundle-Export je Vertrauensraum

**Dieser Code ist nicht Teil des Produkts.** Er wird nicht gebaut, nicht
typgeprüft, nicht gelintet und nicht getestet. Er liegt hier, weil er
funktionsfähig ist und weggeworfener Code nicht wiederkommt — nicht, weil er
gebraucht wird.

## Was er tut

`exportBundleForSpace` filtert einen Arbeitsbaum auf das, was ein
Vertrauensraum zulässt: Abschnitte, die er nicht zulässt, werden aus den
Markdown-Dateien und den Sidecars **entfernt**. `export-space.ts` schreibt das
Ergebnis als frisches Git-Repositorium mit einem Commit.

## Warum er geparkt ist

Er wurde für ein Betriebsmodell gebaut, **das niemand beauftragt hat**, und das
dem Zweck des Systems widerspricht.

Die Idee war: zwei getrennte Instanzen, die offene bekommt einen gefilterten
Export statt der Wissensbasis. Das schützt gegen einen Angreifer, der in dem
Prozess Codeausführung erlangt, der ein fremdes Modell bedient.

Es kostet dafür den **Rückschreibpfad**. Ein exportierter Baum ist ein
Ausgabeartefakt; der nächste Export überschreibt ihn. Eine Instanz darauf muss
`read-only` laufen.

Und genau das ist der Punkt, an dem es scheitert: **taflux soll Wissen
entgegennehmen.** Eine öffentliche KI recherchiert, fasst zusammen und legt das
Ergebnis ab; der lokale Endpunkt und der Editor sehen es ungefiltert. Ein
lesender Cloud-Endpunkt kann das nicht. Das Betriebsmodell hätte die Hälfte des
Systems abgeschaltet, um eine Verteidigungstiefe zu gewinnen, die der Betreiber
ausdrücklich nicht braucht.

Die Schwäche, die es adressiert, ist benannt und **bewusst in Kauf genommen**:
siehe `docs/betriebshandbuch.md`, «Bekannte Grenzen».

## Was NICHT hierher gehört

Der Posten *«Bundle-Export je Vertrauensraum»* in `docs/todo.md` meint etwas
anderes und ist weiterhin **offen**: `exportBundleToOkf` — der
OKF-Austauschexport, das Artefakt, das man jemandem übergibt — braucht einen
Raumparameter. Das ist Verdrahtung an bestehendem Code, kein neues Modul, und
dieser geparkte Code erledigt es nicht.

## Wenn er je gebraucht wird

Die Filterentscheidung ist eine reine Funktion und benutzt dieselbe Ableitung
wie der Indexbau (`spaceAdmits` plus `isClassificationConfirmed`, fehlende
Klassifizierung ⇒ `secret`). Vier Entscheidungen stecken darin, die beim
Wiederbeleben nicht verlorengehen dürfen — sie stehen als Kommentare im Code:

1. Frisches Repositorium, ein Commit — eine mitkopierte Historie trüge jede
   frühere Fassung jedes entfernten Abschnitts mit, und zwar unsichtbar.
2. Kanten auf entfernte Abschnitte fallen mit, auch dateiübergreifend.
3. Eine Notiz ohne überlebende Abschnitte entfällt ganz.
4. Ein Abschnitt ohne Sidecar-Eintrag wird entfernt, nicht übernommen.

Die beiden Testdateien decken alle vier ab und waren grün, als sie hierher
verschoben wurden. Sie sind für die Testläufe des Projekts ausgeschlossen, also
werden sie mit der Zeit veralten — wer den Code wiederbelebt, führt sie zuerst
wieder aus und rechnet mit Anpassungen an geänderten Bibliotheks-Signaturen.
