# PostgreSQL 18 mit pgvector, pg_search und pgBackRest fuer taflux.
#
# Warum 18 und nicht mehr 19 (entschieden 2026-11-15): Der Volltext laeuft
# jetzt ueber pg_search (BM25, ParadeDB), und pg_search unterstuetzt
# PostgreSQL 15 bis 18. Ein Datenverzeichnis von 19 laesst sich mit 18 nicht
# oeffnen; beim Wechsel wurden Datenbank und Sicherungen geloescht und neu
# aufgebaut (der Index ist aus ./bundle jederzeit neu baubar).
#
# Drei Stufen:
#   pgvector-build  baut pgvector aus den Quellen (PostgreSQL-Lizenz).
#   pg-search-build baut pg_search aus den Quellen (AGPL-3.0, siehe unten).
#   (ohne Namen)    das Abbild, das laeuft: Postgres + beide Erweiterungen
#                   + pgBackRest, ohne Compiler.
#
# pg_search steht unter der GNU Affero General Public License v3.0. Wer das
# Abbild weitergibt oder Dritten den Dienst anbietet, muss den Quellcode
# GENAU DIESER Fassung zugaenglich machen. Darum liegt im Abbild:
#   /usr/share/doc/pg_search/LICENSE                     der Lizenztext
#   /usr/share/doc/pg_search/pg_search-<v>-source.tar.gz der Quellcode, aus
#                                                        dem gebaut wurde
#   /usr/share/doc/pg_search/SOURCE.txt                  Fassung, Herkunft,
#                                                        Spiegel
# und das Label ch.taflux.pg_search.source-mirror zeigt auf den eigenen
# Spiegel (mindestens drei Jahre vorhalten). Der Spiegel kommt aus .env
# (PG_SEARCH_SOURCE_MIRROR); ohne Eintrag steht dort ein Platzhalter, der
# vor jeder Weitergabe ersetzt werden muss.
#
# Bauzeit: pg_search ist in Rust geschrieben; der erste Bau dauert je nach
# Rechner 10 bis 30 Minuten und braucht einige GB Arbeitsspeicher. Danach
# kommt er aus dem Docker-Zwischenspeicher.
ARG PG_TAG=18-trixie
ARG PG_MAJOR=18
# v0.8.7 unterstuetzt PG 18 (und 19, siehe Fassung vom 2026-11-14).
ARG PGVECTOR_VERSION=v0.8.7
ARG PG_SEARCH_VERSION=0.26.6
# Muss zur pgrx-Fassung in pg_search/Cargo.toml passen (0.26.6: =0.19.3).
ARG PGRX_VERSION=0.19.3

FROM postgres:${PG_TAG} AS pgvector-build
ARG PG_MAJOR
ARG PGVECTOR_VERSION
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential git ca-certificates postgresql-server-dev-${PG_MAJOR} \
    && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch ${PGVECTOR_VERSION} https://github.com/pgvector/pgvector.git /tmp/pgvector \
    && make -C /tmp/pgvector OPTFLAGS="" \
    && make -C /tmp/pgvector install

FROM postgres:${PG_TAG} AS pg-search-build
ARG PG_MAJOR
ARG PG_SEARCH_VERSION
ARG PGRX_VERSION
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential git ca-certificates curl pkg-config libssl-dev \
      libclang-dev clang lld libicu-dev postgresql-server-dev-${PG_MAJOR} \
    && rm -rf /var/lib/apt/lists/*
# lld: pg_search verlangt diesen Linker (`-fuse-ld=lld` in seiner
# Cargo-Konfiguration). Ohne ihn bricht der Bau beim ersten Paket mit
# «collect2: fatal error: cannot find 'ld'» ab (beobachtet 2026-11-15).
# libicu-dev: Die Kopfdateien von PostgreSQL 18 binden ICU ein
# (utils/pg_locale.h); ohne sie scheitert pgrx mit «'unicode/ucol.h' file
# not found» (beobachtet 2026-11-15). Zur Laufzeit reicht die ICU-Bibliothek,
# die das postgres-Abbild schon mitbringt.
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:$PATH
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
      | sh -s -- -y --profile minimal --default-toolchain stable
RUN cargo install --locked cargo-pgrx --version ${PGRX_VERSION}
RUN cargo pgrx init --pg${PG_MAJOR}=/usr/lib/postgresql/${PG_MAJOR}/bin/pg_config
# Genau die Fassung, die gebaut wird, auch als Quellarchiv (ohne .git).
RUN git clone --depth 1 --branch v${PG_SEARCH_VERSION} https://github.com/paradedb/paradedb.git /src/paradedb \
    && tar -C /src --exclude=.git -czf /src/pg_search-${PG_SEARCH_VERSION}-source.tar.gz paradedb
WORKDIR /src/paradedb/pg_search
RUN cargo pgrx package --pg-config /usr/lib/postgresql/${PG_MAJOR}/bin/pg_config
# Einheitlicher Ablageort fuer die naechste Stufe, unabhaengig davon, wie
# pgrx den Zielordner nennt. Bricht ab, wenn eine Datei fehlt.
RUN set -e; mkdir -p /out/lib /out/extension; \
    so="$(find /src/paradedb/target/release -path '*usr/lib/postgresql*' -name 'pg_search*.so' | head -n1)"; \
    test -n "$so"; cp "$so" /out/lib/; \
    find /src/paradedb/target/release -path '*usr/share/postgresql*/extension/*' -name 'pg_search*' -exec cp {} /out/extension/ \; ; \
    ls /out/extension/pg_search.control; ls -l /out/lib /out/extension

FROM postgres:${PG_TAG}
ARG PG_MAJOR
ARG PG_SEARCH_VERSION
ARG PG_SEARCH_SOURCE_MIRROR="BITTE-EINTRAGEN: Adresse des eigenen Spiegels (PG_SEARCH_SOURCE_MIRROR in .env)"
LABEL ch.taflux.pg_search.version="${PG_SEARCH_VERSION}" \
      ch.taflux.pg_search.license="AGPL-3.0-only" \
      ch.taflux.pg_search.source-in-image="/usr/share/doc/pg_search/pg_search-${PG_SEARCH_VERSION}-source.tar.gz" \
      ch.taflux.pg_search.source-mirror="${PG_SEARCH_SOURCE_MIRROR}"
RUN apt-get update && apt-get install -y --no-install-recommends pgbackrest \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/log/pgbackrest /etc/pgbackrest \
    && chown -R postgres:postgres /var/log/pgbackrest /etc/pgbackrest
COPY --from=pgvector-build /usr/lib/postgresql/${PG_MAJOR}/lib/vector.so /usr/lib/postgresql/${PG_MAJOR}/lib/
COPY --from=pgvector-build /usr/share/postgresql/${PG_MAJOR}/extension/vector* /usr/share/postgresql/${PG_MAJOR}/extension/
COPY --from=pg-search-build /out/lib/ /usr/lib/postgresql/${PG_MAJOR}/lib/
COPY --from=pg-search-build /out/extension/ /usr/share/postgresql/${PG_MAJOR}/extension/
COPY --from=pg-search-build /src/paradedb/LICENSE /usr/share/doc/pg_search/LICENSE
COPY --from=pg-search-build /src/pg_search-${PG_SEARCH_VERSION}-source.tar.gz /usr/share/doc/pg_search/
RUN printf '%s\n' \
      "pg_search ${PG_SEARCH_VERSION} (ParadeDB), Lizenz: GNU AGPL-3.0" \
      "Herkunft: https://github.com/paradedb/paradedb, Tag v${PG_SEARCH_VERSION}" \
      "Quellcode genau dieser Fassung: pg_search-${PG_SEARCH_VERSION}-source.tar.gz (dieser Ordner)" \
      "Spiegel: ${PG_SEARCH_SOURCE_MIRROR}" \
      "Abhaengigkeiten (Rust-Crates) sind in Cargo.lock im Archiv festgehalten." \
      > /usr/share/doc/pg_search/SOURCE.txt

# Schreibt /etc/pgbackrest/pgbackrest.conf aus der Umgebung, bevor der
# Server startet: archive_command laeuft IN diesem Container und braucht
# dieselbe Repo-Konfiguration wie der Backup-Dienst.
COPY write-pgbackrest-conf.sh /usr/local/bin/write-pgbackrest-conf.sh
COPY taflux-entrypoint.sh /usr/local/bin/taflux-entrypoint.sh
COPY init-spaces.sh /docker-entrypoint-initdb.d/10-init-spaces.sh
# Rollen und Rechte (Indexdienst schreibt, Endpunkte lesen); ausserhalb von
# initdb.d, weil es auch fuer bestehende Installationen von Hand laeuft.
COPY roles.sh /usr/local/bin/taflux-roles.sh
# 0755 statt +x: Die Skripte muessen fuer den Benutzer postgres auch lesbar
# sein, gleich mit welchen Rechten sie im Arbeitsordner liegen.
RUN chmod 0755 /usr/local/bin/write-pgbackrest-conf.sh \
             /usr/local/bin/taflux-entrypoint.sh \
             /docker-entrypoint-initdb.d/10-init-spaces.sh \
             /usr/local/bin/taflux-roles.sh

ENTRYPOINT ["/usr/local/bin/taflux-entrypoint.sh"]
CMD ["postgres"]
