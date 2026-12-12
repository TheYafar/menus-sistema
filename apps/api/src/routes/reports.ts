import type { FastifyInstance } from 'fastify';
import { requireRole } from '../http.js';
import { reporteVentas, validarRango } from '../services/reports.js';

export async function reportRoutes(app: FastifyInstance) {
  // Reportes: propietario y encargado. Ganancia, costo y margen: solo el propietario.
  const view = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };

  app.get<{ Querystring: { desde?: string; hasta?: string } }>('/reports/sales', view, async (req) => {
    const { desde, hasta } = validarRango(req.query.desde, req.query.hasta);
    return reporteVentas(req.user.tenantId, desde, hasta, req.user.role === 'OWNER');
  });
}
