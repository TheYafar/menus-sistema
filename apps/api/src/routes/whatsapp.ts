/** Ajustes del WhatsApp automático (API oficial de Meta) y envío de prueba. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { EventoWhatsapp, WhatsappConfigDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { badRequest, parse, requireRole } from '../http.js';
import { enmascarar, normalizarTelefono } from '../services/fidelidad.js';
import { EVENTOS_WA, cifrar, descifrar, enviarWhatsapp } from '../services/whatsapp.js';

export async function whatsappRoutes(app: FastifyInstance) {
  const admin = { onRequest: [app.authenticate], preHandler: [requireRole('OWNER', 'MANAGER')] };

  app.get('/whatsapp', admin, async (req): Promise<WhatsappConfigDTO> => {
    const tenantId = req.user.tenantId;
    const desde = new Date(Date.now() - 30 * 86400_000);
    const [t, ultimos, enviados, fallidos] = await Promise.all([
      prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
      prisma.whatsappMensaje.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 15 }),
      prisma.whatsappMensaje.count({ where: { tenantId, ok: true, createdAt: { gte: desde } } }),
      prisma.whatsappMensaje.count({ where: { tenantId, ok: false, createdAt: { gte: desde } } }),
    ]);
    return {
      enabled: t.waEnabled, phoneNumberId: t.waPhoneNumberId,
      // si cambió JWT_SECRET el token guardado ya no sirve: se pide de nuevo
      tokenGuardado: !!t.waTokenEnc && descifrar(t.waTokenEnc) !== null,
      template: t.waTemplate, templateLang: t.waTemplateLang,
      eventos: t.waEventos.split(',').filter((e): e is EventoWhatsapp => (EVENTOS_WA as string[]).includes(e)),
      ultimos: ultimos.map((m) => ({ evento: m.evento, to: enmascarar(m.to), via: m.via, ok: m.ok, error: m.error, createdAt: m.createdAt.toISOString() })),
      enviados30d: enviados, fallidos30d: fallidos,
    };
  });

  app.put('/whatsapp', admin, async (req) => {
    const body = parse(z.object({
      enabled: z.boolean(),
      phoneNumberId: z.string().trim().regex(/^\d{5,25}$/, 'El ID del número son solo dígitos (lo ves en Meta → WhatsApp → Configuración de la API)').nullable().optional(),
      /** solo si se pega uno nuevo; vacío = se queda el que había */
      token: z.string().trim().max(1000).optional(),
      borrarToken: z.boolean().optional(),
      template: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'El nombre de la plantilla va en minúsculas y con _ (ej. aviso_pedido)').nullable().optional().or(z.literal('')),
      templateLang: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, 'Idioma de la plantilla, ej. es o es_ES').optional(),
      eventos: z.array(z.enum(['RECIBIDO', 'LISTO', 'EN_CAMINO', 'ENTREGADO'])).max(4),
    }), req.body);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    if (body.token && !/^[A-Za-z0-9_\-.|]{20,1000}$/.test(body.token)) throw badRequest('Ese token no parece válido: cópialo completo desde Meta');
    const tokenEnc = body.borrarToken ? null : body.token ? cifrar(body.token) : t.waTokenEnc;
    const phoneNumberId = body.phoneNumberId === undefined ? t.waPhoneNumberId : body.phoneNumberId;
    if (body.enabled && (!phoneNumberId || !tokenEnc)) throw badRequest('Para activarlo, pega el ID del número y el token de acceso');
    await prisma.tenant.update({
      where: { id: t.id },
      data: {
        waEnabled: body.enabled, waPhoneNumberId: phoneNumberId, waTokenEnc: tokenEnc,
        waTemplate: body.template === undefined ? t.waTemplate : body.template || null,
        waTemplateLang: body.templateLang ?? t.waTemplateLang,
        waEventos: body.eventos.join(','),
      },
    });
    return { ok: true };
  });

  /** Mandar un mensaje de prueba a un número (el del dueño, normalmente). */
  app.post('/whatsapp/prueba', { ...admin, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { to } = parse(z.object({ to: z.string().trim().max(30) }), req.body);
    const tel = normalizarTelefono(to);
    if (!tel) throw badRequest('Escribe un teléfono válido');
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
    const r = await enviarWhatsapp(t, tel, `✅ Prueba de KiosFood: ${t.name} ya puede avisar a sus clientes por WhatsApp cuando su pedido esté listo o vaya en camino.`);
    await prisma.whatsappMensaje.create({ data: { tenantId: t.id, to: tel, evento: 'PRUEBA', via: r.via, ok: r.ok, error: r.error?.slice(0, 300) ?? null } });
    return r;
  });
}
