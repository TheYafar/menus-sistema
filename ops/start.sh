#!/bin/sh
# Arranque en producción: migra la base de datos y levanta KiosFood.
set -e
cd /app/apps/api
echo "Aplicando migraciones…"
./node_modules/.bin/prisma migrate deploy
echo "Iniciando KiosFood…"
# un solo proceso de Node (el comando tsx abre dos y gasta ~50 MB más de memoria)
exec node --import tsx src/server.ts
