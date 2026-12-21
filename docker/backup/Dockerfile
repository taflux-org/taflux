# Backup service for taflux: pgBackRest (database) + restic (bundle and
# offsite copy) + cron; jq reads `pgbackrest info` to decide what is due
# (taflux-backup.sh auto).
#
# The same base as docker/postgres/Dockerfile, so that pgBackRest runs here
# in exactly the same version as the archive-push in the postgres container
# and both read the same configuration from write-pgbackrest-conf.sh.
#
# Build with the context `./docker` (see compose.yaml), so that the script
# from postgres/ can be copied in here.
ARG PG_TAG=18-trixie
FROM postgres:${PG_TAG}
RUN apt-get update && apt-get install -y --no-install-recommends \
      pgbackrest restic cron jq \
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
