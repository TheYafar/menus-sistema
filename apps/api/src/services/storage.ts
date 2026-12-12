/**
 * Dónde se guardan las fotos (logos y productos).
 *  - Producción: almacenamiento S3 compatible (Cloudflare R2, AWS S3, MinIO). Las fotos
 *    no viven en el servidor: sobreviven a reinicios, cambios de servidor y se sirven rápido.
 *  - Desarrollo o sin S3: disco local (en Docker, un volumen persistente).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../env.js';

export interface Storage {
  kind: 's3' | 'disk';
  put(key: string, body: Buffer, contentType: string): Promise<string>;
}

/** Tipo real de la imagen leyendo sus primeros bytes (no confía en la extensión). */
export function sniffImage(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; type: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', type: 'image/png' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

function diskStorage(root: string): Storage {
  return {
    kind: 'disk',
    async put(key, body) {
      const path = join(root, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body);
      return `/uploads/${key}`;
    },
  };
}

function s3Storage(cfg: NonNullable<typeof env.s3>): Storage {
  const client = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    forcePathStyle: !!cfg.endpoint && !cfg.endpoint.includes('r2.cloudflarestorage.com'),
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  });
  return {
    kind: 's3',
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({
        Bucket: cfg.bucket, Key: key, Body: body, ContentType: contentType,
        // los nombres son únicos: se pueden guardar en caché para siempre
        CacheControl: 'public, max-age=31536000, immutable',
      }));
      return `${cfg.publicUrl}/${key}`;
    },
  };
}

export const storage: Storage = env.s3 ? s3Storage(env.s3) : diskStorage(env.uploadsDir);
