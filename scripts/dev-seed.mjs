// An invented household in the local databases, to try Patente (npm run dev): Alex answers the notes, Camille asks. The
// house is made by the app's own code on an in-memory database, on days gone by, then copied. Running it again starts over.
// Usage: npm run db:local, then npm run dev:seed
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as rounds from '../server/rounds.ts';
import * as tasks from '../server/tasks.ts';
import { addDays, clockIn } from '../shared/dates.ts';
import { SNOW_ZONES } from '../shared/templates.ts';
import { memoryDb } from '../test/d1.ts';

const fr = JSON.parse(readFileSync(new URL('../locales/ui/fr.json', import.meta.url), 'utf8'));
const T = new Date().toISOString(),
  tz = 'America/Toronto',
  today = clockIn(tz, new Date()).day;
const quote = v => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? v : `'${String(v).replaceAll("'", "''")}'`);
const insert = (table, rows) =>
  rows
    .map(r => `INSERT OR REPLACE INTO ${table} (${Object.keys(r).join(',')}) VALUES (${Object.values(r).map(quote).join(',')});\n`)
    .join('');

const people = [
  ['alex', 'Alex'],
  ['camille', 'Camille'],
];
const id = p => `dev-chore-${p}`,
  [ALEX, CAMILLE] = people.map(([p]) => id(p));
const shared =
  insert('groups', [{ id: 'dev-chore-group', name: 'Maison Test', created: T, created_by: ALEX }]) +
  people
    .map(
      ([p, name]) =>
        insert('accounts', [{ id: id(p), email: `${p}@example.test`, created: T }]) +
        insert('account_emails', [{ email: `${p}@example.test`, account_id: id(p), confirmed: T }]) +
        insert('sessions', [{ hash: createHash('sha256').update(id(p)).digest('hex'), account_id: id(p), created: T, seen: T }]) +
        insert('members', [
          {
            id: `dev-m-${p}`,
            group_id: 'dev-chore-group',
            name,
            email: `${p}@example.test`,
            is_admin: Number(p === 'alex'),
            active: 1,
            created: T,
          },
        ]),
    )
    .join('');

// ---------- The house ----------
const { db, raw } = memoryDb(),
  env = { DB: db };
raw.exec(
  insert('chore_houses', [
    {
      id: 'dev-house',
      name: 'La maison',
      owner: ALEX,
      group_id: 'dev-chore-group',
      tz,
      responder: ALEX,
      place: 'Villefictive, Québec (fictif)',
      lat: 47,
      lon: -71,
      created: T,
    },
  ]),
);
const house = await db.prepare('SELECT * FROM chore_houses').first();
/** Someone, so many days ago. */
const as = (me, days = 0) => {
  const at = new Date(Date.now() - days * 864e5);
  return { env, house, me, at, today: clockIn(tz, at).day };
};
const made = async r => (await r).json();
const note = async (me, days, title, more = {}, answer = null) => {
  const t = await made(tasks.createTask(as(me, days), { title, ...more }));
  if (answer) await tasks.answerTask(as(answer.who ?? ALEX, Math.max(0, days - 1)), t.id, answer);
};
await note(CAMILLE, 14, 'Réparer la barrière du jardin', { size: 'h1' }, { kind: 'do', when: 'date', date: addDays(today, 3) });
await note(
  ALEX,
  20,
  'Teindre la galerie',
  {
    size: 'day',
    steps: [
      { text: 'Choisir la teinture', size: 'm15' },
      { text: 'Sabler', size: 'half' },
      { text: 'Première couche', size: 'half' },
    ],
  },
  { kind: 'do', when: 'date', date: addDays(today, 12) },
);
await note(CAMILLE, 9, 'La fissure dans le solage', { size: 'm15' }, { kind: 'hire', text: 'Appeler pour une soumission' });
await note(
  ALEX,
  7,
  'Raccourcir les rideaux du bureau',
  { size: 'h1' },
  { kind: 'do', when: 'date', date: addDays(today, 8), who: CAMILLE },
);
await note(CAMILLE, 30, "Une cuisine d'été dans la cour", { size: 'day' }, { kind: 'someday', date: addDays(today, 150) });
await note(CAMILLE, 18, 'Enlever la tapisserie du corridor', { size: 'day' }, { kind: 'never', text: 'on aime mieux la garder' });
await note(CAMILLE, 1, 'Le robinet de la cuisine goutte');
await note(ALEX, 2, "La marche qui craque en haut de l'escalier");
const months = (n, size, title, last) => ({ title, size, repeat: { kind: 'interval', n, unit: 'month' }, last: addDays(today, -last) });
const yearly = (dates, size, title, more = {}) => ({ title, size, repeat: { kind: 'season', dates }, ...more });
await tasks.createGear(as(ALEX), {
  kind: 'exchanger',
  name: "Échangeur d'air",
  tasks: [months(3, 'm15', "Laver le filtre de l'échangeur d'air", 95)],
});
await tasks.createGear(as(ALEX), {
  kind: 'spa',
  name: 'Spa',
  tasks: [{ ...months(4, 'half', "Changer l'eau du spa", 124), steps: fr['tpl.spa.water.steps'].split('|').map(text => ({ text })) }],
});
await tasks.createGear(as(ALEX), {
  kind: 'gutters',
  name: 'Gouttières',
  tasks: [yearly(['04-28', '11-05'], 'half', 'Vider les gouttières')],
});
await tasks.createGear(as(ALEX), {
  kind: 'taps',
  name: 'Robinets extérieurs',
  tasks: [
    {
      title: fr['tpl.taps.close'],
      why: fr['tpl.taps.close.why'],
      size: 'm15',
      frost: true,
      repeat: { kind: 'interval', n: 12, unit: 'month' },
      last: addDays(today, -360),
      steps: fr['tpl.taps.close.steps'].split('|').map(text => ({ text })),
    },
  ],
});

const makeRound = async (days, body) => {
  const { id: r } = await made(rounds.createRound(as(ALEX, days), body)),
    view = await rounds.roundView(as(ALEX, days), r, null);
  const cell = (item, step = 0) => [view.items.find(i => i.name === item).id, view.steps[step].id];
  return { r, cell, check: (who, ago, ...cells) => rounds.checkCells(as(who, ago), r, { cells, on: true }, null) };
};
const robots = await makeRound(30, {
  name: 'Robots',
  mode: 'continuous',
  icon: 'robots',
  steps: [
    { name: fr['new.dust'], every: 5 },
    { name: fr['new.water'], every: 2 },
  ],
  items: [
    { name: 'Gaston', place: 'Sous-sol', na: [1] },
    { name: 'Fernande', place: 'Cuisine' },
    { name: 'Huguette', place: 'Salon' },
    { name: 'Ti-Guy', place: 'Étage', na: [1] },
  ],
});
await robots.check(CAMILLE, 6, robots.cell('Gaston'), robots.cell('Fernande'), robots.cell('Fernande', 1));
await robots.check(ALEX, 2, robots.cell('Huguette'), robots.cell('Huguette', 1), robots.cell('Fernande'));
await robots.check(CAMILLE, 1, robots.cell('Ti-Guy'), robots.cell('Fernande', 1));
const FLOORS = [
  ['basement', 'Salle familiale 1', 'Salle familiale 2', 'Atelier'],
  ['ground', 'Salon 1', 'Salon 2', 'Cuisine', 'Porte-patio'],
  ['upper', 'Grande chambre 1', 'Grande chambre 2', 'Bureau'],
];
const windows = await makeRound(200, {
  name: 'Fenêtres',
  mode: 'campaign',
  icon: 'windows',
  repeat: { kind: 'season', dates: ['04-25', '10-10'] },
  steps: [{ name: 'Intérieur' }, { name: 'Extérieur' }],
  items: FLOORS.flatMap(([f, ...names]) => names.map(name => ({ name, place: fr[`floor.${f}`], na: name === 'Atelier' ? [1] : [] }))),
});
await windows.check(
  ALEX,
  199,
  ...FLOORS.flat()
    .filter(n => !['basement', 'ground', 'upper', 'Bureau'].includes(n))
    .flatMap(n => [windows.cell(n), windows.cell(n, 1)]),
);
await rounds.updateRound(as(ALEX, 9), windows.r, { restart: true });
await windows.check(
  CAMILLE,
  6,
  windows.cell('Salon 1'),
  windows.cell('Salon 2'),
  windows.cell('Cuisine'),
  windows.cell('Cuisine', 1),
  windows.cell('Salle familiale 1'),
);
const snow = await makeRound(1, {
  name: 'Déneigement',
  mode: 'event',
  icon: 'snow',
  steps: [{ name: fr['new.clear'] }],
  items: SNOW_ZONES.map(([k, threshold]) => ({ name: fr[`zone.${k}`], threshold })),
});
await rounds.saySnow(as(ALEX, 0.3), snow.r, { cm: 6 }, null);
await snow.check(CAMILLE, 0.2, snow.cell(fr['zone.entry']), snow.cell(fr['zone.stairs']));

// ---------- Into the local databases ----------
const tables = ['houses', 'gear', 'tasks', 'steps', 'done', 'rounds', 'items', 'round_steps', 'cells', 'checks'].map(t => `chore_${t}`);
const dir = mkdtempSync(join(tmpdir(), 'patente-seed-'));
for (const [name, sql] of [
  ['PL', shared],
  ['DB', "DELETE FROM chore_houses WHERE id='dev-house';\n" + tables.map(t => insert(t, raw.prepare(`SELECT * FROM ${t}`).all())).join('')],
]) {
  const file = join(dir, `${name}.sql`);
  writeFileSync(file, sql);
  // --local: never the real databases.
  execFileSync('npx', ['wrangler', 'd1', 'execute', name, '--local', '--file', file], { stdio: ['ignore', 'ignore', 'inherit'] });
}
rmSync(dir, { recursive: true });
// 127.0.0.1 and not localhost: there, the session of another app of descaps.ca run locally would be in the way.
console.log(`Ready. Start the app (npm run dev), open http://127.0.0.1:8802 and sign in with alex@example.test or camille@example.test:
the code shows on the page. Or, in the browser's console:
${people.map(([p]) => `  document.cookie = 'pl_session=${id(p)}; path=/'; location.reload()`).join('\n')}`);
