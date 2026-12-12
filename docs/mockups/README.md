# Mockups de pantallas

## Versión 2 — Panel de Operaciones (dirección elegida)
Todo el local en una sola pantalla, en tiempo real. Carpeta `v2/`.

**Flujo paso a paso** (sirve también para presentar el producto a clientes):

| Archivo | Paso |
|---|---|
| `v2/f0-qr.png` | La mesa escanea el QR → se abre el menú |
| `v2/f1-pedido.png` | 1. Piden desde el celular → llega al panel con el número de mesa |
| `v2/f2-cocina.png` | 2. La cocina lo ve al instante |
| `v2/f3-mesonero.png` | 3. Llaman al mesonero desde la mesa |
| `v2/f4-pago.png` | 4. Piden la cuenta y pagan en Bs o $ → caja verifica |
| `v2/f5-todo.png` | Todo el local en una sola pantalla |

**Pestañas del panel:** `v2/p-resumen.png`, `v2/p-sala.png`, `v2/p-cocina.png`, `v2/p-caja.png`, `v2/p-inventario.png`
**Cliente (teléfono):** `v2/cliente.png` — menú, estado del pedido, llamar mesonero / pedir cuenta, pago.

## Versión 1 — Módulos separados (tema claro)
`s1-menu.png` … `s7-admin-menu.png`

## Regenerar
Fuentes en `src/`.

```bash
node docs/mockups/src/render-v2.js
```

```bash
node docs/mockups/src/render.js
```
