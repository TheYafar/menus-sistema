/**
 * Prueba con navegadores reales (teléfonos simulados) contra el sistema corriendo con los datos
 * de demo (pnpm db:seed):
 *
 *   1. Dos clientes escanean el QR de la "Mesa 1" de DOS locales distintos: cada uno ve SU local.
 *   2. El cliente del local 1 llama al mesonero: al mesonero del local 1 le sale el aviso a
 *      pantalla completa con la mesa y suena; al dueño del local 2 no le pasa nada.
 *   3. El mesonero toca "Voy para allá": el aviso se quita y el cliente ve "ya viene en camino".
 *   4. El cliente pide la cuenta: aviso de cuenta (otro sonido) con la mesa y la zona.
 *   5. Sin tocar la pantalla, el teléfono bloquea el audio: se pide "Toca aquí para activar".
 *
 * Uso:  node apps/web/e2e/qr-y-llamados.cjs [http://localhost:5173] [carpeta-de-capturas]
 */
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = process.argv[3] || null;
const telefono = devices['iPhone 13'];
let fallas = 0;
const ok = (cond, texto) => { console.log(`${cond ? '  ✓' : '  ✗'} ${texto}`); if (!cond) fallas++; };

async function entrar(browser, email, { llamados } = {}) {
  const ctx = await browser.newContext({ ...telefono });
  if (llamados !== undefined) await ctx.addInitScript((v) => { try { localStorage.setItem('kf.llamados', v); } catch {} }, llamados ? '1' : '0');
  // cuenta los sonidos que intenta tocar la página
  await ctx.addInitScript(() => { window.__sonidos = []; window.addEventListener('kf:sonido', (e) => window.__sonidos.push(e.detail)); });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await p.fill('#email', email); await p.fill('#pass', 'demo1234');
  await Promise.all([p.waitForURL('**/panel/**'), p.click('.ak-submit')]);
  await p.waitForLoadState('networkidle');
  return p;
}
const api = (p, path, opts = {}) => p.evaluate(async ([path, opts]) => {
  const r = await fetch('/api' + path, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...opts });
  return r.status === 204 ? null : r.json();
}, [path, opts]);
const foto = async (p, nombre) => { if (OUT) await p.screenshot({ path: `${OUT}/${nombre}.png` }); };

(async () => {
  // el audio arranca permitido (como un teléfono al que ya se le tocó la pantalla)
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  console.log('Preparando: mesonero de El Chamo y dueña de La Reina (con avisos activados)');
  const meseroA = await entrar(browser, 'mesonero@elchamo.test');
  const duenaB = await entrar(browser, 'dueno@lareina.test', { llamados: true });
  const mesaA = (await api(meseroA, '/tables'))[0];
  const mesaB = (await api(duenaB, '/tables'))[0];
  // empezar sin llamados pendientes
  for (const p of [meseroA, duenaB]) for (const c of await api(p, '/calls')) await api(p, `/calls/${c.id}/attend`, { method: 'PATCH' });
  await meseroA.goto(`${BASE}/panel/sala`); await duenaB.goto(`${BASE}/panel/resumen`);
  await meseroA.waitForLoadState('networkidle'); await duenaB.waitForLoadState('networkidle');

  console.log('\n1. Cada QR abre su local');
  ok(mesaA.name === mesaB.name, `los dos locales tienen "${mesaA.name}"`);
  const clienteA = await (await browser.newContext({ ...telefono })).newPage();
  const clienteB = await (await browser.newContext({ ...telefono })).newPage();
  await clienteA.goto(`${BASE}/m/${mesaA.qrToken}`); await clienteB.goto(`${BASE}/m/${mesaB.qrToken}`);
  await clienteA.waitForLoadState('networkidle'); await clienteB.waitForLoadState('networkidle');
  const textoA = await clienteA.textContent('body'); const textoB = await clienteB.textContent('body');
  ok(textoA.includes('El Chamo') && !textoA.includes('La Reina'), 'el QR de El Chamo muestra El Chamo (y nada de La Reina)');
  ok(textoB.includes('La Reina') && !textoB.includes('El Chamo'), 'el QR de La Reina muestra La Reina (y nada de El Chamo)');
  await foto(clienteA, '1-cliente-el-chamo'); await foto(clienteB, '1-cliente-la-reina');

  console.log('\n2. El cliente de El Chamo llama al mesonero');
  await clienteA.getByRole('button', { name: /Mi cuenta/ }).click();
  await clienteA.getByRole('button', { name: /Llamar mesonero/ }).click();
  await clienteA.getByRole('button', { name: /Llamar ahora/ }).click();
  await meseroA.waitForSelector('.ll', { timeout: 5000 }).catch(() => null);
  const aviso = await meseroA.$('.ll');
  ok(!!aviso, 'al mesonero de El Chamo le sale el aviso a pantalla completa');
  ok(aviso && (await aviso.textContent()).includes(mesaA.name), `el aviso dice "${mesaA.name}"`);
  ok(aviso && (await aviso.textContent()).includes('Llama al mesonero'), 'y dice qué quiere: "Llama al mesonero"');
  const sonA = await meseroA.evaluate(() => window.__sonidos);
  ok(sonA.some((s) => s.tipo === 'mesonero' && s.listo), 'sonó la campana del mesonero');
  await foto(meseroA, '2-mesonero-aviso');
  await duenaB.waitForTimeout(800);
  ok(!(await duenaB.$('.ll')), 'a La Reina no le sale ningún aviso');
  ok(!(await duenaB.evaluate(() => window.__sonidos)).some((s) => s.tipo === 'mesonero' || s.tipo === 'cuenta'), 'y en La Reina no sonó nada');

  console.log('\n3. Se repite hasta que lo atiendan');
  await meseroA.waitForTimeout(6500);
  ok((await meseroA.evaluate(() => window.__sonidos.filter((s) => s.tipo === 'mesonero').length)) >= 2, 'a los 6 segundos volvió a sonar');
  await meseroA.getByRole('button', { name: /Voy para allá/ }).click();
  await meseroA.waitForSelector('.ll', { state: 'detached', timeout: 5000 }).catch(() => null);
  ok(!(await meseroA.$('.ll')), 'al tocar "Voy para allá" el aviso se quita');
  await clienteA.waitForSelector('text=ya viene en camino', { timeout: 5000 }).catch(() => null);
  ok(!!(await clienteA.$('text=ya viene en camino')), 'el cliente ve "El mesonero ya viene en camino"');

  console.log('\n4. El cliente pide la cuenta');
  const sesion = await clienteA.evaluate(async (qr) => (await fetch(`/api/public/t/${qr}/session`)).json(), mesaA.qrToken);
  if (!sesion || !sesion.totalCents || sesion.status === 'BILL_REQUESTED') {
    // la mesa necesita consumo (y un pedido nuevo reabre la cuenta si ya la habían pedido)
    const menu = await clienteA.evaluate(async (qr) => (await fetch(`/api/public/t/${qr}`)).json(), mesaA.qrToken);
    const prod = menu.categories.flatMap((c) => c.products).find((p) => p.available && !p.groups.some((g) => g.required));
    await clienteA.evaluate(async ([qr, id]) => fetch(`/api/public/t/${qr}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ productId: id, qty: 1 }] }) }), [mesaA.qrToken, prod.id]);
    await clienteA.reload(); await clienteA.waitForLoadState('networkidle');
    await clienteA.getByRole('button', { name: /Mi cuenta/ }).click();
  }
  await meseroA.evaluate(() => { window.__sonidos.length = 0; });
  await clienteA.getByRole('button', { name: /Pedir la cuenta/ }).click();
  await meseroA.waitForSelector('.ll.cuenta', { timeout: 5000 }).catch(() => null);
  const avisoCuenta = await meseroA.$('.ll.cuenta');
  ok(!!avisoCuenta && (await avisoCuenta.textContent()).includes('Pide la cuenta') && (await avisoCuenta.textContent()).includes(mesaA.name), `aviso de cuenta: "${mesaA.name} · Pide la cuenta"`);
  ok((await meseroA.evaluate(() => window.__sonidos)).some((s) => s.tipo === 'cuenta' && s.listo), 'con el sonido de la cuenta (distinto al del mesonero)');
  await foto(meseroA, '4-mesonero-cuenta');
  await meseroA.getByRole('button', { name: /Voy para allá/ }).click();

  console.log('\n5. Teléfono al que todavía no se le ha tocado la pantalla');
  const b2 = await chromium.launch();
  const ctx2 = await b2.newContext({ ...telefono });
  // como en un iPhone: el audio arranca bloqueado y solo se activa con un toque
  await ctx2.addInitScript(() => {
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor() { super(); this._estado = 'suspended'; }
      get state() { return this._estado; }
      async resume() { if (navigator.userActivation && !navigator.userActivation.isActive) return; this._estado = 'running'; this.onstatechange && this.onstatechange(); }
    };
  });
  const p2 = await ctx2.newPage();
  await p2.goto(`${BASE}/login`); await p2.fill('#email', 'mesonero@elchamo.test'); await p2.fill('#pass', 'demo1234');
  await Promise.all([p2.waitForURL('**/panel/**'), p2.press('#pass', 'Enter')]);
  // abrir el panel de nuevo, sin tocar nada (como al desbloquear el teléfono)
  await p2.reload(); await p2.waitForLoadState('networkidle'); await p2.waitForTimeout(300);
  ok(!!(await p2.$('text=Toca aquí para activar el sonido')), 'aparece "Toca aquí para activar el sonido de los llamados"');
  await foto(p2, '5-activar-sonido');
  await p2.getByRole('button', { name: /activar el sonido/ }).click();
  await p2.waitForTimeout(300);
  ok(!(await p2.$('text=Toca aquí para activar el sonido')), 'al tocarlo, el aviso se quita (sonido activado)');
  await b2.close();

  await browser.close();
  console.log(fallas ? `\n✗ ${fallas} comprobaciones fallaron` : '\n✓ Todo bien');
  process.exit(fallas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
