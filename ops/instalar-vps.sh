#!/bin/sh
# =============================================================================
# Instala KiosFood en un VPS que ya tiene KiosPOS (con su Caddy) y otras apps.
# Uso (desde la carpeta del proyecto, como root):
#   sh ops/instalar-vps.sh kiosfood.duckdns.org
#
# Qué hace, en orden (se detiene si algo falla):
#   1. Revisa que el dominio apunte a este servidor.
#   2. Crea .env con claves aleatorias (si ya existe, NO lo toca).
#   3. Construye y levanta KiosFood (sin Caddy propio) y espera a que responda.
#   4. Agrega el dominio al Caddyfile de KiosPOS: copia de seguridad, valida, y si la
#      validación falla lo deja como estaba. Recarga Caddy sin cortar las otras apps.
#   5. Espera el certificado HTTPS y prueba el sitio.
#   6. Programa el respaldo diario (si no estaba).
# Se puede correr de nuevo sin problema: salta lo que ya está hecho.
# =============================================================================
set -eu

DOMINIO="${1:-kiosfood.duckdns.org}"
CADDY="${CADDY_CONTAINER:-kiospos-web-caddy-1}"
CADDYFILE="${CADDYFILE:-/root/KIOSPOS-WEB/Caddyfile}"
RED="${CADDY_NETWORK:-kiospos-web_default}"
COMPOSE="docker compose -f docker-compose.vps.yml"

cd "$(dirname "$0")/.."
ok() { printf '  \033[32m✓\033[0m %s\n' "$1"; }
aviso() { printf '  \033[33m!\033[0m %s\n' "$1"; }
falla() { printf '  \033[31m✗ %s\033[0m\n' "$1"; exit 1; }
paso() { printf '\n\033[1m%s\033[0m\n' "$1"; }

paso "0. Revisión previa"
[ "$(id -u)" = "0" ] || falla "Corre el script como root"
command -v docker >/dev/null || falla "Docker no está instalado"
docker inspect "$CADDY" >/dev/null 2>&1 || falla "No encuentro el contenedor de Caddy '$CADDY' (usa CADDY_CONTAINER=...)"
[ -f "$CADDYFILE" ] || falla "No encuentro el Caddyfile en $CADDYFILE (usa CADDYFILE=...)"
docker network inspect "$RED" >/dev/null 2>&1 || falla "No existe la red de Docker '$RED' (usa CADDY_NETWORK=...)"
ok "Caddy: $CADDY · red: $RED · Caddyfile: $CADDYFILE"

paso "1. Dominio $DOMINIO"
IP_DOM="$(getent ahostsv4 "$DOMINIO" 2>/dev/null | awk 'NR==1{print $1}')"
IPS_LOCALES="$(hostname -I 2>/dev/null || true)"
if [ -z "$IP_DOM" ]; then
  falla "El dominio $DOMINIO todavía no resuelve. Revisa DuckDNS y espera unos minutos."
elif echo " $IPS_LOCALES " | grep -q " $IP_DOM "; then
  ok "$DOMINIO apunta a este servidor ($IP_DOM)"
else
  aviso "$DOMINIO apunta a $IP_DOM y este servidor tiene: $IPS_LOCALES"
  aviso "Si no es la IP de este VPS, el certificado HTTPS no saldrá. Corrígelo en DuckDNS."
fi

paso "2. Configuración (.env)"
if [ -f .env ]; then
  ok ".env ya existe: no se toca"
else
  cp .env.production.example .env
  sed -i "s|^DOMAIN=.*|DOMAIN=$DOMINIO|; s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|; s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 48)|; s|^CADDY_NETWORK=.*|CADDY_NETWORK=$RED|" .env
  chmod 600 .env
  ok ".env creado con claves aleatorias (guárdalo: tiene la clave de la base de datos)"
fi
grep -q "^DOMAIN=$DOMINIO$" .env || aviso "El .env tiene otro DOMAIN: $(grep '^DOMAIN=' .env). Se usará ese."

paso "3. Construir y levantar KiosFood (la primera vez tarda unos minutos)"
$COMPOSE up -d --build
# PostgreSQL guarda la clave solo la PRIMERA vez que crea sus datos. Si el .env se regeneró
# después, la clave no coincide (error P1000). Se sincroniza con la del .env (sin borrar datos).
printf '  esperando a la base de datos'
i=0
until $COMPOSE exec -T postgres pg_isready -U mesaqr -d mesaqr >/dev/null 2>&1; do
  i=$((i + 1)); [ $i -gt 40 ] && { echo; falla "La base de datos de KiosFood no arrancó"; }
  printf '.'; sleep 3
done
echo
# la clave se toma del .env (la que usa la app), no del contenedor (podría tener una vieja)
PW="$(grep '^POSTGRES_PASSWORD=' .env | head -1 | cut -d= -f2-)"
[ -n "$PW" ] || falla "El .env no tiene POSTGRES_PASSWORD"
$COMPOSE exec -T -e NUEVA="$PW" postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U mesaqr -d mesaqr -c "ALTER USER mesaqr WITH PASSWORD '\''$NUEVA'\'';"' >/dev/null
# comprobar entrando CON la clave por la red, igual que la app
if $COMPOSE exec -T -e PGPASSWORD="$PW" postgres psql -h 127.0.0.1 -U mesaqr -d mesaqr -tAc 'select 1' >/dev/null 2>&1; then
  ok "Clave de la base de datos sincronizada con el .env (comprobado)"
else
  falla "La base de datos no acepta la clave del .env. Pega en el chat la salida de: docker compose -f docker-compose.vps.yml logs --tail 30 postgres"
fi
$COMPOSE restart app >/dev/null
printf '  esperando a que responda'
i=0
until curl -fs http://127.0.0.1:4100/health >/dev/null 2>&1; do
  i=$((i + 1)); [ $i -gt 60 ] && { echo; docker logs --tail 40 mesaqr-app; falla "KiosFood no respondió en 3 minutos (arriba está su registro)"; }
  printf '.'; sleep 3
done
echo; ok "KiosFood responde: $(curl -s http://127.0.0.1:4100/health)"
docker exec "$CADDY" wget -qO- http://mesaqr:4000/health >/dev/null 2>&1 && ok "Caddy ve a KiosFood por la red $RED" || falla "Caddy no llega a KiosFood por la red $RED"

paso "4. Agregar $DOMINIO al Caddy de KiosPOS"
if grep -qE "^[[:space:]]*$DOMINIO[[:space:]]*\{" "$CADDYFILE"; then
  ok "El Caddyfile ya tiene $DOMINIO: no se toca"
else
  printf '  Se agregará un bloque para %s al final de %s\n  (KiosPOS y la farmacia no se tocan). ¿Seguir? [s/N] ' "$DOMINIO" "$CADDYFILE"
  read -r r; [ "$r" = "s" ] || [ "$r" = "S" ] || falla "Cancelado. KiosFood quedó corriendo, pero sin dominio."
  COPIA="$CADDYFILE.antes-de-kiosfood-$(date +%Y%m%d-%H%M%S)"
  cp "$CADDYFILE" "$COPIA"
  ok "Copia de seguridad: $COPIA"
  # ">>" agrega sin cambiar el archivo de lugar (Caddy lo tiene montado y debe seguir viéndolo)
  printf '\n%s {\n\tencode gzip zstd\n\theader Strict-Transport-Security "max-age=31536000; includeSubDomains"\n\treverse_proxy mesaqr:4000\n}\n' "$DOMINIO" >> "$CADDYFILE"
  if docker exec "$CADDY" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    ok "Caddyfile válido"
  else
    cat "$COPIA" > "$CADDYFILE"
    docker exec "$CADDY" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile || true
    falla "El Caddyfile no validó: se dejó como estaba. Pega el error de arriba en el chat."
  fi
fi
docker exec "$CADDY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
ok "Caddy recargado (las otras apps siguen funcionando)"

paso "5. HTTPS"
printf '  esperando el certificado'
i=0
until curl -fs "https://$DOMINIO/health" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ $i -gt 30 ]; then
    echo
    docker logs --since 5m "$CADDY" 2>&1 | grep -i "$DOMINIO" | tail -5
    falla "https://$DOMINIO no respondió en 90 s (arriba, lo que dice Caddy). Revisa que DuckDNS apunte a este VPS."
  fi
  printf '.'; sleep 3
done
echo; ok "https://$DOMINIO responde: $(curl -s "https://$DOMINIO/health")"

paso "6. Respaldo diario"
mkdir -p backups
if crontab -l 2>/dev/null | grep -q "ops/backup.sh"; then
  ok "El respaldo diario ya estaba programado"
else
  (crontab -l 2>/dev/null; echo "30 3 * * * cd $(pwd) && COMPOSE_FILE=docker-compose.vps.yml sh ops/backup.sh >> backups/backup.log 2>&1") | crontab -
  ok "Respaldo diario programado a las 3:30 a. m. (carpeta $(pwd)/backups)"
fi

paso "Listo 🎉"
echo "  Abre https://$DOMINIO/registro y registra tu negocio (quedas como Propietario)."
echo "  Luego, en Ajustes, sigue los 4 pasos: tasa, menú, mesas con sus QR y personal."
