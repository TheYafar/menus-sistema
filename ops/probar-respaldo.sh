#!/bin/sh
# =============================================================================
# Prueba que un respaldo SE PUEDE RESTAURAR, sin tocar los datos reales:
# lo carga en una base de datos temporal, cuenta negocios, pedidos y pagos, y la borra.
#   COMPOSE_FILE=docker-compose.vps.yml sh ops/probar-respaldo.sh                 (el más reciente)
#   COMPOSE_FILE=docker-compose.vps.yml sh ops/probar-respaldo.sh backups/mesaqr-db-AAAAMMDD-HHMM.sql.gz
# Hazlo una vez al mes: un respaldo que nunca se probó no es un respaldo.
# =============================================================================
set -eu
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f ${COMPOSE_FILE:-docker-compose.prod.yml}"
F="${1:-$(ls -t backups/mesaqr-db-*.sql.gz 2>/dev/null | head -1)}"
[ -n "$F" ] && [ -f "$F" ] || { echo "No hay respaldos en backups/. Corre primero: sh ops/backup.sh"; exit 1; }
echo "Probando $F ($(du -h "$F" | cut -f1)) ..."
PSQL="$COMPOSE exec -T postgres psql -U mesaqr -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c 'DROP DATABASE IF EXISTS mesaqr_prueba_respaldo' -c 'CREATE DATABASE mesaqr_prueba_respaldo'
trap '$PSQL -d postgres -c "DROP DATABASE IF EXISTS mesaqr_prueba_respaldo" >/dev/null 2>&1 || true' EXIT
gzip -dc "$F" | $PSQL -d mesaqr_prueba_respaldo -o /dev/null
$COMPOSE exec -T postgres psql -U mesaqr -d mesaqr_prueba_respaldo -At -F ' ' -c \
  'SELECT (SELECT count(*) FROM "Tenant") AS negocios, (SELECT count(*) FROM "User") AS usuarios, (SELECT count(*) FROM "Order") AS pedidos, (SELECT count(*) FROM "Payment") AS pagos, (SELECT max("createdAt") FROM "Order") AS ultimo_pedido' \
  | awk '{ printf "OK: el respaldo se restauró bien → %s negocios, %s usuarios, %s pedidos, %s pagos. Último pedido: %s %s\n", $1, $2, $3, $4, $5, $6 }'
