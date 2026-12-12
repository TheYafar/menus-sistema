# KiosFood — Sistema de menús QR para Venezuela

Plataforma para **varios negocios** (cada uno con su login, su menú, sus mesas y sus QR):

- El cliente escanea el QR de la mesa, arma su pedido **quitando o agregando ingredientes**, deja un
  **comentario para el chef** y lo envía **directo a la cocina**.
- La cocina y el salón lo ven **al instante** en el panel (Resumen · Sala · Cocina).
- El cliente puede **llamar al mesonero**, **pedir la cuenta** y **pagar desde el teléfono**:
  pago móvil, transferencia, Zelle, Binance, efectivo ($ o Bs) o punto. IGTF 3% automático en divisas.
- La **caja** trabaja por **turnos** (como KiosPOS): abre con fondo en $ y Bs, verifica pagos (Llegó / No llegó),
  cobra mesas con varias formas de pago a la vez y vuelto en $ y Bs, anota gastos/retiros/ingresos y cierra
  con **arqueo** forma por forma (cuadra / falta / sobra). La mesa se cierra sola al quedar pagada.
- **Inventario** por unidad, kilo o litro: cada venta descuenta los insumos de la receta y el plato se marca
  **agotado solo** cuando falta un ingrediente obligatorio.
- **Reportes de ventas** (propietario y encargado): vendido en $ y Bs, pedidos, ticket por mesa, cobrado por
  forma de pago, venta por día y por hora, más vendidos, pedidos por QR vs. mesonero, cancelaciones con motivo
  y turnos de caja. Ganancia y margen (con el costo al momento de vender) solo para el propietario. Exporta a Excel.
- **Comandas impresas** en impresora térmica (58 u 80 mm) desde la PC o tablet de la cocina: cada pedido
  nuevo sale solo, por estación si se quiere, y se reimprime con un toque.
- El cliente **adjunta el capture del pago**; la caja lo ve junto a la referencia (privado, se borra a los 60 días).
- **Aguanta cortes de internet**: lo que se hace sin señal se reintenta solo al volver, sin duplicar pedidos
  ni cobros, con un aviso "Sin conexión" en pantalla.
- **Pedidos para llevar y delivery** por link, con zonas, repartidores y **pago al repartidor** por zona.
- **Clientes que vuelven**: tarjeta de sellos por teléfono (el premio lo aplica la caja) y, al pagar, opinión
  privada de 1 a 5 + botón para la reseña en Google.
- **WhatsApp automático** con la API oficial de Meta: "recibimos tu pedido", "está listo", "va en camino".
- Cada persona entra con su **rol**: Propietario, Encargado, Cajero, Mesonero o Cocina, y ve solo lo suyo.
- Precios en **$ y Bs** con la **tasa del BCV automática** (solo el propietario la corrige a mano).

Documentos: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) · seguridad: [`SEGURIDAD.md`](SEGURIDAD.md) · roles: [`docs/ROLES.md`](docs/ROLES.md) · mockups en [`docs/mockups/`](docs/mockups/) · capturas reales en [`docs/screenshots/`](docs/screenshots/)

## Estructura

```
apps/api       Servidor: Fastify + Prisma (PostgreSQL) + Socket.IO
apps/web       App web: React + Vite (menú del cliente, login y panel)
packages/shared  Tipos y utilidades de dinero (USD/Bs) compartidos
```

## Poner en producción

Guía completa en **[`DESPLIEGUE.md`](DESPLIEGUE.md)**: VPS con Docker + Caddy (HTTPS automático) o Railway,
fotos en Cloudflare R2, respaldos diarios y lista de revisión antes de abrir.

```bash
cp .env.production.example .env
```

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

## Ejecutar en tu computadora

Necesitas Node 22, pnpm 10 y Docker (para PostgreSQL).

```bash
docker compose up -d postgres
```

```bash
pnpm install
```

```bash
cp apps/api/.env.example apps/api/.env
```

```bash
pnpm db:migrate
```

```bash
pnpm db:seed
```

```bash
pnpm dev
```

- Panel: http://localhost:5173/login
- El comando `pnpm db:seed` imprime el link del menú de la Mesa 1 de cada negocio de demo.
- Link de pedidos para llevar / delivery de El Chamo: http://localhost:5173/p/el-chamo

### Usuarios de demo (contraseña `demo1234`)

| Negocio | Correo | Rol |
|---|---|---|
| Perros & Burgers El Chamo | dueno@elchamo.test | Propietario → entra a Resumen |
| | encargada@elchamo.test | Encargado → Resumen (menú, precios, inventario, caja) |
| | caja@elchamo.test | Cajero → Caja |
| | mesonero@elchamo.test | Mesonero → Sala |
| | cocina@elchamo.test | Cocina → Cocina (tema oscuro) |
| | repartidor@elchamo.test | Repartidor → Mis entregas |
| Arepera La Reina | dueno@lareina.test | Propietario |

### Qué ve cada rol

Detalle completo y decisiones en [`docs/ROLES.md`](docs/ROLES.md). Resumen:

| Pestaña | Propietario / Encargado | Cajero | Mesonero | Cocina |
|---|:-:|:-:|:-:|:-:|
| Resumen | ✓ | ✓ | ✓ | |
| Sala (mesas, tomar pedidos) | ✓ | ✓ | ✓ | |
| Cocina | ✓ | | | ✓ |
| Caja (verificar y cobrar) | ✓ | ✓ | | |
| Menú y precios (fotos, ingredientes) | ✓ | | | |
| Inventario | ✓ | | | |
| Reportes (ganancia: solo propietario) | ✓ | | | |
| Mesas y QR, Ajustes (métodos de pago, personal) | ✓ | | | |

## Pruebas

```bash
pnpm test
```

Las pruebas del servidor usan una base de datos aparte (`mesaqr_test`, o la que indiques en `TEST_DATABASE_URL`).
Cubren el cálculo de precios con opciones, el flujo completo del pedido, los llamados, los roles y
el **aislamiento entre negocios**. `apps/api/test/qr-locales.test.ts` levanta el servidor con
conexiones en vivo y comprueba, con dos locales que tienen una "Mesa 1", que el QR de cada mesa
abre SU local y que pedidos, llamados y avisos llegan solo a ese local.

Recorrido en navegador real (con API y web corriendo y los datos de demo cargados):

```bash
node apps/web/e2e/demo.mjs <qr-mesa-el-chamo> <qr-mesa-la-reina>
```

QR y llamados al mesonero con teléfonos simulados (cada QR abre su local; el aviso a pantalla
completa y el sonido llegan solo al mesonero de ese local; "Voy para allá"; pedir la cuenta;
teléfono con el audio bloqueado):

```bash
pnpm e2e:llamados
```
