import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { FastifyInstance } from 'fastify';
import { prisma } from './db.js';
import { SESSION_COOKIE, userFromToken } from './session.js';

/**
 * Salas de Socket.IO:
 *  - tenant:{id}  -> todo el personal del negocio (panel)
 *  - table:{id}   -> los teléfonos de los clientes sentados en esa mesa
 */
export interface Realtime {
  toTenant(tenantId: string, event: string, payload: unknown): void;
  toTable(tableId: string, event: string, payload: unknown): void;
}

/** Implementación vacía (tests / sin socket). */
export const noopRealtime: Realtime = { toTenant() {}, toTable() {} };

export function attachRealtime(httpServer: HttpServer, app: FastifyInstance, origin: string[] | boolean): Realtime & { close: () => Promise<void> } {
  const io = new Server(httpServer, { path: '/socket.io', cors: { origin } });

  io.on('connection', async (socket) => {
    const { token, qrToken } = (socket.handshake.auth ?? {}) as { token?: string; qrToken?: string };
    try {
      // personal: sesión de la cookie (o token explícito para clientes que no son el navegador)
      const cookies = app.parseCookie(socket.handshake.headers.cookie ?? '');
      const staffToken = token ?? cookies[SESSION_COOKIE];
      if (staffToken && !qrToken) {
        const user = await userFromToken(app, staffToken);
        if (!user) throw new Error('sesión inválida');
        await socket.join(`tenant:${user.tenantId}`);
        socket.emit('ready', { scope: 'tenant' });
        return;
      }
      if (qrToken) {
        const table = await prisma.diningTable.findUnique({ where: { qrToken } });
        if (!table || !table.active) throw new Error('mesa inválida');
        await socket.join(`table:${table.id}`);
        socket.emit('ready', { scope: 'table' });
        return;
      }
      throw new Error('sin credenciales');
    } catch {
      socket.emit('unauthorized');
      socket.disconnect(true);
    }
  });

  return {
    close: () => new Promise((r) => { io.close(() => r()); }),
    toTenant: (tenantId, event, payload) => io.to(`tenant:${tenantId}`).emit(event, payload),
    toTable: (tableId, event, payload) => io.to(`table:${tableId}`).emit(event, payload),
  };
}
