// Revisa que cada tarjeta sea un SVG válido y cumpla las reglas de GitHub para imágenes.
// Uso: node profile/check.mjs   (sale con error si algo falla)
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CARDS = path.join(DIR, 'cards');
const archivos = (await readdir(CARDS)).filter((f) => f.endsWith('.svg')).sort();
const readme = await readFile(path.join(path.dirname(DIR), 'README.md'), 'utf8');
let fallos = 0;
const f2 = (n) => +n.toFixed(1);
const mal = (f, m) => {
  fallos++;
  console.log(`  x ${f}: ${m}`);
};

for (const f of archivos) {
  const svg = await readFile(path.join(CARDS, f), 'utf8');
  try {
    // librsvg es un lector XML estricto: si el archivo está mal formado, falla aquí.
    await sharp(Buffer.from(svg)).png().toBuffer();
  } catch (e) {
    mal(f, `no se pudo dibujar (${e.message})`);
  }
  if (!svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')) mal(f, 'no empieza con <svg xmlns>');
  if (/<script|\son[a-z]+=|javascript:/i.test(svg)) mal(f, 'tiene JavaScript');
  if (/:hover/.test(svg)) mal(f, 'usa :hover');
  const externos = [...svg.matchAll(/(?:href|src)="(?!#|data:)([^"]+)"|url\((?!#|data:)([^)]+)\)/g)];
  if (externos.length) mal(f, `carga archivos de afuera: ${externos.map((m) => m[1] ?? m[2]).join(', ')}`);
  if (!/<title id="titulo">[^<]+<\/title>/.test(svg)) mal(f, 'sin <title>');
  if (!svg.includes('prefers-reduced-motion:no-preference') && /@keyframes/.test(svg)) mal(f, 'animación fuera de prefers-reduced-motion');
  if (/[\u2013\u2014]/.test(svg)) mal(f, 'tiene guiones largos');
  if (!readme.includes(`profile/cards/${f}`)) mal(f, 'el README no la usa');
}
// Tamaño con que se ve cada texto en GitHub: la columna del README mide unos 830 px en
// escritorio y unos 358 px en un celular de 390 px (las tarjetas -m).
const PANTALLAS = [
  ['', 830],
  ['-m', 358],
];
const MINIMO = 9;
for (const m of readme.matchAll(/<img src="profile\/cards\/([^"]+)-light\.svg" width="(\d+)%"/g)) {
  const [, id, pct] = m;
  for (const [sufijo, ancho] of PANTALLAS) for (const modo of ['light', 'dark']) {
    const f = `${id}${sufijo}-${modo}.svg`;
    const svg = await readFile(path.join(CARDS, f), 'utf8');
    const w = Number(svg.match(/viewBox="0 0 (\d+)/)[1]);
    const escala = (ancho * pct) / 100 / w;
    const menor = Math.min(...[...svg.matchAll(/font-size="([\d.]+)"/g)].map((x) => Number(x[1])));
    if (menor * escala < MINIMO) mal(f, `texto de ${f2(menor * escala)} px en pantalla (mínimo ${MINIMO})`);
    else if (process.argv.includes('--tamaños')) console.log(`  ${f.padEnd(24)} ${f2(menor * escala)} px`);
  }
}
const sinAlt = [...readme.matchAll(/<img [^>]*>/g)].filter((m) => !/alt="[^"]+"/.test(m[0]));
if (sinAlt.length) mal('README.md', `${sinAlt.length} imágenes sin alt`);

console.log(fallos ? `${fallos} problemas en ${archivos.length} tarjetas.` : `OK: ${archivos.length} tarjetas válidas.`);
process.exit(fallos ? 1 : 0);
