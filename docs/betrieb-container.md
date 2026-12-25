# taflux — Betrieb in Containern

Der Produktionsbetrieb mit `docker compose`: wie man ihn aufsetzt, prüft,
sichert und wiederherstellt (§1–§5), und warum er so gebaut ist (§6–§11).

Ein Teil der Sicherheit wird hier nicht durch eine Einstellung erreicht,
sondern durch den Aufbau: Was ein Dienst nicht erreichen kann, muss niemand
verbieten. Für die Entwicklung — Server von Hand, Editor über Vite — siehe
[INSTALL.md](../INSTALL.md). Warum der Eingang rpxy ist:
[ADR 0002](adr/0002-eingang-rpxy.md).

Vier Aufbauten zum Vorführen, Schritt für Schritt, mit Anmeldung über
einen Identity Provider (Rauthy, Keycloak), Quarantäne und Sicherung
nach S3: [getting-started-demo/](getting-started-demo/README.md). Die
Dateien dazu: `compose.idp.yaml` (Anmeldung für Editor und Agenten),
`compose.rauthy.yaml` oder `compose.keycloak.yaml` (der IdP),
`compose.portal.yaml` (Endpunkt, der nur abliefert). Ohne sie läuft
`compose.yaml` wie hier beschrieben im Modus «Einzelperson» (ADR 0016,
`TAFLUX_SINGLE_PERSON_*` in `.env`), nur für eine Demo oder einen Test.
Ohne diese Angaben und ohne `compose.idp.yaml` startet taflux nicht
(ADR 0051). Die Agenten-Endpunkte handeln im Auftrag derselben Person oder
eines eigenen System-Users (`TAFLUX_AGENT_PERSON_*` in `.env`;
[`INSTALL.md`](../INSTALL.md), «Ein System-User fuer den Agenten»).

> **Erst einmal geübt:** die Wiederherstellung von Wissensbasis und Datenbank,
> mit einem kleinen Aufbau und einer Sicherung in einem Ordner, nicht aus S3
> (§5).

---

## 1. Aufbau

```
 Rechner (nur Loopback)   127.0.0.1:8848        127.0.0.1:8849    127.0.0.1:8850
                               │                      │                 │
 Netz «edge»            ┌──────▼───────┐      ┌───────▼──────┐  ┌───────▼──────┐
 (einzige Ports)        │gateway-editor│      │gateway-local │  │gateway-cloud │   rpxy
                        └──┬────────┬──┘      └───────┬──────┘  └───────┬──────┘
 Netz «taflux»        /mcp │        │ Rest            │                 │   Netz «dmz»
 (innen; internal)    ┌────▼────┐ ┌─▼───────┐  ┌──────▼──────┐  ┌───────▼──────┐ (internal)
                      │ taflux- │ │editor-ui│  │taflux-local │  │taflux-cloud  │
                      │ editor  │ │(Dateien)│  │             │  └───────┬──────┘
                      └────┬────┘ └─────────┘  └──────┬──────┘          │
                           └──────────┬───────────────┘        postgres-cloud:5432
                     postgres:5432 (taflux_closed)             (taflux_cloud)
                                      ▲                                 ▲
                                      └──── taflux-indexer ─────────────┘
                                            (hoert nur innen, schreibt beide)
                     ./bundle (Wissensbasis, Git-Repository; Quelle der Wahrheit)

 models ── Netz «taflux» + «dmz» + «edge» ──► Mac: llama-server 127.0.0.1:8081 (Embedding)
                                                                127.0.0.1:8082 (Reranker)
 backup ── Netz «taflux» + «backup-egress» (nur bei BACKUP_TARGET=s3 benutzt)
 quarantine-expiry ── ohne Netz, nur ./bundle
```

**Ein Eingang** ist ein Dienst, der an beiden Netzen hängt und Anfragen vom
Rechner an einen Dienst im internen Netz weiterreicht (Reverse-Proxy). rpxy
hört pro Container auf genau einen Port, darum gibt es drei.

| Adresse | Weiter an | Akteur | Raum | Wofür |
| --- | --- | --- | --- | --- |
| `http://127.0.0.1:8848` | Oberfläche + `/mcp` → `taflux-editor` | `human` | geschlossenster | Editor im Browser |
| `http://127.0.0.1:8849/mcp` | `taflux-local` | `agent` | geschlossenster | MCP-Client mit lokalem Modell |
| `http://127.0.0.1:8850/mcp` | `taflux-cloud` | `agent` | `cloud` | MCP-Client mit Cloud-Modell |

Dieselbe Belegung gilt für den Start von Hand (INSTALL.md), damit ein Client
nicht umkonfiguriert werden muss.

| Dienst | Aufgabe | Netze |
| --- | --- | --- |
| `gateway-editor` | Eingang 8848 (rpxy): `/mcp` und `/health` an `taflux-editor`, alles andere an `editor-ui` | `taflux`, `edge` |
| `gateway-local` | Eingang 8849 (rpxy): alles an `taflux-local`, auch `/classify` | `taflux`, `edge` |
| `gateway-cloud` | Eingang 8850 (rpxy): alles an `taflux-cloud` | `dmz`, `edge` |
| `editor-ui` | liefert die Dateien der Editor-Oberfläche aus (static-web-server); kein Zugriff auf die Wissensbasis | `taflux` |
| `taflux-editor`, `-local` | je ein Endpunkt, gleicher Arbeitsbaum `/bundle`; suchen in ihrer Datenbank, schreiben sie nicht | `taflux` |
| `taflux-cloud` | Endpunkt des Raums `cloud`, ohne den Ordner der Wissensbasis: schreibt in sein Eingangs-Repo (`inbox-cloud`), Protokolle in `cloud-state`; bei `read_write` sucht er in `taflux_cloud`. Ruft niemanden innen auf (§9) | `dmz` |
| `taflux-indexer` | Indexdienst: liest die Notizen (committeter Stand, über git) und schreibt als einziger die Suchdatenbanken; beantwortet die Zählungen, für die man den geschlossenen Index braucht (für `cloud` über dessen Protokoll). Hört nur auf seiner festen Adresse innen | `taflux`, `dmz` |
| `postgres` | Suchindex: PostgreSQL 18 mit pgvector (Vektoren) und pg_search (Volltext, BM25); Datenbank `taflux_closed`, partitioniert nach Bundle; Rolle `taflux_indexer` schreibt, Rolle `taflux_closed` liest nur | `taflux` |
| `postgres-cloud` | dasselbe Abbild, nur Datenbank `taflux_cloud`; ohne Sicherung, der Inhalt ist abgeleitet | `dmz` |
| `models` | Modell-Brücke (rpxy): reicht `/v1/embeddings` und `/v1/rerank` an die zwei llama-server auf dem Mac weiter, sonst nichts | `taflux`, `dmz`, `edge` |
| `backup` | pgBackRest (Datenbank) und restic (Bundle), verschlüsselt | `taflux`, `backup-egress` |
| `quarantine-expiry` | löscht einmal täglich, was blind geschrieben wurde und zu lange in Quarantäne lag (`taflux-expire-quarantine`); gleicher Arbeitsbaum `/bundle` | keines |

Woher die Abbilder kommen (ein Abbild ist das fertige Paket, aus dem Docker
einen Container startet):

- `Dockerfile` baut zwei davon: das taflux-Abbild (Abschnitt `runtime`) und
  die Editor-Oberfläche (Abschnitt `editor-ui`). Beide übernehmen ihre
  Dateien aus dem Abschnitt `verify`, entstehen also nur, wenn alle Tests
  grün waren (§8). Was ein solcher Abschnitt («Stufe») ist, erklärt der Kopf
  des `Dockerfile`.
- Die Eingänge und die Modell-Brücke nehmen das fertige rpxy-Abbild (fest
  auf 0.14.0), ihre Konfiguration liegt in `docker/rpxy/`.
- `docker/postgres/` und `docker/backup/` bauen Datenbank und Sicherung.
  Das Postgres-Abbild baut pg_search aus den Quellen (Rust); der erste Bau
  dauert darum 10 bis 30 Minuten.

**Die Modelle laufen nicht in einem Container**, sondern direkt auf dem Mac:
Container haben dort (auch unter OrbStack) keinen Zugriff auf die
Grafikeinheit. Die Suche braucht zwei Modelle, je ein `llama-server`, beide
nur an `127.0.0.1`:

| Port auf dem Mac | Modell | Wofür |
| --- | --- | --- |
| 8081 | Qwen3-Embedding-4B | rechnet für jeden Abschnitt und jede Suchanfrage einen Vektor (2560 Zahlen; im Suchindex die ersten 256) |
| 8082 | Qwen3-Reranker-4B | liest in der Suche der Agenten den Kopf der Treffer zusammen mit der Anfrage nochmals und ordnet ihn neu: die besten 3 der Wortsuche und die besten 5 der Vektoren, nur wenn die beiden nicht einig sind ([ADR 0041](adr/0041-reranker-kopf-aus-beiden-armen.md)). Die Suche im Editor läuft ohne ihn ([ADR 0045](adr/0045-reranker-4b-nur-fuer-agenten.md)) |

Wer was wann tut: Die taflux-Dienste fragen bei jedem Einlesen und jeder
Suche den Dienst `models` (im internen Netz); `models` reicht die Anfrage an
den Mac weiter. Läuft ein Modell nicht, schlägt das Einlesen fehl und wird
beim nächsten Zugriff wiederholt; fällt nur der Reranker aus, liefert die
Suche ihre Treffer in der Reihenfolge ohne Reranker und schreibt eine Zeile
ins Protokoll.

## 2. Inbetriebnahme

Alle Befehle im Projektordner (`~/code/taflux`).

**1. `.env` anlegen.** Vorlage kopieren und ausfüllen:

    cp .env.example .env

Pflicht sind die Passwörter (`POSTGRES_SUPER_PASSWORD`,
`TAFLUX_PG_CLOSED_PASSWORD`, `TAFLUX_PG_CLOUD_PASSWORD`,
`TAFLUX_PG_INDEXER_PASSWORD`, `BACKUP_CIPHER_PASS`, `RESTIC_PASSWORD`), der
Schlüssel des Indexdienstes (`TAFLUX_INDEXER_TOKEN`) und der Git-Autor des Editors (`TAFLUX_GIT_AUTHOR_NAME`,
`TAFLUX_GIT_AUTHOR_EMAIL` — das bist du; er steht in jedem Commit aus dem
Editor). Fehlt ein Pflichtwert, bricht `docker compose` mit «in .env setzen» ab.

Passwörter am besten nur aus Buchstaben und Ziffern. Compose liest Sonderzeichen
richtig, aber `.env` ist keine Shell-Datei: Ein `source .env` bricht bei `&`
oder `;`, und `psql` mit einer URL bei `@`. Die Passphrasen der Sicherungen
(`BACKUP_CIPHER_PASS`, `RESTIC_PASSWORD`) getrennt aufbewahren — ohne sie sind
die Sicherungen verloren.

**2. Wissensbasis anlegen.** `./bundle` muss ein Git-Repository sein; taflux
startet sonst nicht. Leer:

    git init -b main bundle
    git -C bundle -c user.name="Dein Name" -c user.email="du@example.com" \
      commit --allow-empty -m "taflux: init"

Oder ein bestehendes Repository als Kopie: `git clone ~/taflux-knowledge bundle`.
`./bundle` steht in `.gitignore`; es ist ein eigenes Repository.
Ein anderer Ordner als `./bundle`: `TAFLUX_BUNDLE_DIR` in `.env` (alle
Dienste hängen dann diesen Ordner als `/bundle` ein).

**3. Modelle auf dem Mac starten.** Einmalig herunterladen, dann bei jedem
Betrieb zwei `llama-server` laufen lassen (je ein Terminal). Die Befehle
und die Prüfung, ob die Container den Mac erreichen, stehen in §2a.

**4. Bauen und starten.** Der Bau führt alle Tests aus, deshalb dauert er:

    docker compose up --build -d

**Die Modelle aus Schritt 3 müssen vorher laufen** — nicht für den Bau,
aber für den Start, den derselbe Befehl gleich danach macht. Der Bau
selbst braucht sie nicht: Seine Tests rechnen mit einem einfachen
Ersatz-Embedder (`TAFLUX_EMBEDDER=hashing` im `Dockerfile`, Stufe
`verify`). Beim Start aber rechnet der Indexdienst sofort alle Vektoren,
und jede Suche braucht das Embedding-Modell. Laufen die Modelle nicht,
starten die Container trotzdem; der Indexdienst meldet dann
`Embedding service failed (502)` und versucht es beim nächsten Commit oder
spätestens nach 10 Sekunden wieder. Schneller geht es nach dem Start der
Modelle mit `docker compose restart taflux-indexer`.

**5. Prüfen** — siehe §3.

## 2a. Modelle auf dem Mac

Alle Befehle im Terminal des Mac, nicht im Container. Ablage hier:
`~/models/qwen3`.

**Embedding-Modell herunterladen** (rund 4,3 GB, das offizielle GGUF von
Qwen in 8 Bit):

    mkdir -p ~/models/qwen3 && cd ~/models/qwen3
    curl -L -o Qwen3-Embedding-4B-Q8_0.gguf \
      https://huggingface.co/Qwen/Qwen3-Embedding-4B-GGUF/resolve/main/Qwen3-Embedding-4B-Q8_0.gguf

**Reranker selbst umwandeln.** Von Qwen gibt es kein GGUF des Rerankers, und
manche fremden Umwandlungen liefern für alle Texte Werte nahe null. Sicher
ist die eigene Umwandlung mit dem Skript von llama.cpp, das den
Bewertungskopf des Rerankers mitnimmt. Vorgabe ist
Qwen3-Reranker-4B (rund 8 GB Download, rund 4,3 GB Ergebnis). In den
Prüf-Suchen verschlechterte er keinen Treffer; der zuvor vorgegebene 0.6B
tat das bei einem von 18 und bewertete bei einzelnen Wörtern richtige
Treffer schlechter als Anfragen, zu denen nichts passt
([ADR 0045](adr/0045-reranker-4b-nur-fuer-agenten.md)):

    cd ~/models/qwen3
    python3 -m venv .venv && source .venv/bin/activate
    pip install -U "huggingface_hub[cli]" gguf torch safetensors sentencepiece transformers numpy
    hf download Qwen/Qwen3-Reranker-4B --local-dir Qwen3-Reranker-4B-src
    git clone --depth 1 https://github.com/ggml-org/llama.cpp ~/code/llama.cpp
    python ~/code/llama.cpp/convert_hf_to_gguf.py --outtype q8_0 \
      --outfile Qwen3-Reranker-4B-Q8_0.gguf Qwen3-Reranker-4B-src
    deactivate

Der 4B braucht für einen Text rund 0,14 s (gemessen auf dem Mac
des Betreibers), die Texte einer Suche nacheinander; eine Suche mit
Reranker dauert damit rund 1–2 s. Reicht der Arbeitsspeicher nicht, geht
dasselbe mit `Qwen3-Reranker-0.6B` (rund 1,2 GB Download, 0,6 GB Ergebnis;
im Namen überall `4B` durch `0.6B` ersetzen), oder der Reranker bleibt
aus: `TAFLUX_RERANKER=none` in `.env`.

**Schlüssel anlegen, einmalig.** Ohne Schlüssel kann jedes Programm, das
den Port erreicht, die Modelle benutzen: jeder Container auf dem Mac
(`host.docker.internal` erreicht auch Dienste an `127.0.0.1`) und über einen Trick mit dem Namensdienst (DNS-Rebinding) auch
eine Webseite im Browser. Der Schlüssel liegt in einer Datei, die nur du
lesen kannst:

    ( umask 077; openssl rand -hex 32 > ~/models/qwen3/api-keys.txt )
    cat ~/models/qwen3/api-keys.txt

Die angezeigte Zeichenfolge in `.env` bei `TAFLUX_MODEL_API_KEY=` eintragen.
Stimmen die beiden nicht überein, antworten die Server mit «401» und die
Suche meldet einen Fehler.

**Starten**, je in einem eigenen Terminal (beide nur an `127.0.0.1`). Neben
dem Schlüssel sperrt `--cors-origins` jede Webseite aus. Erlaubt ist nur
eine Herkunft: der Name der Modell-Brücke, `http://models:8080`. Ohne die
Option erlaubt llama-server jede Herkunft. Den
Namen der Brücke braucht es, weil llama-server bei einer Anfrage ohne
`Origin`-Kopf den `Host`-Kopf als Herkunft nimmt, und die Brücke reicht
`Host: models:8080` weiter. Fehlt der Eintrag, antwortet der Server den
taflux-Diensten mit «403 Cross-origin request not allowed», und Indexdienst,
Suche und Kantenvorschläge scheitern. Eine Webseite im Browser bleibt
trotzdem gesperrt: Sie schickt ihre eigene Adresse als `Origin`. Ebenso
DNS-Rebinding, bei dem eine fremde Webseite ihren Namen auf `127.0.0.1`
zeigen lässt: Dann steht ihr Name im `Host`, nicht `models:8080`.

    llama-server -m ~/models/qwen3/Qwen3-Embedding-4B-Q8_0.gguf \
      --embedding --pooling last -c 8192 -ub 8192 -ngl 99 \
      --host 127.0.0.1 --port 8081 \
      --api-key-file ~/models/qwen3/api-keys.txt \
      --cors-origins http://models:8080 --no-cors-credentials

    llama-server -m ~/models/qwen3/Qwen3-Reranker-4B-Q8_0.gguf \
      --reranking --pooling rank -c 8192 -ub 8192 -ngl 99 \
      --host 127.0.0.1 --port 8082 \
      --api-key-file ~/models/qwen3/api-keys.txt \
      --cors-origins http://models:8080 --no-cors-credentials

Zusammen brauchen sie geschätzt rund 10 GB Arbeitsspeicher (mit dem
Reranker 0.6B rund 6 GB).

**Sprachmodell für die Kantenvorschläge (nicht Vorgabe,
[ADR 0085](adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md)).**
Nur nötig, wenn unter Einstellungen → Prüfrhythmus die Kantenvorschläge
eingeschaltet sind; ohne sie fragt `taflux-suggester` kein Modell. Er
erreicht das Modell über die LLM-Brücke (`llm-bridge`,
`docker/rpxy/llm.toml`) an `127.0.0.1:8083`. Vorgabe ist Gemma 4 26B A4B
in der QAT-Fassung (quantization-aware training: das Modell wurde für die
4-Bit-Form trainiert und verliert darin weniger, ein Mixture-of-Experts-Modell: 
26 Milliarden Parameter, je Wort rechnen davon nur rund 4 Milliarden, darum
schneller als die Grösse vermuten lässt). llama.cpp lädt die Datei beim
ersten Start selbst herunter (`-hf`, mehrere GB, in seinen eigenen
Zwischenspeicher):

    llama-server -hf lmstudio-community/gemma-4-26B-A4B-it-QAT-GGUF:Q4_0 \
      --jinja -c 16384 -ngl 99 \
      --host 127.0.0.1 --port 8083 \
      --api-key-file ~/models/qwen3/api-keys.txt \
      --cors-origins http://llm-bridge:8080 --no-cors-credentials

In `--cors-origins` steht hier der Name der LLM-Brücke, `llm-bridge:8080`,
aus demselben Grund wie oben bei Embedding und Reranker.

Gemma 4 braucht eine aktuelle Fassung von llama.cpp (mit dem Chat-Format
von Gemma 4, `--jinja`); vorher `brew upgrade llama.cpp`. Nicht auf dem
Mac des Betreibers geprüft. Prüfen, direkt auf dem Mac (erwartet: eine
Antwort mit `choices`):

    KEY=$(cat ~/models/qwen3/api-keys.txt)
    curl -s http://127.0.0.1:8083/v1/chat/completions -H "Authorization: Bearer $KEY" \
      -H 'Content-Type: application/json' \
      -d '{"messages":[{"role":"user","content":"Sag nur: ok"}]}' | head -c 300; echo

**Mehrere Texte gleichzeitig (nicht Vorgabe).** Der Reranker liest die
Texte einer Suche einen nach dem anderen. Mit `--parallel N` liest
`llama-server` bis zu N gleichzeitig; dafür teilt er den Speicher für den
Text (`-c`) auf die N auf, also `-c` mal N setzen, damit jeder Text gleich
viel Platz behält. Beispiel für 4 gleichzeitig:

    llama-server -m ~/models/qwen3/Qwen3-Reranker-4B-Q8_0.gguf \
      --reranking --pooling rank -c 32768 -ub 8192 -ngl 99 --parallel 4 \
      --host 127.0.0.1 --port 8082 \
      --api-key-file ~/models/qwen3/api-keys.txt \
      --cors-origins http://models:8080 --no-cors-credentials

Das braucht deutlich mehr Arbeitsspeicher und Grafikspeicher, beim 4B
mehrere GB mehr. Auf einem Rechner, der auch sonst arbeitet, ist das zu
viel; darum ist es nicht die Vorgabe. Taflux selbst ändert sich dafür
nicht: Es schickt alle Texte einer Suche in einer Anfrage.

**Dateien prüfen, bevor man startet** (ein Download
vom 19. November war nach 2,3 MB abgebrochen, der Reranker fehlte ganz;
`llama-server` meldet dann «string length … exceeds remaining file size»,
und der Indexdienst scheitert mit «Embedding service failed (502)»):

    ls -l ~/models/qwen3/*.gguf
    head -c 4 ~/models/qwen3/Qwen3-Embedding-4B-Q8_0.gguf; echo

Erwartet: das Embedding rund 4,28 GB (4 279 660 224 Bytes), der selbst
umgewandelte Reranker 4B rund 4,28 GB (4 279 675 680 Bytes;
je nach Version von llama.cpp leicht anders; der 0.6B rund 0,6 GB), und jede
Datei beginnt mit `GGUF`. Einen abgebrochenen Download
setzt man fort, ohne eine Fehlerseite in die Datei zu schreiben:

    cd ~/models/qwen3
    curl -L --fail -C - -o Qwen3-Embedding-4B-Q8_0.gguf \
      https://huggingface.co/Qwen/Qwen3-Embedding-4B-GGUF/resolve/main/Qwen3-Embedding-4B-Q8_0.gguf

Der Reranker entsteht durch die Umwandlung oben; `hf download` setzt
einen abgebrochenen Download von selbst fort.

**Nach einem Neustart des Mac** laufen die beiden Server nicht mehr; der
Indexdienst meldet dann «Embedding service failed (502)» und schreibt
nichts, bis sie wieder laufen («503 Loading model» heisst: der Server
lädt noch). Er versucht es alle 10 Sekunden von selbst.

**Prüfen, direkt auf dem Mac.** Ohne Schlüssel wird abgewiesen (Antwort
`401`):

    curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8081/v1/embeddings \
      -H 'Content-Type: application/json' -d '{"input":["x"]}'

Mit Schlüssel liefert der Embedding-Server 2560 Zahlen:

    KEY=$(cat ~/models/qwen3/api-keys.txt)
    curl -s http://127.0.0.1:8081/v1/embeddings -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
      -d '{"input":["Kündigungsfrist"]}' | python3 -c 'import sys,json; print(len(json.load(sys.stdin)["data"][0]["embedding"]))'

Der Reranker gibt dem passenden Text einen hohen Wert (nahe 1) und dem
unpassenden einen tiefen. Stehen beide nahe 0, ist die Modelldatei kaputt:

    curl -s http://127.0.0.1:8082/v1/rerank -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
      -d '{"query":"Wie lang ist die Kündigungsfrist?","documents":["Die Kündigungsfrist beträgt drei Monate.","Der Kantinenplan hängt im Flur."]}'

**Prüfen, ob die Container den Mac erreichen.** Unter OrbStack erreicht ein
Container Dienste, die auf dem Mac nur an `127.0.0.1` lauschen. Dieser Befehl fragt von einem Wegwerf-Container aus; die
Antwort ist `{"status":"ok"}` (`/health` braucht keinen Schlüssel):

    docker run --rm curlimages/curl -s http://host.docker.internal:8081/health

Kommt keine Antwort, müssten die Server an eine andere Adresse gebunden
werden — dann nicht selbst ändern, sondern melden: An `0.0.0.0` wären die
Modelle im ganzen Netzwerk erreichbar.

Wenn Compose läuft, dasselbe durch die Modell-Brücke (Antwort: 2560):

    docker compose exec taflux-editor node -e \
      "fetch('http://models:8080/v1/embeddings',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+process.env.TAFLUX_EMBED_API_KEY},body:JSON.stringify({input:['x']})}).then(r=>r.json()).then(j=>console.log(j.data[0].embedding.length))"

## 3. Prüfen

    docker compose ps

In der Spalte PORTS tragen nur die drei Eingänge einen Eintrag, und zwar
genau diese: `gateway-editor` `127.0.0.1:8848->8080/tcp`, `gateway-local`
`127.0.0.1:8849->8080/tcp`, `gateway-cloud` `127.0.0.1:8850->8080/tcp`. Steht
bei einem anderen Dienst etwas mit `->`, stimmt der Aufbau nicht.

Erreichen die Eingänge die taflux-Dienste? Jede Zeile antwortet
`{"status":"ok"}`:

    curl -s http://127.0.0.1:8848/health; echo
    curl -s http://127.0.0.1:8849/health; echo
    curl -s http://127.0.0.1:8850/health; echo

Liefert der Editor-Eingang die Oberfläche aus? Die Antwort ist
`<title>taflux</title>`:

    curl -s http://127.0.0.1:8848/ | grep -o '<title>[^<]*</title>'

Reicht ein Eingang die Antwort des MCP-Servers als Datenstrom durch? Die
Antwort beginnt mit `event: message` und nennt in `serverInfo` den Server:

    curl -sN -X POST http://127.0.0.1:8849/mcp \
      -H 'Content-Type: application/json' \
      -H 'Accept: application/json, text/event-stream' \
      -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'

Dann im Browser `http://127.0.0.1:8848` öffnen — der Editor.

Die Grenze nach draussen (§7) — der taflux-Dienst darf kein Internet haben:

    docker compose exec taflux-editor node -e \
      "fetch('https://example.com').then(()=>console.log('FEHLER: hat Internet')).catch(()=>console.log('ok: kein Internet'))"

Die Trennung der Netze: Aus dem Cloud-Container scheitern
die Verbindungen zum PostgreSQL mit `taflux_closed`, zum Indexdienst und zu
den Endpunkten innen; die eigene Datenbank erreicht er. Jede Zeile beginnt
mit `ok`, das Skript endet mit 0:

    bash docker/check-separation.sh

Die Modelle über die Modell-Brücke: §2a, letzter Befehl.

Suchindex und Abschnittsverzeichnis liegen in Postgres. Der Indexdienst füllt beide
bei seinem Start, bevor er Anfragen annimmt, und danach nach jedem Commit
(ADR 0028). Die Listen des Editors kommen aus dem Abschnittsverzeichnis (ADR 0024);
bis der erste Lauf fertig ist, sagt der Editor «Die Liste ist noch nicht
bereit». Danach:

    docker compose exec postgres \
      psql -U taflux_closed -d taflux_closed -c "SELECT count(*) FROM docs"

## 4. Laufender Betrieb

    docker compose logs -f gateway-editor taflux-editor   # Protokolle verfolgen
    docker compose down                           # anhalten; Volumes bleiben
    docker compose up --build -d                  # nach einem Update neu bauen

`docker compose down -v` löscht zusätzlich die Volumes, also Suchindex und
Abschnittsverzeichnis. Der Indexdienst baut beide beim nächsten Start aus `./bundle`
neu. Die Modelle liegen auf dem Mac und bleiben.

**git-Wartung in der Nacht:** Ohne Einstellung packt git seine Objekte
nach Commits selbst (`git maintenance run --auto`), mitten in der Arbeit.
Mit `TAFLUX_GIT_MAINTENANCE_AT=02:30` lässt jeder Dienst, der ins
Repository schreibt, diese Wartung nach Commits weg, und der Server des
Editors führt sie um 02:30 unter der Schreibsperre aus: den Commit-Graph
mit Pfadfiltern (beschleunigt das Lesen der Historie einer Datei) und das
schrittweise Packen der Objekte. Die Einstellung gehört darum zu **jedem**
Dienst, der ins Repository schreibt (Server des Editors, lokaler
Endpunkt, Ablauf der Quarantäne). Die Konfiguration des Repositories
ändert taflux dabei nicht.

**Prüfen und reparieren** (ADR 0025, 0027, 0064): Der Indexdienst prüft
von selbst jedes Bundle einmal je Umlauf gegen die Notizen in git
(Vorgabe: ein Umlauf in 7 Tagen, gleichmässig verteilt;
`TAFLUX_INDEXER_CHECK_CYCLE_DAYS`, 0 schaltet ab). Er vergleicht Suchindex
und Abschnittsverzeichnis des Bundles und zählt doppelte Abschnitts-Ids.
Abweichende Einträge im Abschnittsverzeichnis liest er gleich neu ein; den
Suchindex repariert er nicht. Welche Notizen abweichen, steht im Protokoll
des Indexdienstes (`docker compose logs taflux-indexer | grep consistency`).
Im Editor sieht ein Admin bei jedem Bundle unter «Prüfen…», wann es zuletzt
geprüft wurde und was gefunden wurde; dort kann er es jetzt prüfen, neu
einlesen (`rebuild_index` mit `bundle`) oder seine Vektoren neu berechnen
(`recompute_vectors`). «Konsistenz prüfen» in den Einstellungen
(`check_consistency`) startet einen Umlauf über alle Bundles sofort.
«Index neu bauen» (`rebuild_index` ohne `bundle`) liest Suchindex und
Abschnittsverzeichnis ganz neu aus git.

**Betriebsmeldungen** (ADR 0065): Was Server und Indexdienst im Betrieb
bemerken — ein Commit über den Index von git und warum, ein Fund der
Prüfung, eine doppelte Abschnitts-Id —, steht in `./bundle/.taflux/meldungen/`
und im Editor für Admins unter Einstellungen → «Betriebsmeldungen», mit einer
Zahl am Zahnrad. Dort steht auch ein Bericht für die Entwickler zum Kopieren
oder Herunterladen; taflux sendet nichts selbst.

**Verfall der Quarantäne**. Was ein Endpunkt blind
geschrieben hat (Profil `write-only`), liegt in Quarantäne, bis ein Mensch
es freigibt oder bestätigt. Was länger liegt als `quarantine_expiry_days`
in `schema/repo.md`, löscht der Dienst `quarantine-expiry` einmal täglich
um `TAFLUX_QUARANTINE_EXPIRY_AT` (Vorgabe 04:43, UTC, also 05:43
Schweizer Winterzeit). Er schreibt einen Commit unter
`process:quarantine-expiry-<Datum>`; der gelöschte Text bleibt in der
Geschichte von git. Wann er das nächste Mal läuft und was er gelöscht hat,
steht im Protokoll:

    docker compose logs quarantine-expiry

Von Hand geht es auch, zum Beispiel um
zuerst nur zu sehen, was wegfiele (ohne `--commit` löscht es nichts):

    docker compose run --rm quarantine-expiry \
      node packages/mcp-server/dist/bin/expire-quarantine.js --root /bundle

**Eine Datei an taflux vorbei geändert und nicht committet** (ADR 0026):
taflux schreibt nicht darüber. Der Editor sagt es oben in der Notiz;
jedes Speichern in diese Datei wird abgelehnt (`uncommitted_change`), bis
die Änderung von Hand committet oder verworfen ist.

**Speicher der Datenbanken.** PostgreSQL hält gelesene Seiten in seinem
Cache (`shared_buffers`). taflux setzt ihn für die geschlossene Datenbank
auf 1 GB (`TAFLUX_PG_SHARED_BUFFERS`) und für die Cloud-Datenbank auf
256 MB (`TAFLUX_PG_CLOUD_SHARED_BUFFERS`); die Vorgabe von PostgreSQL wären
128 MB. Die Vektoren und der Index der Wortsuche lesen daraus. Docker muss
dem Container mindestens so viel Speicher geben, dazu Platz für die
Abfragen (Docker Desktop: Einstellungen → Resources). Startet `postgres`
nach einer Erhöhung nicht mehr, steht im Protokoll `could not map anonymous
shared memory`: dann den Wert senken oder Docker mehr Speicher geben. Die
Werte sind nicht gemessen; bei der Mini-Firma (rund 10 000 Abschnitte)
passt der ganze Suchindex hinein, bei 1 000 000 Notizen nur ein Teil.

**Sehr häufige Wörter in der Wortsuche.** Ein Wort, das in fast jedem
Abschnitt steht, kostet die Wortsuche Zeit (gemessen: 140 ms bei 800 000
lesbaren Abschnitten) und trägt zur Rangfolge kaum etwas bei. Die
Stoppwörter (`TAFLUX_FTS_STOPWORDS`, `TAFLUX_FTS_EXTRA_STOPWORDS` in
`compose.yaml`) fangen nur Füllwörter wie «der», «und», «wer» oder «beim»,
keine Fachwörter: Ein Wort wie «Brandschutz» in einer Firma für Brandschutz
fangen sie nicht. Man kann es in `TAFLUX_FTS_EXTRA_STOPWORDS` aufnehmen; dann
übergeht die Wortsuche es ganz, auch in «Brandschutz Sprinkler», und findet
es nur noch die Bedeutungssuche. Eine Änderung der Stoppwörter baut den
Suchindex neu (die Vektoren kommen aus dem Cache). Empfehlung: nur, wenn
ein einzelnes Wort die Suche spürbar bremst.

Meldungen, die harmlos sind:

- `[taflux] reranker failed, search kept its order` — der Reranker auf dem
  Mac läuft nicht oder antwortet nicht. Die Suche liefert weiter, nur ohne
  Neuordnung. Harmlos für die Sicherheit, aber ein Zeichen, dass §2a nicht
  läuft.
- `postgres … database system was not properly shut down; automatic recovery`
  — nach einem harten Abbruch; Postgres stellt sich selbst wieder her.

## 5. Sichern und Wiederherstellen

**Was gesichert wird** (Dienst `backup`, Regeln in
`docker/backup/backup.sh`):

| Was | Womit | Wann | Wohin |
| --- | --- | --- | --- |
| Datenbank `taflux_closed` (Server `postgres`) | pgBackRest, AES-256-CBC | je nach `BACKUP_PROFILE`, siehe unten; WAL laufend | `./backups/pgbackrest` |
| Wissensbasis `./bundle`, mit dem Audit-Log in `./bundle/.taflux/audit/` | restic, immer verschlüsselt | stündlich (:17) | `./backups/restic` |
| Datenbank `taflux_cloud` (Server `postgres-cloud`) | **nicht gesichert** | – | – |
| Volume `cloud-state` (Ordner des Cloud-Endpunkts) | **nicht gesichert** | – | – |

**Was nicht gesichert wird, und was dann verloren ist.** Den Index in
`taflux_cloud` baut der Indexdienst aus `./bundle` neu auf; verloren sind
nur die Zahlen, die er für frühere Auslieferungen des Raums `cloud`
nachgezählt hat (Tabelle `delivery_omissions`). Im Volume `cloud-state`
liegen das Audit-Log des Cloud-Endpunkts (welche Auslieferungen er
gemacht hat, mit den Texten der Anfragen) und seine Zählanfragen
(`count-requests.jsonl`, ebenfalls mit Anfragetexten). Geht es verloren,
fehlt dieses Protokoll. Ob es gesichert werden soll, ist offen: Eine
Sicherung bewahrt die Anfragetexte länger auf, und für sie gibt es noch
keine Aufbewahrungsfrist
([`further_dev/delivery-omissions-sichern-und-datenschutz.md`](further_dev/delivery-omissions-sichern-und-datenschutz.md)).

`./backups` ist die Vorgabe. Ein anderer Ordner, zum Beispiel eine
externe Festplatte: `TAFLUX_BACKUP_DIR` in `.env` (Docker muss ihn
einhängen dürfen; Docker Desktop: Settings → Resources → File sharing).
In den Beispielen unten dann diesen Ordner statt `./backups` lesen.

**Wann, und wie lange: `BACKUP_PROFILE` in `.env`.** cron startet jede
Stunde um :17 einen Lauf, und der Lauf entscheidet anhand der vorhandenen
Sicherungen, was fällig ist. Ein Tag beginnt um 02:37 (UTC). Was der Rechner
im Ruhezustand verpasst hat, holt der nächste Lauf nach dem Aufwachen nach;
cron allein holt nichts nach.

| | `default` (Vorgabe) | `sparse` (Demo, Laptop) |
| --- | --- | --- |
| Vollsicherung | wenn die letzte 7 Tage zurückliegt | wenn die letzte 30 Tage zurückliegt (`BACKUP_RETENTION_FULL`) |
| täglich (ab 02:37, sonst nachgeholt) | differenziell | inkrementell |
| stündlich | inkrementell | nur das Bundle |
| behalten | die letzten 4 Vollsicherungen (`BACKUP_RETENTION_FULL`) mit allem, was darauf aufbaut | die neueste Vollsicherung, die mindestens 30 Tage alt ist, und alles Jüngere: also zwei, für höchstens einen Tag nach einer neuen Vollsicherung drei |
| WAL (jeder Zeitpunkt) | seit der ältesten Vollsicherung | nur seit der letzten Sicherung; davor nur die Sicherungen selbst |
| Kompression | gz | zstd |
| restic behält (`RESTIC_KEEP_HOURLY/DAILY/WEEKLY`) | 48 stündlich, 14 täglich, 8 wöchentlich | 48 stündlich, 62 täglich |

Beim ersten Start legt der Dienst die Repositorien an und macht sofort eine
Vollsicherung; bei jedem weiteren Start nur, was fällig ist. Ein Lauf, der
noch nicht fertig ist, lässt den nächsten ausfallen. Mit `BACKUP_TARGET=s3`
gehen Bundle **und** das pgBackRest-Repo zusätzlich per restic nach S3
(`RESTIC_REPOSITORY`, `AWS_*` in `.env`).

**Datenbank und Bundle, die zusammengehören.** Ein restic-Schnappschuss,
der im selben Lauf wie eine Datenbanksicherung entsteht, trägt deren Namen
als Tag, zum Beispiel `db:20261208-023701F_20261209-031701I`
(`restic snapshots --tag db:<name>`). Innerhalb des WAL-Zeitraums lässt sich
die Datenbank auch auf die Zeit eines beliebigen Schnappschusses
zurücksetzen (pgBackRest `--type=time --target=…`).

**Profil wechseln.** `BACKUP_PROFILE` in `.env` setzen und `postgres` und
`backup` neu starten (`docker compose up -d postgres backup`). Beim Wechsel
zu `sparse` bleiben die vorhandenen Vollsicherungen 30 Tage liegen, denn
keine ist so alt. Wer sie sofort los sein will, behält nur die neueste
samt allem, was darauf aufbaut (löscht endgültig):

    docker compose exec -u postgres backup pgbackrest --stanza=taflux expire \
      --repo1-retention-full-type=count --repo1-retention-full=1

**Nachsehen, was da ist** (bei laufendem Dienst):

    docker compose exec backup su postgres -s /bin/bash -c \
      'pgbackrest --stanza=taflux info'
    docker compose exec backup su postgres -s /bin/bash -c \
      'set -a; source /etc/taflux-backup-env; set +a; restic snapshots'

**Die Wissensbasis wiederherstellen.** Sie ist die Quelle der Wahrheit; der
Index baut sich aus ihr neu. In `backup` ist `./bundle` nur lesbar eingehängt,
deshalb zuerst nach `./backups/wiederherstellung` und dann von Hand umstellen:

    docker compose exec backup su postgres -s /bin/bash -c \
      'set -a; source /etc/taflux-backup-env; set +a;
       restic restore latest --target /backups/wiederherstellung'
    # Ergebnis: ./backups/wiederherstellung/bundle
    docker compose down
    mv bundle bundle.vorher && mv backups/wiederherstellung/bundle bundle
    docker compose up -d

Statt `latest` eine Kennung aus `restic snapshots` für einen älteren Stand.

**Die Datenbank wiederherstellen.** Meist unnötig: Fehlt der
Index oder ist er beschädigt, genügt ein Neuaufbau aus `./bundle`
(`rebuild_index`, oder von selbst beim nächsten Zugriff). Geht die
Datenbank eines filternden Raums verloren und wird sie aus `./bundle` neu
aufgebaut, fehlen die Zahlen, die der Indexdienst für frühere
Auslieferungen nachgezählt hat (Tabelle `delivery_omissions`);
`rebuild_index` lässt diese Tabelle stehen. Im Compose liegt sie in der
Datenbank `taflux_cloud` auf `postgres-cloud`, und die sichert pgBackRest
nicht (dort läuft kein `archive_mode`; gesichert wird nur `postgres` mit
`taflux_closed`). Geht diese Datenbank verloren, sind die Zahlen darum
verloren
([`further_dev/delivery-omissions-sichern-und-datenschutz.md`](further_dev/delivery-omissions-sichern-und-datenschutz.md)).
Die Wiederherstellung über pgBackRest spart den Neuaufbau und die
Vektoren (bei der Demo mit `fachwissen` eine Stunde Modellzeit).

**Geübt am 2026-12-08** mit dem Aufbau der Mini-Firma
([`getting-started-demo/03-mini-firma-rauthy.md`](getting-started-demo/03-mini-firma-rauthy.md)):
Datenbank-Volume gelöscht, Bundle weggelegt, beides aus der Sicherung
zurück, Stand im Editor geprüft. Die Befehle unten sind die von damals;
`docker compose` steht für den Aufruf des Aufbaus, bei den Demo-Aufbauten
mit `-p`, `--env-file` und `-f` (der Alias `tc` der Anleitungen). Die
Volume-Namen beginnen mit dem Projektnamen (`taflux-mini_pgdata`). Die
Pfade gelten für die Vorgaben `./bundle` und `./backups`; bei einem
Demo-Aufbau `daten/<aufbau>/bundle` und `daten/<aufbau>/sicherung`.

1. **Den Stand wählen.** Datenbank und Bundle müssen zusammenpassen. Ein
   restic-Schnappschuss, der im selben Lauf wie eine Datenbanksicherung
   entstand, trägt deren Namen als Tag (`db:<name>`):

       docker compose exec backup su postgres -s /bin/bash -c \
         'set -a; source /etc/taflux-backup-env; set +a; restic snapshots'
       docker compose exec -u postgres backup pgbackrest --stanza=taflux info

   Gewählt: ein Schnappschuss mit Tag `db:<name>` und die Sicherung `<name>`.

2. **Alles anhalten:** `docker compose down` (ohne `-v`: die Volumes
   bleiben).

3. **Das Bundle zurückholen**, falls es verloren oder beschädigt ist. Das
   kaputte zuerst zur Seite legen, nicht löschen (`mv bundle
   bundle.vorher`). Dann in den Sicherungsordner wiederherstellen und an
   seinen Platz schieben:

       docker compose run --rm --no-deps --entrypoint bash backup -c \
         'RESTIC_REPOSITORY=/backups/restic restic restore <schnappschuss> --target /backups/wiederherstellung'
       rmdir bundle 2>/dev/null     # leerer Ordner, den Docker angelegt hat
       mv backups/wiederherstellung/bundle bundle
       git -C bundle status --short # erwartet: leer

   Bei S3 statt `/backups/restic` den Wert von `RESTIC_REPOSITORY` aus
   `.env`.

4. **Die Datenbank zurückholen.** Ist das Volume beschädigt, es löschen
   (`docker volume rm <projekt>_pgdata`); pgBackRest braucht ein leeres
   Verzeichnis oder `--delta`. `--type=immediate` hält die Datenbank beim
   Ende der gewählten Sicherung an, passend zum Schnappschuss aus Schritt 1:

       docker compose run --rm --no-deps --entrypoint bash backup -c '
         write-pgbackrest-conf.sh &&
         mkdir -p /var/lib/postgresql/18/docker &&
         chown -R postgres:postgres /var/lib/postgresql &&
         chmod 700 /var/lib/postgresql/18/docker &&
         su postgres -s /bin/bash -c "pgbackrest --stanza=taflux \
           --set=<name> --type=immediate --target-action=promote restore"'

   Erwartet: «restore command end: completed successfully». Eine Warnung
   «unknown group 'root' in backup manifest» ist harmlos. Andere Ziele:
   ohne `--set` und `--type` der neueste Stand (alles WAL bis zuletzt;
   dann auch den neuesten Schnappschuss nehmen), oder ein Zeitpunkt
   innerhalb des WAL-Zeitraums mit `--type=time --target="2026-12-08
   09:30:00+00"`.

5. **Nur Postgres starten** und die Wiederherstellung abschliessen lassen:

       docker compose up -d postgres
       docker compose logs --tail 20 postgres

   Erwartet: «restored log file … from archive», «selected new timeline
   ID: 2», «archive recovery complete», «database system is ready to accept
   connections». Die Meldungen «unable to find 0000000x.history» sind
   normal.

6. **Prüfen**, dass der Inhalt da ist (keine der Zahlen 0):

       docker compose exec postgres psql -U postgres -d taflux_closed -tAc \
         "SELECT count(*) FROM docs UNION ALL SELECT count(*) FROM cache.embeddings"

7. **Alles starten und gleich sichern.** Seit der Wiederherstellung läuft
   die Datenbank auf einer neuen Zeitlinie, für die es noch keine
   Sicherung gibt; der stündliche Lauf sichert erst, wenn wieder eine
   fällig ist:

       docker compose up -d
       docker compose exec backup /usr/local/bin/taflux-backup.sh incr

   Erwartet: «done (incr)». Die Warnung «a timeline switch has occurred …
   enabling delta checksum» ist nach einer Wiederherstellung normal.

8. **Im Editor nachsehen**, ob ein bekannter Stand da ist (zum Beispiel
   die letzte Änderung vor der gewählten Sicherung). `bundle.vorher` und
   `backups/wiederherstellung` erst danach löschen.

<a id="tfx-6a395bb"></a>
### Vektoren sichern und einspielen

Die Vektoren aller Abschnitte zu rechnen ist das Teuerste am Einlesen: Für
die Demo «Ingenieurbüro» mit dem Bundle `fachwissen` (rund 10 000
Abschnitte) braucht das Modell auf einem Mac etwa eine Stunde. Der
Indexdienst legt jeden Vektor im Cache ab, der Tabelle `cache.embeddings`
in `taflux_closed`, gefunden über eine Prüfsumme des Textes, das Modell
und die Version der Aufbereitung. Zwei Skripte sichern diese Tabelle
verschlüsselt nach S3 und spielen sie wieder ein, zum Beispiel auf einem
langsamen Rechner für Vorführungen oder nach dem Löschen der Datenbank.
Danach liest der Indexdienst alles in wenigen Minuten ein und fragt das
Modell nur nach Texten, die neu sind.

Das ersetzt die Sicherung oben nicht: Gesichert werden nur Vektoren, keine
Texte und kein Suchindex. Für `test:demo` bringt es nichts; dort rechnet
ein Verfahren ohne Modell die Vektoren in Sekunden.

**Einmal einrichten** (auf dem Mac): `age` verschlüsselt die Datei, die
AWS CLI lädt sie nach S3.

    brew install age awscli
    mkdir -p ~/.config/taflux
    age-keygen -o ~/.config/taflux/vektoren-age.key
    age-keygen -y ~/.config/taflux/vektoren-age.key   # öffentlicher Schlüssel, age1…
    export AGE_RECIPIENT=$(age-keygen -y ~/.config/taflux/vektoren-age.key)
    aws configure                                      # Zugang zu S3

Die Schlüsseldatei `~/.config/taflux/vektoren-age.key` zusätzlich an einem
anderen Ort aufbewahren: Ohne sie ist jede Sicherung unlesbar. Für ein S3
ausserhalb von Amazon zusätzlich `AWS_ENDPOINT_URL` setzen.

**Sichern** (bei laufendem Betrieb; das Skript liest nur):

    AGE_RECIPIENT=age1… bash scripts/vectors-backup.sh s3://<bucket>/<ordner>/
    AGE_RECIPIENT=age1… bash scripts/vectors-backup.sh             # in den Ordner backups/ des Repos

Die Datei heisst `vectors-<datum>-v<N>.tsv.gz.age`. `N` beginnt bei 1 und
zählt hoch, wenn am selben Tag schon eine Sicherung im selben Ziel liegt.
Laufen mehrere PostgreSQL-Container (etwa einer für Tests), nennt
`TAFLUX_PG_CONTAINER=<name>` den richtigen; das gilt auch beim Einspielen.

Erwartet: «== Vectors in …» mit der Zahl der Vektoren je Modell, die Grösse
der verschlüsselten Datei («== encrypted: …»; bei rund 10 000 Vektoren des
Modells Qwen3-Embedding-4B um 110 MB) und
«== Done: s3://…/vectors-<datum>-v<N>.tsv.gz.age».

**Einspielen.** Die Reihenfolge zählt: Der Indexdienst fragt den Cache
einmal zu Beginn eines Durchgangs, was fehlt. Ein Durchgang, der schon
läuft, rechnet darum trotzdem alles. Das Skript verweigert sich, solange
der Indexdienst läuft. Mit der Abkürzung `tc` aus der Anleitung des
Betriebs (`docker compose -p … --env-file …`):

    tc stop taflux-indexer
    bash scripts/vectors-restore.sh s3://<bucket>/<ordner>/vectors-<datum>-v<N>.tsv.gz.age
    tc start taflux-indexer

Ohne Angabe einer Datei nimmt das Skript die neueste Sicherung im Ordner
`backups/` des Repos (spätestes Datum, dann höchstes `N`).

Erwartet: «== Vectors in cache: before …, now …», darunter die Zahl je
Modell und «== Now start the index service.».
Das Skript fügt nur hinzu; ein Vektor, der schon da ist, bleibt. Ein
Vektor eines anderen Modells oder einer anderen Aufbereitung schadet
nicht: Der Cache nimmt nur Vektoren des eingestellten Modells. In einer
frischen Datenbank legt das Skript die Tabelle so an, wie der Indexdienst
es täte (geprüft in `packages/retrieval/test/vector-cache-scripts.test.ts`),
und die lesende Rolle bekommt kein Recht darauf.

Den Fortschritt eines Einlesens zeigt die Tabelle ebenfalls: Der Cache
schreibt nach jeder Portion von 200 Vektoren.

    docker exec <postgres-container> psql -U postgres -d taflux_closed -tAc 'SELECT count(*) FROM cache.embeddings'

---

## 6. Warum überhaupt Container

Nicht wegen der Verpackung, und **nicht**, um Instanzen voneinander abzuschotten.
Alle taflux-Dienste teilen sich dieselbe Wissensbasis; getrennte Bestände wären
das Gegenteil dessen, was das System tut.

Container leisten hier zwei Dinge:

1. **Ein Prozess je Endpunkt, mit sauber getrennter Konfiguration.** Ein
   Endpunkt bedient genau einen Vertrauensraum (einen eigenen Suchindex mit
   genau dem Wissen, das ein bestimmtes Modell sehen darf),
   und `TAFLUX_TRUST_SPACE` liegt in der Dienstdefinition statt in einem
   Startskript, das jemand kopiert und vergisst anzupassen.
2. **Kein Gateway nach draussen** — siehe unten.

## 7. Kein Weg nach draussen, für keinen der Dienste

```yaml
networks:
  taflux:
    internal: true      # kein Gateway
```

Das ist keine Trennung zwischen den Diensten, sondern eine gemeinsame Grenze um
sie herum. **taflux hat nichts nach draussen zu sagen:** Es kennt kein
Web-Werkzeug, und die Modelle erreicht es nur über die Modell-Brücke.

**Die Modell-Brücke (`models`) ist eine Lücke in dieser Grenze, eine schmale.**
Sie hängt an `edge` und erreicht damit den Mac — und über ihn grundsätzlich
auch das Internet. Sie reicht aber genau zwei Pfade an genau zwei Adressen
weiter (`host.docker.internal:8081` und `:8082`, `docker/rpxy/models.toml`);
eine andere Anfrage aus dem internen Netz findet über sie keinen Weg.
Ein externer Reranker (Cohere u. a.) ginge NICHT über diese Brücke, sondern
bräuchte einen eigenen Container wie `backup-egress` — und die ausdrückliche
Freigabe `reranker: external` beim Raum in `schema/trust-spaces.md`. Den
Container gibt es heute nicht.

**Ein zweiter Weg nach draussen ist möglich, aber nicht Vorgabe:** Mit
`compose.llm-external.yaml` reicht der Dienst `llm-egress` die Texte für die
Kantenvorschläge an einen Anbieter weiter, genau einen Pfad an genau eine
Adresse (§9, «Ein Sprachmodell bei einem Anbieter»). `taflux-suggester`
selbst hat auch dann keinen Weg ins Internet.

Der Nutzen ist derselbe wie überall in diesem Entwurf — er greift für Dinge, die
taflux gar nicht kennt:

- eine Bibliothek, die beim Start nach Hause telefoniert
- ein Modellanbieter-SDK, das jemand versehentlich hineinlinkt
- alles, was nach dem Schreiben dieses Satzes hinzukommt

**Der Agenten-Host ist nicht Teil dieser Datei.** Er braucht Internet, weil er
mit einem Cloud-Modell spricht, und verbindet sich von aussen auf die
Loopback-Ports des Eingangs. Die Grenze zwischen «darf ins Netz» und «darf
nicht» verläuft dort, nicht zwischen den taflux-Diensten.

**Die Eingänge sind eigene Dienste (rpxy).** Ein internes Netz hat keine
Verbindung zum Rechner — in beide Richtungen. Docker gibt deshalb für einen
Container, der *nur* an internen Netzen hängt, auch keine Ports frei; eine
`ports:`-Zeile am taflux-Dienst bliebe wirkungslos (`docker compose ps` zeigte nur `5432/tcp`). Darum hängen genau die drei
Eingänge (`gateway-editor`, `gateway-local`, `gateway-cloud`) zusätzlich am
Netz `edge` und reichen HTTP hinein. Die taflux-Dienste, die Oberfläche und
Postgres bleiben ohne Gateway. rpxy baut von sich aus keine
Verbindung nach draussen auf, solange keine Zertifikatsbeschaffung (ACME)
konfiguriert ist — in `docker/rpxy/` ist keine. Begründung der Wahl:
[ADR 0002](adr/0002-eingang-rpxy.md).

**Zwei Netze innen und aussen.** Der Cloud-Endpunkt und
seine Datenbank `postgres-cloud` hängen am Netz `dmz`, alles andere am Netz
`taflux` («innen»). Nur der Indexdienst hängt an beiden: Er hört auf seiner
festen Adresse innen (`TAFLUX_INDEXER_INSIDE_IP`, Vorgabe `172.30.10.10` im
Netz `TAFLUX_INSIDE_SUBNET`, Vorgabe `172.30.10.0/24`; beides in `.env`
änderbar, falls das Netz auf dem Rechner schon belegt ist) und schreibt nach
aussen in `taflux_cloud`. Die Modell-Brücke und, mit Anmeldung, der IdP
hängen ebenfalls an beiden; sie reichen nur ihre eigenen Anfragen weiter.
Prüfen: §3, `docker/check-separation.sh`.

**Eingangs-Repo.** Was der Cloud-Endpunkt mit
`create_section` anlegt, landet in Quarantäne in seinem eigenen git-Repo
(Volume `inbox-cloud`), nicht im Haupt-Repo. Der Server des Editors hängt
dieses Volume nur lesend ein, holt es alle 10 s mit `git fetch` in eine
eigene Kopie (Volume `inbox-copy`) und übernimmt jede neue Notiz, weiter in
Quarantäne, ins Haupt-Repo. Dort erscheint sie im Editor unter Quarantäne
wie eine Notiz des Kundenportals. Danach bittet der Indexdienst den
Cloud-Endpunkt, die Datei zu löschen (`TAFLUX_INBOX_TOKEN` in `.env`).
Eine Notiz, die nicht übernommen wird (zum Beispiel über der Obergrenze je
Agent), nennt das Protokoll des Editors: `docker compose logs
taflux-editor | grep inbox`.

*Bestehende Installation:* Beim ersten Start legt `postgres-cloud` seine
Datenbank neu an, und der Indexdienst füllt sie. Die alte `taflux_cloud` im
Dienst `postgres` wird nicht mehr geschrieben und kann weg:

    docker compose exec postgres psql -U postgres \
      -c "DROP DATABASE taflux_cloud" -c "DROP ROLE taflux_cloud"

**Was das nicht leistet:** Es ersetzt die Werkzeugsperre nicht, und es ändert
nichts daran, dass jeder Dienst die vollen Dateien auf der Platte hat (der
Cloud-Endpunkt verliert den Ordner erst mit Schritt 11). Diese
Grenze ist benannt und in Kauf genommen: Die Trennung zwischen den Räumen
wirkt über den Suchindex und die angebotenen Werkzeuge, nicht über das
Dateisystem.

## 8. Der Wirkungstest als Baubedingung

Der Wirkungstest (eine Reihe von Leckversuchen, `pnpm test:leak`, bei der
ein gelungener Versuch als Fehlschlag zählt) läuft in **Stufe 3 des
`Dockerfile`**, also innerhalb des Baus.

```dockerfile
FROM pg AS verify
COPY --from=build /app /app
RUN bash docker/verify-with-pg.sh "pnpm typecheck && pnpm lint && pnpm test"
RUN bash docker/verify-with-pg.sh "pnpm test:leak"
FROM node:26-bookworm-slim AS runtime
COPY --from=verify /app/node_modules ./node_modules
```

Die Tests brauchen PostgreSQL. Die
Stufe `verify` baut darum auf dem PostgreSQL-Abbild aus `docker/postgres`
auf (benannter Baukontext `pg`), und `docker/verify-with-pg.sh` startet
PostgreSQL im selben Schritt wie die Tests. Compose baut das
PostgreSQL-Abbild dafür zuerst: Jeder Dienst, der aus dem `Dockerfile`
gebaut wird, nennt in `compose.yaml` `additional_contexts: { pg:
"service:postgres" }`. Das braucht Docker Compose 2.17 oder neuer. Von
Hand: `docker build -t taflux-pg-test docker/postgres`, dann `docker build
--build-context pg=docker-image://taflux-pg-test .`

Zwei Dinge daran sind Absicht:

**Das Laufzeitabbild kopiert aus `verify`, nicht aus `build`.** Damit ist die
Teststufe eine echte Kante im Abhängigkeitsgraphen. Kopierte man aus `build`,
könnte ein Bauwerkzeug die Teststufe als unbenutzten Seitenzweig überspringen —
und das Abbild entstünde, ohne dass je ein Leckversuch gelaufen wäre.

**`test:leak` steht in einer eigenen `RUN`-Zeile.** Gemeinsam mit dem Rest
verschwindet ein Leckbefund zwischen Formatierungsmeldungen. Genau dieser Befund
darf nicht übersehen werden.

Damit ist «bei jedem Deployment prüfen» keine Betriebsanweisung mehr, die jemand
befolgen muss, sondern eine Eigenschaft des Artefakts: **Ein Abbild, dessen
Leckversuche erfolgreich waren, existiert nicht.**

Der nächtliche Lauf bleibt trotzdem nötig und liegt in
`.github/workflows/ci.yml`. Er fängt, was ein Bau nicht fängt: Eine
Abhängigkeitsaktualisierung kann die Bedeutung des
Relevanzschnitts (der Schwelle, ab der ein Suchtreffer als zu schwach
gilt und nicht ausgeliefert wird) verschieben, ohne dass ein
Commit danach aussieht.

---

## 9. Der Cloud-Dienst schreibt, in sein Eingangs-Repo

Aus [`graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md`](graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md),
Schritte 8 bis 11:

```yaml
  taflux-cloud:
    environment:
      TAFLUX_TRUST_SPACE: cloud
      TAFLUX_BUNDLE_ROOT: ""
      TAFLUX_STATE_DIR: /state
      TAFLUX_INBOX_DIR: /inbox
      TAFLUX_PROFILE: ${TAFLUX_CLOUD_PROFILE:-write-only}
```

Eine öffentliche KI recherchiert, fasst zusammen und legt das Ergebnis ab:
mit `create_section` eine neue Notiz, mit `propose_change` einen Vorschlag
zu einem bestehenden Abschnitt. Beides landet in Quarantäne in seinem
Eingangs-Repo; der Editor übernimmt es (§7), ein Mensch entscheidet. Einen
bestehenden Abschnitt ändert der Cloud-Agent nicht mehr selbst
(`write_section` gibt es dort nicht mehr), Verwaltungswerkzeuge auch nicht.

**Den Ordner der Wissensbasis hat er nicht.** Er startet nicht, wenn
`TAFLUX_BUNDLE_ROOT` gesetzt ist oder einer seiner Ordner den Bestand
enthält. Was er bei einem Einbruch preisgibt: was Cloud-Agenten selbst
geschrieben haben, und bei `read-write` die Abschnitte, die sein Raum
zulässt.

**Zwei Arten** (Feld `cloud_access` beim Raum in `schema/trust-spaces.md`):

| | `write_only` (Voreinstellung) | `read_write` |
| --- | --- | --- |
| Werkzeuge | `create_section`, `propose_change` | dazu `search_knowledge`, `list_vocabulary`, `list_bundles`, `propose_vocabulary_term` |
| Datenbank | keine; der Indexdienst lässt `taflux_cloud` leer | `taflux_cloud`, nur lesen |
| `.env` | nichts | `TAFLUX_CLOUD_PROFILE=read-write`, `TAFLUX_CLOUD_PG_URL=…` |

Passen Feld und Einstellung nicht zusammen, startet der Cloud-Dienst nicht.

**Bei `read_write` gilt weiter:** Der Cloud-Agent findet einen Abschnitt erst,
wenn ein Mensch seine Klassifizierung bestätigt hat; ein filternder Raum
lässt nur Bestätigtes zu.

**Auf einem eigenen Rechner in einer DMZ**
([ADR 0083](adr/0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md)):
Dann gibt es keine gemeinsamen Ordner mehr. Die Firewall lässt nur
Verbindungen zu, die von innen geöffnet werden; darum holt das interne Netz
über HTTPS ab:

| Wer, innen | holt was | Einstellung innen | Einstellung beim Cloud-Dienst |
| --- | --- | --- | --- |
| Server des Editors | die neuen Commits des Eingangs-Repos, als `git bundle`, alle `TAFLUX_INBOX_POLL_SECONDS` Sekunden (Voreinstellung 10) | `TAFLUX_INBOX_SOURCES=cloud=https://<dmz-rechner>/inbox/bundle`, `TAFLUX_INBOX_FETCH_TOKEN_CLOUD=…` | `TAFLUX_INBOX_FETCH_TOKEN=…` (derselbe Wert) |
| Indexdienst | die Zählanfragen | `TAFLUX_COUNT_REQUESTS_CLOUD=https://<dmz-rechner>/counts/requests`, `TAFLUX_INBOX_TOKEN_CLOUD=…` | `TAFLUX_INBOX_TOKEN=…` (derselbe Wert, wie heute fürs Entfernen) |

- Ein Token hat mindestens 16 Zeichen, zum Beispiel
  `openssl rand -hex 32`. Die zwei Tokens sind verschieden: Wer das Token
  des Editors hat, liest das Eingangs-Repo, kann aber nichts darin löschen.
- Eine Adresse mit `http://` zu einem anderen Rechner wird beim Start
  abgelehnt; nur `https://` (oder `http://` zum selben Rechner).
- Ein Cloud-Dienst mit `write_only` braucht keinen Modell-Server; einer mit
  `read_write` braucht einen eigenen auf dem DMZ-Rechner, mit denselben
  Modellen wie innen.
- Steht in der Einstellung ein Pfad statt einer Adresse, gilt der Weg über
  den gemeinsamen Ordner wie oben (Docker Compose auf einem Rechner).

**Kantenvorschläge durch ein Sprachmodell**
([ADR 0085](adr/0085-edge-suggestions-by-a-language-model-in-a-process-of-their-own.md)):
Der Dienst `taflux-suggester` läuft nur im internen Netz. Er liest die
geschlossene Datenbank mit der Rolle `taflux_closed`, die nur lesen darf,
und schreibt nur sein Protokoll unter `.taflux/edge-suggestions/`. Das
Sprachmodell erreicht er über die eigene LLM-Brücke `llm-bridge`, nicht
über die Modell-Brücke `models`: Diese hängt auch im Netz `dmz`, und der
Cloud-Endpunkt soll das Sprachmodell nicht erreichen. Das Modell selbst
läuft auf dem Mac (§2a, «Sprachmodell für die Kantenvorschläge»).

- Für welche Bundles vorgeschlagen wird, steht in
  `schema/edge-suggestions.md` (Einstellungen → Kantenvorschläge); ohne
  diese Datei schlägt er nichts vor. Eine Datei im alten Format (mit den
  Schlüsseln `relations` und `bundles`) lehnt er ab, bis sie umgeschrieben
  ist ([ADR 0087](adr/0087-edge-suggestions-every-type-either-direction-what-set-relation-takes-best-five.md)).
  Zuerst zeigen, dann schreiben (ein Commit im Repository der Daten):

  ```bash
  pnpm build
  node scripts/kantenvorschlaege-policy-migrieren.mjs <Pfad zum Repository>
  node scripts/kantenvorschlaege-policy-migrieren.mjs <Pfad zum Repository> --schreiben
  ```
- Zwischen zwei Bundles mit `scope: local` ist nur die Art mit der Rolle
  `related` erlaubt
  ([ADR 0086](adr/0086-between-two-local-bundles-only-related-and-terms-with-a-role-are-protected.md)).
  Hat im Vokabular kein Begriff diese Rolle, ist dort keine Kante möglich,
  und die Betriebsmeldungen sagen es. Abhilfe in `schema/vocabulary.md`,
  zum Beispiel bei «betrifft»: `role: related` (die Gegenrichtung muss
  «betrifft» heissen).
- Scheitert ein Abschnitt, etwa weil ein Modell-Server auf dem Mac nicht
  läuft, bleibt er in der Warteschlange und kommt nach der Ruhezeit wieder
  an die Reihe. Nach 5 Fehlschlägen gibt der Dienst ihn auf und meldet das
  im Protokoll des Containers (`gave up after 5 attempts: …`). Die Zeile
  jeder Runde zählt solche Fehlschläge unter `failed`.

**Ein Sprachmodell bei einem Anbieter**
([ADR 0111](adr/0111-edge-suggestions-by-a-model-at-a-provider-only-for-the-whole-closed-trust-space.md)):
Nur für einen Anbieter, dem die Firma die ganze Wissensbasis anvertraut. Er
erhält nach jeder Textänderung automatisch den geänderten Abschnitt und
ähnliche Abschnitte, **auch der Stufe `secret` und auch unbestätigte**. Nicht
hinaus gehen Abschnitte in Quarantäne und die Bundles unter
`excluded_bundles` in `schema/edge-suggestions.md`.

1. In `schema/trust-spaces.md` beim Vertrauensraum, der `secret` zulässt, die
   Erlaubnis eintragen und committen:

   ```yaml
   trust_spaces:
     - name: local
       max_classification: secret
       llm: external
   ```

2. Die Vorlage kopieren und darin `llm.example.com` durch die Adresse des
   Anbieters ersetzen. Nutzt er einen anderen Pfad als
   `/v1/chat/completions`, auch `replace_path` setzen:

   ```bash
   cp docker/rpxy/llm-external.example.toml docker/rpxy/llm-external.toml
   ```

3. In `.env` ergänzen:

   ```bash
   TAFLUX_LLM_EGRESS_TOML=./docker/rpxy/llm-external.toml
   TAFLUX_LLM_EXTERNAL_MODEL=<Name des Modells beim Anbieter>
   TAFLUX_LLM_EXTERNAL_API_KEY=<Schlüssel des Anbieters>
   ```

4. Starten, mit denselben weiteren Dateien wie sonst (z. B. für die
   Anmeldung):

   ```bash
   docker compose -f compose.yaml -f compose.llm-external.yaml up -d
   docker compose -f compose.yaml -f compose.llm-external.yaml logs taflux-suggester
   ```

   Erwartet im Protokoll: `the language model runs at a provider: section
   texts leave the own network`. Fehlt die Erlaubnis aus Schritt 1, startet
   der Dienst nicht und nennt den Grund.

Die Erlaubnis gilt bis auf Widerruf: Wird `llm: external` entfernt, schickt
der Dienst ab der nächsten Runde nichts mehr. Der Anbieter muss die
OpenAI-Schnittstelle mit festem JSON-Format (`response_format` mit
`json_schema`) anbieten. Noch nie mit einem Anbieter gelaufen.

## 10. Weitere Entscheidungen im Aufbau

**Kein `TAFLUX_TRUST_SPACE` beim geschlossenen Dienst.** Fehlend heisst
geschlossenster Raum (der Raum, der alles enthält). Der Vorgabewert ist
fail-closed (bei Unklarheit die engere Antwort), und ihn hinzuschreiben hiesse, ihn einem
Tippfehler auszusetzen. Der Cloud-Dienst setzt ihn notwendigerweise. Er gilt
ohnehin als filternder Raum (er hat kein `schema/` zum
Nachsehen); ein Tippfehler im Namen schadet dort nicht.

**Ports nur an `127.0.0.1`, und nur am Eingang.** Ein Dienst, der Geheimes
ausliefert, gehört nicht ins LAN, weil jemand eine `ports:`-Zeile abgeschrieben
hat. Wer ihn im Netz braucht, soll das bewusst ändern — an einer Stelle, bei
den Diensten `gateway-*`, und dann mit TLS (ADR 0002, «Was davon heute
wirkt»).

**Postgres hat keinen Port nach aussen.** Weder im Betrieb noch zum Entwickeln:
Ein von Hand gestarteter Server (INSTALL.md) nimmt das Postgres aus
`compose.dev.yaml` (nur an `127.0.0.1:55432`) oder ein eigenes, nicht das aus
dem Compose. Ein Hostport 5432 kollidierte auf dem
Entwicklungsrechner mit einem dort laufenden Postgres, und
eine URL auf `127.0.0.1:5432` landete dann still dort.

**Git-Autor je Dienst.** Jede Änderung ist ein Commit. Der Editor schreibt als
der Mensch aus `.env` (`TAFLUX_GIT_AUTHOR_NAME/EMAIL`, ohne Vorgabe), die
beiden Agenten unter eigenen Kennungen (`taflux-local-agent`,
`taflux-cloud-agent`). So zeigt die Git-Historie, woher ein Abschnitt kommt.

**Kein `curl` im Laufzeitabbild.** Der Healthcheck läuft über `node` selbst.
Ein Werkzeug hinzuzufügen, das beliebige URLs abrufen kann, nur damit ein
Healthcheck bequemer ist, vergrössert die Angriffsfläche für eine
Bequemlichkeit — und zwar ausgerechnet in dem Container, der keinen
ausgehenden Kanal (Weg, auf dem etwas das Haus verlässt) haben soll.

**`/health` sagt `{"status":"ok"}` und sonst nichts.** Der Endpunkt ist
unauthentifiziert; alles, was er meldet, liest jeder, der den Port erreicht. Er
berührt auch den Suchindex nicht — ein Healthcheck, der die
Datenbank öffnete, machte aus einem Überwachungsintervall Last und meldete einen
faul noch nicht gebauten Index als «krank».

**Nicht als root.** Die Wissensbasis wird eingehängt und gehört dem Betreiber.

---

## 11. Was noch fehlt

- **Teilweise geprüft.** Siehe den Kasten oben.
- **Die Modelle laufen von Hand.** Die zwei `llama-server` auf dem Mac
  startet niemand automatisch (§2a); nach einem Neustart des Mac fehlen sie,
  bis jemand sie startet. Ein Dienst, der sie beim Anmelden startet
  (launchd), ist nicht gebaut.
- **Spiegel für pg_search fehlt.** pg_search steht unter AGPL-3.0. Lizenz und
  Quellcode liegen im Abbild (`/usr/share/doc/pg_search/`), die Adresse des
  eigenen Spiegels aber ist ein Platzhalter, bis `PG_SEARCH_SOURCE_MIRROR` in
  `.env` steht. Vor jeder Weitergabe des Abbilds eintragen.
- **Feste Fassungen.** rpxy (0.14.0), static-web-server (2.44.1), pgvector
  (0.8.7) und pg_search (0.26.6) sind fest; das Postgres-Grundabbild folgt
  `18-trixie`. Ganz reproduzierbar wird ein Abbild erst mit `@sha256:…`
  (der Prüfsumme genau eines Abbilds) statt einer Versionsnummer.
- **Eingänge ohne TLS.** Post-Quanten-Schlüsseltausch und HTTP/3 (QUIC)
  wirken erst mit TLS; heute hören die Eingänge nur am Loopback und sprechen
  unverschlüsseltes HTTP (ADR 0002).
- **Die Wiederherstellung ist erst einmal geübt,** mit einem kleinen Aufbau
  und nicht aus S3 (§5).
- **Ein gemeinsames Volume, drei Dienste.** Wer parallel schreibt, verlässt sich
  darauf, dass Git-Commits sich nicht überholen. Für zwei Agenten und einen
  Menschen ist das in Ordnung; für mehr wäre es zu prüfen.
- **Das Audit-Log (Protokoll, was wann an wen ausgeliefert wurde) liegt
  unter `/bundle/.taflux/`** und
  damit im eingehängten Verzeichnis. Es überlebt einen Neustart des Containers,
  ist aber genauso schutzbedürftig wie die Anfragen darin.
- **Keine Ressourcengrenzen** (`mem_limit`, `cpus`). Bewusst weggelassen, weil
  sinnvolle Werte von der Bestandsgrösse abhängen.
- **Ein Indexdienst für alle Räume:** Der Indexdienst liest
  jeden Commit und aktualisiert alle Räume, etwa 2 Sekunden später; die
  Endpunkte schreiben in keinen Index. Ohne Compose läuft der Indexdienst im
  Prozess des Servers (`TAFLUX_INDEXER=inprocess`, nur im geschlossensten
  Vertrauensraum). Commits, die niemand meldet, liest er nach höchstens etwa
  10 Sekunden. Einen Takt für
  `rebuild_index` braucht es nicht mehr
  ([`graveyard/entwurf/pruefzyklus-und-indextakt.md`](graveyard/entwurf/pruefzyklus-und-indextakt.md) §2).
- **Rollierender Prüfzyklus**: Der Dienst `taflux-editor`
  öffnet einmal täglich überfällige Abschnitte wieder, höchstens
  `TAFLUX_REVIEW_CYCLE_CAP` (Vorgabe 10) offene je Bundle. Uhrzeit
  `TAFLUX_REVIEW_CYCLE_AT` (Vorgabe 03:00) in der Zeitzone des Containers,
  ohne `TZ` also UTC. Abschalten mit `TAFLUX_REVIEW_CYCLE=off` in `.env`.
  Jeder Lauf ist eine Zeile `review_cycle` im Audit-Log.
