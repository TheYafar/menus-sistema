import { existsSync } from 'node:fs';

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === 'production';
const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const jwtSecret = isProd ? required('JWT_SECRET') : required('JWT_SECRET', 'dev-secret-no-usar-en-produccion');
if (isProd && jwtSecret.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres en producción');

const webDist = process.env.WEB_DIST ?? new URL('../../web/dist', import.meta.url).pathname;

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required('DATABASE_URL'),
  jwtSecret,
  /**
   * Orígenes permitidos para CORS (separados por coma).
   * Vacío: en desarrollo cualquiera; en producción solo el mismo dominio (la web la sirve esta misma app).
   */
  corsOrigins: list(process.env.CORS_ORIGINS),
  /** URL pública de la app web, usada para armar el link de los QR. */
  publicWebUrl: process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173',
  uploadsDir: process.env.UPLOADS_DIR ?? new URL('../uploads', import.meta.url).pathname,
  /** Carpeta con la web compilada (apps/web/dist). Si existe, esta app la sirve. */
  webDist: existsSync(webDist) && process.env.SERVE_WEB !== '0' ? webDist : null,
  /** Detrás de Caddy/un balanceador: confiar en X-Forwarded-For para la IP real. */
  trustProxy: process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true',
  /** WhatsApp de soporte de la plataforma (se muestra en la entrada). Solo dígitos, con código de país: 584121234567 */
  soporteWhatsapp: (process.env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, '') || null,
  /** Correo de soporte (se muestra en las páginas legales y en los correos). */
  soporteEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  /**
   * Correo saliente por SMTP (recuperar contraseña, bienvenida). Sirve Gmail (con "contraseña de
   * aplicación"), Zoho, Brevo, Resend o Amazon SES. Si falta SMTP_HOST, no se mandan correos.
   */
  smtp: process.env.SMTP_HOST
    ? {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 587),
        user: process.env.SMTP_USER ?? '',
        pass: process.env.SMTP_PASS ?? '',
        from: process.env.MAIL_FROM || `KiosFood <${process.env.SMTP_USER ?? 'no-reply@localhost'}>`,
      }
    : null,
  /**
   * Correos de los administradores de KiosFood (separados por coma): ven el módulo
   * "Negocios y planes" con todos los negocios registrados. Ej: tucorreo@gmail.com
   */
  platformAdmins: list(process.env.PLATFORM_ADMIN_EMAILS).map((e) => e.toLowerCase()),
  /** Días de prueba gratis para un negocio nuevo. */
  trialDays: Number(process.env.TRIAL_DAYS ?? 14),
  /** Límites de intentos (se desactivan en las pruebas). */
  rateLimit: process.env.RATE_LIMIT !== '0',
  /** Almacenamiento de fotos S3 compatible (Cloudflare R2, AWS S3, MinIO). Si falta, se usa el disco. */
  s3: process.env.S3_BUCKET
    ? {
        bucket: process.env.S3_BUCKET,
        endpoint: process.env.S3_ENDPOINT || undefined,
        region: process.env.S3_REGION || 'auto',
        accessKeyId: required('S3_ACCESS_KEY_ID'),
        secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
        /** URL pública de donde se leen las fotos (dominio del bucket o CDN) */
        publicUrl: required('S3_PUBLIC_URL').replace(/\/$/, ''),
      }
    : null,
};
