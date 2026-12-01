# Roles y permisos — plan

Cada persona entra con su correo y contraseña, y el sistema la lleva a su pantalla.
**Regla:** cada rol ve solo lo que necesita para su trabajo. Los datos sensibles
(costos, márgenes, valor del inventario, datos bancarios, totales del día) los ve el dueño.

Los permisos se aplican en el **servidor** (no solo se esconden botones): aunque alguien
intente entrar por la dirección o con otra herramienta, el servidor le responde "No tienes permiso".

## Cómo está hoy

| Puede… | Propietario | Encargado | Cajero | Mesonero | Cocina |
|---|:-:|:-:|:-:|:-:|:-:|
| **Entra a** | Resumen | Resumen | Caja | Sala | Cocina |
| Ver pedidos activos y llamados de las mesas | ✓ | ✓ | ✓ | ✓ | |
| Tomar pedidos para una mesa | ✓ | ✓ | ✓ | ✓ | |
| Atender "llamar al mesonero" | ✓ | ✓ | ✓ | ✓ | |
| Ver comandas y avanzar su estado (empezar / listo) | ✓ | ✓ | | | ✓ |
| Marcar un producto agotado / disponible | ✓ | ✓ | ✓ | | ✓ |
| Abrir y cerrar turno de caja (arqueo) | ✓ | ✓ | ✓ | | |
| Verificar pagos (Llegó / No llegó) y cobrar mesas | ✓ | ✓ | ✓ | | |
| Gastos, retiros e ingresos de caja | ✓ | ✓ | ✓ | | |
| Cambiar la tasa del día | ✓ | ✓ | ✓ | | |
| Menú: productos, **precios**, fotos, ingredientes | ✓ | ✓ | | | |
| **Inventario**: insumos, compras, mermas, costos | ✓ | ✓ | | | |
| Mesas y QR | ✓ | ✓ | | | |
| Métodos de pago y datos bancarios | ✓ | ✓ | | | |
| Personal (crear usuarios, desactivar) | ✓ | ✓ | | | |
| Historial de turnos cerrados | ✓ | ✓ | | | |

**Cambio hecho:** la cocina **ya no ve el inventario** (antes lo veía para anotar mermas).
Para avisar que algo se acabó tiene "Marcar agotados" dentro de su pantalla.

## Lo que falta decidir

1. **¿Qué diferencia al Propietario del Encargado?** Hoy son iguales. Propuesta: el encargado maneja
   el día a día (menú, precios, inventario, caja, mesas) y **solo el propietario** ve costos y márgenes,
   cambia los datos bancarios, crea o desactiva personal y ve los reportes de ganancia.
2. **¿Quién puede cancelar un pedido?** Hoy cualquiera que vea el pedido. Propuesta: solo
   Propietario, Encargado y Cajero, y siempre con un motivo que quede guardado.
3. **¿El mesonero cobra?** Hoy no: solo toma pedidos y atiende. Opción: que pueda cobrar efectivo
   en la mesa y entregarlo a caja (sería un "mesonero con caja").
4. **¿El cajero cambia la tasa del día?** Hoy sí. Opción: solo Propietario/Encargado, o automática con el BCV.
5. **¿La cocina avisa mermas?** Hoy no. Opción: que reporte "se quemó / se dañó" y el encargado lo
   aprueba antes de que descuente del inventario.
6. **¿Cajero ve el total vendido del día?** Hoy ve lo cobrado en su turno (lo necesita para cuadrar).
   El total del día y los reportes serían solo del Propietario.
