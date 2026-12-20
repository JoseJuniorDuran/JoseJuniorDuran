// Dibuja las tarjetas SVG del perfil (versión clara y oscura) en profile/cards/ y escribe README.md.
// Uso: node profile/render.mjs
// Lee profile/config.json y, si existe, profile/data/github.json (si no, usa datos de ejemplo y lo marca en las tarjetas).
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as si from 'simple-icons';
import subsetFont from 'subset-font';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(DIR);
const CARDS = path.join(DIR, 'cards');
const config = JSON.parse(await readFile(path.join(DIR, 'config.json'), 'utf8'));
const TZ = config.timezone ?? 'UTC';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// ------------------------------------------------------------------ utilidades
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f2 = (n) => +Number(n).toFixed(2);
const num = (n) => n.toLocaleString('es-DO');
const CW = 0.6; // JetBrains Mono: cada carácter mide 0.6 em
const textW = (s, size) => [...s].length * size * CW;

function rng(seed) {
  let a = [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clip(s, max) {
  const c = [...s];
  return c.length <= max ? s : c.slice(0, max - 3).join('').trimEnd() + '...';
}

function wrap(s, max, lines) {
  const out = [];
  let cur = '';
  for (const w of s.split(/\s+/)) {
    const next = cur ? `${cur} ${w}` : w;
    if ([...next].length > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = clip(out[lines - 1] + ' ...', max).replace(/ \.\.\.$/, '...');
  }
  return out;
}

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
function fecha(iso, conAño = true) {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return conAño ? `${d} ${MESES[m - 1]} ${a}` : `${d} ${MESES[m - 1]}`;
}
function rango(a, b) {
  if (!a) return '';
  return a.slice(0, 4) === b.slice(0, 4) ? `${fecha(a, false)} - ${fecha(b)}` : `${fecha(a)} - ${fecha(b)}`;
}
// Sin año, para columnas estrechas (el año ya se ve en la gráfica).
function rangoCorto(a, b) {
  return `${fecha(a, false)} - ${fecha(b, false)}`;
}
const diasTxt = (n) => (n === 1 ? 'día' : 'días');

// ------------------------------------------------------------------ fuente
const FUENTE = {
  400: await readFile(path.join(ROOT, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2')),
  700: await readFile(path.join(ROOT, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2')),
};
const cacheFuente = new Map();
async function fontFace(peso, chars) {
  const texto = [...new Set([' ', ...chars])].sort().join('');
  const clave = peso + texto;
  if (!cacheFuente.has(clave)) {
    const b = await subsetFont(FUENTE[peso], texto, { targetFormat: 'woff2' });
    cacheFuente.set(clave, `@font-face{font-family:JBM;font-weight:${peso};src:url(data:font/woff2;base64,${b.toString('base64')}) format('woff2')}`);
  }
  return cacheFuente.get(clave);
}

// ------------------------------------------------------------------ iconos
const LINEA = {
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
  linkedin: '<rect x="2" y="2" width="20" height="20" rx="3"/><path d="M7 10v7M7 7v.01M11 17v-7M11 13a3 3 0 0 1 6 0v4"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  code: '<path d="m8 6-6 6 6 6M16 6l6 6-6 6"/>',
};
function icono(nombre, x, y, tam, color) {
  const k = 'si' + nombre[0].toUpperCase() + nombre.slice(1);
  const s = f2(tam / 24);
  if (si[k]) return `<path transform="translate(${f2(x)} ${f2(y)}) scale(${s})" d="${si[k].path}" fill="${color}"/>`;
  const l = LINEA[nombre] ?? LINEA.code;
  return `<g transform="translate(${f2(x)} ${f2(y)}) scale(${s})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${l}</g>`;
}

// ------------------------------------------------------------------ fuente de píxeles 5x7
const PIX = {
  A: [' ### ', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  B: ['#### ', '#   #', '#   #', '#### ', '#   #', '#   #', '#### '],
  C: [' ####', '#    ', '#    ', '#    ', '#    ', '#    ', ' ####'],
  D: ['#### ', '#   #', '#   #', '#   #', '#   #', '#   #', '#### '],
  E: ['#####', '#    ', '#    ', '#### ', '#    ', '#    ', '#####'],
  F: ['#####', '#    ', '#    ', '#### ', '#    ', '#    ', '#    '],
  G: [' ####', '#    ', '#    ', '#  ##', '#   #', '#   #', ' ####'],
  H: ['#   #', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  I: ['#####', '  #  ', '  #  ', '  #  ', '  #  ', '  #  ', '#####'],
  J: ['  ###', '   # ', '   # ', '   # ', '   # ', '#  # ', ' ##  '],
  K: ['#   #', '#  # ', '# #  ', '##   ', '# #  ', '#  # ', '#   #'],
  L: ['#    ', '#    ', '#    ', '#    ', '#    ', '#    ', '#####'],
  M: ['#   #', '## ##', '# # #', '# # #', '#   #', '#   #', '#   #'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #', '#   #', '#   #'],
  O: [' ### ', '#   #', '#   #', '#   #', '#   #', '#   #', ' ### '],
  P: ['#### ', '#   #', '#   #', '#### ', '#    ', '#    ', '#    '],
  Q: [' ### ', '#   #', '#   #', '#   #', '# # #', '#  # ', ' ## #'],
  R: ['#### ', '#   #', '#   #', '#### ', '# #  ', '#  # ', '#   #'],
  S: [' ####', '#    ', '#    ', ' ### ', '    #', '    #', '#### '],
  T: ['#####', '  #  ', '  #  ', '  #  ', '  #  ', '  #  ', '  #  '],
  U: ['#   #', '#   #', '#   #', '#   #', '#   #', '#   #', ' ### '],
  V: ['#   #', '#   #', '#   #', '#   #', '#   #', ' # # ', '  #  '],
  W: ['#   #', '#   #', '#   #', '# # #', '# # #', '## ##', '#   #'],
  X: ['#   #', '#   #', ' # # ', '  #  ', ' # # ', '#   #', '#   #'],
  Y: ['#   #', '#   #', ' # # ', '  #  ', '  #  ', '  #  ', '  #  '],
  Z: ['#####', '    #', '   # ', '  #  ', ' #   ', '#    ', '#####'],
  0: [' ### ', '#   #', '#  ##', '# # #', '##  #', '#   #', ' ### '],
  1: ['  #  ', ' ##  ', '  #  ', '  #  ', '  #  ', '  #  ', ' ### '],
  2: [' ### ', '#   #', '    #', '   # ', '  #  ', ' #   ', '#####'],
  3: ['#####', '   # ', '  #  ', '   # ', '    #', '#   #', ' ### '],
  4: ['   # ', '  ## ', ' # # ', '#  # ', '#####', '   # ', '   # '],
  5: ['#####', '#    ', '#### ', '    #', '    #', '#   #', ' ### '],
  6: ['  ## ', ' #   ', '#    ', '#### ', '#   #', '#   #', ' ### '],
  7: ['#####', '    #', '   # ', '  #  ', ' #   ', ' #   ', ' #   '],
  8: [' ### ', '#   #', '#   #', ' ### ', '#   #', '#   #', ' ### '],
  9: [' ### ', '#   #', '#   #', ' ####', '    #', '   # ', ' ##  '],
  '.': ['     ', '     ', '     ', '     ', '     ', '     ', '  #  '],
  '-': ['     ', '     ', '     ', ' ### ', '     ', '     ', '     '],
  ' ': ['     ', '     ', '     ', '     ', '     ', '     ', '     '],
};

// ------------------------------------------------------------------ tarjeta
const ENTRADA = { pop: 0.35, fade: 0.5, flip: 0.45, drop: 0.55, show: 0.25 };
const OCULTO = {
  pop: 'opacity:0;transform:scale(.2)',
  fade: 'opacity:0;transform:translateY(8px)',
  flip: 'opacity:0;transform:scaleX(0)',
  drop: 'opacity:0;transform:translateY(-80px)',
  show: 'opacity:0',
};
const VISIBLE = {
  pop: 'opacity:1;transform:scale(1)',
  fade: 'opacity:1;transform:translateY(0)',
  flip: 'opacity:1;transform:scaleX(1)',
  drop: 'opacity:1;transform:translateY(0)',
  show: 'opacity:1',
};
const CURVA = { drop: 'cubic-bezier(.25,.9,.35,1.15)', pop: 'cubic-bezier(.3,1.4,.5,1)' };

class Card {
  constructor(th, w, h, periodo = 12) {
    Object.assign(this, { th, w, h, P: periodo });
    this.partes = [];
    this.kf = new Map();
    this.reglas = new Map();
    this.retrasos = new Map();
    this.chars = { 400: new Set(), 700: new Set() };
  }
  add(...s) {
    this.partes.push(...s);
    return this;
  }
  pct(seg) {
    return f2(Math.min(100, Math.max(0, (seg / this.P) * 100))) + '%';
  }
  keyframes(nombre, cuadros) {
    if (!this.kf.has(nombre))
      this.kf.set(nombre, `@keyframes ${nombre}{${cuadros.map(([s, css]) => `${typeof s === 'string' ? s : this.pct(s)}{${css}}`).join('')}}`);
    return nombre;
  }
  regla(sel, css) {
    this.reglas.set(sel, `${sel}{${css}}`);
  }
  // Clases de animación de entrada que se repiten: aparece, se queda y se va antes de volver a empezar.
  anim(tipo, retraso = 0) {
    const nombre = this.keyframes(`k${tipo}`, [
      [0, OCULTO[tipo]],
      [ENTRADA[tipo], VISIBLE[tipo]],
      [this.P - 1.6, VISIBLE[tipo]],
      [this.P - 1.1, OCULTO[tipo]],
      ['100%', OCULTO[tipo]],
    ]);
    const origen = tipo === 'drop' ? 'center bottom' : 'center';
    this.regla(`.${tipo}`, `animation:${nombre} ${this.P}s ${CURVA[tipo] ?? 'ease-out'} infinite both;transform-box:fill-box;transform-origin:${origen}`);
    const r = Math.round(retraso * 100);
    if (r > 0) this.retrasos.set(r, `.d${r}{animation-delay:${r / 100}s}`);
    return r > 0 ? `${tipo} d${r}` : tipo;
  }
  t(x, y, str, o = {}) {
    const peso = o.weight ?? 400;
    for (const c of str) this.chars[peso].add(c);
    const a = [`x="${f2(x)}"`, `y="${f2(y)}"`, `font-size="${o.size ?? 16}"`];
    if (peso !== 400) a.push(`font-weight="${peso}"`);
    a.push(`fill="${o.fill ?? this.th.text}"`);
    if (o.anchor) a.push(`text-anchor="${o.anchor}"`);
    if (o.cls) a.push(`class="${o.cls}"`);
    return `<text ${a.join(' ')}>${esc(str)}</text>`;
  }
  // Varias partes con colores y pesos distintos en una sola línea (fuente monoespaciada).
  ts(x, y, segs, o = {}) {
    let s = '';
    for (const g of segs) {
      const peso = g.weight ?? 400;
      for (const c of g.s) this.chars[peso].add(c);
      s += `<tspan fill="${g.fill ?? this.th.text}"${peso !== 400 ? ` font-weight="${peso}"` : ''}>${esc(g.s)}</tspan>`;
    }
    const cls = o.cls ? ` class="${o.cls}"` : '';
    return `<text x="${f2(x)}" y="${f2(y)}" font-size="${o.size ?? 16}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${cls} xml:space="preserve">${s}</text>`;
  }
  prompt(x, y, comando, size = 18) {
    return this.ts(x, y, [{ s: '$ ', fill: this.th.accent, weight: 700 }, { s: comando, fill: this.th.muted }], { size });
  }
  muestra(x, y = 20, tam = 14) {
    const s = 'datos de ejemplo';
    const w = textW(s, tam) + 22;
    x ??= this.w - 24 - w;
    this.add(
      `<rect x="${f2(x)}" y="${y}" width="${f2(w)}" height="${tam + 14}" rx="6" fill="none" stroke="${this.th.muted}" stroke-dasharray="3 3"/>`,
      this.t(x + w / 2, y + tam + 5, s, { size: tam, fill: this.th.muted, anchor: 'middle' }),
    );
  }
  async svg(titulo, desc) {
    let css = '';
    for (const p of [400, 700]) if (this.chars[p].size) css += await fontFace(p, this.chars[p]);
    css += 'text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-ligatures:none;font-feature-settings:"liga" 0,"calt" 0}';
    if (this.kf.size || this.reglas.size)
      css += `@media (prefers-reduced-motion:no-preference){${[...this.kf.values()].join('')}${[...this.reglas.values()].join('')}${[...this.retrasos.values()].join('')}}`;
    const { w, h, th } = this;
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="titulo desc">` +
      `<title id="titulo">${esc(titulo)}</title><desc id="desc">${esc(desc)}</desc><style>${css}</style>` +
      `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="16" fill="${th.card}" stroke="${th.border}"/>` +
      this.partes.join('') +
      '</svg>\n'
    );
  }
}

// ------------------------------------------------------------------ datos
function datosDeEjemplo() {
  const r = rng('ejemplo');
  const fin = new Date(hoy() + 'T00:00:00Z');
  const ini = new Date(fin);
  ini.setUTCDate(ini.getUTCDate() - 364 - fin.getUTCDay());
  const dias = [];
  for (let d = new Date(ini); d <= fin; d.setUTCDate(d.getUTCDate() + 1)) {
    const activo = r() > 0.38;
    dias.push({ date: d.toISOString().slice(0, 10), count: activo ? Math.floor(r() ** 2 * 14) + 1 : 0 });
  }
  const llenos = dias.map((d) => d.count).filter(Boolean).sort((a, b) => a - b);
  const q = (p) => llenos[Math.floor(p * (llenos.length - 1))];
  for (const d of dias) d.level = d.count === 0 ? 0 : d.count <= q(0.25) ? 1 : d.count <= q(0.5) ? 2 : d.count <= q(0.75) ? 3 : 4;
  return {
    sample: true,
    fetchedAt: null,
    totals: { commits: 640, contributions: 2400, years: 4, pullRequests: 12, issues: 5, stars: 2, repos: 4, privateContributions: 0 },
    calendar: { total: dias.reduce((s, d) => s + d.count, 0), days: dias },
    languages: [
      { name: 'JavaScript', size: 52000 },
      { name: 'CSS', size: 31000 },
      { name: 'HTML', size: 19000 },
      { name: 'TSQL', size: 8000 },
    ],
    repos: [],
  };
}

const archivoDatos = path.join(DIR, 'data', 'github.json');
const data = existsSync(archivoDatos) ? JSON.parse(await readFile(archivoDatos, 'utf8')) : datosDeEjemplo();
if (data.sample) console.log('Sin profile/data/github.json: tarjetas con datos de ejemplo (marcadas en la imagen).');

function rachas(dias) {
  let mejor = { len: 0 };
  let corrida = 0;
  dias.forEach((d, i) => {
    corrida = d.count > 0 ? corrida + 1 : 0;
    if (corrida > mejor.len) mejor = { len: corrida, ini: i - corrida + 1, fin: i };
  });
  let i = dias.length - 1;
  if (i >= 0 && dias[i].count === 0) i--; // hoy puede seguir en cero sin romper la racha
  const fin = i;
  while (i >= 0 && dias[i].count > 0) i--;
  const actual = fin - i > 0 ? { len: fin - i, ini: i + 1, fin } : { len: 0 };
  return { mejor, actual };
}
const { mejor, actual } = rachas(data.calendar.days);

// ------------------------------------------------------------------ foto
async function nivelesCara() {
  const { file, crop, backgroundTolerance: tol = 14 } = config.photo;
  const N = 40;
  const px = await sharp(path.join(DIR, file))
    .extract({ left: crop.left, top: crop.top, width: crop.size, height: crop.size })
    .resize(N, N, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer();
  const color = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  // El fondo puede ser un degradado: se crece desde los bordes (arriba, izquierda y derecha) pasando
  // de un vecino a otro mientras el cambio sea pequeño y el color siga siendo neutro.
  const neutro = (i) => Math.max(...color(i)) - Math.min(...color(i)) < 22;
  const salto = (i, j) => Math.hypot(...color(i).map((v, c) => v - color(j)[c]));
  const esFondo = new Uint8Array(N * N);
  const cola = [];
  for (let k = 0; k < N; k++)
    for (const i of [k, k * N, k * N + N - 1]) if (!esFondo[i] && neutro(i)) (esFondo[i] = 1), cola.push(i);
  while (cola.length) {
    const i = cola.pop();
    const x = i % N;
    for (const j of [i - N, i + N, x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1]) {
      if (j >= 0 && j < N * N && !esFondo[j] && neutro(j) && salto(i, j) < tol) {
        esFondo[j] = 1;
        cola.push(j);
      }
    }
  }
  const luz = (i) => {
    const [r, g, b] = color(i);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const cara = [...Array(N * N).keys()].filter((i) => !esFondo[i]).sort((a, b) => luz(a) - luz(b));
  const nivel = new Array(N * N).fill(-1);
  cara.forEach((i, rank) => (nivel[i] = Math.floor((rank * 7) / cara.length)));
  return nivel;
}
const cara = await nivelesCara();

// ------------------------------------------------------------------ 1. encabezado
function tarjetaEncabezado(th, movil = false) {
  // En el celular el retrato va arriba, centrado, y el nombre debajo.
  const L = movil
    ? { w: 640, h: 790, fx: 150, fy: 36, gx: 32, gy: 450, cols: 36, yWho: 428, yNom: 660, tNom: 30, yRol: 702, tRol: 22, yLug: 748, tLug: 18 }
    : { w: 1280, h: 420, fx: 48, fy: 40, gx: 440, gy: 104, cols: 49, yWho: 78, yNom: 300, tNom: 32, yRol: 338, tRol: 20, yLug: 371, tLug: 17 };
  const c = new Card(th, L.w, L.h, 14);
  const S = th.squares;
  // Retrato: 40x40 cuadritos en 7 tonos; el fondo liso queda como cuadros vacíos.
  const N = 40;
  const paso = 8.5;
  const lado = 7.1;
  for (let f = 0; f < N; f++)
    for (let k = 0; k < N; k++) {
      const n = cara[f * N + k];
      c.add(
        `<rect x="${f2(L.fx + k * paso)}" y="${f2(L.fy + f * paso)}" width="${lado}" height="${lado}" rx="1.6" fill="${n < 0 ? S[0] : th.face[n]}" class="${c.anim('pop', (f + k) * 0.022)}"/>`,
      );
    }

  // Nombre en letras de 5x7 sobre una gráfica de contribuciones.
  const { gx, gy, cols: anchoCols } = L;
  const nombre = config.shortName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().slice(0, 8);
  // Si el nombre no cabe en la gráfica, los cuadros se achican.
  const celda = Math.min(16, (anchoCols * 16) / (nombre.length * 6 + 1));
  const cols = Math.floor((anchoCols * 16) / celda);
  const cuad = f2(celda * 0.8125);
  const filas = 9;
  const encendido = new Set();
  [...nombre].forEach((ch, n) => {
    const g = PIX[ch] ?? PIX[' '];
    g.forEach((fila, gr) => [...fila].forEach((p, gc) => p === '#' && encendido.add(`${gr + 1},${1 + n * 6 + gc}`)));
  });
  const R = rng(config.username);
  const azar = () => {
    const v = R();
    return v < 0.42 ? 0 : v < 0.67 ? 1 : v < 0.86 ? 2 : 3;
  };
  const tEnc = (col) => 1.1 + col * 0.045;
  const recorte = [];
  const capas = [];
  let ultimaCol = 0;
  for (let f = 0; f < filas; f++)
    for (let k = 0; k < cols; k++) {
      const x = f2(gx + k * celda);
      const y = f2(gy + f * celda);
      const r0 = azar();
      if (encendido.has(`${f},${k}`)) {
        ultimaCol = Math.max(ultimaCol, k);
        const nombreKf = c.keyframes(`lc${k}`, [
          [0, 'opacity:0'],
          [tEnc(k), 'opacity:0'],
          [tEnc(k) + 0.18, 'opacity:1'],
          [c.P - 1.7, 'opacity:1'],
          [c.P - 1.2, 'opacity:0'],
          ['100%', 'opacity:0'],
        ]);
        c.regla(`.lc${k}`, `animation:${nombreKf} ${c.P}s ease-out infinite both`);
        capas.push(
          `<rect x="${x}" y="${y}" width="${cuad}" height="${cuad}" rx="3" fill="${S[r0]}"/>`,
          `<rect x="${x}" y="${y}" width="${cuad}" height="${cuad}" rx="3" fill="${S[4]}" class="lc${k}"/>`,
        );
        recorte.push(`<rect x="${x}" y="${y}" width="${cuad}" height="${cuad}" rx="3"/>`);
      } else {
        const fin = r0 > 0 && R() < 0.3 ? 1 : 0;
        let cls = '';
        if (r0 !== fin) {
          cls = ` class="g${r0}${fin}"`;
          const kfn = c.keyframes(`g${r0}${fin}`, [
            [0, `fill:${S[r0]}`],
            [0.9, `fill:${S[r0]}`],
            [1.7, `fill:${S[fin]}`],
            [c.P - 1.7, `fill:${S[fin]}`],
            [c.P - 0.8, `fill:${S[r0]}`],
            ['100%', `fill:${S[r0]}`],
          ]);
          c.regla(`.g${r0}${fin}`, `animation:${kfn} ${c.P}s ease infinite both`);
        }
        capas.push(`<rect x="${x}" y="${y}" width="${cuad}" height="${cuad}" rx="3" fill="${S[fin]}"${cls}/>`);
      }
    }
  c.add(...capas);
  // Una luz suave cruza el nombre cuando termina de encenderse.
  const anchoNombre = (ultimaCol + 1) * celda;
  const tLuz = tEnc(ultimaCol) + 0.4;
  c.add(
    `<defs><linearGradient id="luz" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
      `<clipPath id="letras">${recorte.join('')}</clipPath></defs>`,
    `<g clip-path="url(#letras)"><rect x="${gx - 140}" y="${gy}" width="120" height="${filas * celda}" fill="url(#luz)" class="luz"/></g>`,
  );
  const kLuz = c.keyframes('kluz', [
    [0, 'transform:translateX(0)'],
    [tLuz, 'transform:translateX(0)'],
    [tLuz + 1.3, `transform:translateX(${anchoNombre + 280}px)`],
    ['100%', `transform:translateX(${anchoNombre + 280}px)`],
  ]);
  c.regla('.luz', `animation:${kLuz} ${c.P}s ease-in-out infinite both`);

  c.add(
    c.ts(gx, L.yWho, [{ s: '$ ', fill: th.accent, weight: 700 }, { s: 'whoami', fill: th.muted }], { size: 18, cls: c.anim('fade', 0.1) }),
    c.t(gx, L.yNom, config.fullName, { size: L.tNom, weight: 700, cls: c.anim('fade', 0.5) }),
    c.t(gx, L.yRol, config.role, { size: L.tRol, cls: c.anim('fade', 0.7) }),
    `<g class="${c.anim('fade', 0.9)}">${icono('pin', gx - 1, L.yLug - L.tLug + 1, L.tLug + 3, th.muted)}${c.t(gx + L.tLug + 11, L.yLug, config.location, { size: L.tLug, fill: th.muted })}</g>`,
  );
  return c;
}

// ------------------------------------------------------------------ 2. sobre mí (git log --graph)
function tarjetaSobreMi(th) {
  const items = config.about;
  const y0 = 128;
  const paso = 60;
  const c = new Card(th, 1280, y0 + (items.length - 1) * paso + 66, 12);
  c.add(c.prompt(48, 72, 'git log --graph --oneline', 18));
  const largo = (items.length - 1) * paso;
  if (largo > 0) {
    const g = c.keyframes('kgrow', [
      [0, 'transform:scaleY(0)'],
      [0.3 + (items.length - 1) * 0.45, 'transform:scaleY(1)'],
      [c.P - 1.6, 'transform:scaleY(1)'],
      [c.P - 1.1, 'transform:scaleY(0)'],
      ['100%', 'transform:scaleY(0)'],
    ]);
    c.regla('.rama', `animation:${g} ${c.P}s linear infinite both;transform-box:fill-box;transform-origin:50% 0`);
    c.add(`<rect x="70.5" y="${y0}" width="3" height="${largo}" fill="${th.squares[2]}" class="rama"/>`);
  }
  const tam = 19;
  const fechaX = c.w - 48;
  items.forEach((it, i) => {
    const y = y0 + i * paso;
    const d = 0.3 + i * 0.45;
    c.add(`<rect x="64" y="${y - 8}" width="16" height="16" rx="3" fill="${i === 0 ? th.accent : th.squares[3]}" class="${c.anim('pop', d)}"/>`);
    if (i === 0) c.add(`<rect x="59.5" y="${y - 12.5}" width="25" height="25" rx="6" fill="none" stroke="${th.accent}" stroke-width="1.5" class="${c.anim('pop', d + 0.1)}"/>`);
    const hash = createHash('sha1').update(it.message).digest('hex').slice(0, 7);
    const segs = [{ s: hash + ' ', fill: th.accent, weight: 700 }];
    if (i === 0) segs.push({ s: '(', fill: th.muted }, { s: 'HEAD -> main', fill: th.accent, weight: 700 }, { s: ') ', fill: th.muted });
    const usados = segs.reduce((s, g) => s + [...g.s].length, 0);
    const max = Math.floor((fechaX - 104 - textW(it.date, 17) - 32) / (tam * CW)) - usados;
    const msg = clip(it.message, max);
    const dos = msg.indexOf(': ');
    if (dos > 0 && dos < 12) segs.push({ s: msg.slice(0, dos + 1), fill: th.muted }, { s: msg.slice(dos + 1) });
    else segs.push({ s: msg });
    c.add(
      `<g class="${c.anim('fade', d + 0.1)}">${c.ts(104, y + 7, segs, { size: tam })}${c.t(fechaX, y + 6, it.date, { size: 17, fill: th.muted, anchor: 'end' })}</g>`,
    );
  });
  return c;
}

// ------------------------------------------------------------------ 3. stack
function tarjetaStack(th) {
  const items = config.stack.slice(0, 16);
  const porFila = 8;
  const hueco = 16;
  const T = (1280 - 96 - hueco * (porFila - 1)) / porFila;
  const filas = Math.ceil(items.length / porFila);
  const y0 = 100;
  const c = new Card(th, 1280, y0 + filas * T + (filas - 1) * hueco + 48, 12);
  c.add(c.prompt(48, 72, 'ls ~/stack', 18), c.t(1232, 72, `${items.length} herramientas`, { size: 16, fill: th.muted, anchor: 'end' }));
  items.forEach((it, i) => {
    const x = 48 + (i % porFila) * (T + hueco);
    const y = y0 + Math.floor(i / porFila) * (T + hueco);
    c.add(
      `<g transform="translate(${f2(x)} ${f2(y)})"><g class="${c.anim('flip', 0.15 + i * 0.12)}">` +
        `<rect x=".5" y=".5" width="${f2(T - 1)}" height="${f2(T - 1)}" rx="14" fill="${th.tile}" stroke="${th.border}"/>` +
        icono(it.icon, T / 2 - 22, 28, 44, th.text) +
        c.t(T / 2, T - 22, it.name, { size: 16, anchor: 'middle' }) +
        '</g></g>',
    );
  });
  return c;
}

// ------------------------------------------------------------------ 3b. sistemas (trabajo privado)
// Logos propios (SVG de Illustrator): se incrustan dentro de la tarjeta, sin archivos externos.
// Las clases de color se pasan a fill y lo que no tiene color toma el del texto del tema.
const LOGOS = new Map();
for (const it of config.work?.items ?? []) {
  if (!it.logo || LOGOS.has(it.logo)) continue;
  const svg = await readFile(path.join(DIR, it.logo), 'utf8');
  const vb = svg.match(/viewBox="([\d.\s-]+)"/)[1].trim().split(/\s+/).map(Number);
  const colores = Object.fromEntries([...svg.matchAll(/\.(st\d+)\s*\{([^}]*)\}/g)].map(([, k, css]) => [k, css]));
  const cuerpo = svg
    .replace(/^[\s\S]*?<\/defs>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+id="[^"]*"/g, '')
    .replace(/<line class="st\d+"[^>]*\/>/g, '') // guías sueltas del archivo de diseño
    .replace(/class="(st\d+)"/g, (_, k) => {
      const fill = colores[k]?.match(/fill:\s*(#[0-9a-fA-F]{3,6}|none)/)?.[1];
      return fill ? `fill="${fill}"` : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
  LOGOS.set(it.logo, { vb, cuerpo });
}
function logo(ruta, x, y, alto, color) {
  const { vb, cuerpo } = LOGOS.get(ruta);
  const e = alto / vb[3];
  return `<g transform="translate(${f2(x - vb[0] * e)} ${f2(y - vb[1] * e)}) scale(${f2(e)})" fill="${color}">${cuerpo}</g>`;
}
const anchoLogo = (ruta, alto) => {
  const { vb } = LOGOS.get(ruta);
  return (vb[2] / vb[3]) * alto;
};

// El código es privado: se muestran tipo, estado y stack, sin nombres de clientes.
function estadoSistema(c, th, x, y, it, tam) {
  if (it.live) {
    const k = c.keyframes('klate', [
      ['0%', 'opacity:1'],
      ['50%', 'opacity:.3'],
      ['100%', 'opacity:1'],
    ]);
    c.regla('.vivo', `animation:${k} 1.6s ease-in-out infinite`);
  }
  const color = it.live ? th.accent : th.squares[2];
  return (
    `<rect x="${x}" y="${y - tam + 3}" width="${tam - 3}" height="${tam - 3}" rx="3" fill="${color}"${it.live ? ' class="vivo"' : ''}/>` +
    c.t(x + tam + 6, y, it.status, { size: tam, fill: it.live ? th.accent : th.muted, weight: it.live ? 700 : 400 })
  );
}

function tarjetaTrabajo(th) {
  const W = config.work;
  const items = W.items.slice(0, 6);
  const cols = Math.min(3, items.length);
  const hueco = 16;
  const TW = (1280 - 96 - hueco * (cols - 1)) / cols;
  const TH = cols === 1 ? 204 : 214; // un solo sistema: una franja a lo ancho
  const filas = Math.ceil(items.length / cols);
  const y0 = 128;
  const c = new Card(th, 1280, y0 + filas * TH + (filas - 1) * hueco + 48, 12);
  c.add(
    c.prompt(48, 54, 'ls ~/sistemas', 16),
    c.t(48, 98, W.title, { size: 30, weight: 700, cls: c.anim('fade', 0.2) }),
    c.t(1232, 98, W.note, { size: 16, fill: th.muted, anchor: 'end', cls: c.anim('fade', 0.4) }),
  );
  items.forEach((it, i) => {
    // Si la última fila no se llena, se centra.
    const fila = Math.floor(i / cols);
    const enFila = fila === filas - 1 ? items.length - fila * cols : cols;
    const x = 48 + ((cols - enFila) * (TW + hueco)) / 2 + (i % cols) * (TW + hueco);
    const y = y0 + fila * (TH + hueco);
    const desc = wrap(it.description, Math.floor((TW - 48) / (16 * CW)), 3);
    const stack = clip(it.stack.join(' · '), Math.floor((TW - 48) / (15 * CW)));
    c.add(
      `<g transform="translate(${f2(x)} ${y})"><g class="${c.anim('fade', 0.3 + i * 0.15)}">` +
        `<rect x=".5" y=".5" width="${f2(TW - 1)}" height="${TH - 1}" rx="14" fill="${th.tile}" stroke="${th.border}"/>` +
        estadoSistema(c, th, 24, 42, it, 15) +
        (it.logo ? logo(it.logo, 24, 58, cols === 1 ? 44 : 30, th.text) : c.t(24, 80, clip(it.name, Math.floor((TW - 48) / (21 * CW))), { size: 21, weight: 700 })) +
        desc.map((l, k) => c.t(24, (it.logo && cols === 1 ? 134 : 112) + k * 24, l, { size: 16, fill: th.muted })).join('') +
        c.t(24, TH - 22, stack, { size: 15, fill: th.accent }) +
        '</g></g>',
    );
  });
  return c;
}

function trabajoMovil(th) {
  const W = config.work;
  const items = W.items.slice(0, 6);
  const TW = 640 - 64;
  const max = Math.floor((TW - 40) / (17 * CW));
  const bloques = items.map((it) => ({ it, desc: wrap(it.description, max, 3) }));
  const alto = (b) => (b.it.logo ? 112 : 98) + (b.desc.length - 1) * 25 + 56;
  const y0 = 156;
  let total = y0;
  for (const b of bloques) total += alto(b) + 14;
  const c = new Card(th, 640, total + 18, 12);
  c.add(
    c.prompt(32, 52, 'ls ~/sistemas', 17),
    c.t(32, 98, W.title, { size: 28, weight: 700, cls: c.anim('fade', 0.2) }),
    c.t(32, 132, W.note, { size: 17, fill: th.muted, cls: c.anim('fade', 0.4) }),
  );
  let y = y0;
  bloques.forEach((b, i) => {
    const h = alto(b);
    c.add(
      `<g transform="translate(32 ${y})"><g class="${c.anim('fade', 0.3 + i * 0.12)}">` +
        `<rect x=".5" y=".5" width="${TW - 1}" height="${h - 1}" rx="14" fill="${th.tile}" stroke="${th.border}"/>` +
        estadoSistema(c, th, 20, 36, b.it, 17) +
        (b.it.logo ? logo(b.it.logo, 20, 50, 34, th.text) : c.t(20, 70, clip(b.it.name, Math.floor((TW - 40) / (21 * CW))), { size: 21, weight: 700 })) +
        b.desc.map((l, k) => c.t(20, (b.it.logo ? 114 : 100) + k * 25, l, { size: 17, fill: th.muted })).join('') +
        c.t(20, h - 20, clip(b.it.stack.join(' · '), max), { size: 17, fill: th.accent }) +
        '</g></g>',
    );
    y += h + 14;
  });
  return c;
}

// ------------------------------------------------------------------ 4. estadísticas
// Métricas de contribuciones: cuentan también el trabajo en repos privados (sin nombrarlos),
// así que no dependen de cuántos repos públicos haya.
function metricas() {
  const t = data.totals;
  return [
    ['total', t.contributions ?? data.calendar.total],
    ['12 meses', data.calendar.total],
    ['días activos', data.calendar.days.filter((d) => d.count > 0).length],
    ['años', t.years ?? 1],
  ];
}

function tarjetaEstadisticas(th) {
  const c = new Card(th, 630, 380, 12);
  const S = th.squares;
  c.add(c.prompt(32, 64, 'git stats', 18));
  if (data.sample) c.muestra();
  const m = metricas();
  const maxLog = Math.log10(Math.max(...m.map((x) => x[1])) + 1) || 1;
  const bloques = (n) => (n <= 0 ? 0 : Math.max(1, Math.round((10 * Math.log10(n + 1)) / maxLog)));
  const ranura = (630 - 64) / m.length;
  const base = 300;
  const bh = 14;
  const sep = 4;
  m.forEach(([etq, n], k) => {
    const cx = 32 + ranura * (k + 0.5);
    const b = bloques(n);
    for (let i = 0; i < b; i++) {
      const y = base - (i + 1) * (bh + sep) + sep;
      c.add(`<rect x="${f2(cx - 30)}" y="${y}" width="60" height="${bh}" rx="3" fill="${S[1 + Math.floor((i * 4) / 10)]}" class="${c.anim('drop', 0.2 + k * 0.15 + i * 0.07)}"/>`);
    }
    const tope = base - b * (bh + sep);
    c.add(
      `<rect x="${f2(cx - 36)}" y="${base + 5}" width="72" height="2" rx="1" fill="${th.border}"/>`,
      c.t(cx, tope - 12, num(n), { size: 24, weight: 700, anchor: 'middle', cls: c.anim('fade', 0.4 + k * 0.15 + b * 0.07) }),
      c.t(cx, base + 34, etq, { size: 16, fill: th.muted, anchor: 'middle' }),
    );
  });
  c.add(c.t(32, 360, 'contribuciones · escala logarítmica · incluye privado', { size: 15, fill: th.muted }));
  return c;
}

// ------------------------------------------------------------------ 5. lenguajes
function porcentajes() {
  const top = config.languages?.top ?? 4;
  const l = data.languages ?? [];
  const total = l.reduce((s, x) => s + x.size, 0);
  if (!total) return [];
  const g = l.slice(0, top).map((x) => ({ ...x }));
  const resto = l.slice(top).reduce((s, x) => s + x.size, 0);
  if (resto) g.push({ name: 'Otros', size: resto });
  const crudo = g.map((x) => (x.size / total) * 100);
  const p = crudo.map(Math.floor);
  let falta = 100 - p.reduce((s, x) => s + x, 0);
  crudo
    .map((v, i) => [v - Math.floor(v), i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => falta-- > 0 && p[i]++);
  return g.map((x, i) => ({ name: x.name, pct: p[i] })).filter((x) => x.pct > 0);
}
const LENGUAJES = porcentajes();

function tarjetaLenguajes(th) {
  const c = new Card(th, 630, 380, 12);
  const S = th.squares;
  c.add(c.prompt(32, 64, 'git languages', 18));
  if (data.sample) c.muestra();
  const tonos = [S[4], S[3], S[2], S[1], th.muted];
  const dueño = [];
  LENGUAJES.forEach((l, i) => {
    for (let k = 0; k < l.pct; k++) dueño.push(l.name === 'Otros' ? th.muted : tonos[i]);
  });
  for (let k = 0; k < 100; k++) {
    const x = 32 + (k % 10) * 25;
    const y = 96 + Math.floor(k / 10) * 25;
    c.add(`<rect x="${x}" y="${y}" width="21" height="21" rx="4" fill="${dueño[k] ?? S[0]}" class="${c.anim('pop', 0.2 + k * 0.018)}"/>`);
  }
  if (!LENGUAJES.length) c.add(c.t(316, 130, 'sin datos todavía', { size: 16, fill: th.muted }));
  LENGUAJES.forEach((l, i) => {
    const y = 124 + i * 42;
    c.add(
      `<g class="${c.anim('fade', 0.4 + i * 0.15)}"><rect x="316" y="${y - 14}" width="16" height="16" rx="3" fill="${l.name === 'Otros' ? th.muted : tonos[i]}"/>` +
        c.t(344, y, l.name, { size: 17 }) +
        c.t(598, y, `${l.pct}%`, { size: 17, weight: 700, anchor: 'end' }) +
        '</g>',
    );
  });
  c.add(c.t(316, 324, 'cada cuadro = 1%', { size: 15, fill: th.muted }), c.t(316, 346, 'repos públicos', { size: 15, fill: th.muted }));
  return c;
}

// ------------------------------------------------------------------ 5b. días de la semana
// Sin repos públicos no hay lenguajes que contar: en su lugar, qué parte de mis contribuciones
// de los últimos 12 meses cae en cada día (lunes primero).
const NOMBRES_DIA = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const NOMBRES_DIA_LARGO = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
function porDia() {
  const s = Array(7).fill(0);
  for (const d of data.calendar.days) s[(new Date(d.date + 'T00:00:00Z').getUTCDay() + 6) % 7] += d.count;
  const total = s.reduce((a, b) => a + b, 0);
  if (!total) return [];
  const crudo = s.map((x) => (x / total) * 100);
  const p = crudo.map(Math.floor);
  let falta = 100 - p.reduce((a, b) => a + b, 0);
  crudo
    .map((v, i) => [v - Math.floor(v), i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => falta-- > 0 && p[i]++);
  return p;
}
const DIAS = porDia();
const DIA_FUERTE = DIAS.length ? DIAS.indexOf(Math.max(...DIAS)) : -1;
const llenosDia = (pct) => (pct <= 0 ? 0 : Math.max(1, Math.round((10 * pct) / Math.max(...DIAS))));

function tarjetaDias(th) {
  const c = new Card(th, 630, 380, 12);
  const S = th.squares;
  c.add(c.prompt(32, 64, 'git activity', 18));
  if (data.sample) c.muestra();
  const ranura = (630 - 64) / 7;
  const base = 300;
  const bh = 14;
  const sep = 4;
  DIAS.forEach((pct, k) => {
    const cx = 32 + ranura * (k + 0.5);
    const b = llenosDia(pct);
    for (let i = 0; i < 10; i++) {
      const y = base - (i + 1) * (bh + sep) + sep;
      const lleno = i < b;
      c.add(
        `<rect x="${f2(cx - 24)}" y="${y}" width="48" height="${bh}" rx="3" fill="${lleno ? S[1 + Math.floor((i * 4) / 10)] : S[0]}"${lleno ? ` class="${c.anim('drop', 0.2 + k * 0.12 + i * 0.06)}"` : ''}/>`,
      );
    }
    c.add(
      `<rect x="${f2(cx - 28)}" y="${base + 5}" width="56" height="2" rx="1" fill="${k === DIA_FUERTE ? th.accent : th.border}"/>`,
      c.t(cx, base - 10 * (bh + sep) - 12, `${pct}%`, { size: 18, weight: 700, anchor: 'middle', cls: c.anim('fade', 0.5 + k * 0.12) }),
      c.t(cx, base + 34, NOMBRES_DIA[k], { size: 16, fill: k === DIA_FUERTE ? th.accent : th.muted, anchor: 'middle' }),
    );
  });
  c.add(c.t(32, 360, `contribuciones por día · 12 meses · más fuerte: ${NOMBRES_DIA_LARGO[DIA_FUERTE] ?? '-'}`, { size: 15, fill: th.muted }));
  return c;
}

function diasMovil(th) {
  const c = new Card(th, 300, ALTO_PAR_MOVIL, 12);
  const S = th.squares;
  c.add(c.prompt(20, 44, 'git activity', 17));
  DIAS.forEach((pct, k) => {
    const y = 92 + k * 50;
    const fuerte = k === DIA_FUERTE;
    c.add(
      c.t(20, y, NOMBRES_DIA[k], { size: 17, fill: fuerte ? th.accent : th.muted, cls: c.anim('fade', 0.2 + k * 0.12) }),
      c.t(280, y, `${pct}%`, { size: 17, weight: 700, anchor: 'end', cls: c.anim('fade', 0.3 + k * 0.12) }),
    );
    for (let i = 0; i < 10; i++) {
      const lleno = i < llenosDia(pct);
      c.add(
        `<rect x="${20 + i * 26}" y="${y + 10}" width="22" height="12" rx="3" fill="${lleno ? S[1 + Math.floor((i * 4) / 10)] : S[0]}"${lleno ? ` class="${c.anim('pop', 0.3 + k * 0.12 + i * 0.05)}"` : ''}/>`,
      );
    }
  });
  c.add(c.t(20, 454, 'por día · 12 meses', { size: 16, fill: th.muted }));
  if (data.sample) c.muestra(20, ALTO_PAR_MOVIL - 52, 16);
  return c;
}

// ------------------------------------------------------------------ 6. racha
function tarjetaRacha(th) {
  const c = new Card(th, 1280, 340, 13);
  const S = th.squares;
  c.add(c.prompt(48, 64, 'git streak', 18));
  if (data.sample) c.muestra();
  const dias = data.calendar.days;
  const gx = 92;
  const gy = 120;
  const celda = 15;
  const lado = 12;
  const primerDia = new Date(dias[0].date + 'T00:00:00Z').getUTCDay();
  const pos = (i) => {
    const n = i + primerDia;
    return [gx + Math.floor(n / 7) * celda, gy + (n % 7) * celda];
  };
  [
    [1, 'lun'],
    [3, 'mié'],
    [5, 'vie'],
  ].forEach(([f, s]) => c.add(c.t(44, gy + f * celda + 11, s, { size: 15, fill: th.muted })));
  let mesAnt = -1;
  dias.forEach((d, i) => {
    const n = i + primerDia;
    if (n % 7 !== 0 && i !== 0) return;
    const mes = +d.date.slice(5, 7) - 1;
    const col = Math.floor(n / 7);
    if (mes !== mesAnt && col < 52 && +d.date.slice(8, 10) <= 7) {
      c.add(c.t(gx + col * celda, gy - 12, MESES[mes], { size: 15, fill: th.muted }));
      mesAnt = mes;
    }
  });
  dias.forEach((d, i) => {
    const [x, y] = pos(i);
    c.add(`<rect x="${x}" y="${y}" width="${lado}" height="${lado}" rx="2.5" fill="${S[d.level]}" class="${c.anim('pop', 0.1 + Math.floor((i + primerDia) / 7) * 0.02)}"/>`);
  });
  // La mejor racha se enciende un día a la vez.
  if (mejor.len > 0) {
    const paso = Math.min(0.12, 2.6 / mejor.len);
    for (let i = mejor.ini, k = 0; i <= mejor.fin; i++, k++) {
      const [x, y] = pos(i);
      c.add(`<rect x="${x}" y="${y}" width="${lado}" height="${lado}" rx="2.5" fill="${th.text}" class="${c.anim('pop', 1.4 + k * paso)}"/>`);
    }
  }
  const ly = gy + 7 * celda + 34;
  c.add(c.t(gx, ly, 'menos', { size: 15, fill: th.muted }));
  S.forEach((s, i) => c.add(`<rect x="${gx + 62 + i * 18}" y="${ly - 12}" width="14" height="14" rx="3" fill="${s}"/>`));
  c.add(
    c.t(gx + 62 + 5 * 18 + 6, ly, 'más', { size: 15, fill: th.muted }),
    `<rect x="${gx + 62 + 5 * 18 + 64}" y="${ly - 12}" width="14" height="14" rx="3" fill="${th.text}"/>`,
    c.t(gx + 62 + 5 * 18 + 86, ly, 'mejor racha', { size: 15, fill: th.muted }),
  );

  const rx = 940;
  const primero = dias[0].date;
  const ultimo = dias[dias.length - 1].date;
  const priv = data.totals?.privateContributions ?? 0;
  c.add(
    `<g class="${c.anim('fade', 0.5)}">` +
      c.t(rx, 110, 'contribuciones (12 meses)', { size: 15, fill: th.muted }) +
      c.t(rx, 154, num(data.calendar.total), { size: 42, weight: 700 }) +
      c.t(rx, 182, rango(primero, ultimo), { size: 15, fill: th.muted }) +
      (priv > 0 ? c.t(rx, 204, `${num(priv)} en repos privados`, { size: 15, fill: th.muted }) : '') +
      '</g>',
  );
  const bloque = (x, etq, r, color, d) =>
    `<g class="${c.anim('fade', d)}">` +
    c.t(x, 250, etq, { size: 15, fill: th.muted }) +
    c.ts(x, 284, [{ s: num(r.len), fill: color, weight: 700 }, { s: ` ${diasTxt(r.len)}`, fill: th.muted }], { size: 26 }) +
    c.t(x, 308, r.len ? rangoCorto(dias[r.ini].date, dias[r.fin].date) : 'sin racha', { size: 15, fill: th.muted }) +
    '</g>';
  c.add(bloque(rx, 'racha actual', actual, th.text, 0.7), bloque(rx + 160, 'mejor racha', mejor, th.accent, 0.9));
  return c;
}

// ------------------------------------------------------------------ 7. proyectos
function tarjetaProyectosTitulo(th) {
  const c = new Card(th, 1280, 130, 12);
  const n = config.projects.length;
  c.add(
    c.prompt(48, 54, 'ls ~/proyectos --public', 16),
    c.t(48, 96, 'Proyectos públicos', { size: 30, weight: 700, cls: c.anim('fade', 0.2) }),
    c.t(1232, 96, 'el trabajo para clientes vive en repos privados', { size: 16, fill: th.muted, anchor: 'end', cls: c.anim('fade', 0.4) }),
  );
  for (let i = 0; i < n; i++)
    c.add(`<rect x="${1232 - (n - i) * 22 + 6}" y="40" width="16" height="16" rx="3" fill="${th.squares[1 + (i % 4)]}" class="${c.anim('pop', 0.1 + i * 0.12)}"/>`);
  return c;
}

function infoProyecto(p) {
  const r = (data.repos ?? []).find((x) => x.name.toLowerCase() === p.repo.toLowerCase());
  return {
    nombre: p.repo,
    url: r?.url ?? `https://github.com/${config.username}/${p.repo}`,
    descripcion: p.description ?? r?.description ?? '',
    lenguaje: p.language ?? r?.language ?? '',
    estrellas: r?.stars ?? null,
    tags: (p.tags?.length ? p.tags : r?.topics ?? []).slice(0, 3),
  };
}

function tarjetaProyecto(th, p) {
  const c = new Card(th, 630, 220, 12);
  const S = th.squares;
  const info = infoProyecto(p);
  [0, 1, 2, 3].forEach((i) =>
    c.add(`<rect x="${32 + (i % 2) * 12}" y="${36 + Math.floor(i / 2) * 12}" width="9" height="9" rx="2" fill="${i === 3 ? th.accent : S[2 + (i % 2)]}" class="${c.anim('pop', 0.1 + i * 0.08)}"/>`),
  );
  const maxNombre = info.estrellas ? 34 : 40;
  c.add(c.t(66, 56, clip(info.nombre, maxNombre), { size: 22, weight: 700, cls: c.anim('fade', 0.3) }));
  if (info.estrellas)
    c.add(
      `<g class="${c.anim('fade', 0.4)}">${icono('star', 598 - textW(num(info.estrellas), 15) - 24, 41, 18, th.muted)}${c.t(598, 56, num(info.estrellas), { size: 15, fill: th.muted, anchor: 'end' })}</g>`,
    );
  const lineas = wrap(info.descripcion, Math.floor(566 / (17 * CW)), 3);
  c.add(`<g class="${c.anim('fade', 0.45)}">${lineas.map((l, i) => c.t(32, 98 + i * 25, l, { size: 17, fill: th.muted })).join('')}</g>`);
  let x = 32;
  let pie = '';
  if (info.lenguaje) {
    pie += `<rect x="32" y="177" width="14" height="14" rx="3" fill="${th.accent}"/>` + c.t(54, 190, info.lenguaje, { size: 15 });
    x = 54 + textW(info.lenguaje, 15) + 18;
  }
  info.tags.forEach((tag) => {
    const w = textW(tag, 15) + 20;
    if (x + w > 598) return;
    pie += `<rect x="${f2(x)}" y="170" width="${f2(w)}" height="28" rx="6" fill="${th.tile}" stroke="${th.border}"/>` + c.t(x + 10, 189.5, tag, { size: 15, fill: th.muted });
    x += w + 8;
  });
  c.add(`<g class="${c.anim('fade', 0.6)}">${pie}</g>`);
  return { c, info };
}

// ------------------------------------------------------------------ 8. enlaces
function tarjetaEnlace(th, l) {
  const c = new Card(th, 300, 96, 12);
  const max = Math.floor((300 - 74 - 12) / (13 * CW));
  c.add(
    `<g class="${c.anim('pop', 0.15)}">${icono(l.icon, 24, 33, 30, th.text)}</g>`,
    c.t(74, 46, l.label, { size: 20, weight: 700, cls: c.anim('fade', 0.3) }),
    c.t(74, 70, clip(l.handle ?? '', max), { size: 13, fill: th.muted, cls: c.anim('fade', 0.4) }),
  );
  return c;
}

// ------------------------------------------------------------------ 9. pie
function tarjetaPie(th) {
  const c = new Card(th, 1280, 220, 12);
  const S = th.squares;
  const cmd = 'git push origin main';
  c.add(c.t(48, 64, '$', { size: 18, weight: 700, fill: th.accent }));
  [...cmd].forEach((ch, i) => {
    if (ch !== ' ') c.add(c.t(48 + (i + 2) * 18 * CW, 64, ch, { size: 18, cls: c.anim('show', 0.2 + i * 0.05) }));
  });
  const n = 56;
  const t0 = 0.2 + cmd.length * 0.05 + 0.3;
  for (let i = 0; i < n; i++) {
    const x = 48 + i * 18;
    c.add(
      `<rect x="${x}" y="98" width="14" height="14" rx="3" fill="${S[0]}"/>`,
      `<rect x="${x}" y="98" width="14" height="14" rx="3" fill="${i < n - 6 ? S[3] : S[4]}" class="${c.anim('pop', t0 + i * 0.025)}"/>`,
    );
  }
  const t1 = t0 + n * 0.025 + 0.2;
  c.add(
    c.t(48 + n * 18 + 12, 110, '100%', { size: 16, weight: 700, cls: c.anim('fade', t1) }),
    c.t(48, 162, 'Everything up-to-date', { size: 18, cls: c.anim('fade', t1 + 0.3) }),
    c.t(1232, 162, data.sample ? 'datos de ejemplo' : `datos al ${fecha(data.fetchedAt.slice(0, 10))}`, { size: 16, fill: th.muted, anchor: 'end', cls: c.anim('fade', t1 + 0.4) }),
    c.t(48, 194, 'se vuelve a dibujar cada día con GitHub Actions', { size: 15, fill: th.muted, cls: c.anim('fade', t1 + 0.5) }),
  );
  return c;
}

// ------------------------------------------------------------------ versiones para celular
// En el celular la columna del README mide unos 360 px. Las tarjetas a lo ancho usan 640 px y las
// que van en pareja 300 px, con letras de 16 px o más, para que se lean a 9 o 10 px en el teléfono.

function sobreMiMovil(th) {
  const items = config.about;
  const tam = 18;
  const max = Math.floor((640 - 86 - 32) / (tam * CW));
  const lineas = items.map((it) => wrap(it.message, max, 2));
  const alto = lineas.map((l) => 30 + l.length * 26 + 24);
  const y0 = 112;
  const ys = [];
  let y = y0;
  for (const a of alto) ys.push(y), (y += a);
  const c = new Card(th, 640, y + 4, 12);
  c.add(c.prompt(32, 60, 'git log --graph', 18));
  const largo = ys[ys.length - 1] - y0;
  if (largo > 0) {
    const g = c.keyframes('kgrow', [
      [0, 'transform:scaleY(0)'],
      [0.3 + (items.length - 1) * 0.45, 'transform:scaleY(1)'],
      [c.P - 1.6, 'transform:scaleY(1)'],
      [c.P - 1.1, 'transform:scaleY(0)'],
      ['100%', 'transform:scaleY(0)'],
    ]);
    c.regla('.rama', `animation:${g} ${c.P}s linear infinite both;transform-box:fill-box;transform-origin:50% 0`);
    c.add(`<rect x="46.5" y="${y0}" width="3" height="${largo}" fill="${th.squares[2]}" class="rama"/>`);
  }
  items.forEach((it, i) => {
    const y = ys[i];
    const d = 0.3 + i * 0.45;
    c.add(`<rect x="40" y="${y - 8}" width="16" height="16" rx="3" fill="${i === 0 ? th.accent : th.squares[3]}" class="${c.anim('pop', d)}"/>`);
    if (i === 0) c.add(`<rect x="35.5" y="${y - 12.5}" width="25" height="25" rx="6" fill="none" stroke="${th.accent}" stroke-width="1.5" class="${c.anim('pop', d + 0.1)}"/>`);
    const hash = createHash('sha1').update(it.message).digest('hex').slice(0, 7);
    const cab = [{ s: hash + ' ', fill: th.accent, weight: 700 }];
    if (i === 0) cab.push({ s: '(', fill: th.muted }, { s: 'HEAD -> main', fill: th.accent, weight: 700 }, { s: ')', fill: th.muted });
    let cuerpo = c.ts(86, y + 6, cab, { size: 17 }) + c.t(608, y + 6, it.date, { size: 17, fill: th.muted, anchor: 'end' });
    lineas[i].forEach((l, k) => {
      const dos = l.indexOf(': ');
      const segs = k === 0 && dos > 0 && dos < 12 ? [{ s: l.slice(0, dos + 1), fill: th.muted }, { s: l.slice(dos + 1) }] : [{ s: l }];
      cuerpo += c.ts(86, y + 38 + k * 26, segs, { size: tam });
    });
    c.add(`<g class="${c.anim('fade', d + 0.1)}">${cuerpo}</g>`);
  });
  return c;
}

function stackMovil(th) {
  const items = config.stack.slice(0, 16);
  const porFila = 4;
  const hueco = 14;
  const T = (640 - 64 - hueco * (porFila - 1)) / porFila;
  const filas = Math.ceil(items.length / porFila);
  const y0 = 92;
  const c = new Card(th, 640, y0 + filas * T + (filas - 1) * hueco + 32, 12);
  c.add(c.prompt(32, 60, 'ls ~/stack', 18), c.t(608, 60, `${items.length} herramientas`, { size: 17, fill: th.muted, anchor: 'end' }));
  items.forEach((it, i) => {
    const x = 32 + (i % porFila) * (T + hueco);
    const y = y0 + Math.floor(i / porFila) * (T + hueco);
    c.add(
      `<g transform="translate(${f2(x)} ${f2(y)})"><g class="${c.anim('flip', 0.15 + i * 0.1)}">` +
        `<rect x=".5" y=".5" width="${f2(T - 1)}" height="${f2(T - 1)}" rx="14" fill="${th.tile}" stroke="${th.border}"/>` +
        icono(it.icon, T / 2 - 22, 26, 44, th.text) +
        c.t(T / 2, T - 22, it.name, { size: 17, anchor: 'middle' }) +
        '</g></g>',
    );
  });
  return c;
}

const ALTO_PAR_MOVIL = 520; // estadísticas y lenguajes van lado a lado: misma altura

function estadisticasMovil(th) {
  const c = new Card(th, 300, ALTO_PAR_MOVIL, 12);
  const S = th.squares;
  c.add(c.prompt(20, 44, 'git stats', 17));
  const m = metricas();
  const maxLog = Math.log10(Math.max(...m.map((x) => x[1])) + 1) || 1;
  const bloques = (n) => (n <= 0 ? 0 : Math.max(1, Math.round((10 * Math.log10(n + 1)) / maxLog)));
  m.forEach(([etq, n], k) => {
    const y = 100 + k * 84;
    c.add(
      c.t(20, y, etq, { size: 17, fill: th.muted, cls: c.anim('fade', 0.2 + k * 0.15) }),
      c.t(280, y, num(n), { size: 22, weight: 700, anchor: 'end', cls: c.anim('fade', 0.3 + k * 0.15) }),
    );
    for (let i = 0; i < 10; i++) {
      const lleno = i < bloques(n);
      c.add(
        `<rect x="${20 + i * 26}" y="${y + 14}" width="22" height="14" rx="3" fill="${lleno ? S[1 + Math.floor((i * 4) / 10)] : S[0]}"${lleno ? ` class="${c.anim('pop', 0.3 + k * 0.15 + i * 0.06)}"` : ''}/>`,
      );
    }
  });
  c.add(c.t(20, 430, 'contribuciones', { size: 16, fill: th.muted }), c.t(20, 454, 'escala logarítmica', { size: 16, fill: th.muted }));
  if (data.sample) c.muestra(20, ALTO_PAR_MOVIL - 52, 16);
  return c;
}

function lenguajesMovil(th) {
  const c = new Card(th, 300, ALTO_PAR_MOVIL, 12);
  const S = th.squares;
  c.add(c.prompt(20, 44, 'git languages', 17));
  const tonos = [S[4], S[3], S[2], S[1], th.muted];
  const dueño = [];
  LENGUAJES.forEach((l, i) => {
    for (let k = 0; k < l.pct; k++) dueño.push(l.name === 'Otros' ? th.muted : tonos[i]);
  });
  for (let k = 0; k < 100; k++)
    c.add(`<rect x="${20 + (k % 10) * 26}" y="${66 + Math.floor(k / 10) * 26}" width="22" height="22" rx="4" fill="${dueño[k] ?? S[0]}" class="${c.anim('pop', 0.2 + k * 0.018)}"/>`);
  if (!LENGUAJES.length) c.add(c.t(20, 352, 'sin datos todavía', { size: 16, fill: th.muted }));
  LENGUAJES.forEach((l, i) => {
    const y = 352 + i * 26;
    c.add(
      `<g class="${c.anim('fade', 0.4 + i * 0.15)}"><rect x="20" y="${y - 13}" width="15" height="15" rx="3" fill="${l.name === 'Otros' ? th.muted : tonos[i]}"/>` +
        c.t(44, y, clip(l.name, 15), { size: 16 }) +
        c.t(280, y, `${l.pct}%`, { size: 16, weight: 700, anchor: 'end' }) +
        '</g>',
    );
  });
  if (data.sample) c.muestra(20, ALTO_PAR_MOVIL - 52, 16);
  return c;
}

function rachaMovil(th) {
  const c = new Card(th, 640, 520, 13);
  const S = th.squares;
  c.add(c.prompt(32, 60, 'git streak', 18));
  if (data.sample) c.muestra(undefined, 34, 17);
  const dias = data.calendar.days;
  const gx = 32;
  const gy = 124;
  const celda = 11;
  const lado = 9;
  const primerDia = new Date(dias[0].date + 'T00:00:00Z').getUTCDay();
  const pos = (i) => {
    const n = i + primerDia;
    return [gx + Math.floor(n / 7) * celda, gy + (n % 7) * celda];
  };
  let mesAnt = -1;
  let ultimaEtq = -99;
  dias.forEach((d, i) => {
    const n = i + primerDia;
    if (n % 7 !== 0 && i !== 0) return;
    const mes = +d.date.slice(5, 7) - 1;
    const col = Math.floor(n / 7);
    // Una etiqueta cada dos meses para que no se monten.
    if (mes !== mesAnt && col < 51 && +d.date.slice(8, 10) <= 7) {
      if (col - ultimaEtq >= 7) {
        c.add(c.t(gx + col * celda, gy - 12, MESES[mes], { size: 17, fill: th.muted }));
        ultimaEtq = col;
      }
      mesAnt = mes;
    }
  });
  dias.forEach((d, i) => {
    const [x, y] = pos(i);
    c.add(`<rect x="${x}" y="${y}" width="${lado}" height="${lado}" rx="2" fill="${S[d.level]}" class="${c.anim('pop', 0.1 + Math.floor((i + primerDia) / 7) * 0.02)}"/>`);
  });
  if (mejor.len > 0) {
    const paso = Math.min(0.12, 2.6 / mejor.len);
    for (let i = mejor.ini, k = 0; i <= mejor.fin; i++, k++) {
      const [x, y] = pos(i);
      c.add(`<rect x="${x}" y="${y}" width="${lado}" height="${lado}" rx="2" fill="${th.text}" class="${c.anim('pop', 1.4 + k * paso)}"/>`);
    }
  }
  const ly = gy + 7 * celda + 34;
  c.add(c.t(gx, ly, 'menos', { size: 17, fill: th.muted }));
  S.forEach((s, i) => c.add(`<rect x="${gx + 64 + i * 18}" y="${ly - 13}" width="14" height="14" rx="3" fill="${s}"/>`));
  c.add(
    c.t(gx + 64 + 5 * 18 + 6, ly, 'más', { size: 17, fill: th.muted }),
    `<rect x="${gx + 64 + 5 * 18 + 64}" y="${ly - 13}" width="14" height="14" rx="3" fill="${th.text}"/>`,
    c.t(gx + 64 + 5 * 18 + 86, ly, 'mejor racha', { size: 17, fill: th.muted }),
  );
  const priv = data.totals?.privateContributions ?? 0;
  c.add(
    `<g class="${c.anim('fade', 0.5)}">` +
      c.t(32, 296, 'contribuciones (12 meses)', { size: 17, fill: th.muted }) +
      c.t(32, 342, num(data.calendar.total), { size: 42, weight: 700 }) +
      c.t(32, 372, rango(dias[0].date, dias[dias.length - 1].date), { size: 17, fill: th.muted }) +
      (priv > 0 ? c.t(608, 342, `${num(priv)} privadas`, { size: 17, fill: th.muted, anchor: 'end' }) : '') +
      '</g>',
  );
  const bloque = (x, etq, r, color, d) =>
    `<g class="${c.anim('fade', d)}">` +
    c.t(x, 428, etq, { size: 17, fill: th.muted }) +
    c.ts(x, 464, [{ s: num(r.len), fill: color, weight: 700 }, { s: ` ${diasTxt(r.len)}`, fill: th.muted }], { size: 28 }) +
    c.t(x, 492, r.len ? rangoCorto(dias[r.ini].date, dias[r.fin].date) : 'sin racha', { size: 17, fill: th.muted }) +
    '</g>';
  c.add(bloque(32, 'racha actual', actual, th.text, 0.7), bloque(336, 'mejor racha', mejor, th.accent, 0.9));
  return c;
}

function proyectosTituloMovil(th) {
  const c = new Card(th, 640, 168, 12);
  const n = config.projects.length;
  c.add(
    c.prompt(32, 52, 'ls ~/proyectos', 17),
    c.t(32, 100, 'Proyectos públicos', { size: 30, weight: 700, cls: c.anim('fade', 0.2) }),
    c.t(32, 136, 'el trabajo para clientes vive en repos privados', { size: 17, fill: th.muted, cls: c.anim('fade', 0.4) }),
  );
  for (let i = 0; i < n; i++)
    c.add(`<rect x="${608 - (n - i) * 22 + 6}" y="38" width="16" height="16" rx="3" fill="${th.squares[1 + (i % 4)]}" class="${c.anim('pop', 0.1 + i * 0.12)}"/>`);
  return c;
}

function proyectoMovil(th, p) {
  const c = new Card(th, 300, 300, 12);
  const S = th.squares;
  const info = infoProyecto(p);
  [0, 1, 2, 3].forEach((i) =>
    c.add(`<rect x="${20 + (i % 2) * 11}" y="${26 + Math.floor(i / 2) * 11}" width="8" height="8" rx="2" fill="${i === 3 ? th.accent : S[2 + (i % 2)]}" class="${c.anim('pop', 0.1 + i * 0.08)}"/>`),
  );
  c.add(c.t(50, 42, clip(info.nombre, Math.floor((300 - 50 - 14) / (17 * CW))), { size: 17, weight: 700, cls: c.anim('fade', 0.3) }));
  const lineas = wrap(info.descripcion, Math.floor((300 - 40) / (16 * CW)), 7);
  c.add(`<g class="${c.anim('fade', 0.45)}">${lineas.map((l, i) => c.t(20, 84 + i * 23, l, { size: 16, fill: th.muted })).join('')}</g>`);
  let pie = '';
  if (info.lenguaje) pie += `<rect x="20" y="259" width="14" height="14" rx="3" fill="${th.accent}"/>` + c.t(42, 272, clip(info.lenguaje, 13), { size: 16 });
  if (info.estrellas)
    pie += icono('star', 280 - textW(num(info.estrellas), 16) - 24, 256, 18, th.muted) + c.t(280, 272, num(info.estrellas), { size: 16, fill: th.muted, anchor: 'end' });
  c.add(`<g class="${c.anim('fade', 0.6)}">${pie}</g>`);
  return c;
}

function enlaceMovil(th, l) {
  const c = new Card(th, 200, 150, 12);
  c.add(
    `<g class="${c.anim('pop', 0.15)}">${icono(l.icon, 78, 28, 44, th.text)}</g>`,
    c.t(100, 118, clip(l.label, 11), { size: 22, weight: 700, anchor: 'middle', cls: c.anim('fade', 0.3) }),
  );
  return c;
}

function pieMovil(th) {
  const c = new Card(th, 640, 244, 12);
  const S = th.squares;
  const cmd = 'git push origin main';
  c.add(c.t(32, 60, '$', { size: 18, weight: 700, fill: th.accent }));
  [...cmd].forEach((ch, i) => {
    if (ch !== ' ') c.add(c.t(32 + (i + 2) * 18 * CW, 60, ch, { size: 18, cls: c.anim('show', 0.2 + i * 0.05) }));
  });
  const n = 29;
  const t0 = 0.2 + cmd.length * 0.05 + 0.3;
  for (let i = 0; i < n; i++) {
    const x = 32 + i * 20;
    c.add(
      `<rect x="${x}" y="88" width="16" height="16" rx="3" fill="${S[0]}"/>`,
      `<rect x="${x}" y="88" width="16" height="16" rx="3" fill="${i < n - 4 ? S[3] : S[4]}" class="${c.anim('pop', t0 + i * 0.045)}"/>`,
    );
  }
  const t1 = t0 + n * 0.045 + 0.2;
  c.add(
    c.t(32, 150, 'Everything up-to-date', { size: 18, cls: c.anim('fade', t1 + 0.3) }),
    c.t(608, 150, '100%', { size: 18, weight: 700, anchor: 'end', cls: c.anim('fade', t1) }),
    c.t(32, 186, data.sample ? 'datos de ejemplo' : `datos al ${fecha(data.fetchedAt.slice(0, 10))}`, { size: 17, fill: th.muted, cls: c.anim('fade', t1 + 0.4) }),
    c.t(32, 214, 'se dibuja de nuevo cada día', { size: 17, fill: th.muted, cls: c.anim('fade', t1 + 0.5) }),
  );
  return c;
}

// ------------------------------------------------------------------ textos alternativos
const t = data.totals;
const marca = data.sample ? ' (datos de ejemplo)' : '';
const ALT = {
  header: `${config.fullName}, ${config.role} en ${config.location}. Retrato hecho de cuadritos azules junto a su nombre encendido sobre una gráfica de contribuciones.`,
  about: `git log de mi historia, del más nuevo al más viejo: ${config.about.map((a) => `${a.message} (${a.date})`).join('; ')}.`,
  stack: `Mi stack: ${config.stack.map((s) => s.name).join(', ')}.`,
  work: `${config.work?.title ?? 'Sistemas'} (${config.work?.note ?? ''}): ${(config.work?.items ?? []).map((w) => `${w.name}, ${w.status}: ${w.description} Stack: ${w.stack.join(', ')}.`).join(' ')}`,
  stats: `Contribuciones en GitHub${marca}, incluido el trabajo en repos privados: ${metricas().map(([e, n]) => `${e} ${num(n)}`).join(', ')}.`,
  activity: DIAS.length
    ? `Contribuciones por día de la semana en los últimos 12 meses${marca}: ${DIAS.map((p, k) => `${NOMBRES_DIA_LARGO[k]} ${p}%`).join(', ')}.`
    : 'Contribuciones por día de la semana: todavía sin datos.',
  languages: LENGUAJES.length
    ? `Lenguajes en mis repos públicos${marca}: ${LENGUAJES.map((l) => `${l.name} ${l.pct}%`).join(', ')}.`
    : 'Lenguajes en mis repos públicos: todavía sin datos.',
  streak: `Gráfica de contribuciones del último año${marca}: ${num(data.calendar.total)} contribuciones, racha actual de ${actual.len} ${diasTxt(actual.len)} y mejor racha de ${mejor.len} ${diasTxt(mejor.len)}${mejor.len ? ` (${rango(data.calendar.days[mejor.ini].date, data.calendar.days[mejor.fin].date)})` : ''}.`,
  projects: `Proyectos públicos: ${config.projects.length} repositorios. El trabajo para clientes vive en repos privados.`,
  footer: 'git push origin main, barra de progreso al 100% y "Everything up-to-date".',
};

// ------------------------------------------------------------------ salida
await mkdir(CARDS, { recursive: true });
for (const f of await readdir(CARDS)) if (f.endsWith('.svg')) await unlink(path.join(CARDS, f));

const escritos = [];
// Cada tarjeta sale cuatro veces: escritorio y celular (-m), en claro y en oscuro.
async function guardar(id, hacer, hacerMovil, titulo, alt) {
  for (const modo of ['light', 'dark']) {
    const th = config.theme[modo];
    for (const [sufijo, fn] of [['', hacer], ['-m', hacerMovil]]) {
      const c = fn(th);
      await writeFile(path.join(CARDS, `${id}${sufijo}-${modo}.svg`), await (c.c ?? c).svg(titulo, alt));
    }
  }
  escritos.push(id);
}

await guardar('header', (th) => tarjetaEncabezado(th), (th) => tarjetaEncabezado(th, true), config.fullName, ALT.header);
await guardar('about', tarjetaSobreMi, sobreMiMovil, 'Sobre mí', ALT.about);
await guardar('stack', tarjetaStack, stackMovil, 'Stack', ALT.stack);
if (config.work?.items?.length) await guardar('work', tarjetaTrabajo, trabajoMovil, config.work.title, ALT.work);
await guardar('stats', tarjetaEstadisticas, estadisticasMovil, 'Estadísticas', ALT.stats);
// Con repos públicos se muestran sus lenguajes; sin ellos, los días de la semana.
const PAR = LENGUAJES.length ? { id: 'languages', alt: ALT.languages } : { id: 'activity', alt: ALT.activity };
if (LENGUAJES.length) await guardar('languages', tarjetaLenguajes, lenguajesMovil, 'Lenguajes', ALT.languages);
else await guardar('activity', tarjetaDias, diasMovil, 'Días de la semana', ALT.activity);
await guardar('streak', tarjetaRacha, rachaMovil, 'Racha', ALT.streak);
if (config.projects.length) await guardar('projects', tarjetaProyectosTitulo, proyectosTituloMovil, 'Proyectos', ALT.projects);
const proyectos = [];
for (const [i, p] of config.projects.entries()) {
  const info = infoProyecto(p);
  const alt = `${info.nombre}: ${info.descripcion}${info.lenguaje ? ` Lenguaje: ${info.lenguaje}.` : ''}${info.tags.length ? ` Etiquetas: ${info.tags.join(', ')}.` : ''}`;
  await guardar(`project-${i + 1}`, (th) => tarjetaProyecto(th, p), (th) => proyectoMovil(th, p), info.nombre, alt);
  proyectos.push({ id: `project-${i + 1}`, url: info.url, alt });
}
const enlaces = [];
for (const [i, l] of config.links.entries()) {
  const alt = `${l.label}: ${l.handle ?? l.url}`;
  await guardar(`link-${i + 1}`, (th) => tarjetaEnlace(th, l), (th) => enlaceMovil(th, l), l.label, alt);
  enlaces.push({ id: `link-${i + 1}`, url: l.url, alt });
}
await guardar('footer', tarjetaPie, pieMovil, 'git push origin main', ALT.footer);

// ------------------------------------------------------------------ README.md
// El navegador usa la primera fuente que coincide: celular oscuro, celular claro, escritorio oscuro y,
// si nada coincide, la imagen de escritorio clara.
const MOVIL = '(max-width: 600px)';
const img = (id, ancho, alt) =>
  '<picture>' +
  `<source media="${MOVIL} and (prefers-color-scheme: dark)" srcset="profile/cards/${id}-m-dark.svg" />` +
  `<source media="${MOVIL}" srcset="profile/cards/${id}-m-light.svg" />` +
  `<source media="(prefers-color-scheme: dark)" srcset="profile/cards/${id}-dark.svg" />` +
  `<img src="profile/cards/${id}-light.svg" width="${ancho}" alt="${esc(alt)}" />` +
  '</picture>';
const enlace = (url, contenido) => `<a href="${esc(url)}">${contenido}</a>`;
const centro = (...l) => `<p align="center">\n  ${l.join('\n  ')}\n</p>\n`;
const pares = [];
for (let i = 0; i < proyectos.length; i += 2)
  pares.push(centro(...proyectos.slice(i, i + 2).map((p) => enlace(p.url, img(p.id, '49%', p.alt)))));
const anchoEnlace = enlaces.length >= 4 ? '23%' : `${Math.floor(96 / Math.max(1, enlaces.length))}%`;

const readme = `<!--
  Este README lo escribe profile/render.mjs. Para cambiar textos, stack, proyectos o enlaces
  edita profile/config.json. GitHub Actions vuelve a leer mis datos y dibujar las tarjetas
  cada día (.github/workflows/profile-cards.yml).
-->

${centro(img('header', '100%', ALT.header))}
${centro(img('about', '100%', ALT.about))}
${centro(img('stack', '100%', ALT.stack))}
${config.work?.items?.length ? centro(img('work', '100%', ALT.work)) : ''}
${centro(img('stats', '49%', ALT.stats), img(PAR.id, '49%', PAR.alt))}
${centro(img('streak', '100%', ALT.streak))}
${config.projects.length ? centro(img('projects', '100%', ALT.projects)) : ''}
${pares.join('\n')}
${centro(...enlaces.map((l) => enlace(l.url, img(l.id, anchoEnlace, l.alt))))}
${centro(img('footer', '100%', ALT.footer))}
<details>
<summary><b>Read it in English</b></summary>
<br />

${config.english}

</details>
`;
await writeFile(path.join(ROOT, 'README.md'), readme);
console.log(`Listo: ${escritos.length * 4} tarjetas en profile/cards/ y README.md${data.sample ? ' (datos de ejemplo)' : ''}.`);
