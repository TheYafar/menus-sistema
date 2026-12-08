/**
 * Sube un respaldo (que llega por la entrada estándar) a un bucket PRIVADO, fuera del VPS.
 * Lo llama ops/backup.sh dentro del contenedor de la app:
 *   docker compose exec -T app node apps/api/scripts/subir-respaldo.mjs mesaqr-db-20261208.sql.gz < archivo
 * Usa las mismas credenciales S3/R2 de las fotos, pero OTRO bucket: BACKUP_S3_BUCKET
 * (nunca el de las fotos, que es público). Borra los respaldos remotos de más de BACKUP_DIAS días.
 */
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

const nombre = process.argv[2];
const bucket = process.env.BACKUP_S3_BUCKET;
if (!nombre || !/^[\w.-]+$/.test(nombre)) { console.error('Falta el nombre del archivo'); process.exit(2); }
if (!bucket) { console.error('Falta BACKUP_S3_BUCKET'); process.exit(2); }
if (bucket === process.env.S3_BUCKET) { console.error('BACKUP_S3_BUCKET no puede ser el bucket público de las fotos'); process.exit(2); }

const endpoint = process.env.S3_ENDPOINT || undefined;
const s3 = new S3Client({
  region: process.env.S3_REGION || 'auto', endpoint,
  forcePathStyle: !!endpoint && !endpoint.includes('r2.cloudflarestorage.com'),
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '', secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '' },
});

const partes = [];
for await (const p of process.stdin) partes.push(p);
const cuerpo = Buffer.concat(partes);
if (cuerpo.length < 100) { console.error('El respaldo está vacío'); process.exit(1); }
await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `respaldos/${nombre}`, Body: cuerpo, ContentType: 'application/gzip' }));
console.log(`Copia fuera del servidor: ${bucket}/respaldos/${nombre} (${Math.round(cuerpo.length / 1024)} KB)`);

const dias = Number(process.env.BACKUP_DIAS ?? 30);
const limite = Date.now() - dias * 86400_000;
const viejos = [];
let token;
do {
  const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'respaldos/', ContinuationToken: token }));
  for (const o of r.Contents ?? []) if (o.LastModified && o.LastModified.getTime() < limite) viejos.push({ Key: o.Key });
  token = r.IsTruncated ? r.NextContinuationToken : undefined;
} while (token);
for (let i = 0; i < viejos.length; i += 1000) {
  await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: viejos.slice(i, i + 1000) } }));
}
if (viejos.length) console.log(`Borrados ${viejos.length} respaldos remotos de más de ${dias} días`);
