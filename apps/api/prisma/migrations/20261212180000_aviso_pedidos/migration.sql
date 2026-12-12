-- Avisos por equipo: los del servicio (llamados) y, solo para el dueño, uno por cada pedido nuevo
ALTER TABLE "PushSubscription" ADD COLUMN "llamados" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "PushSubscription" ADD COLUMN "pedidos" BOOLEAN NOT NULL DEFAULT false;
