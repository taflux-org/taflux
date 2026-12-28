#!/bin/bash
# Makes a certificate for trying out HTTPS on one computer, together with a
# certification authority of its own. Not for a company network: use the
# authority of the company or a public one there
# (docs/technical/guides/set-up-https.md).
#
#   bash docker/https/test-certificate.sh <folder> <name>
#   bash docker/https/test-certificate.sh daten/mini/https taflux.localhost
#
# Result:
#   <folder>/server/cert.pem  the certificate      (for rpxy and Rauthy)
#   <folder>/server/key.pem   its private key
#   <folder>/ca/ca.pem        the authority        (for whoever must trust it)
#
# The private key of the authority is not kept. Nobody can then make further
# certificates that a computer trusting this authority would accept.
set -euo pipefail
if [ $# -ne 2 ]; then
  echo "Usage: bash docker/https/test-certificate.sh <folder> <name>"
  exit 2
fi
dir=$1
name=$2
if [ -e "$dir/server/key.pem" ]; then
  echo "$dir/server/key.pem exists already. Choose another folder, or move the old one away."
  exit 1
fi
umask 077
mkdir -p "$dir/server" "$dir/ca"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat >"$tmp/openssl.cnf" <<EOF
[req]
distinguished_name = dn
prompt = no
[dn]
CN = taflux test authority ($name)
[authority]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
[server]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = DNS:$name
authorityKeyIdentifier = keyid
EOF

# rpxy wants the private key in the format PKCS#8; `genpkey` writes that.
key() { openssl genpkey -algorithm EC -pkeyopt "ec_paramgen_curve:$1" -pkeyopt ec_param_enc:named_curve -out "$2" 2>/dev/null; }
key P-384 "$tmp/ca-key.pem"
key P-256 "$dir/server/key.pem"
openssl req -x509 -new -sha384 -days 365 -key "$tmp/ca-key.pem" \
  -config "$tmp/openssl.cnf" -extensions authority -out "$dir/ca/ca.pem"
openssl req -new -sha256 -key "$dir/server/key.pem" -subj "/CN=$name" \
  -config "$tmp/openssl.cnf" -out "$tmp/server.csr"
openssl x509 -req -sha384 -days 365 -in "$tmp/server.csr" \
  -CA "$dir/ca/ca.pem" -CAkey "$tmp/ca-key.pem" -set_serial "0x$(openssl rand -hex 8)" \
  -extfile "$tmp/openssl.cnf" -extensions server -out "$dir/server/cert.pem" 2>/dev/null
# The services read the certificates as other users than yours.
chmod 755 "$dir" "$dir/ca"
chmod 644 "$dir/ca/ca.pem" "$dir/server/cert.pem"
openssl verify -CAfile "$dir/ca/ca.pem" "$dir/server/cert.pem"
echo "Valid for one year, for the name $name."
