// Recorrido completo en navegador real con varios roles a la vez.
// Requiere API (4000) y web (5173) corriendo y los datos de demo recién cargados (pnpm db:seed).
// Uso: node apps/web/e2e/demo.mjs <qrMesaElChamo> <qrMesaLaReina> [carpetaCapturas]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const [qrA, qrB, outDir = 'docs/screenshots'] = process.argv.slice(2);
if (!qrA || !qrB) throw new Error('Faltan los tokens QR');
mkdirSync(outDir, { recursive: true });
const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const shot = async (page, name) => { await page.waitForTimeout(350); await page.screenshot({ path: `${outDir}/${name}.png` }); };
const log = (...a) => console.log('✓', ...a);

const browser = await chromium.launch();

async function staff(email, expectTab) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('#email', email);
  await page.fill('#pass', 'demo1234');
  await page.click('button:has-text("Entrar")');
  await page.waitForURL(`**/panel/${expectTab}`);
  await page.waitForFunction(() => document.querySelector('.local')?.getAttribute('title')?.includes('Conectado'));
  await page.waitForSelector('.role-banner');
  return page;
}

try {
  // ---------- Cada rol entra a su pantalla ----------
  const owner = await staff('dueno@elchamo.test', 'resumen');
  await shot(owner, '00-propietario-resumen');
  log('propietario entra a Resumen');
  const cashier = await staff('caja@elchamo.test', 'caja');
  await cashier.waitForSelector('text=La caja está cerrada');
  await shot(cashier, '17-caja-cerrada');
  await cashier.fill('input[aria-label="Fondo en dólares"]', '20');
  await cashier.fill('input[aria-label="Fondo en bolívares"]', '1.000');
  await cashier.click('button:has-text("Abrir caja")');
  await cashier.waitForSelector('text=Turno abierto');
  log('cajero entra a Caja y abre el turno con fondo $20 + Bs 1.000');
  const waiter = await staff('mesonero@elchamo.test', 'sala');
  await shot(waiter, '00-mesonero-sala');
  log('mesonero entra a Sala');
  const kitchen = await staff('cocina@elchamo.test', 'cocina');
  const ktabs = await kitchen.$$eval('nav.tabs a', (as) => as.map((a) => a.textContent));
  if (ktabs.some((t) => /Inventario|Caja/.test(t))) throw new Error(`Cocina ve pestañas que no debe: ${ktabs}`);
  log('cocina entra a Cocina (tema oscuro) y no ve Inventario ni Caja');
  const tabs = await waiter.$$eval('nav.tabs a', (as) => as.map((a) => a.textContent));
  if (tabs.some((t) => /Caja|Menú|Inventario|Ajustes/.test(t))) throw new Error(`El mesonero ve pestañas que no debe: ${tabs}`);
  log('el mesonero no ve Caja, Menú, Inventario ni Ajustes');

  // ---------- Teléfono del cliente ----------
  const phoneCtx = await browser.newContext({ ...devices['iPhone 13'] });
  const phone = await phoneCtx.newPage();
  await phone.goto(`${BASE}/m/${qrA}`);
  await phone.waitForSelector('text=Perro Especial');
  await shot(phone, '01-cliente-menu');
  log('cliente ve el menú');

  await phone.click('button.card:has-text("Perro Especial")');
  await phone.waitForSelector('text=¿Qué lleva?');
  await phone.click('button.ing:has-text("Cebolla")');
  await phone.waitForSelector('button.ing.off:has-text("Sin cebolla")');
  if (await phone.isEnabled('button.ing:has-text("Pan")')) throw new Error('El pan no debería poder quitarse');
  await phone.click('button.check:has-text("Extra queso")');
  await phone.click('button.check:has-text("Extra tocineta")');
  await phone.fill('textarea', 'Bien tostado el pan, por favor');
  await phone.click('button[aria-label="Más"]');
  await phone.evaluate(() => document.querySelector('.sheet')?.scrollTo(0, 0));
  await shot(phone, '02-cliente-ficha-producto');
  const addText = await phone.textContent('button:has-text("Agregar al pedido")');
  if (!addText.includes('$10,00')) throw new Error(`Precio esperado $10,00, vino: ${addText}`);
  await phone.click('button:has-text("Agregar al pedido")');
  log('ficha: quitó la cebolla (el pan tiene candado), agregó queso y tocineta, nota al chef = $10,00');

  await phone.click('button.card:has-text("Hamburguesa Doble")');
  await phone.click('button.check:has-text("Bien cocida")');
  await phone.click('button.ing:has-text("Tomate")');
  await phone.click('button:has-text("Agregar al pedido")');
  await phone.click('button.card:has-text("Refresco 355 ml")');
  await phone.click('button.check:has-text("Naranja")');
  await phone.click('button:has-text("Agregar al pedido")');
  await phone.click('button:has-text("Ver pedido")');
  await phone.fill('.sheet textarea', 'Somos 3, traer todo junto');
  await shot(phone, '03-cliente-carrito');
  await phone.click('button:has-text("Enviar a la cocina")');
  await phone.waitForSelector('text=Recibido en cocina');
  log('pedido enviado directo a cocina');

  // ---------- Cocina (oscuro) ----------
  await kitchen.waitForSelector('.ticket:has-text("SIN CEBOLLA")', { timeout: 5000 });
  await kitchen.waitForSelector('.ticket:has-text("SIN TOMATE")');
  await shot(kitchen, '05-cocina');
  log('cocina recibe al instante: SIN CEBOLLA, SIN TOMATE, extras y notas');
  await kitchen.click('.ticket:has-text("Mesa 1") button:has-text("Empezar")');
  await phone.waitForFunction(() => document.body.innerText.includes('Preparando'));
  await shot(phone, '06-cliente-seguimiento');
  log('el cliente ve "Preparando"');

  await owner.waitForSelector('.ticket:has-text("Mesa 1")');
  await shot(owner, '04-propietario-resumen-pedido');

  // ---------- Llamar al mesonero ----------
  await phone.click('button:has-text("Llamar mesonero")');
  await phone.click('.sheet button:has-text("Servilletas")');
  await phone.click('button:has-text("Llamar ahora")');
  await waiter.waitForSelector('.mesa:has-text("Llamó al mesonero")');
  await waiter.click('.mesa:has-text("Mesa 1")');
  await waiter.waitForSelector('text=“Servilletas”');
  await shot(waiter, '07-mesonero-llamado');
  await waiter.click('.alert button:has-text("Voy yo")');
  await phone.waitForSelector('text=El mesonero ya viene en camino');
  log('el mesonero atiende el llamado y el cliente recibe el aviso');

  // ---------- El mesonero agrega una malta ----------
  await waiter.click('button:has-text("+ Tomar pedido")');
  await waiter.click('.sheet button.card:has-text("Malta")');
  await waiter.click('.sheet button:has-text("Agregar al pedido")');
  await waiter.click('button:has-text("Revisar (1)")');
  await waiter.click('button:has-text("Enviar a la cocina")');
  await waiter.waitForSelector('text=enviado a cocina');
  log('el mesonero tomó un pedido');

  // ---------- Pago por pago móvil ----------
  await phone.waitForTimeout(500);
  await phone.click('button:has-text("Pagar desde aquí")');
  await phone.waitForSelector('text=¿Cómo vas a pagar?');
  await phone.click('.sheet button.check:has-text("Pago móvil")');
  await phone.waitForSelector('text=1. Paga desde tu banco a:');
  await phone.fill('.sheet .card input >> nth=0', '048213');
  await phone.fill('.sheet input[placeholder="Banesco"]', 'Banesco');
  await phone.fill('.sheet input[placeholder="0424-1234567"]', '0424-1234567');
  await phone.evaluate(() => document.querySelector('.sheet')?.scrollTo(0, 0));
  await shot(phone, '08-cliente-pago');
  await phone.click('button:has-text("Ya pagué, enviar a caja")');
  log('cliente reporta pago móvil con referencia');

  await cashier.waitForSelector('.card:has-text("Pago móvil"):has-text("048213")', { timeout: 5000 });
  await shot(cashier, '09-cajero-por-verificar');
  log('el cajero lo ve al instante para verificar');
  await cashier.click('.card:has-text("048213") button:has-text("Llegó")');
  await phone.waitForSelector('text=¡Cuenta pagada!', { timeout: 5000 });
  await shot(phone, '10-cliente-pagado');
  await cashier.waitForTimeout(500);
  await shot(cashier, '11-cajero-verificado');
  log('caja verificó: la mesa se cerró sola y el cliente ve "¡Cuenta pagada!"');

  // ---------- Cobro en caja (pantalla portada de KiosPOS) ----------
  await waiter.click('.mesa:has-text("Mesa 2")');
  await waiter.click('button:has-text("+ Tomar pedido")');
  await waiter.click('.sheet button.card:has-text("Perro Especial")');
  await waiter.click('.sheet button:has-text("Agregar al pedido")');
  await waiter.click('button:has-text("Revisar (1)")');
  await waiter.click('button:has-text("Enviar a la cocina")');
  await waiter.waitForSelector('text=enviado a cocina');
  await cashier.waitForSelector('button:has-text("Mesa 2 ·")');
  await cashier.click('button:has-text("Mesa 2 ·")');
  await cashier.waitForSelector('text=Total a cobrar');
  await cashier.click('.cb3-card:has-text("Efectivo en dólares") button:has-text("+$5")');
  await cashier.waitForSelector('text=¿Cómo lo das?');
  await shot(cashier, '18-cobro-kiospos');
  log('pantalla de cobro: todas las formas de pago, billetes rápidos, IGTF y vuelto en $ y Bs');
  await cashier.click('button:has-text("Cobrar y listo")');
  await cashier.waitForSelector('text=Mesa 2 cobrada');
  log('cobro registrado: la mesa se cierra sola');

  // ---------- Movimiento de caja y cierre por arqueo ----------
  await cashier.click('button:has-text("Gasto, retiro o ingreso")');
  await cashier.fill('.sheet input[inputmode="decimal"]', '2');
  await cashier.fill('.sheet input[placeholder^="Hielo"]', 'Hielo');
  await cashier.click('.sheet button:has-text("Registrar")');
  await cashier.waitForSelector('text=Movimiento registrado');
  await shot(cashier, '19-caja-turno-abierto');
  await cashier.click('button:has-text("Cerrar turno")');
  await cashier.waitForSelector('text=Contaste');
  const esperado = await cashier.$$eval('.arq-row', (rows) => rows.map((r) => r.textContent));
  await cashier.fill('input[aria-label="Contado en Efectivo en dólares"]', '23');
  await shot(cashier, '20-arqueo');
  await cashier.click('.sheet-foot button:has-text("Cerrar turno")');
  await cashier.click('.sheet-foot button:has-text("Cerrar igual")');
  await cashier.waitForSelector('text=Turno cerrado');
  await shot(cashier, '21-turno-cerrado');
  log('cierre por arqueo forma por forma y resultado del turno');
  void esperado;

  // ---------- Inventario descontado ----------
  await owner.click('nav.tabs a:has-text("Inventario")');
  await owner.waitForSelector('text=Movimientos recientes');
  await owner.waitForSelector('.tag:has-text("Venta")');
  await shot(owner, '12-propietario-inventario');
  log('el inventario se descontó solo con la venta');

  // ---------- Editor de producto con ingredientes y foto ----------
  await owner.click('nav.tabs a:has-text("Menú y precios")');
  await owner.click('button:has-text("Perros calientes")');
  await owner.click('.row:has-text("Perro Especial") >> button:has-text("Editar")');
  await owner.waitForSelector('text=Tomar foto');
  await shot(owner, '13-propietario-editor-producto');
  await owner.evaluate(() => document.querySelector('.sheet')?.scrollTo(0, 420));
  await shot(owner, '14-propietario-editor-ingredientes');
  await owner.click('.sheet-head button[aria-label="Cerrar"]');
  log('editor con foto (cámara/galería), ingredientes enlazados, costo y margen');

  await owner.click('nav.tabs a:has-text("Ajustes")');
  await owner.waitForSelector('text=Métodos de pago');
  await owner.evaluate(() => [...document.querySelectorAll('b')].find((b) => b.textContent === 'Métodos de pago')?.scrollIntoView());
  await shot(owner, '15-propietario-metodos-pago');
  log('métodos de pago configurables');

  // ---------- Reportes ----------
  await owner.click('nav.tabs a:has-text("Reportes")');
  await owner.waitForSelector('text=Venta por hora');
  await owner.waitForSelector('.kpi:has-text("Ganancia")');
  await owner.waitForSelector('td:has-text("Perro Especial")');
  await shot(owner, '24-reportes-propietario');
  await owner.click('nav.tabs a:has-text("Últimos 7 días")');
  await owner.waitForSelector('text=Venta por día');
  await owner.hover('svg[role="img"] g:nth-of-type(12) rect');
  await shot(owner, '26-reportes-7-dias');
  const mgr = await staff('encargada@elchamo.test', 'resumen');
  await mgr.click('nav.tabs a:has-text("Reportes")');
  await mgr.waitForSelector('text=Venta por hora');
  if (await mgr.$('.kpi:has-text("Ganancia")')) throw new Error('La encargada ve la ganancia');
  await shot(mgr, '25-reportes-encargada');
  log('reportes: el propietario ve ganancia y margen; la encargada ve las ventas sin costos');

  // ---------- Otro negocio ----------
  const other = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  await other.goto(`${BASE}/m/${qrB}`);
  await other.waitForSelector('text=Reina Pepiada');
  if ((await other.textContent('body')).includes('Perro Especial')) throw new Error('¡La Reina muestra productos de El Chamo!');
  await shot(other, '16-otro-negocio-menu');
  log('Arepera La Reina muestra SOLO su menú y su color');

  console.log('\nTODO OK');
} finally {
  await browser.close();
}
