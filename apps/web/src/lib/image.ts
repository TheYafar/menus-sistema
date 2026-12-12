/**
 * Reduce y comprime una foto antes de subirla (las fotos del teléfono pesan 3–8 MB).
 * Resultado: máx. 1200 px de lado, WEBP (o JPEG si el navegador no soporta WEBP), ~100–250 KB.
 */
export async function compressImage(file: File, maxSide = 1200, quality = 0.82, formato: 'auto' | 'jpeg' = 'auto'): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen');
  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  } catch {
    bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo leer la imagen'));
      img.src = URL.createObjectURL(file);
    });
  }
  const w = bitmap.width;
  const h = bitmap.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  // JPEG no tiene transparencia: fondo blanco (si no, un logo PNG transparente sale negro)
  if (formato === 'jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  const toBlob = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  let blob = formato === 'jpeg' ? null : await toBlob('image/webp');
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') { blob = await toBlob('image/jpeg'); ext = 'jpg'; }
  if (!blob) return file;
  // si la original ya era más liviana (y del formato pedido), se queda la original
  if (blob.size >= file.size && scale === 1 && (formato === 'auto' || file.type === 'image/jpeg')) return file;
  return new File([blob], `foto.${ext}`, { type: blob.type });
}

/**
 * Capture de un pago, listo para mandar (data URL JPEG/WEBP, < 900 KB).
 * Siempre re-codifica: así una foto HEIC del iPhone o un PNG pesado llegan como JPEG liviano,
 * y se mantiene legible la referencia (lado largo hasta 1600 px).
 */
export async function captureComoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) throw new Error('Elige una imagen (foto o captura de pantalla)');
  for (const [lado, q] of [[1600, 0.8], [1300, 0.7], [1000, 0.6]] as const) {
    const f = await compressImage(new File([file], 'x', { type: file.type || 'image/jpeg' }), lado, q).catch(() => null);
    if (!f) throw new Error('No se pudo leer la imagen');
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) continue;
    if (f.size > 900 * 1024) continue;
    return await new Promise<string>((ok, mal) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => mal(new Error('No se pudo leer la imagen'));
      r.readAsDataURL(f);
    });
  }
  throw new Error('La imagen es muy pesada; prueba con una captura de pantalla');
}
