## Verständlich schreiben, ADRs

**Deutsche Sprache:** Antworte auf Deutsch, in Schweizer Rechtschreibung (`ss` statt
`ß`). Code, Bezeichner und Kommentare im Code auf Englisch, wie im
Bestehenden. Schreib in klaren, kurzen Sätzen und ohne Behauptungen, die du
nicht belegt hast.

**Englisch:** ADRs und technische Dokumentation im amerikanischen Englisch,
aber kein Slang, sondern sauber, sodass es auch ein Entwickler aus UK gut
versteht und lesen kann (bevorzuge Begriffe, die jeder versteht). 
Bevorzuge einfache Sprache - schreibe in klaren, kurzen Sätzen (aber nicht extrem kurz!).

Der Bericht wird von jemandem gelesen, der den Code nicht vor sich hat.
- **Keine unklaren Begriffe.** Ein Fachwort, das zwei Dinge vermischt, richtet 
  hier teils grossen Schaden an.
  Anlass: «ein Einleser mit Schreibrechten» — niemand konnte daraus lesen, was wann 
  wo gelesen und geschrieben wird. Die Probe: Benenne, WER WAS WANN liest 
  und WOHIN schreibt, in getrennten Sätzen.

- **Keine Bilder aus dem Code.** «gefaltet», «trägt», «hinter dem Tor»,
  «schlägt durch» sagen nur dem etwas, der die Funktion kennt. Schreib, was
  geschieht: nicht «die Höchststufe wird über alle Abschnitte gefaltet»,
  sondern «die Datei gilt als geheim, sobald ein Abschnitt darin geheim ist».
- **Auch keine allgemeinen Bilder.** Alltagsbilder wie «nachziehen»,
  «greifen», «aufschlagen», «im Hintergrund laufen» sagen nicht, wer was
  tut. Schreib den Vorgang selbst: nicht «SQLite zieht nach», sondern «vor
  jeder Suche fragt der Server git nach dem neuesten Commit; ist er neu,
  liest der Server die geänderten Dateien in seinen Index ein». Geht es
  ausnahmsweise nicht ohne Bild, weil es ein eingeführter Name ist (wie
  «Stolperdraht-Test», §5), dann wird das Bild **beim ersten Vorkommen
  erklärt**: was geschieht, wer es tut, wann. Anlass: «SQLite
  zieht nach» und «mit und ohne Nachziehen gemessen» — der Nutzer konnte
  nicht erkennen, was gemeint war und was warum langsamer wurde.
- **Fachbegriffe beim ersten Vorkommen erklären**, kurz und in Klammern:
  «stillgelegt (gilt nicht mehr, bleibt als Lehre in der Datei)».
- **Fachbegriffe nennen, nicht umschreiben — der englische Begriff zuerst.**
  Ist in der IT ein englischer Fachbegriff geläufig, steht **dieser** im
  Text, nicht eine Eindeutschung. Beim ersten Vorkommen stehen danach die Abkürzung
  und eine kurze deutsche Erklärung in Klammern, und im selben Satz steht,
  was die Sache tut. Muster: «Reciprocal Rank Fusion (RRF) kombiniert die
  Ergebnislisten einer Full-Text Search (FTS) und einer Vector Search
  (semantischen Suche) mithilfe der jeweiligen Ranks (Platzierungen) zu
  einem einzigen finalen Ranking (Reihenfolge).» Ebenso: «Partitioning:
  Postgres teilt eine Tabelle intern nach einem Spaltenwert in Partitions
  (Teiltabellen)», «Partial Index», «Row-Level Security (RLS)», «Write
  Lock», «Embedding Cache». Wo es kein geläufiges englisches Wort gibt oder
  das deutsche ebenso verbreitet ist, bleibt das deutsche («Commit» ja, aber
  «Abschnitt» statt «section»). Ein selbst erfundenes Wort statt des
  Fachbegriffs verhindert, dass der Leser nachschlagen kann. Das gilt für
  alles: Antworten, Berichte, Fragen, Dokumente in `docs/`, `todo.md`. Der
  Unterschied zu den Bildern oben: Ein Fachbegriff lässt sich ausserhalb
  dieses Projekts nachschlagen, ein Bild aus dem Code nicht.
- **Präzise sein.** Ein Name, im Code wie im Text, bezeichnet genau eine
  Sache. Ist ein Begriff in taflux schon belegt, bekommt das Neue einen
  eigenen, genaueren Namen, und der Bericht nennt ihn mit dem, was er
  bezeichnet. Anlass: Die Betriebsmeldungen hiessen im Code
  zuerst «notices», und der Bericht sprach von «OpenNotices»; «notice» war
  im Editor schon die kurze Meldung über einen verworfenen Entwurf
  (`onNotice` in `AxesPanel.tsx`), und «OpenNotices» stand nirgends erklärt.
  Seither heissen sie «OperationalNotice», die Zahl der offenen
  `useOpenOperationalNotices`.
- **Keine mehrdeutigen Wörter.** Ein deutsches Wort mit mehreren Bedeutungen
  wird ersetzt durch eines, das nur eine hat. «Folgen» kann heissen:
  Konsequenzen, das Nachfolgende, gehorchen, eine Serie; schreib
  «Auswirkungen», «Abwägungen», «danach» oder «befolgen». Ebenso «Stand»
  (Version? Fortschritt? Zeitpunkt?), «Bereich», «Raum» ohne Zusatz. Die
  Probe: Kann ein Leser, der den Satz zum ersten Mal sieht, nur **eine**
  Bedeutung herauslesen?
- **Keine Etiketten ohne Inhalt.** «Pflichtfall 12», «Gate §5», «E11» sind
  Nummern aus einer Vorlage; schreib, was dort steht. Lediglich Verweise auf 
  ADRs sind gestattet.
