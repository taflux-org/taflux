# PostgreSQL 18 with pgvector, pg_search and pgBackRest for taflux.
#
# Why 18 and no longer 19: the full-text search now runs through pg_search
# (BM25, ParadeDB), and pg_search supports PostgreSQL 15 to 18. A data
# directory of 19 cannot be opened with 18; on the switch, database and
# backups were deleted and rebuilt (the index can be rebuilt from ./bundle
# at any time).
#
# Three stages:
#   pgvector-build  builds pgvector from source (PostgreSQL licence).
#   pg-search-build builds pg_search from source (AGPL-3.0, see below).
#   (no name)       the image that runs: Postgres + both extensions
#                   + pgBackRest, without a compiler.
#
# pg_search is licensed under the GNU Affero General Public License v3.0.
# Whoever passes on the image or offers the service to third parties must
# make the source code of EXACTLY THIS version available. Hence the image
# holds:
#   /usr/share/doc/pg_search/LICENSE                     the licence text
#   /usr/share/doc/pg_search/pg_search-<v>-source.tar.gz the source code it
#                                                        was built from
#   /usr/share/doc/pg_search/SOURCE.txt                  version, origin,
#                                                        mirror
# and the label ch.taflux.pg_search.source-mirror points to your own mirror
# (keep it for at least three years). The mirror comes from .env
# (PG_SEARCH_SOURCE_MIRROR); without an entry there is a placeholder, which
# must be replaced before passing the image on.
#
# Build time: pg_search is written in Rust; the first build takes 10 to 30
# minutes depending on the computer and needs a few GB of memory. After
# that it comes from the Docker cache.

# With its checksum, so that every build starts from the same image;
# `bash scripts/images.sh` names a newer one. The same line is in
# docker/backup/Dockerfile, and a test compares the two.
ARG PG_IMAGE=postgres:18.7-trixie@sha256:5bf055c7e002b432aea71501b03b09c53097f68e4456a87529efb48637fae579
ARG PG_MAJOR=18
# v0.8.7 supports PG 18.
ARG PGVECTOR_VERSION=v0.8.7
ARG PG_SEARCH_VERSION=0.26.6
# Must match the pgrx version in pg_search/Cargo.toml (0.26.6: =0.19.3).
ARG PGRX_VERSION=0.19.3

FROM ${PG_IMAGE} AS pgvector-build
ARG PG_MAJOR
ARG PGVECTOR_VERSION
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential git ca-certificates postgresql-server-dev-${PG_MAJOR} \
    && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch ${PGVECTOR_VERSION} https://github.com/pgvector/pgvector.git /tmp/pgvector \
    && make -C /tmp/pgvector OPTFLAGS="" \
    && make -C /tmp/pgvector install

FROM ${PG_IMAGE} AS pg-search-build
ARG PG_MAJOR
ARG PG_SEARCH_VERSION
ARG PGRX_VERSION
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential git ca-certificates curl pkg-config libssl-dev \
      libclang-dev clang lld libicu-dev postgresql-server-dev-${PG_MAJOR} \
    && rm -rf /var/lib/apt/lists/*
# lld: pg_search requires this linker (`-fuse-ld=lld` in its Cargo
# configuration). Without it the build stops at the first package with
# «collect2: fatal error: cannot find 'ld'».
# libicu-dev: the header files of PostgreSQL 18 include ICU
# (utils/pg_locale.h); without them pgrx fails with «'unicode/ucol.h' file
# not found». At runtime the ICU library the postgres image already brings
# is enough.
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:$PATH
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
      | sh -s -- -y --profile minimal --default-toolchain stable
RUN cargo install --locked cargo-pgrx --version ${PGRX_VERSION}
RUN cargo pgrx init --pg${PG_MAJOR}=/usr/lib/postgresql/${PG_MAJOR}/bin/pg_config
# Exactly the version that is built, also as a source archive (without .git).
RUN git clone --depth 1 --branch v${PG_SEARCH_VERSION} https://github.com/paradedb/paradedb.git /src/paradedb \
    && tar -C /src --exclude=.git -czf /src/pg_search-${PG_SEARCH_VERSION}-source.tar.gz paradedb
WORKDIR /src/paradedb/pg_search
RUN cargo pgrx package --pg-config /usr/lib/postgresql/${PG_MAJOR}/bin/pg_config
# One place for the next stage, whatever pgrx calls its target folder.
# Stops if a file is missing.
RUN set -e; mkdir -p /out/lib /out/extension; \
    so="$(find /src/paradedb/target/release -path '*usr/lib/postgresql*' -name 'pg_search*.so' | head -n1)"; \
    test -n "$so"; cp "$so" /out/lib/; \
    find /src/paradedb/target/release -path '*usr/share/postgresql*/extension/*' -name 'pg_search*' -exec cp {} /out/extension/ \; ; \
    ls /out/extension/pg_search.control; ls -l /out/lib /out/extension

FROM ${PG_IMAGE}
ARG PG_MAJOR
ARG PG_SEARCH_VERSION
ARG PG_SEARCH_SOURCE_MIRROR="PLEASE-SET: address of your own mirror (PG_SEARCH_SOURCE_MIRROR in .env)"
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
      "pg_search ${PG_SEARCH_VERSION} (ParadeDB), licence: GNU AGPL-3.0" \
      "Origin: https://github.com/paradedb/paradedb, tag v${PG_SEARCH_VERSION}" \
      "Source code of exactly this version: pg_search-${PG_SEARCH_VERSION}-source.tar.gz (this folder)" \
      "Mirror: ${PG_SEARCH_SOURCE_MIRROR}" \
      "Dependencies (Rust crates) are pinned in Cargo.lock in the archive." \
      > /usr/share/doc/pg_search/SOURCE.txt

# Writes /etc/pgbackrest/pgbackrest.conf from the environment before the
# server starts: archive_command runs IN this container and needs the same
# repo configuration as the backup service.
COPY write-pgbackrest-conf.sh /usr/local/bin/write-pgbackrest-conf.sh
COPY taflux-entrypoint.sh /usr/local/bin/taflux-entrypoint.sh
COPY init-spaces.sh /docker-entrypoint-initdb.d/10-init-spaces.sh
# Roles and rights (the index service writes, the endpoints read); outside
# initdb.d, because it also runs by hand for existing installations.
COPY roles.sh /usr/local/bin/taflux-roles.sh
# 0755 instead of +x: the scripts must also be readable for the user
# postgres, whatever permissions they have in the working folder.
RUN chmod 0755 /usr/local/bin/write-pgbackrest-conf.sh \
             /usr/local/bin/taflux-entrypoint.sh \
             /docker-entrypoint-initdb.d/10-init-spaces.sh \
             /usr/local/bin/taflux-roles.sh

ENTRYPOINT ["/usr/local/bin/taflux-entrypoint.sh"]
CMD ["postgres"]
