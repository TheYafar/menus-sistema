#!/bin/sh
# =============================================================================
# Arregla el error P1000 (la base de datos no acepta la clave de la app).
# Pone en PostgreSQL la MISMA clave que usa la app (la de su DATABASE_URL) y lo comprueba
# entrando por la red de Docker, que sí exige la clave. No borra datos. No muestra claves.
# Uso:  sh ops/arreglar-clave-db.sh
# =============================================================================
set -eu
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f ${COMPOSE_FILE:-docker-compose.vps.yml}"
ok() { printf '  \033[32m✓\033[0m %s\n' "$1"; }
aviso() { printf '  \033[33m!\033[0m %s\n' "$1"; }
falla() { printf '  \033[31m✗ %s\033[0m\n' "$1"; exit 1; }
huella() { printf '%s' "$1" | sha256sum | cut -c1-10; }

APP="$($COMPOSE ps -aq app)"
[ -n "$APP" ] || falla "No existe el contenedor de la app. Corre primero: $COMPOSE up -d --build"
URL="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$APP" | sed -n 's/^DATABASE_URL=//p')"
PW_APP="$(printf '%s' "$URL" | sed -n 's#^postgresql://[^:]*:\([^@]*\)@.*#\1#p')"
[ -n "$PW_APP" ] || falla "No pude leer la clave de la app (DATABASE_URL)"

# por qué no coincidía (solo huellas, nunca las claves)
PW_ENV="$(grep '^POSTGRES_PASSWORD=' .env | tail -1 | cut -d= -f2- | tr -d '\r')"
PW_PG="$($COMPOSE exec -T postgres sh -c 'printf %s "$POSTGRES_PASSWORD"')"
echo "  Huellas de la clave (no son la clave): app=$(huella "$PW_APP") · .env=$(huella "$PW_ENV") · contenedor postgres=$(huella "$PW_PG")"
[ "$(grep -c '^POSTGRES_PASSWORD=' .env)" -gt 1 ] && aviso "El .env tiene POSTGRES_PASSWORD repetido: deja una sola línea"
env | grep -q '^POSTGRES_PASSWORD=' && aviso "Tu terminal tiene una variable POSTGRES_PASSWORD que pisa la del .env. Quítala con: unset POSTGRES_PASSWORD"

# si ya entra con la clave de la app, no se toca nada (reiniciar la app mientras crea sus tablas
# deja la migración a medias: error P3009)
if $COMPOSE exec -T -e PGPASSWORD="$PW_APP" postgres psql -h kiosfood-db -U mesaqr -d mesaqr -tAc 'select 1' >/dev/null 2>&1; then
  ok "La base de datos ya acepta la clave de la app"
  exit 0
fi

$COMPOSE exec -T -e NUEVA="$PW_APP" postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U mesaqr -d mesaqr -c "ALTER USER mesaqr WITH PASSWORD '\''$NUEVA'\'';"' >/dev/null
ok "Clave de la base de datos = clave de la app"

# comprobar por la red de Docker con el mismo nombre que usa la app (kiosfood-db), que exige la clave
if $COMPOSE exec -T -e PGPASSWORD="$PW_APP" postgres psql -h kiosfood-db -U mesaqr -d mesaqr -tAc 'select 1' >/dev/null 2>&1; then
  ok "Comprobado: la base de datos acepta la clave de la app"
else
  $COMPOSE exec -T -e PGPASSWORD="$PW_APP" postgres psql -h kiosfood-db -U mesaqr -d mesaqr -tAc 'select 1' || true
  falla "La base de datos sigue sin aceptar la clave. Pega lo de arriba en el chat."
fi
$COMPOSE restart app >/dev/null
ok "App reiniciada"
