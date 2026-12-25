#!/bin/sh
# A Fly volume is mounted owned by root. Hand it to the unprivileged `node`
# user, then start n8n as that user exactly as the stock image does.
set -eu
chown -R node:node /home/node/.n8n
export HOME=/home/node
exec su -p node -c 'exec /docker-entrypoint.sh'
