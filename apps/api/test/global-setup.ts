import { execSync } from 'node:child_process';

/**
 * Aplica las migraciones a la base de datos de pruebas (no borra datos).
 * Las pruebas crean negocios con correos únicos, así que no necesitan una base vacía.
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://mesaqr:mesaqr@localhost:5432/mesaqr_test';
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
