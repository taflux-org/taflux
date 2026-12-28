#!/bin/bash
# PostgreSQL on the server of the cloud endpoint (compose.cloud-host-search.yaml,
# ADR 0116): only encrypted connections, and only for the two roles of taflux.
#
# The certificate is the one of the entrances (/certificate). PostgreSQL wants
# its private key in a file that belongs to it, so this script, still as root,
# puts a copy into /run/taflux, which exists only in memory. After a renewal of
# the certificate, this service must be restarted.
set -euo pipefail
install -d -o postgres -g postgres -m 700 /run/taflux
install -o postgres -g postgres -m 600 /certificate/key.pem /run/taflux/key.pem
install -o postgres -g postgres -m 644 /certificate/cert.pem /run/taflux/cert.pem

# Who may connect. `local` is a command inside this container only (first
# start, health check). The superuser `postgres` cannot connect over the
# network at all. The last line refuses everybody else, with or without TLS.
cat >/run/taflux/pg_hba.conf <<'HBA'
local   all           all                          trust
hostssl taflux_cloud  taflux_indexer,taflux_cloud  all  scram-sha-256
host    all           all                          all  reject
HBA
chown postgres:postgres /run/taflux/pg_hba.conf

exec /usr/local/bin/taflux-entrypoint.sh postgres \
  -c ssl=on \
  -c ssl_min_protocol_version=TLSv1.3 \
  -c ssl_cert_file=/run/taflux/cert.pem \
  -c ssl_key_file=/run/taflux/key.pem \
  -c hba_file=/run/taflux/pg_hba.conf \
  "$@"
