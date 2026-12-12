/**
 * Capture del pago: el teléfono lo comprime (JPG de ~1400 px) y lo manda como data URL.
 * Aquí se valida que sea una imagen de verdad y de tamaño razonable, y se guarda privado.
 */
import { prisma } from '../db.js';
import { badRequest } from '../http.js';
import { sniffImage } from './storage.js';

/** Máximo después de comprimir en el teléfono. */
export const MAX_COMPROBANTE = 900 * 1024;
export const DIAS_COMPROBANTE = 60;

export function leerComprobante(dataUrl: string): { mime: string; data: Uint8Array<ArrayBuffer> } {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw badRequest('El capture debe ser una imagen JPG, PNG o WEBP');
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COMPROBANTE) throw badRequest('El capture pesa demasiado');
  const img = sniffImage(data);
  if (!img) throw badRequest('El capture debe ser una imagen JPG, PNG o WEBP');
  return { mime: img.type, data: new Uint8Array(data) };
}

export async function guardarComprobante(paymentId: string, img: { mime: string; data: Uint8Array<ArrayBuffer> }) {
  await prisma.comprobante.create({ data: { paymentId, mime: img.mime, data: img.data } });
}

/** Borra los captures viejos (ya no hacen falta y traen datos del cliente). */
export async function limpiarComprobantes() {
  const r = await prisma.comprobante.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - DIAS_COMPROBANTE * 86400_000) } } });
  return r.count;
}
