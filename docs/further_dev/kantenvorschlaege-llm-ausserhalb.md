# Kantenvorschläge mit einem Sprachmodell ausserhalb des internen Netzes (Variante B)

*Idee, nicht geplant. Gebaut ist Variante A: das Sprachmodell nur über die
Modell-Brücke
([ADR 0085](../adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md)).*

## Worum es geht

Der Prozess `taflux-suggester` schickt Abschnittstexte an ein Large
Language Model (LLM, Sprachmodell). Heute nur an eines, das über die
Modell-Brücke erreichbar ist: auf dem Rechner selbst oder in einem eigenen
Netz. Variante B erlaubt zusätzlich einen Anbieter ausserhalb, etwa ein
gehostetes Modell mit OpenAI-kompatibler Schnittstelle.

## Warnungen

- **Ein Weg nach draussen für einen Prozess mit Zugriff auf die
  geschlossene Datenbank.** Die taflux-Dienste haben heute keinen Weg ins
  Internet ([`betrieb-container.md`](../betrieb-container.md), «7. Kein
  Weg nach draussen, für keinen der Dienste»). Diese Grenze schützt auch
  vor Dingen, die taflux nicht kennt: eine Bibliothek, die nach Hause
  telefoniert, ein versehentlich eingebundenes SDK. Variante B öffnet sie
  für einen Prozess, der alle Abschnitte lesen kann.
- **Texte verlassen das Unternehmen.** Jeder Abschnitt, der zum Modell
  geht, liegt danach beim Anbieter. Was dort mit ihm geschieht
  (Speicherung, Training, Zugriff von Behörden), regelt nur der Vertrag
  mit dem Anbieter.
- **Eine falsche Einstellung schickt Geheimes hinaus.** Ein Tippfehler in
  der Policy oder im Trust Space darf darum nie mehr freigeben, als
  ausdrücklich erlaubt ist (fail-closed), so wie bei der Offenlegung
  (`arbeitsweise.md`, «Sicherheitskritische Stellen»).
- **Prompt Injection wird gefährlicher.** Ein Text in einer Notiz, der das
  Modell anstiften will, kann bei Variante A höchstens einen falschen
  Vorschlag erzeugen. Bei einem Anbieter ausserhalb kommt hinzu, dass die
  Antwort von aussen kommt und auf dem Weg verändert werden könnte; die
  Prüfung der Antwort bleibt darum genauso streng.

## Was es bräuchte

1. **Einen eigenen Container für den Weg nach draussen**, der nur die
   Adresse des Anbieters erreicht, wie `backup-egress` für die Sicherung.
   `taflux-suggester` erreicht das Internet nur über ihn.
2. **Eine ausdrückliche Erlaubnis beim Trust Space** in
   `schema/trust-spaces.md` (etwa `llm: external`), wie heute beim externen
   Reranker (`reranker: external`).
3. **Die Prüfung vor dem LLM:** Zum Modell geht nur, was dieser Trust Space
   zulässt, geprüft mit derselben Funktion wie überall (`spaceAdmits`).
   Bei einem filternden Raum also nur bestätigte Abschnitte bis zu seiner
   höchsten Stufe.
4. **`TAFLUX_LLM=external`**, das heute den Start verweigert, mit dem
   Namen des Trust Space.
5. **Ein Wirkungstest** (`pnpm test:leak`), der versucht, einen Abschnitt
   über der erlaubten Stufe zum Modell zu bringen, und rot wird, wenn es
   gelingt.

## Wann es wieder aufgreifen

Wenn kein Modell im eigenen Netz in Frage kommt, etwa weil die Hardware
fehlt, und ein Anbieter mit passendem Vertrag gefunden ist.
