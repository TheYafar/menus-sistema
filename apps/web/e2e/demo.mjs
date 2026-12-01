// Recorrido completo en navegador real: cliente pide con opciones -> el panel lo recibe en vivo.
// Requiere API (4000) y web (5173) corriendo y los datos de demo (pnpm db:seed).
// Uso: node apps/web/e2e/demo.mjs <qrMesaElChamo> <qrMesaLaReina> [carpetaCapturas]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
import { mkdirSync } from 'node:fs';

const [qrA, qrB, outDir = 'docs/screenshots'] = process.argv.slice(2);
if (!qrA || !qrB) throw new Error('Faltan los tokens QR');
mkdirSync(outDir, { recursive: true });
const BASE = 'http://localhost:5173';
const shot = (page, name) => page.screenshot({ path: `${outDir}/${name}.png` });
const log = (...a) => console.log('✓', ...a);

const browser = await chromium.launch();
try {
  // ---------- Panel del local (dueño) ----------
  const panelCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const panel = await panelCtx.newPage();
  await panel.goto(`${BASE}/login`);
  await panel.fill('#email', 'dueno@elchamo.test');
  await panel.fill('#pass', 'demo1234');
  await panel.click('button:has-text("Entrar")');
  await panel.waitForURL('**/panel/resumen');
  await panel.waitForSelector('.local .conn');
  await panel.waitForFunction(() => document.querySelector('.local')?.getAttribute('title')?.includes('Conectado'));
  log('dueño entró al panel y está conectado en tiempo real');

  // ---------- Teléfono del cliente ----------
  const phoneCtx = await browser.newContext({ ...devices['iPhone 13'] });
  const phone = await phoneCtx.newPage();
  await phone.goto(`${BASE}/m/${qrA}`);
  await phone.waitForSelector('text=Perro Especial');
  await shot(phone, '01-cliente-menu');
  log('cliente ve el menú de El Chamo');

  await phone.click('button.card:has-text("Perro Especial")');
  await phone.waitForSelector('text=Quitar ingredientes');
  await phone.click('button.check:has-text("Sin cebolla")');
  await phone.click('button.check:has-text("Extra queso")');
  await phone.click('button.check:has-text("Extra tocineta")');
  await phone.fill('textarea', 'Bien tostado el pan, por favor');
  await phone.click('button[aria-label="Más"]');
  await phone.evaluate(() => document.querySelector('.sheet')?.scrollTo(0, 0));
  await phone.waitForTimeout(400);
  await shot(phone, '02-cliente-ficha-producto');
  const addText = await phone.textContent('button:has-text("Agregar al pedido")');
  if (!addText.includes('$10,00')) throw new Error(`Precio esperado $10,00 (2 × 5,00), vino: ${addText}`);
  await phone.click('button:has-text("Agregar al pedido")');
  log('ficha: quitó cebolla, agregó queso y tocineta, nota para el chef, 2 unidades = $10,00');

  await phone.click('button.card:has-text("Hamburguesa Doble")');
  await phone.click('button.check:has-text("Bien cocida")');
  await phone.click('button.check:has-text("Sin tomate")');
  await phone.click('button:has-text("Agregar al pedido")');
  await phone.click('button.card:has-text("Refresco 355 ml")');
  await phone.click('button.check:has-text("Naranja")');
  await phone.click('button:has-text("Agregar al pedido")');

  await phone.click('button:has-text("Ver pedido")');
  await phone.waitForSelector('text=Comentario para el chef o el mesonero');
  await phone.fill('.sheet textarea', 'Somos 3, traer todo junto');
  await phone.waitForTimeout(400);
  await shot(phone, '03-cliente-carrito');
  await phone.click('button:has-text("Enviar a la cocina")');
  await phone.waitForSelector('text=Recibido en cocina');
  log('pedido enviado directo a cocina');

  // ---------- El panel lo recibe al instante ----------
  await panel.waitForSelector('.ticket.fresh:has-text("Mesa 1")', { timeout: 5000 });
  await panel.waitForTimeout(300);
  await shot(panel, '04-panel-resumen-pedido-nuevo');
  log('el panel recibió el pedido en tiempo real (sin recargar)');

  await panel.click('nav.tabs a:has-text("Cocina")');
  await panel.waitForSelector('.ticket:has-text("SIN CEBOLLA")');
  await panel.waitForSelector('.ticket:has-text("Bien tostado el pan")');
  await panel.waitForSelector('.ticket:has-text("Somos 3, traer todo junto")');
  await shot(panel, '05-panel-cocina');
  log('cocina ve SIN CEBOLLA, + extras, notas por plato y nota general');
  await panel.click('.ticket:has-text("Mesa 1") button:has-text("Empezar")');

  await phone.waitForFunction(() => document.body.innerText.includes('Preparando'));
  await phone.waitForTimeout(400);
  await shot(phone, '06-cliente-seguimiento');
  log('el teléfono del cliente se actualizó a "Preparando"');

  // ---------- Llamar al mesonero ----------
  await phone.click('button:has-text("Llamar mesonero")');
  await phone.click('.sheet button:has-text("Servilletas")');
  await phone.click('button:has-text("Llamar ahora")');
  await panel.click('nav.tabs a:has-text("Sala")');
  await panel.waitForSelector('.mesa:has-text("Llamó al mesonero")');
  await panel.click('.mesa:has-text("Mesa 1")');
  await panel.waitForSelector('text=“Servilletas”');
  await shot(panel, '07-panel-sala-llamado');
  log('la sala muestra el llamado de la Mesa 1 con su mensaje');
  await panel.click('.alert button:has-text("Voy yo")');
  await phone.waitForSelector('text=El mesonero ya viene en camino');
  log('el cliente recibe "El mesonero ya viene en camino"');

  // ---------- El mesonero toma un pedido ----------
  await panel.click('button:has-text("+ Tomar pedido")');
  await panel.click('.sheet button.card:has-text("Malta")');
  await panel.click('.sheet button:has-text("Agregar al pedido")');
  await panel.click('button:has-text("Revisar (1)")');
  await panel.click('button:has-text("Enviar a la cocina")');
  await panel.waitForSelector('text=Pedido #2 enviado a cocina');
  log('el mesonero tomó un pedido desde el panel');

  // ---------- Otro negocio: menú distinto ----------
  const otherCtx = await browser.newContext({ ...devices['iPhone 13'] });
  const other = await otherCtx.newPage();
  await other.goto(`${BASE}/m/${qrB}`);
  await other.waitForSelector('text=Reina Pepiada');
  const txt = await other.textContent('body');
  if (txt.includes('Perro Especial')) throw new Error('¡La Reina muestra productos de El Chamo!');
  await shot(other, '08-otro-negocio-menu');
  log('Arepera La Reina muestra SOLO su menú');

  // ---------- Editor de menú y QR ----------
  await panel.click('nav.tabs a:has-text("Menú")');
  await panel.click('button:has-text("Perros calientes")');
  await panel.click('.row:has-text("Perro Especial") >> button:has-text("Editar")');
  await panel.waitForSelector('text=Opciones para el cliente');
  await panel.waitForTimeout(400);
  await shot(panel, '09-panel-editor-producto');
  await panel.click('.sheet-head button[aria-label="Cerrar"]');
  await panel.click('nav.tabs a:has-text("Mesas y QR")');
  await panel.waitForSelector('img[alt="QR Mesa 1"]');
  await panel.waitForTimeout(500);
  await shot(panel, '10-panel-mesas-qr');
  log('editor de producto y QR por mesa');

  console.log('\nTODO OK');
} finally {
  await browser.close();
}
