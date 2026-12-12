# Poner KiosFood en internet

KiosFood es **un solo contenedor** (servidor + web + tiempo real) más una base de datos PostgreSQL.
Hay dos caminos, igual que con KiosPOS:

| | VPS con Docker (recomendado) | Railway |
|---|---|---|
| Costo | ~$6/mes (Vultr Miami, DigitalOcean, Hetzner) | según uso (~$5–10/mes) |
| HTTPS | automático con Caddy (Let's Encrypt) | automático |
| Control | total (tus datos en tu servidor) | administrado |
| Respaldos | `ops/backup.sh` + cron | los de Railway + `pg_dump` |

---

## Opción 1 — VPS con Docker

### 1. Servidor y dominio
1. Crea un VPS con **Ubuntu 22.04 o 24.04** (1 GB de RAM alcanza para empezar; 2 GB es más cómodo).
2. Apunta tu dominio (ej. `menu.tunegocio.com`) a la IP del VPS con un registro **A**.
   Si no tienes dominio, uno gratis de [duckdns.org](https://www.duckdns.org) sirve.
3. Abre los puertos **80** y **443** en el firewall del proveedor.

### 2. Instalar Docker
```bash
curl -fsSL https://get.docker.com | sh
```

### 3. Bajar el proyecto y configurarlo
```bash
git clone https://github.com/TheYafar/menus-sistema
```
```bash
cd menus-sistema
```
```bash
cp .env.production.example .env
```
Edita `.env` (con `nano .env`) y cambia **DOMAIN**, **POSTGRES_PASSWORD** y **JWT_SECRET**.
Para generar claves seguras:
```bash
openssl rand -base64 48
```

### 4. Levantarlo
```bash
docker compose -f docker-compose.prod.yml up -d --build
```
La primera vez tarda unos minutos (construye la imagen). Al arrancar, KiosFood **aplica solo las
migraciones** de la base de datos. Caddy saca el certificado HTTPS en cuanto el dominio responda.

Comprueba que está vivo:
```bash
curl https://menu.tunegocio.com/health
```
Debe responder `{"ok":true,"db":true}`.

### 5. Crear tu negocio
Entra a `https://menu.tunegocio.com/registro`, registra el negocio (quedas como **Propietario**)
y sigue los 4 pasos de Ajustes: tasa (automática del BCV), menú, mesas con sus QR y personal.

### 6. Respaldos automáticos (¡no te lo saltes!)
```bash
sh ops/backup.sh
```
Para que sea diario a las 3:30 a. m., abre el programador de tareas con:
```bash
crontab -e
```
y agrega esta línea (cambia la ruta):
```
30 3 * * * cd /root/menus-sistema && sh ops/backup.sh >> backups/backup.log 2>&1
```
Guarda 30 días en `backups/`. Si el servidor se pierde, esa carpeta se pierde con él, así que
configura la **copia fuera del servidor**: crea en Cloudflare R2 un bucket **privado** (distinto al
de las fotos, por ejemplo `kiosfood-respaldos`), ponlo en `BACKUP_S3_BUCKET` del `.env` y reinicia la
app. Desde ese momento cada respaldo también se sube allí (con las mismas claves `S3_*`) y se
borran los de más de 30 días.

**Prueba que el respaldo sirve** (una vez al mes). Lo carga en una base de datos temporal, cuenta
negocios, pedidos y pagos, y la borra. No toca tus datos reales:
```bash
COMPOSE_FILE=docker-compose.vps.yml sh ops/probar-respaldo.sh
```

Para restaurar un respaldo (reemplaza los datos actuales):
```bash
sh ops/restore.sh backups/mesaqr-db-AAAAMMDD-HHMM.sql.gz
```

### 7. Actualizar a una versión nueva
```bash
git pull
```
```bash
docker compose -f docker-compose.prod.yml up -d --build
```
Las migraciones nuevas se aplican solas. La app se apaga de forma ordenada (termina lo que está haciendo).

---

## VPS compartido (ej. Contabo con KiosPOS Web y otras apps)

Si en el VPS ya corre KiosPOS (con su Caddy en los puertos 80/443), **no** uses
`docker-compose.prod.yml`: levantaría un segundo Caddy y chocaría. Usa `docker-compose.vps.yml`:
KiosFood se une a la red del Caddy que ya tienes y solo se le agrega un bloque con su dominio.

**Memoria:** KiosFood usa ~250 MB (app + su base de datos), con topes de 768 MB y 512 MB para no
quitarle recursos a las otras apps.

### Atajo: instalación con un solo comando
Después del diagnóstico, `ops/instalar-vps.sh` hace los pasos 2 a 5 (y el respaldo diario) por ti,
comprobando cada uno. Pregunta antes de tocar el Caddyfile, guarda una copia y, si Caddy no lo
acepta, lo deja como estaba. Se puede correr de nuevo sin duplicar nada:
```bash
sh ops/instalar-vps.sh kiosfood.duckdns.org
```

### 1. Diagnóstico (solo lee, no cambia nada)
```bash
git clone https://github.com/TheYafar/menus-sistema && cd menus-sistema
```
```bash
sh ops/diagnostico.sh
```
Te dice: memoria y disco libres, qué contenedores hay, **qué Caddy usa los puertos 80/443, su red
y dónde está su Caddyfile**.

### 2. Configurar
```bash
cp .env.production.example .env && nano .env
```
Completa `DOMAIN`, `POSTGRES_PASSWORD`, `JWT_SECRET` y **`CADDY_NETWORK`** (la red del Caddy que
mostró el diagnóstico, por ejemplo `kiospos-web_default`). El DNS del dominio debe apuntar a la IP del VPS.

### 3. Levantar KiosFood
```bash
docker compose -f docker-compose.vps.yml up -d --build
```
Prueba desde el mismo VPS (debe decir `{"ok":true,"db":true}`):
```bash
curl http://127.0.0.1:4100/health
```

### 4. Agregarle el dominio al Caddy existente
Abre el Caddyfile que mostró el diagnóstico (el de KiosPOS) y agrega **al final** este bloque
(cambia el dominio), sin tocar lo que ya está:
```
menu.tunegocio.com {
	encode gzip zstd
	header Strict-Transport-Security "max-age=31536000; includeSubDomains"
	reverse_proxy mesaqr:4000
}
```
Recarga Caddy sin cortar KiosPOS (cambia `NOMBRE-DEL-CADDY` por el del diagnóstico):
```bash
docker exec NOMBRE-DEL-CADDY caddy reload --config /etc/caddy/Caddyfile
```
Caddy saca solo el certificado HTTPS del dominio nuevo. KiosPOS y las demás apps siguen igual.

### 5. Respaldos
Igual que arriba, indicando el archivo:
```bash
COMPOSE_FILE=docker-compose.vps.yml sh ops/backup.sh
```

---

## WhatsApp de soporte en la pantalla de entrada

Agrega tu número al `.env` (con código de país, sin `+` ni espacios) y reinicia la app:

```
SUPPORT_WHATSAPP=584121234567
```

```bash
docker compose -f docker-compose.vps.yml up -d app
```

La entrada y el registro muestran un botón verde que abre WhatsApp con un mensaje ya escrito.
Si se deja vacío, el botón no aparece.

## Botón "Probar la demo"

En la pantalla de entrada, **Probar la demo** crea en ~2 segundos un restaurante de prueba solo
para quien lo toca (menú, inventario, 10 mesas, ventas de los últimos 10 días, pedidos en cocina,
uno listo para llevar, una mesa llamando y un pago móvil por verificar) y entra como dueño. Arriba
sale una barra para **ver como** Dueño, Encargado, Mesonero, Cocina o Caja, y **Cliente (QR)**
abre el menú de una mesa. Cada demo se borra sola a las 24 horas y no aparece en "Negocios y
planes". Máximo 6 demos por hora desde la misma conexión.

## Pedidos para llevar, delivery y WhatsApp

Cada local tiene un **link de pedidos** (`https://tu-dominio/p/<slug-del-local>`) que se comparte por WhatsApp, Instagram o con un QR en el mostrador:

- El cliente ve el menú, elige **Retiro en el local** o **Delivery** (con su zona: el precio de la zona se suma al total), deja nombre, teléfono, dirección y cómo va a pagar.
- Al terminar ve su **seguimiento en vivo** (`/pedido/<código>`): recibido → preparando → listo → en camino → entregado, con un botón para mandar el resumen al **WhatsApp del local** y otro para pagar desde ahí (pago móvil, Zelle…).
- Los pedidos que llegan por WhatsApp, llamada o al mostrador los anota caja en **Delivery → + Nuevo pedido**.
- **Repartidor** (rol nuevo): ve sus entregas con la dirección, botón de mapa, llamar y WhatsApp; marca **Salí** y **Entregado**, y anota lo que cobró (queda "por verificar" hasta que entrega el dinero en caja).
- Se configura en **Ajustes → Pedidos para llevar y delivery** (encender el link, retiro/delivery, número de WhatsApp y zonas con su precio). Viene apagado.

## Comandas en impresora térmica

En la PC o tablet que tiene la impresora (USB o Bluetooth), entra a **Cocina** (o Delivery) → **🖨 Impresora**:
activa **Imprimir solo cada pedido nuevo**, elige el ancho (80 o 58 mm) y si imprime todo o solo una estación.
Se guarda **en ese equipo**. Para que salga sin el cuadro de "Imprimir":

- **Windows / Chrome:** acceso directo de Chrome con `--kiosk-printing` al final, y la térmica como impresora predeterminada.
- **Android + impresora Bluetooth:** una app de servicio de impresión (por ejemplo RawBT) y elegirla en la prueba.

Si se cae el internet, al volver imprime los pedidos que llegaron mientras tanto (no repite los ya impresos).

## Sin internet por un rato

No hay que configurar nada. Si se va la señal (o el servidor se reinicia al actualizar), lo que se toque
—marcar listo, cobrar, pedir desde la mesa— se reintenta solo hasta 90 segundos, con la franja
**"Sin conexión — reintentando…"**. Cada acción lleva una clave única (`Idempotency-Key`), así que aunque llegue dos
veces se hace una sola. Si alguien recarga la página sin internet, la app abre igual (los datos llegan al volver).

## Capture del pago

El cliente puede adjuntar la foto del pago móvil/transferencia al reportarlo (y el repartidor, al anotar un pago
móvil). Se comprime en el teléfono (< 900 KB), se guarda **en la base de datos, no en una URL pública**, solo la ve la
caja de ese local y **se borra sola a los 60 días**. Ocupa poco: unos 150–300 KB por pago.

## Pago al repartidor

En **Ajustes → Zonas de delivery**, cada zona tiene lo que paga el cliente y lo que **gana el repartidor** (🛵).
En **Delivery → Repartidores** ves cuánto se le debe a cada uno con el detalle, y **Pagar** (con bono o adelanto y
nota). Si sale de la gaveta queda como **gasto del turno**, así el cierre de caja cuadra. El repartidor ve en
**Mis entregas → Hoy** lo que ganó y lo que le deben.

## Tarjeta de sellos y reseñas

**Ajustes → Clientes que vuelven:** cuántos sellos, la compra mínima y el premio (un descuento en $, con el texto que
quieras: "Un perro gratis"). El cliente da su teléfono en "Mi cuenta" (o la caja lo anota al cobrar; en los pedidos
para llevar entra solo). Al completar la tarjeta, **la caja aplica el premio** en el cobro.

Pega también el **link de reseñas de Google** (Google Business Profile → Pedir reseñas). Al pagar, el cliente
califica su visita (eso lo ves en **Reportes**) y le aparece el botón para dejarte la reseña en Google — a todos por
igual (Google no permite mostrárselo solo a los contentos).

## WhatsApp automático (API oficial de Meta)

Opcional, por local, en **Ajustes → WhatsApp automático**. Necesitas una cuenta de **WhatsApp Business Platform**
(Cloud API) con un número propio para esto (no el que usas en la app del teléfono). Los pasos están en la misma
pantalla: ID del número, **token permanente** de un usuario del sistema y una plantilla de categoría **Utilidad**:

```
Nombre: aviso_pedido · Idioma: Español
Actualización de tu pedido en {{1}}: {{2}}
```

**Costo:** KiosFood no cobra extra. Dentro de las 24 h después de que el cliente te escribe (por ejemplo, cuando
manda el resumen del pedido con el botón) los mensajes no tienen costo; fuera de esa ventana se usa la plantilla y
**Meta cobra por mensaje** según su tarifa: https://developers.facebook.com/docs/whatsapp/pricing

El servidor necesita salir a `graph.facebook.com` (en un VPS normal ya puede). El token se guarda cifrado con tu
`JWT_SECRET`: si lo cambias, vuelve a pegar el token.

## Tu módulo "Negocios y planes" (administrador de KiosFood)

1. Regístrate en `/registro` con tu correo (crea un negocio cualquiera, p. ej. "KiosFood").
2. En el `.env` del VPS pon tu correo (puedes poner varios separados por coma):
   ```
   PLATFORM_ADMIN_EMAILS=tucorreo@gmail.com
   ```
3. `docker compose -f docker-compose.vps.yml up -d app` y vuelve a entrar.

Te aparece **Negocios y planes** en el menú (nadie más lo ve). Ahí ves todos los negocios
registrados, su dueño, su plan, si están **en prueba / al día / vencidos / suspendidos** y cuánto
usan el sistema. Puedes crear planes, registrar pagos (suman meses a "pagado hasta"), extender la
prueba, dejar notas y **suspender** un negocio (su personal no puede entrar y sus QR muestran
"menú no disponible"; al reactivarlo queda todo igual). Los negocios nuevos tienen
`TRIAL_DAYS` días de prueba (14 por defecto). Por ahora el vencimiento es informativo: el sistema
no bloquea solo a un negocio vencido, lo decides tú con "Suspender".

## Avisos con el teléfono bloqueado (notificaciones push)

No hay que configurar nada: la primera vez el sistema crea sus claves y las guarda en la base de
datos (si borras la base con `down -v`, cada mesonero tiene que volver a tocar **Activar**).
Si prefieres fijarlas tú, pon `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` en el `.env`
(se generan con `npx web-push generate-vapid-keys`).

Cada mesonero, en su teléfono: **Más → Avisos de las mesas en este equipo → Activar**, aceptar
el permiso y tocar **Probar**.

- **Android (Chrome):** funciona desde el navegador, también con la pantalla apagada.
- **iPhone (iOS 16.4 o más nuevo):** solo si el panel se instala: en Safari, **Compartir →
  Agregar a inicio**, y abrir KiosFood desde ese ícono. Si el iPhone está en modo silencio, la
  notificación llega pero no suena.
- Requiere HTTPS (el dominio de duckdns con Caddy ya lo tiene).

## Fotos en Cloudflare R2 (recomendado)

Sin configurar nada, las fotos se guardan en el disco del servidor (volumen `uploads`, incluido en
los respaldos). Con **R2** las fotos no ocupan el servidor, cargan rápido desde cualquier lado y no
se pierden si cambias de VPS. R2 tiene 10 GB gratis al mes.

1. En Cloudflare → **R2** → *Create bucket* (ej. `mesaqr-fotos`).
2. En el bucket → *Settings* → **Public access**: conecta un dominio propio (ej. `fotos.tunegocio.com`)
   o activa el dominio `r2.dev`.
3. R2 → *Manage API tokens* → crea un token con permiso **Object Read & Write** solo para ese bucket.
4. En `.env`:
   ```
   S3_BUCKET=mesaqr-fotos
   S3_ENDPOINT=https://<ID-de-cuenta>.r2.cloudflarestorage.com
   S3_REGION=auto
   S3_ACCESS_KEY_ID=<del token>
   S3_SECRET_ACCESS_KEY=<del token>
   S3_PUBLIC_URL=https://fotos.tunegocio.com
   ```
5. Reinicia: `docker compose -f docker-compose.prod.yml up -d`

También funciona con AWS S3 o MinIO (mismas variables).

---

## Opción 2 — Railway

1. [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo** → `menus-sistema`.
   Railway detecta el `Dockerfile` de la raíz.
2. **+ New → Database → PostgreSQL**.
3. En el servicio de la app → **Variables**:
   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   JWT_SECRET=<openssl rand -base64 48>
   PUBLIC_WEB_URL=https://<tu-dominio-o-subdominio-de-railway>
   TRUST_PROXY=1
   ```
   y las de R2 (en Railway conviene R2: el disco del contenedor se borra en cada despliegue,
   salvo que agregues un **Volume** montado en `/data/uploads`).
4. **Settings → Networking → Generate Domain** (o conecta el tuyo).

---

## Qué trae para producción

- **Un solo contenedor**: la web, la API y el tiempo real salen del mismo dominio (sin problemas de CORS).
- **Migraciones automáticas** al arrancar y **apagado ordenado** (al actualizar no se corta un cobro a la mitad).
- **Seguridad** (detalle en `SEGURIDAD.md`): sesión en cookie httpOnly + Secure + SameSite=Strict con
  protección anti-CSRF y corte inmediato al desactivar a alguien; límite de intentos de inicio de sesión (10 cada 5 minutos por IP) y de registro;
  límites en pedidos, pagos y llamados públicos; cabeceras de seguridad (CSP, HSTS, anti-iframe);
  CORS cerrado; secreto de sesión obligatorio de 32+ caracteres; las fotos se validan por su
  contenido real (no por la extensión).
- **Salud**: `/health` revisa que la base de datos responda (Docker lo usa para reiniciar si se cae).
- **Tasa BCV automática**: se lee de bcv.org.ve (respaldo: ve.dolarapi.com) cada 15 minutos.
- **Instalable**: en la tablet o el teléfono del personal, abre el panel y usa *“Agregar a la pantalla de inicio”*.

## Antes de abrirlo al público — revisa

- [ ] `.env` con claves propias (nunca las de ejemplo) y fuera de git.
- [ ] `curl https://tu-dominio/health` responde `{"ok":true,"db":true}`.
- [ ] La tasa del día en Ajustes dice **Automática · BCV** con la fecha valor de hoy.
- [ ] Respaldo diario en cron y una copia fuera del servidor.
- [ ] Imprimiste los QR de las mesas **desde el dominio final** (el QR lleva la dirección del sitio).
