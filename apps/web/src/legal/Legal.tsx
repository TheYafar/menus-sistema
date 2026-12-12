/**
 * Términos de uso y Política de privacidad de KiosFood.
 * Texto base escrito para Venezuela: el dueño de la plataforma debe revisarlo con un abogado y
 * completar sus datos (razón social, RIF, correo) antes de cobrar suscripciones.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';

const ACTUALIZADO = '8 de diciembre de 2026';

function useContacto() {
  const [c, setC] = useState<{ whatsapp: string | null; email: string | null }>({ whatsapp: null, email: null });
  useEffect(() => { api<{ whatsapp: string | null; email: string | null }>('/public/plataforma', { auth: false }).then(setC).catch(() => {}); }, []);
  return c;
}

function Contacto() {
  const c = useContacto();
  if (!c.email && !c.whatsapp) return <>por los canales de soporte que aparecen en la pantalla de entrada</>;
  return (
    <>
      {c.email && <>al correo <a href={`mailto:${c.email}`}>{c.email}</a></>}
      {c.email && c.whatsapp && ' o '}
      {c.whatsapp && <>por WhatsApp al <a href={`https://wa.me/${c.whatsapp}`} target="_blank" rel="noreferrer">+{c.whatsapp}</a></>}
    </>
  );
}

function Hoja({ titulo, children }: { titulo: string; children: ReactNode }) {
  useEffect(() => { document.title = `${titulo} · KiosFood`; window.scrollTo(0, 0); }, [titulo]);
  return (
    <div className="legal">
      <header className="legal-top">
        <Link to="/" className="legal-marca"><span className="ak-logo" style={{ width: 34, height: 34, fontSize: 16 }}>K</span> KiosFood</Link>
        <nav><Link to="/terminos">Términos</Link><Link to="/privacidad">Privacidad</Link></nav>
      </header>
      <article className="legal-doc">
        <h1>{titulo}</h1>
        <p className="legal-fecha">Última actualización: {ACTUALIZADO}</p>
        {children}
      </article>
    </div>
  );
}

export function Terminos() {
  return (
    <Hoja titulo="Términos de uso">
      <p>Estos términos regulan el uso de <b>KiosFood</b>, un sistema en línea para restaurantes y locales de comida: menú por QR, pedidos, cocina, caja, inventario, delivery y reportes. Al crear una cuenta o usar el sistema aceptas estos términos. Si no estás de acuerdo, no lo uses.</p>

      <h2>1. Quién es quién</h2>
      <ul>
        <li><b>KiosFood</b> (“nosotros”) ofrece el sistema.</li>
        <li><b>El local</b> (“tú”) es el negocio que se registra. Quien lo registra queda como <b>propietario</b> y responde por la cuenta y por las personas que agrega a su equipo.</li>
        <li><b>Los clientes del local</b> son quienes ven el menú y hacen pedidos. No necesitan cuenta. Su relación de compra es con el local, no con KiosFood.</li>
      </ul>

      <h2>2. Tu cuenta y tu equipo</h2>
      <ul>
        <li>Debes dar datos reales y mantener tu contraseña y los PIN de tu equipo en secreto.</li>
        <li>Eres responsable de lo que se haga con tu cuenta y con las cuentas de tu personal. Si sospechas que alguien entró sin permiso, cambia la contraseña, cierra las sesiones desde Ajustes y avísanos.</li>
        <li>Debes ser mayor de edad y tener facultad para representar al negocio.</li>
      </ul>

      <h2>3. Prueba gratis, planes y pagos</h2>
      <ul>
        <li>Los negocios nuevos tienen un período de prueba gratis. Al terminar, para seguir usando el sistema debes pagar el plan que elijas.</li>
        <li>Los precios de los planes se publican o se te informan antes de cobrar. Se pagan por adelantado por el período contratado y, salvo que la ley diga otra cosa, no son reembolsables.</li>
        <li>Si el pago se atrasa, te avisaremos. Si no se regulariza, podemos <b>suspender</b> la cuenta: el equipo no podrá entrar y el menú mostrará que el local no está disponible. Tus datos se conservan y la cuenta se reactiva al ponerte al día.</li>
        <li>Podemos cambiar los precios avisándote con al menos 30 días de anticipación. El cambio aplica desde tu siguiente período.</li>
      </ul>

      <h2>4. Lo que es responsabilidad del local</h2>
      <ul>
        <li><b>Precios, productos, promociones e impuestos.</b> Tú decides los precios y lo que ofreces, y eres responsable de cumplir con tus obligaciones fiscales y comerciales.</li>
        <li><b>Facturación fiscal.</b> KiosFood <b>no es una máquina fiscal ni emite facturas fiscales</b>. Los comprobantes que muestra son informativos. Debes emitir la factura legal que corresponda con tus propios medios autorizados.</li>
        <li><b>Tasa de cambio.</b> El sistema toma la tasa oficial del BCV como referencia y te permite ajustarla. Revisa que sea la que quieres usar: los montos en bolívares dependen de ella.</li>
        <li><b>Pagos de tus clientes.</b> Los pagos (pago móvil, transferencia, Zelle, efectivo, punto, Binance, etc.) van directo a tus cuentas. KiosFood no recibe, no guarda ni garantiza ese dinero. Verificar que un pago llegó es tarea del local.</li>
        <li><b>Datos de tus clientes.</b> Los nombres, teléfonos y direcciones que tus clientes dejan al pedir son <b>tuyos</b>. Debes usarlos solo para atender sus pedidos y lo que ellos acepten (ver la Política de privacidad).</li>
        <li><b>WhatsApp.</b> Si conectas tu número de WhatsApp Business, debes cumplir las políticas de Meta. Los costos que cobre Meta son tuyos.</li>
      </ul>

      <h2>5. Uso permitido</h2>
      <p>No puedes usar KiosFood para actividades ilegales, para vender productos prohibidos, para enviar mensajes no deseados, para engañar a tus clientes ni para intentar entrar a cuentas, datos o partes del sistema que no te corresponden. Podemos suspender una cuenta que incumpla esto.</p>

      <h2>6. Tu contenido</h2>
      <p>Las fotos, logos, textos y menús que subes siguen siendo tuyos. Nos das permiso para guardarlos y mostrarlos dentro del sistema y en tus links (catálogo, menú QR, vista previa al compartir). Declaras que tienes derecho a usarlos.</p>

      <h2>7. Disponibilidad y respaldos</h2>
      <p>Hacemos lo razonable para que el sistema funcione todo el tiempo y respaldamos la información todos los días, pero no podemos garantizar que nunca haya fallas, cortes de internet o interrupciones por mantenimiento. Te recomendamos descargar tus reportes de forma periódica.</p>

      <h2>8. Límite de responsabilidad</h2>
      <p>En la medida en que la ley lo permita, KiosFood no responde por ganancias perdidas, pedidos no atendidos ni daños indirectos causados por fallas del sistema, de internet o de terceros (bancos, Meta/WhatsApp, proveedores de hosting). Nuestra responsabilidad total no superará lo que pagaste por el servicio en los últimos tres meses.</p>

      <h2>9. Cancelar la cuenta</h2>
      <p>Puedes dejar de usar KiosFood cuando quieras. Si nos pides borrar tu cuenta, eliminaremos tus datos en un plazo razonable, salvo lo que debamos conservar por ley. Antes de pedirlo, descarga los reportes que necesites.</p>

      <h2>10. Cambios a estos términos</h2>
      <p>Podemos actualizar estos términos. Si el cambio es importante, te avisaremos dentro del sistema o por correo antes de que aplique. Seguir usando KiosFood después de eso significa que aceptas la nueva versión.</p>

      <h2>11. Ley aplicable</h2>
      <p>Estos términos se rigen por las leyes de la República Bolivariana de Venezuela. Antes de cualquier reclamo formal, nos comprometemos a buscar una solución directa contigo.</p>

      <h2>12. Contacto</h2>
      <p>Escríbenos <Contacto />.</p>
    </Hoja>
  );
}

export function Privacidad() {
  return (
    <Hoja titulo="Política de privacidad">
      <p>Aquí explicamos qué datos se guardan en <b>KiosFood</b>, para qué y qué puedes hacer con ellos. La escribimos en lenguaje sencillo a propósito.</p>

      <h2>1. Dos tipos de datos, dos responsables</h2>
      <ul>
        <li><b>Datos de los locales y su equipo</b> (dueños, encargados, cajeros, mesoneros, cocina, repartidores): KiosFood es responsable de ellos.</li>
        <li><b>Datos de los clientes de cada local</b> (quien pide desde el QR o el link): el <b>local</b> es el responsable. KiosFood solo los guarda y procesa por cuenta del local, para que pueda atender los pedidos. Si eres cliente y quieres saber o borrar tus datos, pídeselo primero al local; nosotros lo ayudamos.</li>
      </ul>

      <h2>2. Qué datos guardamos</h2>
      <ul>
        <li><b>Del local y su equipo:</b> nombre del negocio, logo y fotos; nombre, correo (si lo usa), usuario y rol de cada persona; contraseñas y PIN <b>cifrados</b> (nadie, ni nosotros, puede verlos); actividad necesaria para el sistema (pedidos que tomó, cobros que registró, turnos de caja).</li>
        <li><b>De los clientes del local:</b> lo que escriben al pedir: nombre, teléfono, dirección y referencia de delivery, notas del pedido, la imagen del comprobante de pago si la adjuntan, sus reseñas y su tarjeta de sellos (identificada por teléfono).</li>
        <li><b>Técnicos:</b> una cookie de sesión para mantenerte dentro (solo para el equipo del local; los clientes no necesitan cuenta), la dirección IP para frenar abusos (límites de intentos), y la suscripción a notificaciones si el equipo las activa. No usamos cookies de publicidad ni vendemos datos.</li>
      </ul>

      <h2>3. Para qué los usamos</h2>
      <ul>
        <li>Para que el sistema funcione: recibir y preparar pedidos, cobrar, llevar la caja, el inventario y los reportes del local.</li>
        <li>Para avisar al cliente cómo va su pedido (por ejemplo, por WhatsApp, si el local lo activó y el cliente dejó su teléfono).</li>
        <li>Para la seguridad de las cuentas: recuperar contraseñas, detectar intentos de entrar sin permiso.</li>
        <li>Para cobrar la suscripción del local y darle soporte.</li>
      </ul>

      <h2>4. Con quién se comparten</h2>
      <p>Solo con proveedores que necesitamos para dar el servicio, y solo lo necesario:</p>
      <ul>
        <li>El servidor donde funciona el sistema y el servicio donde se guardan las fotos.</li>
        <li>El servicio de correo, para mandar links de recuperación y avisos.</li>
        <li><b>Meta (WhatsApp)</b>, solo si el local conecta su número para avisar a sus clientes.</li>
        <li>Autoridades, solo si una ley u orden judicial nos obliga.</li>
      </ul>
      <p>Cada local ve <b>solo sus propios datos</b>: un local nunca ve los pedidos ni los clientes de otro.</p>

      <h2>5. Cuánto tiempo se guardan</h2>
      <ul>
        <li>Los datos del local, mientras su cuenta esté activa. Si pide borrarla, se eliminan en un plazo razonable, salvo lo que la ley obligue a conservar.</li>
        <li>El registro de mensajes de WhatsApp enviados se borra a los 30 días.</li>
        <li>Los restaurantes de la demo se borran solos a las 24 horas.</li>
        <li>Los respaldos diarios se conservan por un tiempo limitado y después se borran.</li>
      </ul>

      <h2>6. Cómo los protegemos</h2>
      <p>Conexión cifrada (HTTPS), contraseñas y PIN cifrados, sesiones que se pueden cerrar a distancia, bloqueo tras varios intentos fallidos, permisos por rol (por ejemplo, el mesonero no ve los costos) y separación estricta entre locales. Ningún sistema es 100% invulnerable; si ocurriera un incidente que afecte tus datos, te avisaremos.</p>

      <h2>7. Tus derechos</h2>
      <p>Conforme a la Constitución venezolana (artículo 28, derecho de <i>habeas data</i>), puedes pedir <b>ver</b> qué datos tuyos hay, <b>corregirlos</b> o <b>borrarlos</b>. El dueño y el equipo pueden corregir muchos datos directamente en Ajustes. Para lo demás, escríbenos <Contacto />.</p>

      <h2>8. Menores de edad</h2>
      <p>Las cuentas de locales son para mayores de edad. Los clientes pueden pedir sin cuenta y sin dar más datos que los necesarios para su pedido.</p>

      <h2>9. Cambios</h2>
      <p>Si cambiamos esta política de forma importante, lo avisaremos dentro del sistema antes de que aplique.</p>
    </Hoja>
  );
}
