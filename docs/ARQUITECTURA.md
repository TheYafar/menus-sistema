# Arquitectura — Sistema de Menús QR, Pedidos, Pagos e Inventario

Nombre de trabajo: **MesaQR** (provisional).

Plataforma SaaS multi-negocio para restaurantes, cafés, food trucks y comida rápida
del mercado venezolano. Cada negocio tiene su menú digital accesible por QR en las mesas,
recibe pedidos, cobra en bolívares o divisas (pago móvil, transferencia, efectivo, punto,
Zelle, etc.), verifica pagos desde caja y lleva el inventario de sus insumos.

## Estado actual y decisiones tomadas

**Decisiones del dueño del producto (dic. 2026):**
- **Pedido directo a cocina:** el cliente arma su pedido y lo envía sin aprobación del mesonero. En cada plato
  puede **quitar ingredientes**, **agregar extras** (con precio) y **elegir opciones** (término, tamaño, sabor),
  y dejar un **comentario para el chef**; además hay un comentario general "para el chef o el mesonero".
  Para evitar abusos: máximo 5 pedidos por minuto por mesa, precios recalculados en el servidor y QR regenerable.
- **El mesonero también toma pedidos** desde el panel con la misma ficha del cliente.
- **Ingredientes:** el encargado define lo que lleva cada producto y si se puede quitar; el cliente desmarca lo que no quiere.
- **Roles al entrar:** Propietario y Encargado (todo), Cajero (caja), Mesonero (sala), Cocina (comandas e inventario).
- **Multi-negocio desde el día 1:** cada negocio se registra con su login; menú, mesas, QR, pedidos y personal
  están aislados por `tenantId` (verificado con pruebas automáticas).

**Stack implementado** (versión simplificada del propuesto en la sección 3, para avanzar más rápido con menos piezas):
- API: **Fastify** (en vez de NestJS) + Prisma + PostgreSQL + Socket.IO.
- Web: **React + Vite** en una sola app (menú del cliente + panel). El panel se carga aparte para que el
  teléfono del cliente descargue solo el menú.
- Fotos: Cloudflare R2 / S3 compatible (o disco con volumen si no se configura). Se validan por su contenido real.

| Fase | Estado |
|---|---|
| 0. Diseño | ✅ Arquitectura + mockups v1 y v2 |
| 1. Menú | ✅ Registro/login de negocios, editor de menú con fotos y opciones, mesas y QR, tasa manual |
| 2. Pedidos | ✅ Pedido del cliente con opciones y notas, tiempo real, Resumen, Sala, Cocina, llamar mesonero, pedir cuenta, mesonero toma pedidos |
| 3. Pagos y caja | ✅ 7 métodos (pago móvil, transferencia, Zelle, Binance, efectivo $/Bs, punto), pagos parciales, IGTF, verificación en caja, vuelto, cierre automático de mesa, apertura/cierre de caja |
| 4. Inventario | ✅ Insumos por und/kg/L, ingredientes enlazados con cantidad, descuento por venta, devolución al cancelar, compras con costo promedio, mermas, conteo, agotado automático, costo y margen por plato |
| UX | ✅ Paleta "Sabor" (cálidos + verde complementario + violeta), cocina en tema oscuro, entrada por rol, foto con cámara o galería comprimida |
| 5. Reportes | ✅ Ventas, cobrado por método, por día y por hora, más vendidos con ganancia (costo al vender), origen QR/mesonero, cancelaciones, caja; exportar a Excel |
| Producción | ✅ Un solo contenedor (API + web + tiempo real), migraciones al arrancar, Docker + Caddy (HTTPS), fotos en R2/S3 o disco, límites de intentos, cabeceras de seguridad, CORS cerrado, respaldos y restauración, instalable en tablet (PWA). Ver `DESPLIEGUE.md` |
| 6. Automatización | 🟡 Tasa BCV automática hecha; faltan lector de notificaciones bancarias, WhatsApp, impresoras, facturación fiscal |

---

## 1. Requisitos clave del mercado venezolano

| Realidad | Qué implica en el sistema |
|---|---|
| Economía bimonetaria (USD / Bs) | Precios se cargan en USD (o Bs) y se muestran en ambas monedas con la **tasa del día**. |
| Tasa BCV cambia a diario | Módulo de tasas: obtención automática diaria + ajuste manual por el negocio. Cada pedido y pago **congela la tasa** usada. |
| Pago Móvil es el método rey | Mostrar al cliente banco, teléfono y RIF/cédula del negocio con botón "copiar"; el cliente reporta referencia; caja verifica. |
| Transferencias, Zelle, Binance, efectivo USD/Bs, punto de venta | Métodos de pago configurables por negocio, cada uno con su moneda y datos. |
| IVA 16 % e IGTF 3 % (pagos en divisas) | Motor de impuestos configurable: IVA por producto, IGTF aplicado automáticamente al método de pago en divisas. |
| Datos móviles caros / conexión inestable | Menú ligero (PWA, imágenes WebP comprimidas, < 300 KB carga inicial). Caja y cocina toleran cortes (reconexión y cola local). |
| Cortes de luz | Estado en servidor; al volver, las pantallas recuperan todo. |
| Vuelto en efectivo mixto | Pagos divididos (parte Bs, parte USD) y registro del vuelto. |

---

## 2. Módulos

```
┌──────────────────────────────────────────────────────────────────────┐
│                        PLATAFORMA (super admin)                      │
│      negocios · planes/suscripciones · tasas globales · soporte      │
└──────────────────────────────────────────────────────────────────────┘
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────┐
│ 1. MENÚ QR   │ │ 2. PEDIDOS   │ │ 3. CAJA Y    │ │ 4. COCINA (KDS)  │
│ (cliente)    │→│ y MESAS      │→│ PAGOS        │ │ comandas en vivo │
└──────────────┘ └──────────────┘ └──────────────┘ └──────────────────┘
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────┐
│ 5. INVENTARIO│ │ 6. ADMIN DEL │ │ 7. REPORTES  │ │ 8. NOTIFICACIONES│
│ insumos,     │ │ NEGOCIO      │ │ ventas, caja,│ │ tiempo real,     │
│ recetas      │ │ menú, QR,    │ │ inventario   │ │ WhatsApp, push   │
└──────────────┘ │ usuarios     │ └──────────────┘ └──────────────────┘
                 └──────────────┘
```

### 2.0 Panel de Operaciones unificado (eje del producto)
Inspirado en el concepto "todo el local en una sola pantalla": el personal trabaja en **un solo panel**
con pestañas, y cada acción del cliente aparece al instante (WebSocket) en la pestaña correspondiente.

| Pestaña | Qué muestra | Evento en vivo que la alimenta |
|---|---|---|
| **Resumen** | Ventas del turno ($ y Bs), pedidos activos, mesas ocupadas, pagos por verificar, alertas y tablero Nuevos → En cocina → Listos → Por cobrar | `order.created`, `order.status`, `waiter.called`, `bill.requested`, `payment.reported`, `stock.low` |
| **Sala** | Mapa de mesas por zona con estado (libre, ocupada, llamó, pidió cuenta, pagando) y la cuenta de cada mesa | `table.session.*`, `waiter.called`, `bill.requested` |
| **Cocina** | Comandas por estación con temporizador | `order.confirmed` |
| **Caja** | Ventas por método y moneda, IGTF, pagos por verificar (Llegó / No llegó), cierre de caja | `payment.reported`, `payment.verified` |
| **Inventario** | Insumos, alertas de mínimo, recetas y costos | `stock.movement`, `stock.low` |
| **Menú** | Editor de productos, fotos, precios y QR de mesas | — |

Cada rol ve solo las pestañas que le corresponden (el mesonero: Resumen y Sala; cocina: Cocina; cajero: Resumen, Sala y Caja).
El cliente, desde su teléfono, tiene 3 acciones siempre visibles: **pedir**, **llamar al mesonero** y **pedir la cuenta / pagar**.

Mockups de este concepto: `docs/mockups/v2/` (flujo paso a paso `f0`–`f5`, pestañas `p-*` y pantallas del cliente).

### 2.1 Menú digital QR (cliente)
- URL por mesa: `https://mesaqr.app/{negocio}/m/{tokenMesa}` (el token identifica negocio, sucursal y mesa).
- Sin instalar nada, sin registrarse. Opcional: nombre / teléfono para avisos.
- Personalización por negocio: logo, portada, colores, tipografía, orden de categorías, fotos por plato.
- Productos con: foto, descripción, precio USD/Bs, alérgenos/etiquetas (picante, vegano), **modificadores**
  (tamaño, extras con precio, "sin cebolla"), disponibilidad por horario y **agotado automático** cuando el inventario no alcanza.
- Carrito → enviar pedido → seguimiento de estado (recibido, en preparación, listo, entregado).
- "Llamar mesonero" y "Pedir la cuenta".
- Modos: **mesa** (QR en mesa), **para llevar / delivery** (QR o link general), **solo menú** (sin pedidos, plan básico).

### 2.2 Pedidos y mesas
- **Sesión de mesa (cuenta abierta)**: la mesa acumula varios pedidos de varios comensales hasta que se paga y se cierra.
- Anti-pedidos falsos: el primer pedido de una sesión puede requerir aprobación del mesonero (configurable);
  límite de pedidos por minuto por mesa; token de mesa rotable.
- Estados del pedido: `pendiente_aprobacion → confirmado → en_preparacion → listo → entregado` (+ `cancelado`).
- Mesonero (app web en teléfono): mapa de mesas, aprobar pedidos, tomar pedidos manuales, transferir/unir mesas.

### 2.3 Caja y pagos
- El cliente ve **el monto exacto en Bs y USD** (tasa congelada al pedir la cuenta, con vigencia configurable).
- Elige método. Para pago móvil/transferencia ve los datos del negocio (copiar con un toque) e ingresa
  **referencia, banco de origen y teléfono/cédula**; opcional subir captura.
- Pagos divididos: por persona, por ítems o por monto; mezcla de métodos (ej. $10 efectivo + resto pago móvil).
- **Panel de caja en tiempo real**: cola de "pagos por verificar" con sonido, cajero marca *Verificado* / *Rechazado*.
  Efectivo: registra monto recibido y vuelto (en Bs o USD).
- **Conciliación de pagos** mediante adaptadores intercambiables:
  1. **Manual** (MVP): el cajero compara la referencia con la app del banco.
  2. **Lector de notificaciones** (fase 2): app Android en el teléfono del negocio que lee SMS/notificaciones
     del banco ("Recibiste un Pago Móvil de … Ref …") y los envía al servidor → coincidencia automática por monto + referencia.
  3. **API bancaria** (fase 3): integración con bancos que ofrezcan API de consulta de pago móvil (sujeto a acuerdos comerciales).
- Apertura y **cierre de caja** (arqueo) por turno: esperado vs. contado por método y moneda.
- Facturación: comprobante no fiscal en MVP; integración con **impresora fiscal / imprenta digital** homologada por SENIAT en fase posterior.

### 2.4 Cocina (KDS)
- Pantalla (tablet/TV) con comandas en columnas por estado, temporizador y colores por demora.
- Estaciones (cocina, barra, parrilla): cada producto se enruta a su estación.
- Opcional: impresión de comandas en impresora térmica (ESC/POS) vía puente local.

### 2.5 Inventario
- **Insumos** con unidad base: `unidad`, `g`/`kg`, `ml`/`L`, (y empaques: "paquete de 8 panes", "saco de 25 kg").
- **Conversión de unidades**: se compra en una unidad (caja, saco, garrafa) y se consume en otra (g, ml, unidad).
- **Recetas (escandallo)**: cada producto del menú define cuánto consume de cada insumo
  (ej. Perro caliente = 1 pan de perro + 1 salchicha + 30 g papitas + 15 ml salsa). Los modificadores también pueden consumir insumos.
- Descuento automático de stock al **confirmar** el pedido (configurable: al confirmar o al pagar).
- Movimientos (kárdex): compra, venta, merma/desperdicio, ajuste por conteo, transferencia entre sucursales, producción.
- Costo promedio ponderado por insumo (en USD) → **costo y margen por plato**.
- Stock mínimo con alertas; productos se marcan **agotados** en el menú cuando un insumo crítico llega a 0.
- Proveedores y órdenes de compra; conteo físico (inventario) con diferencias.
- Productos de reventa sin receta (refrescos, chucherías) se manejan como insumo 1:1.

### 2.6 Admin del negocio
- Editor de menú (arrastrar y soltar), fotos (recorte y compresión automáticos), precios en USD o Bs, carga masiva por Excel.
- Generador de QR por mesa (PDF imprimible con el diseño del negocio).
- Métodos de pago y datos bancarios, tasa (automática BCV / manual / tasa propia), impuestos.
- Usuarios y roles: **Dueño, Gerente, Cajero, Mesonero, Cocina, Almacén**.
- Sucursales (un negocio puede tener varias).

### 2.7 Reportes
- Ventas por día/turno/método de pago/moneda, productos más vendidos, ticket promedio.
- Cierre de caja, diferencias, pagos rechazados.
- Inventario valorizado, consumo teórico vs. real, mermas, costo de ventas, margen por plato.
- Exportar a Excel/PDF.

### 2.8 Notificaciones
- Tiempo real (WebSocket) entre cliente, mesonero, caja y cocina.
- Push web (PWA) y, opcional, WhatsApp para avisar "su pedido está listo" (para llevar).

---

## 3. Arquitectura técnica

### 3.1 Vista general

```
           Clientes (móvil)        Personal del negocio (tablet / PC / teléfono)
                 │                            │
        ┌────────▼─────────┐        ┌─────────▼──────────────┐
        │  app-menu (PWA)  │        │  app-panel (PWA)       │
        │  Next.js / SSR   │        │  Admin · Caja · Cocina │
        └────────┬─────────┘        │  Mesonero · Inventario │
                 │  HTTPS + WSS     └─────────┬──────────────┘
                 └───────────┬────────────────┘
                      ┌──────▼───────┐
                      │   API (Node) │  REST + WebSocket (Socket.IO)
                      │   NestJS     │  Auth, RBAC, multi-tenant
                      └──┬───┬───┬───┘
            ┌────────────┘   │   └──────────────┐
     ┌──────▼──────┐  ┌──────▼──────┐   ┌───────▼────────┐
     │ PostgreSQL  │  │ Redis       │   │ Object storage │
     │ (datos)     │  │ pub/sub,    │   │ (R2/S3) fotos  │
     │             │  │ colas, cache│   │ + CDN          │
     └─────────────┘  └──────┬──────┘   └────────────────┘
                      ┌──────▼──────────┐
                      │ Workers (BullMQ)│ tasa BCV diaria, imágenes,
                      │                 │ conciliación, reportes, WhatsApp
                      └─────────────────┘
        ┌───────────────────────┐     ┌──────────────────────────┐
        │ App Android "Lector   │────▶│ Endpoint conciliación     │
        │ de pagos" (fase 2)    │     │ (notificaciones bancarias)│
        └───────────────────────┘     └──────────────────────────┘
```

### 3.2 Stack recomendado

| Capa | Tecnología | Por qué |
|---|---|---|
| Lenguaje | **TypeScript** en todo | Un solo lenguaje, tipos compartidos entre front y back. |
| Monorepo | **pnpm workspaces + Turborepo** | `apps/menu`, `apps/panel`, `apps/api`, `packages/shared`, `packages/ui`. |
| Menú cliente | **Next.js** (SSR/ISR) + Tailwind | Carga rápida en 3G, SEO para el link público del negocio. |
| Panel | **Next.js** o React + Vite, PWA | Funciona en tablet/PC/teléfono; instalable; caché offline. |
| API | **NestJS** (REST + WebSocket) | Modular por dominio, validación, guards de roles. |
| ORM | **Prisma** | Migraciones y tipos. |
| Base de datos | **PostgreSQL** | Transacciones (stock, pagos), JSONB para personalización, Row Level Security. |
| Tiempo real / colas | **Redis** + Socket.IO adapter + **BullMQ** | Escala horizontal de sockets y trabajos en segundo plano. |
| Archivos | **Cloudflare R2** (S3) + CDN, conversión a WebP con `sharp` | Barato, rápido en Venezuela vía CDN. |
| Auth | JWT (access + refresh), PIN rápido para cajero/mesonero en dispositivo del local | Cambio de turno ágil. |
| Infra | Docker; despliegue en VPS (Hetzner/DigitalOcean) o Railway/Fly al inicio | Costo bajo. |
| Observabilidad | Sentry + logs estructurados + uptime monitor | |

### 3.3 Multi-tenant
- Una base de datos, todas las tablas de negocio llevan `tenant_id` (y `branch_id` donde aplica).
- Aislamiento reforzado con **Row Level Security** de PostgreSQL + filtro obligatorio en el repositorio.
- Subdominio o ruta por negocio: `{slug}.mesaqr.app` o `mesaqr.app/{slug}`; dominio propio en plan alto.

### 3.4 Dinero y tasas (regla de oro)
- Todos los montos se guardan como **enteros en la unidad mínima** (centavos USD / céntimos Bs) + código de moneda.
- `exchange_rates`: (tenant_id nulo = global BCV) `rate`, `source` (bcv | manual | propia), `valid_from`.
- Cada `order` y cada `payment` guarda `rate_used` y `rate_id` → los reportes nunca cambian al cambiar la tasa.
- Moneda base del negocio configurable (normalmente USD); los Bs se calculan.

---

## 4. Modelo de datos (núcleo)

```
tenants ─┬─ branches ─┬─ tables (token_qr, nombre, zona)
         │            ├─ cash_registers ── cash_sessions (apertura/cierre)
         │            └─ stations (cocina, barra)
         ├─ users ── user_roles
         ├─ menu_categories ── products ─┬─ product_variants (tamaños)
         │                               ├─ modifier_groups ── modifiers
         │                               └─ recipes ── recipe_items → ingredients
         ├─ payment_methods (tipo, moneda, datos bancarios JSONB, aplica_igtf)
         ├─ exchange_rates
         ├─ taxes
         │
         ├─ table_sessions (cuenta abierta de una mesa)
         │     └─ orders ── order_items ── order_item_modifiers
         │     └─ bills (cuenta solicitada; monto USD/Bs; rate_used)
         │            └─ payments (método, monto, moneda, referencia, banco_origen,
         │                         telefono/cedula, comprobante_url, estado:
         │                         reportado|verificado|rechazado, verificado_por)
         │
         ├─ ingredients (nombre, unidad_base, stock_actual, stock_min, costo_prom_usd)
         ├─ units / unit_conversions (ej. 1 saco = 25 kg = 25000 g)
         ├─ stock_movements (kárdex: tipo, cantidad en unidad base, costo, ref)
         ├─ suppliers ── purchases ── purchase_items
         ├─ stock_counts ── stock_count_items
         │
         └─ bank_notifications (fase 2: texto crudo, monto, ref, emparejado_con_payment_id)
```

Reglas importantes:
- `stock_movements` es la fuente de verdad; `ingredients.stock_actual` es un acumulado actualizado en la misma transacción.
- Descontar inventario y confirmar pedido ocurren en **una transacción**; si un insumo no alcanza, el producto se marca agotado.
- Un `payment` solo afecta la cuenta cuando su estado es `verificado`.

---

## 5. Flujo principal (de la mesa al pago)

```
Cliente            Menú/API              Mesonero        Cocina        Caja
  │ escanea QR        │                      │              │            │
  │──────────────────▶│ abre table_session   │              │            │
  │ arma carrito      │                      │              │            │
  │ envía pedido ────▶│ order:pendiente ────▶│ aprueba      │            │
  │                   │ descuenta inventario │─────────────▶│ comanda    │
  │◀── estado ────────│◀──────────── listo ──│◀─────────────│            │
  │ "pedir cuenta" ──▶│ bill (tasa congelada)│              │            │
  │ ve Bs 1.234,56 / $ 25,00                 │              │            │
  │ elige Pago Móvil, copia datos, paga en su banco          │            │
  │ reporta referencia▶ payment:reportado ──────────────────────────────▶│ 🔔
  │                   │                      │              │  verifica  │
  │◀── "¡Pago confirmado!" ◀─────────────────────────────────── verificado│
  │                   │ cierra sesión de mesa                            │
```

---

## 6. Seguridad
- Tokens de mesa aleatorios (no secuenciales), rotables desde el panel; QR reimprimible.
- Rate limiting por IP y por mesa; captcha invisible si hay abuso.
- RBAC estricto: un mesonero no ve reportes; un cajero no edita precios; solo dueño ve costos.
- Auditoría: quién verificó/rechazó cada pago, quién anuló un pedido, quién ajustó inventario.
- Comprobantes subidos: solo imágenes, tamaño limitado, URLs firmadas.
- Respaldos diarios de base de datos con retención de 30 días.

---

## 7. Planes comerciales sugeridos
| Plan | Incluye |
|---|---|
| **Menú** | Menú digital QR personalizable, precios USD/Bs con tasa automática. |
| **Pedidos** | + pedidos desde la mesa, mesonero, cocina (KDS), cobro con verificación en caja. |
| **Completo** | + inventario con recetas, reportes avanzados, varias sucursales, lector de pagos automático. |

---

## 8. Hoja de ruta

| Fase | Contenido |
|---|---|
| **0. Diseño** | Esta arquitectura + mockups de pantallas (`docs/mockups`, versión 2 = panel unificado). |
| **1. MVP Menú** | Monorepo, auth, negocios, editor de menú con fotos, QR por mesa, menú público USD/Bs, tasa BCV. |
| **2. Pedidos** | Sesiones de mesa, carrito, pedidos en tiempo real, panel de mesonero, KDS de cocina. |
| **3. Pagos y caja** | Cuenta, métodos de pago, reporte de pago móvil/transferencia, verificación en caja, efectivo y vuelto, pagos divididos, cierre de caja, IGTF. |
| **4. Inventario** | Insumos, unidades y conversiones, recetas, descuento automático, compras, mermas, conteos, alertas, agotados. |
| **5. Reportes** | Ventas, caja, inventario valorizado, margen por plato, exportes. |
| **6. Automatización** | App lectora de notificaciones bancarias, WhatsApp, impresoras térmicas, facturación fiscal, APIs bancarias. |

---

## 9. Estructura del repositorio (propuesta)

```
menus-sistema/
├── apps/
│   ├── api/          # NestJS: módulos auth, tenants, menu, orders, payments, inventory, reports
│   ├── menu/         # Next.js: menú público del cliente (PWA)
│   └── panel/        # Next.js: admin, caja, cocina, mesonero, inventario
├── packages/
│   ├── shared/       # tipos, esquemas zod, utilidades de dinero y tasas
│   └── ui/           # componentes compartidos
├── docs/
│   ├── ARQUITECTURA.md
│   └── mockups/      # imágenes de las pantallas
├── docker-compose.yml   # postgres, redis, minio (dev)
└── turbo.json
```
