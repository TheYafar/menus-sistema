#!/bin/sh
# Arranque en producción: migra la base de datos y levanta KiosFood.
set -e
cd /app/apps/api
echo "Aplicando migraciones…"
./node_modules/.bin/prisma migrate deploy
echo "Iniciando KiosFood…"
exec ./node_modules/.bin/tsx src/server.ts
