// Deja lista una copia comprimida (brotli y gzip) de cada archivo de la web al compilar: el
// servidor la entrega directo, sin gastar CPU en comprimir en cada visita, y brotli pesa
// ~20 % menos que el gzip que haría el proxy.
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname;
const SI = /\.(js|css|html|svg|json|webmanifest|txt|xml)$/;
let antes = 0; let despues = 0;
function recorrer(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { recorrer(p); continue; }
    if (!SI.test(n)) continue;
    const datos = readFileSync(p);
    if (datos.length < 1024) continue;
    const br = brotliCompressSync(datos, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: datos.length } });
    writeFileSync(`${p}.br`, br);
    writeFileSync(`${p}.gz`, gzipSync(datos, { level: 9 }));
    antes += datos.length; despues += br.length;
  }
}
recorrer(DIST);
console.log(`comprimido: ${Math.round(antes / 1024)} KB → ${Math.round(despues / 1024)} KB (brotli)`);
