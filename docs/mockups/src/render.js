// Renderiza cada pantalla de mockups.html a PNG.
// Uso: node docs/mockups/src/render.js
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  await page.goto('file://' + path.join(__dirname, 'mockups.html'));
  await page.evaluate(() => document.fonts.ready);
  const ids = ['s1-menu', 's2-pedido', 's3-pago', 's4-caja', 's5-cocina', 's6-inventario', 's7-admin-menu'];
  for (const id of ids) {
    const out = path.join(__dirname, '..', `${id}.png`);
    await page.locator('#' + id).screenshot({ path: out });
    console.log('ok', out);
  }
  await browser.close();
})();
