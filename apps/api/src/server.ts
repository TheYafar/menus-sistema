import { buildApp } from './app.js';
import { env } from './env.js';
import { attachRealtime, noopRealtime, type Realtime } from './realtime.js';

const realtime: { current: Realtime } = { current: noopRealtime };
const app = await buildApp({ logger: { level: env.isProd ? 'info' : 'warn' }, realtime });
await app.ready();
realtime.current = attachRealtime(app.server, app, env.corsOrigins);

await app.listen({ port: env.port, host: '0.0.0.0' });
console.log(`MesaQR API escuchando en http://localhost:${env.port}`);
