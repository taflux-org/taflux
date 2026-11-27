#!/bin/bash
# Legt eine leere Wissensbasis für taflux an: ein git-Repository mit den
# vier Schema-Dateien und einem ersten Commit. Für die Anleitungen
# 02-einzelperson.md und 03-mini-firma-rauthy.md.
#
# Aufruf im Projektordner:
#   bash docs/getting-started-demo/neue-wissensbasis.sh <ordner> <firma> <admin-gruppe> [<gruppe> ...]
# Beispiel:
#   bash docs/getting-started-demo/neue-wissensbasis.sh daten/einzelperson/bundle \
#     "Beratung Brunner" inhaber
#
# Was entsteht:
#   schema/repo.md          admins: [<admin-gruppe>]
#   schema/roles.md         alle genannten Gruppen, ohne Mitglieder
#   schema/trust-spaces.md  zwei Räume: local (alles), cloud (bis internal,
#                           nur Bestätigtes)
#   schema/vocabulary.md    drei Typen: policy, guideline, concept
#
# Der Ordner darf noch nicht bestehen. Den Commit schreibt «taflux setup».
set -euo pipefail

if [ $# -lt 3 ]; then
  echo "Aufruf: $0 <ordner> <firma> <admin-gruppe> [<gruppe> ...]" >&2
  exit 2
fi
ziel="$1"
firma="$2"
admin="$3"
shift 3
gruppen=("$admin" "$@")

if [ -e "$ziel" ]; then
  echo "$ziel besteht schon. Zuerst löschen oder einen anderen Ordner nehmen." >&2
  exit 1
fi
for g in "${gruppen[@]}"; do
  if ! [[ "$g" =~ ^[a-z0-9][a-z0-9._-]*$ ]]; then
    echo "Gruppe \"$g\": nur Kleinbuchstaben, Ziffern, . _ -" >&2
    exit 1
  fi
done

git init -q -b main "$ziel"
mkdir -p "$ziel/schema"

cat > "$ziel/schema/repo.md" <<EOF
---
type: schema
company: $firma
admins: [$admin]
quarantine_expiry_days: 14
---

# Wissensbasis

Die Gruppe \`$admin\` legt Bundles an, setzt Rollen und verwaltet das
Vokabular. Lesen und ändern darf sie nur, wo die Rollen des Bundles sie
nennen.
EOF

{
  echo "---"
  echo "type: schema"
  echo "groups:"
  # Jede Gruppe nur einmal, auch wenn die Admin-Gruppe nochmals genannt ist.
  printf '%s\n' "${gruppen[@]}" | awk '!seen[$0]++ { print "  " $0 ": []" }'
  echo "---"
  echo
  echo "# Gruppen"
  echo
  echo "Die Gruppen heissen gleich wie bei der Anmeldung. Mitglieder stehen"
  echo "hier keine: Wer in welcher Gruppe ist, sagt die Anmeldung."
} > "$ziel/schema/roles.md"

cat > "$ziel/schema/trust-spaces.md" <<'EOF'
---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
    description: Lokales Modell. Hält alles und lässt nichts hinaus.
  - name: cloud
    max_classification: internal
    description: Externes Modell. Sieht internal und darunter, nur Bestätigtes.
    disclosure: L2
---

# Vertrauensräume

`local` ist der geschlossenste Raum (Editor, lokaler Agent). `cloud` sieht
nur, was ein Mensch bestätigt hat und höchstens `internal` ist.
EOF

cat > "$ziel/schema/vocabulary.md" <<'EOF'
---
type: schema
vocabulary:
  types:
    - type: policy
      default_tier: binding
      default_review_interval: 12M
      curation_cap: human_only
      description: Verbindliche Festlegung. Nur Menschen pflegen sie.
      synonyms: [richtlinie, weisung, regel]
    - type: guideline
      default_tier: recommended
      default_review_interval: 6M
      curation_cap: human_on_doubt
      description: Empfohlene Arbeitsweise, nicht bindend.
      synonyms: [leitfaden, merkblatt, anleitung]
    - type: concept
      default_tier: informational
      default_review_interval: 12M
      curation_cap: ai_curated
      description: Ein Begriff, ein Sachstand oder ein Protokoll.
      synonyms: [begriff, protokoll, stand]
  tags: []
  relations:
    - term: betrifft
      reverse: betrifft
      description: Ändert sich einer der beiden Abschnitte, gehört der andere angesehen. Gilt in beide Richtungen.
    - term: ersetzt
      reverse: abgelöst durch
      description: Ablösung — deckungsgleich mit superseded_by.
      role: supersedes
---

# Vokabular

Die erlaubten Werte für `type`, Schlagworte und Kantentypen. Erweitern im
Editor unter «Einstellungen».
EOF

git -C "$ziel" add -A
git -C "$ziel" -c user.name="taflux setup" -c user.email=setup@taflux.invalid \
  commit -q -m "taflux: leere Wissensbasis (${gruppen[*]})"
echo "Angelegt: $ziel"
git -C "$ziel" log --oneline
