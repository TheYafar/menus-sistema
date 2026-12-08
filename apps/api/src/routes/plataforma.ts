/**
 * Módulo de la plataforma (solo administradores de KiosFood, por PLATFORM_ADMIN_EMAILS):
 * ver todos los negocios registrados, su plan, si están al día y cuánto usan el sistema;
 * crear planes, registrar pagos y suspender o reactivar negocios.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { EstadoNegocio, NegocioDTO, PlanDTO, PlanPaymentDTO } from '@mesaqr/shared';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { HttpError, notFound, parse } from '../http.js';
import { esAdminPlataforma } from '../session.js';

const DIA = 86400_000;

/** Prueba hasta trialEndsAt (o 14 días desde que se registró); luego hay que pagar. */
export function estadoDe(t: { suspended: boolean; paidUntil: Date | null; trialEndsAt: Date | null; createdAt: Date }, ahora = new Date()): EstadoNegocio {
  if (t.suspended) return 'SUSPENDIDO';
  if (t.paidUntil && t.paidUntil >= ahora) return 'AL_DIA';
  if (!t.paidUntil && finPrueba(t) >= ahora) return 'PRUEBA';
  return 'VENCIDO';
}
const finPrueba = (t: { trialEndsAt: Date | null; createdAt: Date }) => t.trialEndsAt ?? new Date(t.createdAt.getTime() + env.trialDays * DIA);

/** Suma meses a una fecha (si el día no existe en el mes, queda el último día). */
export function sumarMeses(d: Date, meses: number) {
  const r = new Date(d);
  const dia = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + meses);
  const ultimo = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(dia, ultimo));
  return r;
}

const planSchema = z.object({
  name: z.string().trim().min(1).max(40),
  priceCents: z.number().int().min(0).max(10_000_00),
  description: z.string().trim().max(300).nullable().optional(),
  maxTables: z.number().int().min(1).max(1000).nullable().optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const negocioSchema = z.object({
  planId: z.string().nullable().optional(),
  paidUntil: z.string().datetime({ offset: true }).nullable().optional(),
  trialEndsAt: z.string().datetime({ offset: true }).optional(),
  suspended: z.boolean().optional(),
  adminNote: z.string().trim().max(1000).nullable().optional(),
});

const pagoSchema = z.object({
  months: z.number().int().min(1).max(36),
  amountCents: z.number().int().min(0).max(100_000_00),
  planId: z.string().optional(),
  note: z.string().trim().max(300).optional(),
});

export async function plataformaRoutes(app: FastifyInstance) {
  /** Para el dueño: cómo está su suscripción (el panel le avisa antes de que se le venza). */
  app.get('/tenant/suscripcion', { onRequest: [app.authenticate] }, async (req) => {
    if (req.user.role !== 'OWNER') return { estado: null };
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId }, include: { plan: { select: { name: true, priceCents: true } } } });
    if (t.demoExpiresAt) return { estado: null };
    const estado = estadoDe(t);
    const vence = (t.paidUntil ?? finPrueba(t)).toISOString();
    return { estado, vence, plan: t.plan, whatsapp: env.soporteWhatsapp };
  });

  async function soloAdmin(req: FastifyRequest) {
    const u = await prisma.user.findUnique({ where: { id: req.user.sub }, select: { email: true } });
    // 404 y no 403: a los demás ni siquiera se les dice que esto existe
    if (!u || !esAdminPlataforma(u.email)) throw new HttpError(404, 'No encontrado');
  }
  const admin = { onRequest: [app.authenticate], preHandler: [soloAdmin] };

  // ---------- planes ----------
  app.get('/plataforma/planes', admin, async (): Promise<PlanDTO[]> => {
    const planes = await prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { priceCents: 'asc' }], include: { _count: { select: { tenants: true } } } });
    return planes.map(({ _count, createdAt: _c, ...p }) => ({ ...p, tenants: _count.tenants }));
  });

  app.post('/plataforma/planes', admin, async (req, reply) => {
    const body = parse(planSchema, req.body);
    reply.status(201);
    return prisma.plan.create({ data: { ...body, sortOrder: body.sortOrder ?? (await prisma.plan.count()) } });
  });

  app.patch<{ Params: { id: string } }>('/plataforma/planes/:id', admin, async (req) => {
    const body = parse(planSchema.partial(), req.body);
    const r = await prisma.plan.updateMany({ where: { id: req.params.id }, data: body });
    if (!r.count) throw notFound('Plan');
    return prisma.plan.findUnique({ where: { id: req.params.id } });
  });

  app.delete<{ Params: { id: string } }>('/plataforma/planes/:id', admin, async (req, reply) => {
    const usado = await prisma.tenant.count({ where: { planId: req.params.id } });
    if (usado) throw new HttpError(409, `Hay ${usado} negocio(s) con este plan. Cámbialos de plan o desactívalo en vez de borrarlo.`);
    const r = await prisma.plan.deleteMany({ where: { id: req.params.id } });
    if (!r.count) throw notFound('Plan');
    reply.status(204);
  });

  // ---------- negocios ----------
  app.get('/plataforma/negocios', admin, async (): Promise<NegocioDTO[]> => {
    const desde = new Date(Date.now() - 30 * DIA);
    const [tenants, ventas, ultimos] = await Promise.all([
      prisma.tenant.findMany({
        where: { demoExpiresAt: null }, // las demos del botón "Probar la demo" no son negocios
        orderBy: { createdAt: 'desc' },
        include: {
          plan: { select: { id: true, name: true, priceCents: true } },
          users: { where: { role: 'OWNER' }, orderBy: { createdAt: 'asc' }, take: 1, select: { name: true, email: true } },
          _count: { select: { tables: { where: { kind: 'MESA' } }, users: { where: { active: true } } } },
        },
      }),
      prisma.order.groupBy({ by: ['tenantId'], where: { createdAt: { gte: desde }, status: { not: 'CANCELLED' } }, _count: { _all: true }, _sum: { totalCents: true } }),
      prisma.order.groupBy({ by: ['tenantId'], _max: { createdAt: true } }),
    ]);
    const v = new Map(ventas.map((x) => [x.tenantId, x]));
    const u = new Map(ultimos.map((x) => [x.tenantId, x._max.createdAt]));
    return tenants.map((t) => ({
      id: t.id, name: t.name, slug: t.slug, createdAt: t.createdAt.toISOString(),
      owner: t.users[0] ?? null,
      plan: t.plan,
      estado: estadoDe(t),
      paidUntil: t.paidUntil?.toISOString() ?? null,
      trialEndsAt: finPrueba(t).toISOString(),
      suspended: t.suspended,
      adminNote: t.adminNote,
      tables: t._count.tables,
      users: t._count.users,
      orders30d: v.get(t.id)?._count._all ?? 0,
      sales30dCents: v.get(t.id)?._sum.totalCents ?? 0,
      lastOrderAt: u.get(t.id)?.toISOString() ?? null,
    }));
  });

  app.patch<{ Params: { id: string } }>('/plataforma/negocios/:id', admin, async (req) => {
    const body = parse(negocioSchema, req.body);
    if (body.suspended && req.params.id === req.user.tenantId) throw new HttpError(400, 'No puedes suspender tu propio negocio');
    if (body.planId && !(await prisma.plan.findUnique({ where: { id: body.planId } }))) throw notFound('Plan');
    const r = await prisma.tenant.updateMany({
      where: { id: req.params.id },
      data: {
        ...body,
        paidUntil: body.paidUntil === undefined ? undefined : body.paidUntil && new Date(body.paidUntil),
        trialEndsAt: body.trialEndsAt && new Date(body.trialEndsAt),
      },
    });
    if (!r.count) throw notFound('Negocio');
    return { ok: true };
  });

  /** Registrar un pago: extiende "pagado hasta" desde hoy o desde la fecha que ya tenía. */
  app.post<{ Params: { id: string } }>('/plataforma/negocios/:id/pagos', admin, async (req, reply) => {
    const body = parse(pagoSchema, req.body);
    return prisma.$transaction(async (tx) => {
      const t = await tx.tenant.findUnique({ where: { id: req.params.id } });
      if (!t) throw notFound('Negocio');
      const planId = body.planId ?? t.planId;
      if (body.planId && !(await tx.plan.findUnique({ where: { id: body.planId } }))) throw notFound('Plan');
      const ahora = new Date();
      const base = t.paidUntil && t.paidUntil > ahora ? t.paidUntil : ahora;
      const paidUntil = sumarMeses(base, body.months);
      await tx.tenant.update({ where: { id: t.id }, data: { paidUntil, planId } });
      const p = await tx.planPayment.create({ data: { tenantId: t.id, planId, amountCents: body.amountCents, months: body.months, paidUntil, note: body.note || null } });
      reply.status(201);
      return { id: p.id, paidUntil: paidUntil.toISOString() };
    });
  });

  app.get<{ Params: { id: string } }>('/plataforma/negocios/:id/pagos', admin, async (req): Promise<PlanPaymentDTO[]> => {
    const pagos = await prisma.planPayment.findMany({ where: { tenantId: req.params.id }, orderBy: { createdAt: 'desc' }, take: 50, include: { plan: { select: { name: true } } } });
    return pagos.map((p) => ({ id: p.id, amountCents: p.amountCents, months: p.months, paidUntil: p.paidUntil.toISOString(), note: p.note, planName: p.plan?.name ?? null, createdAt: p.createdAt.toISOString() }));
  });

  /** Borrar un pago mal registrado: "pagado hasta" vuelve a lo que dejó el pago anterior. */
  app.delete<{ Params: { id: string; pagoId: string } }>('/plataforma/negocios/:id/pagos/:pagoId', admin, async (req, reply) => {
    await prisma.$transaction(async (tx) => {
      const r = await tx.planPayment.deleteMany({ where: { id: req.params.pagoId, tenantId: req.params.id } });
      if (!r.count) throw notFound('Pago');
      const anterior = await tx.planPayment.findFirst({ where: { tenantId: req.params.id }, orderBy: { createdAt: 'desc' } });
      await tx.tenant.update({ where: { id: req.params.id }, data: { paidUntil: anterior?.paidUntil ?? null } });
    });
    reply.status(204);
  });
}
