# Seguridad de KiosFood

Resumen de cómo se protege el sistema y dónde está cada protección en el código.
Cada punto tiene pruebas automáticas que **atacan de verdad** (`apps/api/test/sesion-ataques.test.ts`,
`seguridad.test.ts`, `roles-tasa.test.ts` y el aislamiento entre negocios en `api.test.ts`).

## Sesión (cookies)
- La sesión viaja en una **cookie `httpOnly`**: el JavaScript de la página no la puede leer, así que
  un script malicioso no puede robarla. Nada de la sesión se guarda en `localStorage`.
- **`Secure`** (solo por HTTPS) y prefijo **`__Host-`** en producción (solo este dominio, todo el sitio).
- **`SameSite=Strict`**: otros sitios no pueden enviarla.
- **Anti-CSRF**: toda petición que cambia algo (POST, PUT, PATCH, DELETE) con la cookie debe venir de
  esta misma página (cabecera `Origin`/`Referer`); si no, se bloquea.
- **Corte inmediato**: en cada petición se revisa en la base de datos que el usuario siga activo.
  Desactivar a alguien o cambiarle el rol **cierra su sesión al instante** (no hay que esperar a que
  venza). El rol que cuenta es el de la base de datos, no el guardado en el token.
- **Cerrar sesión en todos los dispositivos** (Ajustes → Personal) si se pierde un teléfono o tablet.
- Sesiones de 7 días firmadas (JWT HS256). Un token alterado, sin firma o firmado con otra clave no sirve.
- Código: `apps/api/src/session.ts`.

## Contraseñas e inicio de sesión
- **bcrypt costo 12**. Las guardadas con un costo menor se actualizan solas al entrar.
- **Máximo 10 intentos de inicio de sesión cada 5 minutos por IP**; registro limitado a 10 por hora por IP.
- El mensaje de error no dice si el correo existe o si la contraseña está mal.

## Base de datos e inyección SQL
- Todas las consultas pasan por **Prisma**, que separa los datos del SQL (consultas parametrizadas).
  No hay SQL armado con texto del usuario; la única consulta escrita a mano es un `SELECT 1` fijo.
- Texto con SQL (por ejemplo `'); DROP TABLE "Order"; --`) se guarda **tal cual, como texto**.
- **Aislamiento entre negocios**: toda consulta del personal se filtra por el negocio del usuario; un
  negocio no puede ver ni tocar nada de otro (probado recurso por recurso).
- La base de datos **no está expuesta a internet** (sin puertos publicados en Docker); solo la app la ve.
- Montos en céntimos enteros; los precios se recalculan siempre en el servidor (el cliente no los manda).

## URLs y entradas
- **Parámetros de la URL validados por formato** antes de tocar la base de datos: los códigos QR
  (12 caracteres base64url) y los identificadores (cuid). Cualquier otra cosa → 404.
- Todos los cuerpos de las peticiones se validan con esquemas (zod): tipos, largos máximos y rangos.
- Los códigos QR de las mesas son **aleatorios** (no secuenciales) y se pueden **regenerar** si se copian.
- Las rutas públicas (pedidos, pagos, llamados) tienen límites por mesa y por IP.

## Archivos (fotos)
- Se acepta la imagen solo si su **contenido real** es JPG, PNG o WEBP (no basta la extensión).
  Máximo 5 MB. El nombre del archivo lo genera el servidor (no hay forma de escribir en otra carpeta).

## Navegador
- **Cabeceras de seguridad**: CSP (solo scripts propios, sin iframes de otros sitios), HSTS,
  `X-Content-Type-Options: nosniff`, sin incrustar la página en otros sitios.
- React escapa todo el texto: no se inyecta HTML.
- **Exportar a Excel**: un texto que empiece con `=`, `+`, `-` o `@` se neutraliza para que Excel no lo
  ejecute como fórmula.
- CORS cerrado en producción: solo el propio dominio.

## Permisos por rol
Ver [`docs/ROLES.md`](docs/ROLES.md). Se aplican en el servidor, no solo en la pantalla.

## Pendiente (próximos pasos sugeridos)
- **Row Level Security** en PostgreSQL (como KiosPOS): una segunda barrera de aislamiento dentro de la
  base de datos, con un usuario de base de datos sin privilegios de dueño.
- **Verificación en dos pasos** para el propietario.
- Registro de auditoría consultable (quién cambió precios, quién canceló, quién verificó cada pago:
  hoy ya se guarda en cada pago y cancelación, falta una pantalla).
- Recuperar contraseña por correo.
