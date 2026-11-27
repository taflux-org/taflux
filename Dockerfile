# taflux — Container-Abbild
#
# Liest sich mit `docker build` und mit `podman build` gleichermassen; Podman
# akzeptiert diese Datei auch unter dem Namen `Containerfile`.
#
# DER WICHTIGE TEIL IST STUFE 3. Der Wirkungstest läuft *innerhalb des Baus*,
# nicht daneben. Ein Abbild, dessen Leckversuche erfolgreich waren, lässt sich
# nicht bauen — damit ist «bei jedem Deployment» keine Betriebsanweisung mehr,
# die jemand befolgen muss, sondern eine Eigenschaft des Artefakts.
#
# Das ist derselbe Gedanke wie überall sonst in diesem Entwurf: lieber eine
# Abwesenheit als eine Regel. Es gibt kein kaputtes Abbild, das man versehentlich
# ausrollen könnte, weil es gar nicht erst entsteht.

# ---- Vorbedingung: das PostgreSQL-Abbild ------------------------------------
# Seit 2026-11-20 brauchen die Tests PostgreSQL (SQLite ist entfernt,
# docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69). Stufe 3 baut darum
# auf dem Abbild aus docker/postgres auf, als benannter Baukontext `pg`:
#   Compose:   build.additional_contexts: { pg: "service:postgres" }
#              (compose.yaml; Compose baut das PostgreSQL-Abbild zuerst)
#   von Hand:  docker build -t taflux-pg-test docker/postgres
#              docker build --build-context pg=docker-image://taflux-pg-test .
# Ohne diesen Kontext bricht der Bau bei Stufe 3 ab.

# ---- Stufe 1: Abhängigkeiten ------------------------------------------------
# Werkzeugkette fuer native Erweiterungen von npm-Paketen. Bis 2026-11-20
# war das vor allem better-sqlite3; es bleibt, solange ein Paket sie braucht.
# git gehört auch hierher: Stufe 3 (verify) erbt von dieser Stufe, und die
# Integrationstests legen echte Repositories an (`git init`/`commit`). Ohne git
# scheitern sie mit `spawnSync git ENOENT`.
FROM node:22-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

# Erst die Manifeste, dann der Rest: so bleibt die Installationsschicht im Cache,
# solange sich keine Abhängigkeit ändert.
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/knowledge-store/package.json packages/knowledge-store/
COPY packages/retrieval/package.json packages/retrieval/
COPY packages/editor/package.json packages/editor/
COPY packages/mcp-server/package.json packages/mcp-server/
RUN pnpm install --frozen-lockfile

# ---- Stufe 2: Bauen ---------------------------------------------------------
FROM deps AS build
COPY . .
# NÖTIG vor allem Weiteren: mcp-server und retrieval lösen
# @taflux/knowledge-store über dist/ auf. Ohne diesen Schritt liefe Stufe 3
# gegen einen alten Stand und würde fälschlich grün.
RUN pnpm build

# ---- Stufe 3: Der Wirkungstest, als Baubedingung ----------------------------
# Schlägt einer dieser Läufe fehl, entsteht kein Abbild.
#
# `test:leak` steht bewusst in einer EIGENEN Zeile hinter den anderen: Läuft es
# gemeinsam mit dem Rest, verschwindet ein Leckbefund zwischen Formatierungs-
# meldungen, und genau dieser Befund darf nicht übersehen werden.
#
# Seit 2026-11-20 auf dem PostgreSQL-Abbild (`pg`, siehe oben): Node und
# pnpm kommen aus Stufe 1 dazu, und jeder Prüfschritt startet PostgreSQL
# selbst (docker/verify-with-pg.sh), weil ein Dienst aus einem früheren
# RUN-Schritt nicht mehr läuft. Bis dahin lief diese Stufe auf `build`, mit
# SQLite, und die PostgreSQL-Hälfte der Leckversuche wurde übersprungen.
FROM pg AS verify
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=deps /usr/local/lib/node_modules /usr/local/lib/node_modules
# pnpm, wie es corepack in Stufe 1 geholt hat: kein zweiter Download.
COPY --from=deps /root/.cache/node /root/.cache/node
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && ln -s ../lib/node_modules/corepack/dist/corepack.js /usr/local/bin/corepack \
 && corepack enable
WORKDIR /app
COPY --from=build /app /app
ENV TAFLUX_EMBEDDER=hashing
RUN bash docker/verify-with-pg.sh "pnpm typecheck && pnpm lint && pnpm test"
RUN echo "== Wirkungstest: Erfolg eines Leckversuchs ist ein Fehlschlag ==" \
 && bash docker/verify-with-pg.sh "pnpm test:leak"

# ---- Stufe 4: Laufzeit (die Oberfläche des Editors)-------------------------------
# Wer liest: der Browser, über den Eingang auf 127.0.0.1:8848.
# Was drin ist: nur die fertigen Dateien der Oberfläche (HTML, JavaScript,
# CSS) und ein kleiner Server, der sie ausliefert (static-web-server, in Rust
# geschrieben, eine einzelne Programmdatei ohne Betriebssystem darum herum).
# Was NICHT drin ist: die Wissensbasis, Zugangsdaten, der taflux-Server.
#
# Die Dateien kommen aus der Stufe `verify`, nicht aus `build`. So entsteht
# dieses Abbild nur, wenn vorher alle Tests und der Wirkungstest grün waren.
#
# Steht VOR der Laufzeit-Stufe: `docker build .` ohne `--target` baut die
# letzte Stufe der Datei, und das soll das taflux-Abbild bleiben.
FROM ghcr.io/static-web-server/static-web-server:2.44.1 AS editor-ui
COPY --from=verify /app/packages/editor/dist /public
# Ausdrücklich statt stillschweigender Vorgaben: Ordner und Port, unter denen
# der Eingang (docker/rpxy/editor.toml) die Oberfläche erwartet.
ENV SERVER_ROOT=/public \
    SERVER_PORT=80

# ---- Stufe 4: Laufzeit ------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

# git wird zur Laufzeit gebraucht: jede Zustandsänderung ist ein Commit.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Von `verify` kopieren, nicht von `build`. Damit hängt das Laufzeitabbild an
# der geprüften Stufe: die Testschicht ist eine echte Abhängigkeit im Graphen
# und wird nicht als unbenutzter Seitenzweig übersprungen.
COPY --from=verify /app/node_modules ./node_modules
COPY --from=verify /app/packages ./packages
COPY --from=verify /app/package.json ./package.json

# Nicht als root. Die Wissensbasis wird eingehängt und gehört dem Betreiber.
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin taflux \
 && git config --system --add safe.directory /bundle \
 # Eingangs-Repo des Cloud-Endpunkts und die Kopie des Editors (Schritt 8):
 # Ein benanntes Volume uebernimmt Besitzer und Rechte dieser Ordner.
 && mkdir -p /inbox /inbox-copy /state \
 && chown taflux:taflux /inbox /inbox-copy /state
USER taflux

# Der Vorgabewert ist der geschlossenste Raum, wie überall sonst. Ein Abbild,
# das ohne Konfiguration startet, muss das restriktive Ding tun.
ENV TAFLUX_BUNDLE_ROOT=/bundle \
    TAFLUX_TRANSPORT=http \
    TAFLUX_HTTP_PORT=8848 \
    TAFLUX_ACTOR=agent \
    NODE_ENV=production

EXPOSE 8848

# Kein HEALTHCHECK mit curl: das Abbild bringt kein curl mit, und eines
# hinzuzufügen, nur damit ein Healthcheck läuft, vergrössert die Angriffsfläche
# für eine Bequemlichkeit. Compose prüft stattdessen über node selbst.

CMD ["node", "packages/mcp-server/dist/server.js"]
