// Genera assets/actividad.svg con datos reales de GitHub.
// Lo ejecuta cada día .github/workflows/actividad.yml (necesita GITHUB_TOKEN).
import { readFileSync, writeFileSync } from 'node:fs';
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

const BLANCO = '#F4F7FF';
const CUERPO = '#A9B5CE';
const TENUE = '#6B7896';
const CIAN = '#2DD4EF';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const NIVEL = {
  NONE: ['#FFFFFF', '.06'],
  FIRST_QUARTILE: ['#1E4FA8', '1'],
  SECOND_QUARTILE: ['#2F6FE0', '1'],
  THIRD_QUARTILE: ['#4F9BFF', '1'],
  FOURTH_QUARTILE: ['#3DDCF2', '1'],
};
const fmt = (n) => n.toLocaleString('es-DO');
const dias_txt = (n) => (n === 1 ? 'día' : 'días');

export function render(u, hoy = new Date()) {
  const cal = u.contributionsCollection.contributionCalendar;
  const dias = cal.weeks.flatMap((s) => s.contributionDays);
  const { actual, mejor } = rachas(dias);
  const W = 1000;
  const H = 548;
  const P = 56;
  const b = [];

  b.push(`<rect x="${P}" y="87" width="20" height="2" rx="1" fill="url(#tg)"/>`);
  b.push(`<text class="m" x="${P + 30}" y="92" font-size="12.5" font-weight="500" fill="${CIAN}" letter-spacing="2.2">04 / ACTIVIDAD</text>`);
  b.push(`<text x="${P}" y="150" font-size="46" font-weight="700" fill="${BLANCO}" letter-spacing="-1.4">En GitHub</text>`);

  const stats = [
    [fmt(cal.totalContributions), '', 'Contribuciones (12 meses)'],
    [fmt(actual), dias_txt(actual), 'Racha actual'],
    [fmt(mejor), dias_txt(mejor), 'Mejor racha'],
    [fmt(u.repositories.totalCount), '', 'Repositorios públicos'],
  ];
  const cw = (W - 2 * P - 3 * 16) / 4;
  stats.forEach(([num, unidad, etiqueta], i) => {
    const x = P + i * (cw + 16);
    b.push(`<rect x="${x}" y="186" width="${cw}" height="112" rx="16" fill="#fff" fill-opacity=".04" stroke="#fff" stroke-opacity=".09"/>`);
    b.push(
      `<text x="${x + 24}" y="242" font-size="38" font-weight="700" letter-spacing="-1" fill="${i === 0 ? 'url(#tg)' : BLANCO}">${num}` +
        (unidad ? `<tspan font-size="16" font-weight="500" fill="${CUERPO}" letter-spacing="0"> ${unidad}</tspan>` : '') +
        `</text>`,
    );
    b.push(`<text x="${x + 24}" y="272" font-size="14" font-weight="400" fill="${CUERPO}">${etiqueta}</text>`);
  });

  // mapa de calor
  const x0 = P + 34;
  const y0 = 362;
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
      b.push(`<text class="m" x="${x0 + w * paso}" y="${y0 - 12}" font-size="11" fill="${TENUE}">${MESES[mes]}</text>`);
    });
  cal.weeks.forEach((sem, w) => {
    for (const d of sem.contributionDays) {
      const fila = new Date(`${d.date}T12:00:00Z`).getUTCDay();
      const [color, op] = NIVEL[d.contributionLevel] ?? NIVEL.NONE;
      b.push(`<rect x="${x0 + w * paso}" y="${y0 + fila * paso}" width="13" height="13" rx="3" fill="${color}" fill-opacity="${op}"/>`);
    }
  });
  [['lun', 1], ['mié', 3], ['vie', 5]].forEach(([d, f]) => {
    b.push(`<text class="m" x="${P}" y="${y0 + f * paso + 10.5}" font-size="11" fill="${TENUE}">${d}</text>`);
  });

  const fecha = new Intl.DateTimeFormat('es-DO', {
    timeZone: 'America/Santo_Domingo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(hoy);
  b.push(`<path d="M${P} ${H - 62}h${W - 2 * P}" stroke="#fff" stroke-opacity=".08"/>`);
  b.push(`<text class="m" x="${P}" y="${H - 34}" font-size="11.5" fill="${TENUE}">Actualizado el ${fecha} · se genera solo cada día</text>`);
  const lx = W - P - 5 * paso - 36;
  b.push(`<text class="m" x="${lx - 10}" y="${H - 34}" font-size="11.5" fill="${TENUE}" text-anchor="end">Menos</text>`);
  Object.values(NIVEL).forEach(([color, op], i) => {
    b.push(`<rect x="${lx + i * paso}" y="${H - 44}" width="13" height="13" rx="3" fill="${color}" fill-opacity="${op}"/>`);
  });
  b.push(`<text class="m" x="${lx + 5 * paso + 7}" y="${H - 34}" font-size="11.5" fill="${TENUE}">Más</text>`);

  const titulo =
    `Actividad en GitHub: ${fmt(cal.totalContributions)} contribuciones en los últimos 12 meses, ` +
    `racha actual de ${actual} ${dias_txt(actual)}, mejor racha de ${mejor} ${dias_txt(mejor)}, ` +
    `${u.repositories.totalCount} repositorios públicos. Actualizado el ${fecha}.`;
  const fuentes = readFileSync(join(RAIZ, 'scripts', 'fuentes.css'), 'utf8').trim();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="ti">
<title id="ti">${titulo}</title>
<style>${fuentes}text{font-family:JDSans,'Segoe UI',system-ui,sans-serif}.m{font-family:JDMono,ui-monospace,Consolas,monospace;font-variant-ligatures:none}.o1{animation:o1 18s ease-in-out infinite alternate}.o2{animation:o2 22s ease-in-out infinite alternate}@keyframes o1{to{transform:translate(-90px,50px)}}@keyframes o2{to{transform:translate(80px,-40px)}}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A1024"/><stop offset="1" stop-color="#0C1839"/></linearGradient>
<radialGradient id="ob"><stop offset="0" stop-color="#2563EB" stop-opacity=".55"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></radialGradient>
<radialGradient id="oc"><stop offset="0" stop-color="#06B6D4" stop-opacity=".32"/><stop offset="1" stop-color="#06B6D4" stop-opacity="0"/></radialGradient>
<linearGradient id="tg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5AA2FF"/><stop offset="1" stop-color="#2DD4EF"/></linearGradient>
<linearGradient id="bd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></linearGradient>
<pattern id="rj" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity=".05"/></pattern>
<radialGradient id="fd" cx=".85" cy="0" r="1"><stop offset="0" stop-color="#fff"/><stop offset=".65" stop-color="#fff" stop-opacity="0"/></radialGradient>
<mask id="mr"><rect width="${W}" height="${H}" fill="url(#fd)"/></mask>
<clipPath id="cl"><rect width="${W}" height="${H}" rx="24"/></clipPath>
</defs>
<g clip-path="url(#cl)"><rect width="${W}" height="${H}" fill="url(#bg)"/><circle class="o1" cx="900" cy="60" r="360" fill="url(#ob)"/><circle class="o2" cx="80" cy="${H}" r="320" fill="url(#oc)"/><rect width="${W}" height="${H}" fill="url(#rj)" mask="url(#mr)"/></g>
${b.join('\n')}
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="23.5" fill="none" stroke="url(#bd)"/>
</svg>
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const u = await datos();
  writeFileSync(join(RAIZ, 'assets', 'actividad.svg'), render(u));
  console.log('assets/actividad.svg actualizado');
}
