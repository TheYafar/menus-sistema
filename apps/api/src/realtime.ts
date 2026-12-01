import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { FastifyInstance } from 'fastify';
import { prisma } from './db.js';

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
      if (token) {
        const payload = app.jwt.verify<{ sub: string; tenantId: string }>(token);
        const user = await prisma.user.findFirst({ where: { id: payload.sub, tenantId: payload.tenantId, active: true } });
        if (!user) throw new Error('usuario inválido');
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
