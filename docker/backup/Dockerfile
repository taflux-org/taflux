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

# With its checksum, so that every build starts from the same image;
# `bash scripts/images.sh` names a newer one. The same line is in
# docker/postgres/Dockerfile, and a test compares the two.
ARG PG_IMAGE=postgres:18.7-trixie@sha256:5bf055c7e002b432aea71501b03b09c53097f68e4456a87529efb48637fae579
FROM ${PG_IMAGE}
RUN apt-get update && apt-get install -y --no-install-recommends \
      pgbackrest restic cron jq \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/log/pgbackrest /etc/pgbackrest \
    && chown -R postgres:postgres /var/log/pgbackrest /etc/pgbackrest

COPY postgres/write-pgbackrest-conf.sh /usr/local/bin/write-pgbackrest-conf.sh
COPY backup/backup.sh /usr/local/bin/taflux-backup.sh
COPY backup/delivery-log.sh /usr/local/bin/taflux-delivery-log-backup.sh
COPY backup/entrypoint.sh /usr/local/bin/backup-entrypoint.sh
RUN chmod +x /usr/local/bin/write-pgbackrest-conf.sh \
             /usr/local/bin/taflux-backup.sh \
             /usr/local/bin/taflux-delivery-log-backup.sh \
             /usr/local/bin/backup-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/backup-entrypoint.sh"]
