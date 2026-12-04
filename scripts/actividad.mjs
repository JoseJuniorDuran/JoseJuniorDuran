// Genera assets/actividad.svg con datos reales de GitHub.
// Lo ejecuta cada día .github/workflows/actividad.yml (necesita GITHUB_TOKEN).
// Usa las mismas fuentes que el resto de imágenes (scripts/fuentes.css, lo crea generar_imagenes.py).
// Si el flujo dejó la serpiente de Platane/snk en .snk/serpiente.svg, también arma assets/serpiente.svg.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const USUARIO = process.env.GH_USER || 'JoseJuniorDuran';

const CONSULTA = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, first: 100) { totalCount nodes { stargazerCount } }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

async function datos() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('Falta GITHUB_TOKEN');
  const r = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'perfil-actividad' },
    body: JSON.stringify({ query: CONSULTA, variables: { login: USUARIO } }),
  });
  const j = await r.json();
  if (!r.ok || j.errors || !j.data?.user) throw new Error(JSON.stringify(j.errors ?? j));
  return j.data.user;
}

export function rachas(dias) {
  let mejor = 0;
  let seguidos = 0;
  for (const d of dias) {
    seguidos = d.contributionCount > 0 ? seguidos + 1 : 0;
    mejor = Math.max(mejor, seguidos);
  }
  let actual = 0;
  let i = dias.length - 1;
  if (i >= 0 && dias[i].contributionCount === 0) i--; // hoy todavía puede estar en cero
  for (; i >= 0 && dias[i].contributionCount > 0; i--) actual++;
  return { actual, mejor };
}

const BLANCO = '#F5F8FF';
const CUERPO = '#AEBAD3';
const TENUE = '#7584A3';
const ACENTO = '#8EC5FF';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const NIVEL = {
  NONE: ['#FFFFFF', '.06'],
  FIRST_QUARTILE: ['#1E4FA8', '1'],
  SECOND_QUARTILE: ['#2F6FE0', '1'],
  THIRD_QUARTILE: ['#4F9BFF', '1'],
  FOURTH_QUARTILE: ['#8EC5FF', '1'],
};
const fmt = (n) => n.toLocaleString('es-DO');
const diasTxt = (n) => (n === 1 ? 'día' : 'días');

export function render(u, hoy = new Date()) {
  const cal = u.contributionsCollection.contributionCalendar;
  const dias = cal.weeks.flatMap((s) => s.contributionDays);
  const { actual, mejor } = rachas(dias);
  const W = 1000;
  const H = 504;
  const P = 56;
  const b = [];

  b.push(
    `<text x="${P}" y="104" font-size="50"><tspan class="h" font-weight="800" fill="${BLANCO}" letter-spacing="-1.1">Mi </tspan>` +
      `<tspan class="s" font-weight="400" fill="${ACENTO}" font-size="58">actividad</tspan></text>`,
  );

  const stats = [
    [fmt(cal.totalContributions), '', 'Contribuciones (12 meses)'],
    [fmt(actual), diasTxt(actual), 'Racha actual'],
    [fmt(mejor), diasTxt(mejor), 'Mejor racha'],
    [fmt(u.repositories.totalCount), '', 'Repositorios públicos'],
  ];
  const cw = (W - 2 * P - 3 * 16) / 4;
  stats.forEach(([num, unidad, etiqueta], i) => {
    const x = P + i * (cw + 16);
    b.push(`<rect x="${x}" y="140" width="${cw}" height="112" rx="18" fill="#fff" fill-opacity=".045" stroke="#fff" stroke-opacity=".1"/>`);
    b.push(
      `<text x="${x + 24}" y="197" font-size="40"><tspan class="h" font-weight="800" fill="${BLANCO}" letter-spacing="-0.9">${num}</tspan>` +
        (unidad ? `<tspan font-size="16" font-weight="500" fill="${CUERPO}"> ${unidad}</tspan>` : '') +
        `</text>`,
    );
    b.push(`<text x="${x + 24}" y="227" font-size="14" font-weight="500" fill="${CUERPO}">${etiqueta}</text>`);
  });

  // mapa de calor
  const x0 = P + 36;
  const y0 = 310;
  const paso = 16;
  const etiquetas = [];
  cal.weeks.forEach((sem, w) => {
    const primero = sem.contributionDays[0];
    if (!primero) return;
    const mes = Number(primero.date.slice(5, 7)) - 1;
    if (etiquetas.at(-1)?.mes !== mes) etiquetas.push({ w, mes });
  });
  etiquetas
    .filter((e, i) => (etiquetas[i + 1]?.w ?? Infinity) - e.w >= 3) // si dos chocan, gana la más reciente
    .forEach(({ w, mes }) => {
      b.push(`<text x="${x0 + w * paso}" y="${y0 - 12}" font-size="12" font-weight="500" fill="${TENUE}">${MESES[mes]}</text>`);
    });
  cal.weeks.forEach((sem, w) => {
    for (const d of sem.contributionDays) {
      const fila = new Date(`${d.date}T12:00:00Z`).getUTCDay();
      const [color, op] = NIVEL[d.contributionLevel] ?? NIVEL.NONE;
      b.push(`<rect x="${x0 + w * paso}" y="${y0 + fila * paso}" width="13" height="13" rx="3.5" fill="${color}" fill-opacity="${op}"/>`);
    }
  });
  [['lun', 1], ['mié', 3], ['vie', 5]].forEach(([d, f]) => {
    b.push(`<text x="${P}" y="${y0 + f * paso + 10.5}" font-size="12" font-weight="500" fill="${TENUE}">${d}</text>`);
  });

  const fecha = fechaRD(hoy);
  b.push(`<path d="M${P} ${H - 62}h${W - 2 * P}" stroke="#fff" stroke-opacity=".08"/>`);
  b.push(`<text x="${P}" y="${H - 32}" font-size="13" fill="${TENUE}">Actualizado el ${fecha} · se genera solo cada día</text>`);
  const lx = W - P - 5 * paso - 34;
  b.push(`<text x="${lx - 10}" y="${H - 32}" font-size="13" fill="${TENUE}" text-anchor="end">Menos</text>`);
  Object.values(NIVEL).forEach(([color, op], i) => {
    b.push(`<rect x="${lx + i * paso}" y="${H - 43}" width="13" height="13" rx="3.5" fill="${color}" fill-opacity="${op}"/>`);
  });
  b.push(`<text x="${lx + 5 * paso + 7}" y="${H - 32}" font-size="13" fill="${TENUE}">Más</text>`);

  return marco(W, H, 24, b, tituloAlt(u, actual, mejor, fecha), [
    ['o1', 900, 60, 360, 'ob'],
    ['o2', 80, H, 320, 'oc'],
  ]);
}

// Versión para celular: 480 px, cifras en 2 x 2 y las últimas 25 semanas
export function renderMovil(u, hoy = new Date()) {
  const cal = u.contributionsCollection.contributionCalendar;
  const dias = cal.weeks.flatMap((s) => s.contributionDays);
  const { actual, mejor } = rachas(dias);
  const W = 480;
  const P = 28;
  const b = [];
  b.push(
    `<text x="${P}" y="74" font-size="38"><tspan class="h" font-weight="800" fill="${BLANCO}" letter-spacing="-0.8">Mi </tspan>` +
      `<tspan class="s" font-weight="400" fill="${ACENTO}" font-size="44">actividad</tspan></text>`,
  );
  const stats = [
    [fmt(cal.totalContributions), '', 'Contribuciones (12 meses)'],
    [fmt(actual), diasTxt(actual), 'Racha actual'],
    [fmt(mejor), diasTxt(mejor), 'Mejor racha'],
    [fmt(u.repositories.totalCount), '', 'Repos públicos'],
  ];
  const cw = (W - 2 * P - 12) / 2;
  stats.forEach(([num, unidad, etiqueta], i) => {
    const x = P + (i % 2) * (cw + 12);
    const y = 100 + Math.floor(i / 2) * (92 + 12);
    b.push(`<rect x="${x}" y="${y}" width="${cw}" height="92" rx="16" fill="#fff" fill-opacity=".045" stroke="#fff" stroke-opacity=".1"/>`);
    b.push(
      `<text x="${x + 18}" y="${y + 46}" font-size="32"><tspan class="h" font-weight="800" fill="${BLANCO}" letter-spacing="-0.7">${num}</tspan>` +
        (unidad ? `<tspan font-size="14" font-weight="500" fill="${CUERPO}"> ${unidad}</tspan>` : '') +
        `</text>`,
    );
    b.push(`<text x="${x + 18}" y="${y + 72}" font-size="13" font-weight="500" fill="${CUERPO}">${etiqueta}</text>`);
  });

  const semanas = cal.weeks.slice(-25);
  const x0 = P + 32;
  const y0 = 346;
  const paso = 15;
  const etiquetas = [];
  semanas.forEach((sem, w) => {
    const primero = sem.contributionDays[0];
    if (!primero) return;
    const mes = Number(primero.date.slice(5, 7)) - 1;
    if (etiquetas.at(-1)?.mes !== mes) etiquetas.push({ w, mes });
  });
  etiquetas
    .filter((e, i) => (etiquetas[i + 1]?.w ?? Infinity) - e.w >= 3)
    .forEach(({ w, mes }) => {
      b.push(`<text x="${x0 + w * paso}" y="${y0 - 11}" font-size="11.5" font-weight="500" fill="${TENUE}">${MESES[mes]}</text>`);
    });
  semanas.forEach((sem, w) => {
    for (const d of sem.contributionDays) {
      const fila = new Date(`${d.date}T12:00:00Z`).getUTCDay();
      const [color, op] = NIVEL[d.contributionLevel] ?? NIVEL.NONE;
      b.push(`<rect x="${x0 + w * paso}" y="${y0 + fila * paso}" width="12" height="12" rx="3" fill="${color}" fill-opacity="${op}"/>`);
    }
  });
  [['lun', 1], ['mié', 3], ['vie', 5]].forEach(([d, f]) => {
    b.push(`<text x="${P}" y="${y0 + f * paso + 10}" font-size="11.5" font-weight="500" fill="${TENUE}">${d}</text>`);
  });
  const fecha = fechaRD(hoy);
  const H = y0 + 7 * paso + 84;
  b.push(`<path d="M${P} ${H - 54}h${W - 2 * P}" stroke="#fff" stroke-opacity=".08"/>`);
  b.push(`<text x="${P}" y="${H - 26}" font-size="12" fill="${TENUE}">Actualizado el ${fecha}</text>`);
  const lx = W - P - 5 * 14 - 26;
  b.push(`<text x="${lx - 8}" y="${H - 26}" font-size="12" fill="${TENUE}" text-anchor="end">Menos</text>`);
  Object.values(NIVEL).forEach(([color, op], i) => {
    b.push(`<rect x="${lx + i * 14}" y="${H - 36}" width="11" height="11" rx="3" fill="${color}" fill-opacity="${op}"/>`);
  });
  b.push(`<text x="${lx + 5 * 14 + 5}" y="${H - 26}" font-size="12" fill="${TENUE}">Más</text>`);
  return marco(W, H, 20, b, tituloAlt(u, actual, mejor, fecha), [
    ['o1', 430, 40, 260, 'ob'],
    ['o2', 40, H, 240, 'oc'],
  ]);
}

// Serpiente: toma el SVG que dibuja Platane/snk y lo mete en una tarjeta igual a las demás.
// snk usa clases cortas (.c, .s, .u…) y la .s choca con nuestra serif, así que a todas sus
// clases y animaciones se les pone el prefijo "k" antes de anidarlo.
export function aislarSerpiente(raw) {
  const vb = raw.match(/viewBox="([^"]+)"/)?.[1];
  const css = raw.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  const ini = raw.indexOf('</style>');
  const fin = raw.lastIndexOf('</svg>');
  if (!vb || !css || ini < 0 || fin < ini) throw new Error('el SVG de snk no tiene el formato esperado');
  const estilo = css
    .replace(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
    .replace(/\.([a-z][a-z0-9]*)/gi, '.k$1')
    .replace(/@keyframes\s+([a-z][a-z0-9]*)/gi, '@keyframes k$1')
    .replace(/animation-name:\s*([a-z][a-z0-9]*)/gi, 'animation-name:k$1');
  const cuerpo = raw
    .slice(ini + '</style>'.length, fin)
    .replace(/class="([^"]*)"/g, (_, c) => `class="${c.trim().split(/\s+/).map((t) => `k${t}`).join(' ')}"`);
  const caja = vb.trim().split(/[\s,]+/).map(Number);
  if (caja.length !== 4 || caja.some(Number.isNaN)) throw new Error(`viewBox raro: ${vb}`);
  return { caja, estilo, cuerpo };
}

export function renderSerpiente(raw, movil = false) {
  const { caja, estilo, cuerpo } = aislarSerpiente(raw);
  const [vx, vy, vw, vh] = caja;
  const W = movil ? 480 : 1000;
  const P = movil ? 28 : 56;
  // La cuadrícula de snk empieza en x = 0 y mide vw - 32 (deja 16 de margen a cada lado para la serpiente)
  const escala = (W - 2 * P) / (vw - 2 * 16);
  const x = P + vx * escala;
  const y = movil ? 12 : 22;
  const ancho = vw * escala;
  const alto = vh * escala;
  const r = (n) => Math.round(n * 10) / 10;
  const b = [
    '<!-- Serpiente dibujada con https://github.com/Platane/snk (MIT) -->',
    `<svg x="${r(x)}" y="${y}" width="${r(ancho)}" height="${r(alto)}" viewBox="${caja.join(' ')}"><style>${estilo}</style>${cuerpo}</svg>`,
  ];
  const linea = r(y + alto + (movil ? 12 : 18));
  const H = Math.round(linea + (movil ? 46 : 56));
  const base = H - (movil ? 22 : 26);
  b.push(`<path d="M${P} ${linea}h${W - 2 * P}" stroke="#fff" stroke-opacity=".08"/>`);
  b.push(`<text x="${P}" y="${base}" font-size="${movil ? 12 : 13}" fill="${TENUE}">La serpiente se come mi último año de contribuciones</text>`);
  if (!movil) b.push(`<text x="${W - P}" y="${base}" font-size="13" fill="${TENUE}" text-anchor="end">Se actualiza sola cada día</text>`);
  const alt =
    'Animación: una serpiente recorre mi gráfica de contribuciones de GitHub del último año y se come cada día con código. ' +
    'Se actualiza sola cada día.';
  const orbes = movil
    ? [['o1', 430, 10, 200, 'ob'], ['o2', 40, H, 180, 'oc']]
    : [['o1', 880, 10, 320, 'ob'], ['o2', 90, H, 280, 'oc']];
  return marco(W, H, movil ? 20 : 24, b, alt, orbes, true);
}

function fechaRD(hoy) {
  return new Intl.DateTimeFormat('es-DO', {
    timeZone: 'America/Santo_Domingo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(hoy);
}

function tituloAlt(u, actual, mejor, fecha) {
  const cal = u.contributionsCollection.contributionCalendar;
  return (
    `Mi actividad en GitHub: ${fmt(cal.totalContributions)} contribuciones en los últimos 12 meses, ` +
    `racha actual de ${actual} ${diasTxt(actual)}, mejor racha de ${mejor} ${diasTxt(mejor)}, ` +
    `${u.repositories.totalCount} repositorios públicos. Actualizado el ${fecha}.`
  );
}

function marco(W, H, rx, b, titulo, orbes, soloSans = false) {
  let fuentes = readFileSync(join(RAIZ, 'scripts', 'fuentes.css'), 'utf8').trim();
  if (soloSans) fuentes = (fuentes.match(/@font-face\{[^}]*font-family:JDSans[^}]*\}/) ?? [''])[0]; // la serpiente solo usa la sans
  const circulos = orbes.map(([c, x, y, r, g]) => `<circle class="${c}" cx="${x}" cy="${y}" r="${r}" fill="url(#${g})"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="ti">
<title id="ti">${titulo}</title>
<style>${fuentes}text{font-family:JDSans,'Segoe UI',system-ui,sans-serif}.h{font-family:JDHead,'Segoe UI',system-ui,sans-serif}.s{font-family:JDSerif,Georgia,serif}.o1{animation:o1 18s ease-in-out infinite alternate}.o2{animation:o2 22s ease-in-out infinite alternate}@keyframes o1{to{transform:translate(-90px,50px)}}@keyframes o2{to{transform:translate(80px,-40px)}}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A1024"/><stop offset="1" stop-color="#0C1839"/></linearGradient>
<radialGradient id="ob"><stop offset="0" stop-color="#2563EB" stop-opacity=".5"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></radialGradient>
<radialGradient id="oc"><stop offset="0" stop-color="#0EA5E9" stop-opacity=".26"/><stop offset="1" stop-color="#0EA5E9" stop-opacity="0"/></radialGradient>
<linearGradient id="bd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></linearGradient>
<pattern id="rj" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity=".04"/></pattern>
<radialGradient id="fd" cx=".85" cy="0" r="1"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
<mask id="mr"><rect width="${W}" height="${H}" fill="url(#fd)"/></mask>
<clipPath id="cl"><rect width="${W}" height="${H}" rx="${rx}"/></clipPath>
</defs>
<g clip-path="url(#cl)"><rect width="${W}" height="${H}" fill="url(#bg)"/>${circulos}<rect width="${W}" height="${H}" fill="url(#rj)" mask="url(#mr)"/></g>
${b.join('\n')}
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="${rx - 0.5}" fill="none" stroke="url(#bd)"/>
</svg>
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const u = await datos();
  writeFileSync(join(RAIZ, 'assets', 'actividad.svg'), render(u));
  mkdirSync(join(RAIZ, 'assets', 'movil'), { recursive: true });
  writeFileSync(join(RAIZ, 'assets', 'movil', 'actividad.svg'), renderMovil(u));
  console.log('assets/actividad.svg y assets/movil/actividad.svg actualizados');

  const snk = join(RAIZ, '.snk', 'serpiente.svg');
  if (existsSync(snk)) {
    try {
      const raw = readFileSync(snk, 'utf8');
      writeFileSync(join(RAIZ, 'assets', 'serpiente.svg'), renderSerpiente(raw));
      writeFileSync(join(RAIZ, 'assets', 'movil', 'serpiente.svg'), renderSerpiente(raw, true));
      console.log('assets/serpiente.svg y assets/movil/serpiente.svg actualizados');
    } catch (e) {
      console.warn(`No se pudo armar la serpiente (se queda la de ayer): ${e.message}`);
    }
  } else {
    console.warn('No hay .snk/serpiente.svg: la serpiente se queda como estaba');
  }
}
