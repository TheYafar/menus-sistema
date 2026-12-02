#!/bin/sh
# Restaura un respaldo de la base de datos de KiosFood.
# Uso:  sh ops/restore.sh backups/mesaqr-db-AAAAMMDD-HHMM.sql.gz
# ¡OJO! Reemplaza los datos actuales por los del respaldo.
set -eu
cd "$(dirname "$0")/.."
[ -f "${1:-}" ] || { echo "Indica el archivo del respaldo"; exit 1; }
printf "Esto reemplaza TODOS los datos actuales por los de %s. Escribe SI para seguir: " "$1"
read -r ok; [ "$ok" = "SI" ] || { echo "Cancelado"; exit 1; }
gzip -dc "$1" | docker compose -f ${COMPOSE_FILE:-docker-compose.prod.yml} exec -T postgres psql -U mesaqr -d mesaqr -v ON_ERROR_STOP=1 -q -o /dev/null
echo "Listo. Reinicia la app: docker compose -f ${COMPOSE_FILE:-docker-compose.prod.yml} restart app"
