#!/bin/sh
# =============================================================================
# Respaldo de KiosFood (base de datos + fotos si están en el disco del servidor).
# Uso (en el VPS, desde la carpeta del proyecto):   sh ops/backup.sh
# Automático todos los días a las 3:30 a. m.:        crontab -e  y agrega:
#   30 3 * * * cd /ruta/a/menus-sistema && sh ops/backup.sh >> backups/backup.log 2>&1
# Guarda los últimos 30 días. Copia la carpeta backups/ fuera del servidor de vez en cuando.
# =============================================================================
set -eu
cd "$(dirname "$0")/.."
DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$DIR"
STAMP="$(date +%Y%m%d-%H%M)"
COMPOSE="docker compose -f ${COMPOSE_FILE:-docker-compose.prod.yml}"
UP=""

# 1) Base de datos
DB="$DIR/mesaqr-db-$STAMP.sql.gz"
$COMPOSE exec -T postgres pg_dump -U mesaqr -d mesaqr --no-owner --clean --if-exists | gzip > "$DB"
# si el respaldo quedó vacío, es un error (no lo dejes pasar en silencio)
[ "$(gzip -dc "$DB" | head -c 100 | wc -c)" -gt 0 ] || { echo "ERROR: respaldo vacío"; rm -f "$DB"; exit 1; }
echo "Base de datos: $DB ($(du -h "$DB" | cut -f1))"

# 2) Fotos (solo si se guardan en el disco del servidor, no en R2/S3)
if $COMPOSE exec -T app sh -c '[ -z "$S3_BUCKET" ] && [ -d /data/uploads ]'; then
  UP="$DIR/mesaqr-fotos-$STAMP.tar.gz"
  $COMPOSE exec -T app tar czf - -C /data uploads > "$UP"
  echo "Fotos: $UP ($(du -h "$UP" | cut -f1))"
fi

# 3) Copia FUERA del servidor (si se configuró BACKUP_S3_BUCKET: un bucket privado en R2/S3).
#    Sin esto, si el VPS se daña se pierden también los respaldos.
if $COMPOSE exec -T app sh -c '[ -n "$BACKUP_S3_BUCKET" ]'; then
  for F in "$DB" ${UP:-}; do
    $COMPOSE exec -T app node apps/api/scripts/subir-respaldo.mjs "$(basename "$F")" < "$F" \
      || echo "AVISO: no se pudo subir $F fuera del servidor (el respaldo local sí quedó)"
  done
else
  echo "AVISO: los respaldos solo están en este servidor. Configura BACKUP_S3_BUCKET para tener una copia fuera."
fi

# 4) Borra respaldos locales de más de 30 días
find "$DIR" -name 'mesaqr-*' -mtime +30 -delete
