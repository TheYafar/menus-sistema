/**
 * Sonidos de aviso del panel.
 *
 * Los teléfonos (sobre todo el iPhone) solo dejan sonar audio después de que la persona toque la
 * pantalla. Por eso hay UN solo reproductor para toda la app, que se "desbloquea" con el primer
 * toque y queda listo para los avisos que lleguen después. `audioListo()` dice si ya se puede.
 *
 * Los sonidos se generan aquí mismo (sin archivos): una campana de dos tonos para "llamar al
 * mesonero" y tres tonos que suben para "pedir la cuenta", a todo volumen y con un compresor para
 * que se oigan en un local con ruido.
 */
type Ctx = AudioContext;
let ctx: Ctx | null = null;
const oyentes = new Set<() => void>();

function crear(): Ctx | null {
  if (ctx) return ctx;
  try {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new C();
    ctx.onstatechange = () => oyentes.forEach((f) => f());
  } catch { ctx = null; }
  return ctx;
}

export const audioListo = () => crear()?.state === 'running';

/** Avisa cuando cambia si el audio está listo o no. */
export function alCambiarAudio(f: () => void) { oyentes.add(f); return () => { oyentes.delete(f); }; }

/** Intenta activar el audio (debe llamarse dentro de un toque o clic). */
export async function activarAudio() {
  const c = crear();
  if (!c) return false;
  try {
    if (c.state !== 'running') await c.resume();
    // un sonido mudo de 1 muestra "despierta" el audio en iOS
    const b = c.createBuffer(1, 1, 22050);
    const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0);
  } catch { /* sin audio */ }
  oyentes.forEach((f) => f());
  return c.state === 'running';
}

/** Desbloquea el audio con el primer toque en cualquier parte de la página. */
export function desbloquearConPrimerToque() {
  const f = () => { void activarAudio(); };
  for (const e of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(e, f, { passive: true });
  return () => { for (const e of ['pointerdown', 'keydown', 'touchend'] as const) window.removeEventListener(e, f); };
}

/** Una nota con sonido de campana (tono + armónico que se apaga). */
function nota(c: Ctx, salida: AudioNode, frec: number, t: number, dur: number, vol: number) {
  for (const [mult, v] of [[1, 1], [2.76, 0.35], [5.4, 0.12]] as const) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = frec * mult;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(salida);
    o.start(t); o.stop(t + dur + 0.05);
  }
}

export type Sonido = 'mesonero' | 'cuenta' | 'pedido' | 'pago' | 'listo';

const MELODIAS: Record<Sonido, { notas: number[]; paso: number; dur: number; repetir: number }> = {
  // ding-dong (como un timbre), dos veces
  mesonero: { notas: [1318.5, 1046.5], paso: 0.42, dur: 1.1, repetir: 2 },
  // tres tonos que suben, dos veces: se distingue del mesonero sin mirar
  cuenta: { notas: [1046.5, 1318.5, 1568], paso: 0.22, dur: 0.8, repetir: 2 },
  pedido: { notas: [987.8, 1318.5], paso: 0.18, dur: 0.5, repetir: 1 },
  pago: { notas: [1174.7, 1568], paso: 0.16, dur: 0.5, repetir: 1 },
  // pedido listo para llevar: tres notas que bajan (como "¡ya-es-tá!")
  listo: { notas: [1568, 1318.5, 1046.5], paso: 0.16, dur: 0.6, repetir: 2 },
};

/** Suena un aviso. Devuelve false si el teléfono todavía no dejó activar el audio. */
export function sonar(tipo: Sonido, volumen = 1): boolean {
  const c = crear();
  window.dispatchEvent(new CustomEvent('kf:sonido', { detail: { tipo, listo: c?.state === 'running' } }));
  if (!c || c.state !== 'running') return false;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -18; comp.knee.value = 6; comp.ratio.value = 6;
  const master = c.createGain();
  master.gain.value = Math.min(1, Math.max(0.1, volumen));
  comp.connect(master); master.connect(c.destination);
  const m = MELODIAS[tipo];
  const largo = m.notas.length * m.paso + 0.35;
  for (let r = 0; r < m.repetir; r++) {
    m.notas.forEach((f, i) => nota(c, comp, f, c.currentTime + 0.02 + r * largo + i * m.paso, m.dur, 0.9));
  }
  return true;
}

/** Vibración (teléfonos Android; el iPhone no la permite desde una página web). */
export function vibrar(patron: number[] = [400, 150, 400, 150, 700]) {
  try { navigator.vibrate?.(patron); } catch { /* sin vibración */ }
}

/** Mantiene la pantalla encendida mientras la página está abierta (si el navegador lo permite). */
export function mantenerPantallaEncendida() {
  type Lock = { release: () => Promise<void> };
  const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<Lock> } }).wakeLock;
  if (!wl) return () => {};
  let lock: Lock | null = null;
  let vivo = true;
  const pedir = async () => { try { if (vivo && document.visibilityState === 'visible') lock = await wl.request('screen'); } catch { /* sin permiso */ } };
  const alVolver = () => { if (document.visibilityState === 'visible') void pedir(); };
  void pedir();
  document.addEventListener('visibilitychange', alVolver);
  return () => { vivo = false; document.removeEventListener('visibilitychange', alVolver); void lock?.release().catch(() => {}); };
}
