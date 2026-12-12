# Roles y permisos

Cada persona entra con su correo y contraseña, y el sistema la lleva a su pantalla.
**Regla:** cada rol ve solo lo que necesita para su trabajo.

Los permisos se aplican en el **servidor** (no solo se esconden botones): aunque alguien
intente entrar por la dirección o con otra herramienta, el servidor le responde "No tienes permiso".
Cada regla de esta tabla tiene su prueba automática (`apps/api/test/roles-tasa.test.ts` y otras).

| Puede… | Propietario | Encargado | Cajero | Mesonero | Cocina |
|---|:-:|:-:|:-:|:-:|:-:|
| **Entra a** | Resumen | Resumen | Caja | Sala | Cocina |
| Ver pedidos activos y llamados de las mesas | ✓ | ✓ | ✓ | ✓ | |
| Tomar pedidos para una mesa | ✓ | ✓ | ✓ | ✓ | |
| Atender "llamar al mesonero" | ✓ | ✓ | ✓ | ✓ | |
| Ver comandas y avanzar su estado (empezar / listo / entregado) | ✓ | ✓ | | | ✓ |
| Marcar un producto agotado / disponible | ✓ | ✓ | ✓ | | ✓ |
| **Cancelar un pedido** (siempre con motivo, queda quién lo canceló) | ✓ | ✓ | ✓ | | |
| Abrir y cerrar turno de caja (arqueo) | ✓ | ✓ | ✓ | | |
| Verificar pagos (Llegó / No llegó) y cobrar mesas | ✓ | ✓ | ✓ | | |
| Gastos, retiros e ingresos de caja | ✓ | ✓ | ✓ | | |
| Ver la tasa del día | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Corregir la tasa a mano** (normalmente es automática del BCV) | ✓ | | | | |
| Menú: productos, precios, fotos, ingredientes | ✓ | ✓ | | | |
| Inventario: insumos, stock, compras, mermas, conteo | ✓ | ✓ | | | |
| **Costos, márgenes y valor del inventario** | ✓ | | | | |
| Mesas y QR | ✓ | ✓ | | | |
| Métodos de pago y datos bancarios | ✓ | ✓ | | | |
| Personal (crear usuarios, desactivar) | ✓ | ✓ | | | |
| Historial de turnos cerrados | ✓ | ✓ | | | |
| **Reportes de ventas** (vendido, cobrado, más vendidos, horas pico, cancelaciones) | ✓ | ✓ | | | |
| **Ganancia, costo y margen en los reportes** | ✓ | | | | |

## Decisiones tomadas

- **Cocina** solo ve sus comandas y marca lo que se agota. **No ve el inventario.**
- **Propietario vs. Encargado:** el encargado maneja el día a día (menú, precios, inventario, caja, mesas),
  pero **solo el propietario ve costos y márgenes** y el valor del inventario. Si el encargado edita un insumo,
  el costo no se toca.
- **Cancelar pedidos:** solo Propietario, Encargado y Cajero, **siempre con motivo**. Se guarda quién canceló y
  el cliente ve el motivo en su teléfono. Al cancelar, el inventario vuelve solo.
- **El mesonero no cobra:** toma pedidos y atiende. Todo el dinero lo maneja la caja.
- **Tasa del día automática del BCV** (portado de KiosPOS): se lee de bcv.org.ve (respaldo: ve.dolarapi.com)
  cada 15 minutos, se usa la de la fecha valor vigente, redondeada hacia arriba al bolívar, y se ignoran saltos
  de más del 25%. **Solo el propietario** la puede corregir a mano; queda en "manual" hasta que vuelva al BCV.

## Pendiente por decidir más adelante

- Si datos bancarios y personal deben ser también solo del propietario.
- Si la cocina debe poder reportar mermas para que el encargado las apruebe.
