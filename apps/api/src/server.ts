import { buildApp, corsOrigin } from './app.js';
import { prisma } from './db.js';
import { env } from './env.js';
import { attachRealtime, noopRealtime, type Realtime } from './realtime.js';
import { iniciarRefresco } from './services/rates.js';
import { storage } from './services/storage.js';
import { limpiarDemos } from './demo/crear.js';
import { limpiarComprobantes } from './services/comprobante.js';
import { limpiarWhatsapp } from './services/whatsapp.js';

const realtime: { current: Realtime } = { current: noopRealtime };
const app = await buildApp({ logger: { level: env.isProd ? 'info' : 'warn' }, realtime });
await app.ready();
const io = attachRealtime(app.server, app, corsOrigin());
realtime.current = io;

await app.listen({ port: env.port, host: '0.0.0.0' });
// las demos de "Probar la demo" se borran solas a las 24 horas
const limpieza = setInterval(() => {
  limpiarDemos().catch((e) => console.warn('[demo] limpieza:', (e as Error).message));
  limpiarComprobantes().catch((e) => console.warn('[comprobantes] limpieza:', (e as Error).message));
  limpiarWhatsapp().catch((e) => console.warn('[whatsapp] limpieza:', (e as Error).message));
}, 3600_000);
limpieza.unref();
const timer = process.env.BCV_AUTO !== '0' ? iniciarRefresco(realtime.current) : null;
console.log(`KiosFood escuchando en http://localhost:${env.port} · web: ${env.webDist ? 'sí' : 'no'} · fotos: ${storage.kind}`);

// Apagado ordenado (Docker manda SIGTERM al actualizar): termina lo que está en curso y cierra la BD.
let closing = false;
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    console.log(`${sig}: cerrando…`);
    if (timer) clearInterval(timer);
    clearInterval(limpieza);
    const force = setTimeout(() => process.exit(1), 10_000);
    try {
      await io.close();
      await app.close();
      await prisma.$disconnect();
    } finally {
      clearTimeout(force);
      process.exit(0);
    }
  });
}
