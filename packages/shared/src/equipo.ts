/** Reglas compartidas (web y servidor) para la entrada del equipo y el link del catálogo. */

/** Usuario del equipo: corto, en minúsculas, sin espacios (ej. "maria", "juan.p", "cocina2"). */
export const USUARIO_RE = /^[a-z0-9][a-z0-9._]{1,23}$/;

/** Sugiere un usuario a partir del nombre ("María José" → "mariajose"). */
export function sugerirUsuario(nombre: string): string {
  const base = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16);
  return base.length >= 2 ? base : '';
}

/** PIN del equipo: de 4 a 6 números. */
export const PIN_RE = /^\d{4,6}$/;

/** PIN fácil de adivinar: todos iguales (0000), seguidos (1234, 4321) o repetidos (1212). */
export function pinDebil(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const sube = '01234567890', baja = '09876543210';
  if (sube.includes(pin) || baja.includes(pin)) return true;
  if (pin.length % 2 === 0 && /^(\d\d)\1+$/.test(pin)) return true;
  return false;
}

/** Link del catálogo: letras, números y guiones (ej. "perros-el-chamo"). */
export const LINK_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

/** Palabras que no puede usar un local como link (rutas del sistema o que se prestan a engaño). */
export const LINKS_RESERVADOS = new Set([
  'admin', 'api', 'app', 'login', 'registro', 'panel', 'equipo', 'pedido', 'pedidos', 'uploads', 'assets', 'socket-io',
  'kiosfood', 'kiospos', 'soporte', 'ayuda', 'demo', 'www', 'mail', 'root', 'sistema', 'plataforma', 'test', 'null', 'undefined',
]);

/** Convierte lo que escribió el dueño en un link válido ("Perros & Burgers" → "perros-y-burgers"). */
export function limpiarLink(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, '-y-')
    .replace(/[^a-z0-9]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+/, '').slice(0, 40);
}
