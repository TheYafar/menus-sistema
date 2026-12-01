function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === 'production';

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: isProd ? required('JWT_SECRET') : required('JWT_SECRET', 'dev-secret-no-usar-en-produccion'),
  /** Orígenes permitidos para CORS (separados por coma). Vacío = cualquiera en desarrollo. */
  corsOrigins: (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  /** URL pública de la app web, usada para armar el link de los QR. */
  publicWebUrl: process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173',
  uploadsDir: process.env.UPLOADS_DIR ?? new URL('../uploads', import.meta.url).pathname,
};
