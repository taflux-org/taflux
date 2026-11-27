# Backup-Dienst fuer taflux: pgBackRest (Datenbank) + restic (Bundle und
# Offsite-Kopie) + cron.
#
# Derselbe Unterbau wie docker/postgres/Dockerfile, damit pgBackRest hier in
# exakt derselben Fassung laeuft wie das archive-push im postgres-Container
# und beide dieselbe Konfiguration aus write-pgbackrest-conf.sh lesen.
#
# Bauen mit Kontext `./docker` (siehe compose.yaml), damit das Skript aus
# postgres/ hier hineinkopiert werden kann.
ARG PG_TAG=18-trixie
FROM postgres:${PG_TAG}
RUN apt-get update && apt-get install -y --no-install-recommends \
      pgbackrest restic cron \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/log/pgbackrest /etc/pgbackrest \
    && chown -R postgres:postgres /var/log/pgbackrest /etc/pgbackrest

COPY postgres/write-pgbackrest-conf.sh /usr/local/bin/write-pgbackrest-conf.sh
COPY backup/backup.sh /usr/local/bin/taflux-backup.sh
COPY backup/entrypoint.sh /usr/local/bin/backup-entrypoint.sh
RUN chmod +x /usr/local/bin/write-pgbackrest-conf.sh \
             /usr/local/bin/taflux-backup.sh \
             /usr/local/bin/backup-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/backup-entrypoint.sh"]
