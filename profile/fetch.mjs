// Lee mis datos públicos de la API GraphQL de GitHub y los guarda en profile/data/github.json.
// Uso: GITHUB_TOKEN=... node profile/fetch.mjs
// Sin token imprime un aviso y sale sin error (render.mjs usará datos de ejemplo).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(path.join(DIR, 'config.json'), 'utf8'));
const login = process.env.GH_USER || config.username;
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('Sin GITHUB_TOKEN: no se leyeron datos de GitHub. render.mjs dibujará las tarjetas con datos de ejemplo.');
  process.exit(0);
}

async function gql(query, variables) {
  const r = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (!r.ok || j.errors) throw new Error(JSON.stringify(j.errors ?? j));
  return j.data;
}

const PRINCIPAL = `
query($login: String!) {
  user(login: $login) {
    login name createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      contributionYears
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
    todos: repositories(ownerAffiliations: OWNER, privacy: PUBLIC) { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false,
                 orderBy: { field: STARGAZERS, direction: DESC }) {
      nodes {
        name description url stargazerCount forkCount pushedAt
        primaryLanguage { name }
        repositoryTopics(first: 6) { nodes { topic { name } } }
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
      }
    }
  }
}`;

const u = (await gql(PRINCIPAL, { login })).user;
if (!u) throw new Error(`No existe el usuario ${login}`);

// Historia completa: un contributionsCollection por año. El calendario de cada año incluye las
// contribuciones a repos privados (sin nombres), como la gráfica del perfil.
const años = u.contributionsCollection.contributionYears;
const porAño = años
  .map((a) => `y${a}: contributionsCollection(from: "${a}-01-01T00:00:00Z", to: "${a}-12-31T23:59:59Z") { totalCommitContributions contributionCalendar { totalContributions } }`)
  .join('\n');
const hist = (await gql(`query($login: String!) { user(login: $login) { ${porAño} } }`, { login })).user;
const commits = años.reduce((s, a) => s + hist[`y${a}`].totalCommitContributions, 0);
const contribuciones = años.reduce((s, a) => s + hist[`y${a}`].contributionCalendar.totalContributions, 0);

const NIVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const cal = u.contributionsCollection.contributionCalendar;
const repos = u.repositories.nodes;

const excluir = new Set(config.languages?.exclude ?? []);
const tam = {};
for (const r of repos) {
  if (excluir.has(r.name)) continue;
  for (const e of r.languages.edges) tam[e.node.name] = (tam[e.node.name] ?? 0) + e.size;
}

const datos = {
  fetchedAt: new Date().toISOString(),
  user: { login: u.login, name: u.name, createdAt: u.createdAt, followers: u.followers.totalCount },
  totals: {
    commits,
    contributions: contribuciones,
    years: años.length,
    pullRequests: u.pullRequests.totalCount,
    issues: u.issues.totalCount,
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    repos: u.todos.totalCount,
    privateContributions: u.contributionsCollection.restrictedContributionsCount,
  },
  calendar: {
    total: cal.totalContributions,
    days: cal.weeks.flatMap((w) => w.contributionDays).map((d) => ({
      date: d.date,
      count: d.contributionCount,
      level: NIVEL[d.contributionLevel] ?? 0,
    })),
  },
  languages: Object.entries(tam)
    .map(([name, size]) => ({ name, size }))
    .sort((a, b) => b.size - a.size),
  repos: repos.map((r) => ({
    name: r.name,
    description: r.description,
    url: r.url,
    stars: r.stargazerCount,
    forks: r.forkCount,
    language: r.primaryLanguage?.name ?? null,
    topics: r.repositoryTopics.nodes.map((n) => n.topic.name),
  })),
};

await mkdir(path.join(DIR, 'data'), { recursive: true });
await writeFile(path.join(DIR, 'data', 'github.json'), JSON.stringify(datos, null, 2) + '\n');
console.log(
  `Datos guardados: ${contribuciones} contribuciones en total, ${datos.calendar.total} en 12 meses, ${commits} commits, ` +
    `${datos.totals.repos} repos públicos, ${datos.languages.length} lenguajes.`,
);
