# Hosted n8n for the LendLoop demo (Fly.io). Local development uses docker-compose.yml instead.
FROM n8nio/n8n:3.7.5

USER root
COPY --chmod=755 fly-entrypoint.sh /fly-entrypoint.sh
COPY workflows /workflows

ENTRYPOINT ["tini", "-s", "--", "/fly-entrypoint.sh"]
