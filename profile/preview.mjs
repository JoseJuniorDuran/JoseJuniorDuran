// Vista previa local: muestra el README en claro y en oscuro, al ancho de GitHub.
// Uso: node profile/preview.mjs   y abre http://localhost:4173
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUERTO = Number(process.env.PORT ?? 4173);

async function pagina() {
  const md = await readFile(path.join(ROOT, 'README.md'), 'utf8');
  const html = md
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<source [^>]*>/g, '')
    .replace(/<details>[\s\S]*<\/details>/, (d) => d.replace(/\n\n([^<\n][^\n]*)\n\n/, '\n<p>$1</p>\n'));
  // Escritorio: el navegador elige por tema. Aquí se fuerza cada variante para verlas juntas.
  const variante = (sufijo, modo) => html.replace(/-light\.svg/g, `${sufijo}-${modo}.svg`);
  const col = (titulo, ancho, sufijo, modo) => {
    const [fondo, texto] = modo === 'dark' ? ['#0d1117', '#e6edf3'] : ['#ffffff', '#1f2328'];
    return `<section style="background:${fondo};color:${texto};--ancho:${ancho}px"><h2>${titulo}</h2><article>${variante(sufijo, modo)}</article></section>`;
  };
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vista previa del perfil</title>
<style>
  body{margin:0;font:14px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif}
  .fila{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,880px),1fr))}
  .movil{grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr))}
  section{padding:24px 0 48px;min-width:0}
  h2{width:min(var(--ancho),calc(100% - 32px));margin:0 auto 16px;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;opacity:.6}
  article{width:min(var(--ancho),calc(100% - 32px));margin:0 auto}
  article p{margin:0 0 8px}
  img{vertical-align:top}
  a{color:inherit}
  details{margin-top:16px}
</style>
<div class="fila">${col('Escritorio claro', 830, '', 'light')}${col('Escritorio oscuro', 830, '', 'dark')}</div>
<div class="fila movil">${col('Celular claro', 358, '-m', 'light')}${col('Celular oscuro', 358, '-m', 'dark')}</div></html>`;
}

const TIPOS = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(await pagina());
    }
    const archivo = path.join(ROOT, url);
    if (!archivo.startsWith(path.join(ROOT, 'profile')) || !TIPOS[path.extname(archivo)]) throw new Error('no');
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)], 'Cache-Control': 'no-store' });
    res.end(await readFile(archivo));
  } catch {
    res.writeHead(404).end('No encontrado');
  }
}).listen(PUERTO, '127.0.0.1', () => console.log(`Vista previa en http://localhost:${PUERTO}`));
