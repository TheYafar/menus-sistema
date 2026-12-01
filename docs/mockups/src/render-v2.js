// Renderiza v2.html (estilo "panel de operaciones") a PNG en docs/mockups/v2/.
// Reutiliza las ilustraciones SVG definidas en mockups.html.
// Uso: node docs/mockups/src/render-v2.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const v1 = fs.readFileSync(path.join(__dirname, 'mockups.html'), 'utf8');
  const defs = v1.slice(v1.indexOf('<!-- SVG food illustrations -->'), v1.indexOf('<!-- =================== CLIENTE'));
  const outDir = path.join(__dirname, '..', 'v2');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 2 });
  await page.goto('file://' + path.join(__dirname, 'v2.html'));
  await page.evaluate(d => { document.getElementById('defs').innerHTML = d; }, defs);
  await page.evaluate(() => document.fonts.ready);

  const ids = ['f0-qr', 'f1-pedido', 'f2-cocina', 'f3-mesonero', 'f4-pago', 'f5-todo',
               'p-resumen', 'p-sala', 'p-cocina', 'p-caja', 'p-inventario', 'cliente'];
  for (const id of ids) {
    const out = path.join(outDir, `${id}.png`);
    await page.locator('#' + id).screenshot({ path: out });
    console.log('ok', path.relative(process.cwd(), out));
  }
  await browser.close();
})();
