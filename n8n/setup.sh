#!/usr/bin/env sh
# Loads the signing secret into an n8n credential, then imports and publishes the workflows.
# The secret goes from Convex to n8n over stdin and never touches the repo.
set -eu
cd "$(dirname "$0")/.."

SECRET=$(npx convex env get N8N_SIGNING_SECRET)
[ -n "$SECRET" ] || { echo "N8N_SIGNING_SECRET is not set in Convex" >&2; exit 1; }

LENDLOOP_SECRET="$SECRET" node -e '
  process.stdout.write(JSON.stringify([{
    id: "lendloopSigning01",
    name: "LendLoop signing secret",
    type: "crypto",
    data: { hmacSecret: process.env.LENDLOOP_SECRET },
  }]));
' | docker compose exec -T n8n sh -c 'umask 077 && cat > /tmp/lendloop-credential.json'

docker compose exec -T n8n n8n import:credentials --input=/tmp/lendloop-credential.json
docker compose exec -T n8n rm /tmp/lendloop-credential.json
docker compose exec -T n8n n8n import:workflow --separate --input=/workflows

for id in lendloopErrors001 lendloopNotify001 lendloopOverdue01; do
  docker compose exec -T n8n n8n publish:workflow --id="$id"
done

docker compose restart n8n
echo "n8n is ready at http://localhost:5678"
