# Takes pgvector and pg_search out of a PostgreSQL image built before, because
# building pg_search takes long on another processor. The folders are those
# that docker/postgres/Dockerfile copies from its two build stages.
#
# `ready` is that image (images.hcl). Another version of PostgreSQL or of an
# extension than in docker/postgres/Dockerfile stops the build;
# build-images.sh looks for the words of the message.
FROM ready AS checked
ARG PG_VERSION_WANTED
ARG PGVECTOR_VERSION
ARG PG_SEARCH_VERSION
RUN set -e; ext=/usr/share/postgresql/${PG_VERSION_WANTED%%.*}/extension; \
    is() { [ "$2" = "$3" ] || { echo "The ready image has $1 $2, needed is $3."; exit 1; }; }; \
    of() { sed -n "s/^default_version = '\(.*\)'.*/\1/p" "$ext/$1.control"; }; \
    is PostgreSQL "$(postgres --version | cut -d' ' -f3)" "$PG_VERSION_WANTED"; \
    is pgvector "$(of vector)" "${PGVECTOR_VERSION#v}"; \
    is pg_search "$(of pg_search)" "$PG_SEARCH_VERSION"; \
    major=${PG_VERSION_WANTED%%.*}; \
    mkdir -p /out/lib /out/extension /src/paradedb "/copy/usr/lib/postgresql/$major/lib" "/copy$ext"; \
    cp "/usr/lib/postgresql/$major/lib/"pg_search*.so /out/lib/; \
    cp "$ext/"pg_search* /out/extension/; \
    cp /usr/share/doc/pg_search/LICENSE /src/paradedb/; \
    cp "/usr/share/doc/pg_search/pg_search-$PG_SEARCH_VERSION-source.tar.gz" /src/; \
    cp "/usr/lib/postgresql/$major/lib/vector.so" "/copy/usr/lib/postgresql/$major/lib/"; \
    cp "$ext/"vector* "/copy$ext/"

FROM scratch
COPY --from=checked /copy/ /
COPY --from=checked /out/ /out/
COPY --from=checked /src/ /src/
