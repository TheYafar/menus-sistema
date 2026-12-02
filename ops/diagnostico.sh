#!/bin/sh
# =============================================================================
# Diagnóstico del VPS antes de instalar KiosFood. SOLO LEE: no cambia nada.
# No muestra contraseñas ni variables de entorno de tus apps.
# Uso:  sh ops/diagnostico.sh
# Copia TODO lo que imprime y pégalo en el chat.
# =============================================================================
echo "===== Sistema ====="
. /etc/os-release 2>/dev/null && echo "SO: $PRETTY_NAME"
echo "Núcleos: $(nproc)"
free -h | sed -n '1,2p'
df -h / | tail -1 | awk '{print "Disco /: " $2 " total, " $4 " libre (" $5 " usado)"}'
echo "Swap: $(free -h | awk '/Swap/ {print $2}')"

echo; echo "===== Docker ====="
docker --version 2>/dev/null || echo "Docker NO instalado"
docker compose version 2>/dev/null || echo "docker compose NO disponible"

echo; echo "===== Contenedores (nombre | imagen | puertos | estado) ====="
docker ps -a --format '{{.Names}} | {{.Image}} | {{.Ports}} | {{.Status}}' 2>/dev/null

echo; echo "===== Uso de memoria por contenedor ====="
docker stats --no-stream --format '{{.Name}}: {{.MemUsage}}' 2>/dev/null

echo; echo "===== Redes de Docker ====="
docker network ls --format '{{.Name}} ({{.Driver}})' 2>/dev/null | grep -v -E '^(host|none) '

echo; echo "===== ¿Quién usa los puertos 80 y 443? ====="
(ss -ltnp 2>/dev/null || netstat -ltnp 2>/dev/null) | grep -E ':(80|443) ' || echo "nadie escucha en 80/443"

echo; echo "===== Proxy web (Caddy / nginx / traefik) ====="
for c in $(docker ps --format '{{.Names}}' 2>/dev/null); do
  img=$(docker inspect -f '{{.Config.Image}}' "$c")
  case "$img" in
    *caddy*|*nginx*|*traefik*)
      echo "-- $c ($img)"
      echo "   redes: $(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$c")"
      echo "   archivos montados:"
      docker inspect -f '{{range .Mounts}}     {{.Source}} -> {{.Destination}}{{"\n"}}{{end}}' "$c"
      echo "   proyecto compose: $(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$c")"
      ;;
  esac
done
systemctl is-active nginx 2>/dev/null | sed 's/^/nginx del sistema: /'
systemctl is-active caddy 2>/dev/null | sed 's/^/caddy del sistema: /'

echo; echo "===== Sitios en el Caddyfile (solo los nombres de dominio) ====="
for f in $(docker ps --format '{{.Names}}' | xargs -r -n1 docker inspect -f '{{range .Mounts}}{{.Source}} {{end}}' 2>/dev/null | tr ' ' '\n' | grep -i caddyfile); do
  echo "-- $f"; grep -E '^[^#[:space:]].*\{' "$f"
done

echo; echo "===== Listo. Copia todo lo de arriba y pégalo en el chat. ====="
