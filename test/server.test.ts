// The tasks, the rounds, the weather and the reminders against an in-memory database, with invented people, a fake forecast
// and a push service that only writes down what it is given.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Round, Task } from '../shared/api.ts';
import { clockIn } from '../shared/dates.ts';
import { hourOf, type Hour } from '../shared/outlook.ts';
import type { Ctx } from '../server/houses.ts';
import { updateHouse } from '../server/houses.ts';
import { runReminders, tellAnswer } from '../server/reminders.ts';
import * as rounds from '../server/rounds.ts';
import * as tasks from '../server/tasks.ts';
import type { Env, HouseRow } from '../server/types.ts';
import { knownOutlook, readHours, refreshWeather, type Weather } from '../server/weather.ts';
import { memoryDb } from './d1.ts';

const START = '2027-04-17T14:00:00Z'; // Saturday, 10:00 in Montréal
const schema = readFileSync(new URL('../node_modules/descaps-common/schema.sql', import.meta.url), 'utf8');
type Said = { to: string; title: string; body: string; url: string };

async function setup(at = START) {
  const own = memoryDb(),
    shared = memoryDb(schema);
  const env: Env = { DB: own.db, PL: shared.db, VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'k' };
  shared.raw.exec(`INSERT INTO groups (id,name,created) VALUES ('G','Test','${START}');
    INSERT INTO accounts (id,email,created) VALUES ('ada','ada@example.test','${START}'), ('ben','ben@example.test','${START}');
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('ada@example.test','ada','${START}'), ('ben@example.test','ben','${START}');
    INSERT INTO members (id,group_id,name,email,active,created) VALUES ('m1','G','Ada','ada@example.test',1,'${START}'), ('m2','G','Ben','ben@example.test',1,'${START}');`);
  own.raw.exec(`INSERT INTO chore_houses (id,name,owner,group_id,tz,responder,created) VALUES ('H','Maison','ada','G','America/Toronto','ada','${START}');
    INSERT INTO chore_devices VALUES ('https://push.test/ada','ada','x','y','fr','${START}'), ('https://push.test/ben','ben','x','y','en','${START}');`);
  const house = async (): Promise<HouseRow> => (await env.DB.prepare("SELECT * FROM chore_houses WHERE id='H'").first<HouseRow>())!;
  const ctx = async (me = 'ada', when = at): Promise<Ctx> => {
    const h = await house(),
      d = new Date(when);
    return { env, house: h, me, at: d, today: clockIn(h.tz, d).day };
  };
  const said: Said[] = [];
  const send = async (d: { endpoint: string }, payload: string): Promise<number> => {
    said.push({ to: d.endpoint.split('/').pop()!, ...JSON.parse(payload) });
    return 201;
  };
  const list = async (day = '2027-04-17'): Promise<Task[]> => tasks.tasksOf(env, await house(), day);
  const add = async (body: object, me = 'ada', when = at): Promise<string> =>
    ((await (await tasks.createTask(await ctx(me, when), body as never)).json()) as { id: string }).id;
  const remind = async (when: string, source: Weather = quiet) => {
    said.length = 0;
    await runReminders(env, new Date(when), send as never, source);
    return [...said];
  };
  return { env, raw: own.raw, shared: shared.raw, house, ctx, said, send, list, add, remind };
}
const quiet: Weather = { hours: async () => [], towns: async () => [] };
const body = async <T>(r: Promise<Response>): Promise<T> => (await r).json() as Promise<T>;
const refused = (code: string) => (e: { key?: string }) => e.key === code;

test('a task done comes back once, its steps start over, and undo gives everything back', async () => {
  const { ctx, add, list } = await setup();
  const id = await add({
    title: 'Filtre',
    repeat: { kind: 'interval', n: 3, unit: 'month' },
    last: '2026-12-01',
    steps: [{ text: 'Ouvrir' }, { text: 'Laver' }],
    cost: 1250,
  });
  let [t] = await list();
  assert.equal(t.due, '2027-03-01');
  await tasks.checkStep(await ctx(), id, t.steps[0].id, { done: true });
  await tasks.answerTask(await ctx('ben'), id, { kind: 'do', when: 'month' });
  assert.deepEqual(await body(tasks.doTask(await ctx('ben'), id, { due: '2027-03-01' })), { ok: true, due: '2027-07-17' });
  // The other phone still showed it: nothing is counted twice.
  await tasks.doTask(await ctx('ada'), id, { due: '2027-03-01' });
  [t] = await list();
  assert.deepEqual([t.due, t.answer, t.doneOn, t.last, t.steps.some(s => s.done)], ['2027-07-17', null, null, '2027-04-17', false]);
  const log = await body<{ who: string; cost: number }[]>(tasks.history(await ctx(), id));
  assert.deepEqual(
    log.map(x => [x.who, x.cost]),
    [['ben', 1250]],
  );
  await tasks.undoTask(await ctx(), id);
  [t] = await list();
  assert.deepEqual([t.due, t.answer?.who, t.steps[0].done, t.last], ['2027-03-01', 'ben', true, null]);
  await assert.rejects(tasks.undoTask(await ctx(), id), refused('task.notDone'));
});
test('a one-time task done leaves the page the next day, and stays in the history', async () => {
  const { ctx, add, list } = await setup();
  const id = await add({ title: 'Barrière' }, 'ben');
  await tasks.doTask(await ctx(), id, {});
  assert.equal((await list())[0].doneOn, '2027-04-17');
  assert.equal((await list('2027-04-18')).length, 0);
  assert.equal((await body<unknown[]>(tasks.history(await ctx(), null))).length, 1);
});
test('what is not valid is refused', async () => {
  const { ctx, add } = await setup();
  await assert.rejects(add({ title: '  ' }), refused('task.titleRequired'));
  await assert.rejects(add({ title: 'x', repeat: { kind: 'x' } }), refused('task.badRepeat'));
  const id = await add({ title: 'x' });
  await assert.rejects(tasks.answerTask(await ctx(), id, { kind: 'someday' }), refused('answer.dateRequired'));
  await assert.rejects(tasks.answerTask(await ctx(), id, { kind: 'hire' }), refused('answer.stepRequired'));
  await assert.rejects(tasks.answerTask(await ctx(), id, { kind: 'x' }), refused('answer.bad'));
  await assert.rejects(tasks.skipTask(await ctx(), id), refused('request.bad'));
});
test('a skipped time brings the next one and says nothing in the history', async () => {
  const { ctx, add, list } = await setup();
  const id = await add({ title: 'Gouttières', repeat: { kind: 'season', dates: ['04-28', '11-05'] } });
  await tasks.skipTask(await ctx(), id);
  assert.equal((await list())[0].due, '2027-11-05');
  assert.deepEqual(await body(tasks.history(await ctx(), null)), []);
});
test('equipment adds its tasks, and takes them away', async () => {
  const { ctx, list } = await setup();
  const { id } = await body<{ id: string }>(
    tasks.createGear(await ctx(), {
      kind: 'taps',
      name: 'Robinets',
      tasks: [
        { title: 'Fermer', repeat: { kind: 'season', dates: ['10-20'] }, frost: true },
        { title: 'Rouvrir', repeat: { kind: 'season', dates: ['05-10'] } },
      ],
    }),
  );
  assert.deepEqual((await list()).map(t => [t.title, t.due, t.gear === id]).sort(), [
    ['Fermer', '2027-10-20', true],
    ['Rouvrir', '2027-05-10', true],
  ]);
  await tasks.deleteGear(await ctx(), id);
  assert.equal((await list()).length, 0);
});

async function makeRound(
  s: Awaited<ReturnType<typeof setup>>,
  b: object,
  when = START,
): Promise<{ id: string; view: (at?: string) => Promise<Round> }> {
  const { id } = await body<{ id: string }>(rounds.createRound(await s.ctx('ada', when), b as never));
  return { id, view: async (at = when) => rounds.roundView(await s.ctx('ada', at), id, null) };
}
test('robots: each cell has its rhythm, a second tap the same day takes it back', async () => {
  const s = await setup();
  const { id, view } = await makeRound(s, {
    name: 'Robots',
    mode: 'continuous',
    icon: 'robots',
    steps: [
      { name: 'Poussière', every: 5 },
      { name: 'Eau', every: 2 },
    ],
    items: [{ name: 'Gaston', na: [1] }, { name: 'Fernande' }],
  });
  let r = await view();
  assert.deepEqual([r.due, r.done, r.total], [3, 0, 3]);
  const all = r.items.flatMap(i => r.steps.map(x => [i.id, x.id]));
  await rounds.checkCells(await s.ctx('ben'), id, { cells: all, on: true }, null);
  // Checked by two people at once: once.
  await rounds.checkCells(await s.ctx('ada'), id, { cells: all, on: true }, null);
  assert.equal(s.raw.prepare('SELECT COUNT(*) n FROM chore_checks').get()!.n, 3);
  assert.equal((await view()).due, 0);
  assert.equal((await view('2027-04-19T14:00:00Z')).due, 1);
  assert.equal((await view('2027-04-22T14:00:00Z')).due, 3);
  await rounds.updateCell(await s.ctx(), id, r.items[1].id, r.steps[1].id, { every: 9 });
  assert.equal((await view('2027-04-19T14:00:00Z')).due, 0);
  await rounds.checkCells(await s.ctx(), id, { cells: [all[0]], on: false }, null);
  r = await view();
  assert.equal(r.due, 1);
  const log = await body<{ who: string }[]>(rounds.itemLog(await s.ctx(), id, r.items[1].id));
  assert.deepEqual(
    log.map(l => l.who),
    ['ben', 'ben'],
  );
  assert.ok(!JSON.stringify(r).includes('ben'), 'the round says when, never who');
});
test('windows: a new campaign opens on its date, and what was missed comes first', async () => {
  const s = await setup();
  const { id, view } = await makeRound(s, {
    name: 'Fenêtres',
    mode: 'campaign',
    icon: 'windows',
    repeat: { kind: 'season', dates: ['04-25', '10-10'] },
    steps: [{ name: 'Int' }, { name: 'Ext' }],
    items: [
      { name: 'Salon', place: 'Rez' },
      { name: 'Atelier', na: [1] },
    ],
  });
  let r = await view();
  assert.deepEqual([r.total, r.nextOn], [3, '2027-10-10']);
  const [salon, atelier] = r.items,
    [int, ext] = r.steps;
  const res = await body<{ checks: string[]; round: Round }>(
    rounds.checkCells(
      await s.ctx(),
      id,
      {
        cells: [
          [salon.id, int.id],
          [atelier.id, int.id],
          [atelier.id, ext.id],
        ],
        on: true,
      },
      null,
    ),
  );
  assert.equal(res.round.done, 2, 'a face without an object is never checked');
  r = await view('2027-10-10T14:00:00Z');
  assert.deepEqual([r.done, r.opened, r.nextOn], [0, '2027-10-10', '2028-04-25']);
  assert.deepEqual(
    r.cells.filter(c => c.missed).map(c => [c.item, c.step]),
    [[salon.id, ext.id]],
  );
  assert.equal((await view('2027-10-11T14:00:00Z')).turn, 2, 'opened once');
  await rounds.undoChecks(await s.ctx(), id, { checks: res.checks }, null);
  assert.equal(s.raw.prepare('SELECT COUNT(*) n FROM chore_checks').get()!.n, 0);
});
test('snow: new snow reopens the same round, zone by zone; a melted spell starts a new one', async () => {
  const s = await setup('2027-01-10T14:00:00Z');
  const { id, view } = await makeRound(
    s,
    {
      name: 'Neige',
      mode: 'event',
      icon: 'snow',
      steps: [{ name: 'Déneiger' }],
      items: [
        { name: 'Entrée', threshold: 3 },
        { name: 'Patio', threshold: 15 },
      ],
    },
    '2027-01-10T14:00:00Z',
  );
  const fall = async (cm: number, at: string) =>
    (await body<{ round: Round }>(rounds.saySnow(await s.ctx('ada', at), id, { cm }, null))).round;
  let r = await fall(6, '2027-01-10T15:00:00Z');
  const turn = r.turn,
    entry = [r.items[0].id, r.steps[0].id];
  assert.deepEqual([r.due, r.fallen, r.falls], [1, 6, 1]);
  await rounds.checkCells(await s.ctx('ben', '2027-01-10T16:00:00Z'), id, { cells: [entry], on: true }, null);
  assert.equal((await view()).due, 0);
  r = await fall(2, '2027-01-11T02:00:00Z');
  assert.deepEqual([r.due, r.turn, r.falls], [0, turn, 2]);
  r = await fall(8, '2027-01-11T12:00:00Z');
  assert.deepEqual([r.due, r.turn, r.fallen], [2, turn, 16], 'the patio reaches 16 cm, the entrance 10 again');
  await rounds.updateRound(await s.ctx('ada', '2027-01-12T14:00:00Z'), id, { melted: true });
  r = await fall(4, '2027-02-01T12:00:00Z');
  assert.deepEqual([r.due, r.fallen, r.opened, r.falls], [1, 4, '2027-02-01', 1]);
  await rounds.updateRound(await s.ctx(), id, { order: [r.items[1].id, r.items[0].id] });
  assert.deepEqual(
    (await view()).items.map(i => i.name),
    ['Patio', 'Entrée'],
  );
});
test('a round changes: items, steps, one step at least', async () => {
  const s = await setup();
  const { id, view } = await makeRound(s, {
    name: 'Plantes',
    mode: 'continuous',
    steps: [{ name: 'Arroser' }],
    items: [{ name: 'Fougère' }],
  });
  await rounds.addToRound(await s.ctx(), id, 'items', { items: [{ name: 'Cactus' }] });
  await rounds.addToRound(await s.ctx(), id, 'steps', { name: 'Engrais', every: 30 });
  let r = await view();
  assert.deepEqual([r.total, r.icon], [4, 'round']);
  await rounds.updatePart(await s.ctx(), id, 'items', r.items[1].id, { name: 'Aloès' });
  await rounds.deletePart(await s.ctx(), id, 'steps', r.steps[1].id);
  r = await view();
  assert.deepEqual([r.items.map(i => i.name), r.total], [['Fougère', 'Aloès'], 2]);
  await assert.rejects(rounds.deletePart(await s.ctx(), id, 'steps', r.steps[0].id), refused('round.lastStep'));
});

const at0 = '2027-01-10T14:00:00Z';
/** 1 cm an hour since long ago, −6 °C. */
const snowing = (calls: number[][] = []): Weather => ({
  ...quiet,
  hours: async (lat, lon, at): Promise<Hour[]> => {
    calls.push([lat, lon]);
    return Array.from({ length: 97 }, (_, i) => ({ h: hourOf(at) - 48 + i, s: 1, t: -6 }));
  },
});
test('the weather: a rounded place, one call at a time, each hour of snow counted once', async () => {
  const s = await setup(at0),
    calls: number[][] = [];
  const { view } = await makeRound(
    s,
    { name: 'Neige', mode: 'event', steps: [{ name: 'D' }], items: [{ name: 'Entrée', threshold: 3 }] },
    at0,
  );
  const go = async (at: string, source = snowing(calls)) => refreshWeather(s.env, await s.house(), new Date(at), source);
  assert.equal(await go(at0), false, 'without a town, nothing is asked');
  await updateHouse(await s.ctx(), { place: { name: 'Villefictive', lat: 47.1234, lon: -71.9876 } });
  assert.deepEqual(await Promise.all([go(at0), go(at0)]).then(x => x.sort()), [false, true]);
  assert.deepEqual(calls, [[47.1, -72]]);
  assert.equal((await view()).due, 0, 'the snow from before is not counted');
  assert.deepEqual(await knownOutlook(s.env, { id: 'H' }, new Date(at0)), { snow: 24, frost: -6 });
  assert.equal(await go('2027-01-10T16:00:00Z'), false, 'a fresh forecast is kept');
  const down: Weather = { ...quiet, hours: () => Promise.reject(new Error('down')) };
  assert.equal(await go('2027-01-10T18:00:00Z', down), false);
  assert.equal(await go('2027-01-10T18:10:00Z'), false, 'not again right after a failure');
  assert.equal(await go('2027-01-10T19:00:00Z'), true);
  const r = await view('2027-01-10T19:00:00Z');
  assert.deepEqual([r.fallen, r.due], [5, 1]);
  assert.equal(await knownOutlook(s.env, { id: 'H' }, new Date('2027-01-12T19:00:00Z')), null, 'an old forecast says nothing');
});
test("Open-Meteo's answer, read", () => {
  assert.deepEqual(readHours({ hourly: { time: [7200, 10800, 14400], snowfall: [0.7, null, 1], temperature_2m: [-1.2, -3, null] } }), [
    { h: 2, s: 0.7, t: -1.2 },
    { h: 3, s: 0, t: -3 },
  ]);
  assert.deepEqual(readHours({}), []);
});

test('whoever asked learns the answer, in their language', async () => {
  const s = await setup();
  const id = await s.add({ title: 'Robinet' }, 'ben');
  const { task, answer } = await tasks.answerTask(await s.ctx('ada'), id, { kind: 'do', when: 'date', date: '2027-04-25' });
  await tellAnswer(s.env, await s.house(), task, answer, s.send as never);
  assert.deepEqual(
    s.said.map(x => [x.to, x.title]),
    [['ben', 'Robinet']],
  );
  assert.match(s.said[0].body, /^Ada: .*April 25/);
  assert.ok(s.said[0].url.includes(`t=${id}`));
  s.said.length = 0;
  await tellAnswer(s.env, await s.house(), { ...task, by: 'ada' }, answer, s.send as never);
  s.raw.exec("INSERT INTO chore_prefs (account, answers) VALUES ('ben', 0)");
  await tellAnswer(s.env, await s.house(), task, answer, s.send as never);
  assert.equal(s.said.length, 0);
});
test('a promise is reminded to whoever made it, once more if ignored, then never again', async () => {
  const s = await setup();
  const id = await s.add({ title: 'Barrière' }, 'ben');
  await tasks.answerTask(await s.ctx('ada'), id, { kind: 'do', when: 'date', date: '2027-04-20' });
  assert.deepEqual(await s.remind('2027-04-19T22:00:00Z'), []);
  assert.deepEqual(await s.remind('2027-04-20T20:45:00Z'), [], 'before 17:00');
  const [first, ...others] = await s.remind('2027-04-20T21:00:00Z');
  assert.deepEqual([first.to, first.title, others.length], ['ada', 'Barrière', 0]);
  assert.deepEqual(await s.remind('2027-04-20T21:15:00Z'), []);
  assert.deepEqual(await s.remind('2027-04-21T21:15:00Z'), []);
  assert.equal((await s.remind('2027-04-22T21:15:00Z')).length, 1);
  for (const d of ['23', '24', '25', '28']) assert.deepEqual(await s.remind(`2027-04-${d}T21:15:00Z`), [], d);
});
test('a reminder opened, or a task done, is not said again', async () => {
  const s = await setup();
  for (const [title, how] of [
    ['Une', 'seen'],
    ['Deux', 'done'],
  ]) {
    const id = await s.add({ title });
    await tasks.answerTask(await s.ctx('ada'), id, { kind: 'do', when: 'date', date: '2027-04-20' });
    void how;
  }
  assert.equal((await s.remind('2027-04-20T21:00:00Z')).length, 2);
  const [a, b] = await s.list();
  s.raw.exec(`UPDATE chore_sends SET seen=1 WHERE ref LIKE 'promise:${a.id}%'`);
  await tasks.doTask(await s.ctx('ada', '2027-04-21T14:00:00Z'), b.id, {});
  assert.deepEqual(await s.remind('2027-04-22T21:00:00Z'), []);
});
test('a real deadline and frost are said to everyone; a routine never is', async () => {
  const s = await setup(at0);
  await s.add({ title: 'Permis', deadline: '2027-01-12' });
  await s.add({ title: 'Filtre', repeat: { kind: 'interval', n: 1, unit: 'day' } });
  assert.deepEqual(
    (await s.remind('2027-01-11T22:00:00Z')).map(x => [x.to, x.title]),
    [
      ['ada', 'Permis'],
      ['ben', 'Permis'],
    ],
  );
  await updateHouse(await s.ctx(), { place: { name: 'V', lat: 47, lon: -72 } });
  await s.add({ title: 'Boyau', frost: true });
  const cold = await s.remind('2027-01-11T22:15:00Z', snowing());
  assert.deepEqual(
    cold.map(x => x.title),
    ['Boyau', 'Boyau'],
    'the snow is said only to who asks for it',
  );
  assert.match(cold[0].body, /-6|−6/);
  s.raw.exec("INSERT INTO chore_prefs (account, snow) VALUES ('ben', 1)");
  assert.deepEqual(
    (await s.remind('2027-01-11T22:30:00Z', snowing())).map(x => x.to),
    ['ben'],
  );
});
test('the weekly summary: at the time chosen, once, and nothing when there is nothing', async () => {
  const s = await setup();
  assert.deepEqual(await s.remind('2027-04-18T22:00:00Z'), []);
  await s.add({ title: 'Une note' }, 'ben');
  await s.add({ title: 'Filtre', repeat: { kind: 'interval', n: 1, unit: 'month' } });
  assert.deepEqual(await s.remind('2027-04-24T22:00:00Z'), []);
  const said = await s.remind('2027-04-25T22:00:00Z');
  assert.deepEqual(
    said.map(x => x.to),
    ['ada', 'ben'],
  );
  assert.match(said[0].body, /1 chose à faire, 1 note sans réponse/);
  assert.ok(!/note|answer/i.test(said[1].body), 'only whoever answers is asked');
  assert.deepEqual(await s.remind('2027-04-25T22:15:00Z'), []);
  // Whoever answered left the household: the others are asked.
  s.shared.exec("UPDATE members SET active=0 WHERE id='m1'");
  assert.match((await s.remind('2027-05-02T22:00:00Z'))[0].body, /1 .*(note|answer)/i);
});
test('a device its push service forgot is removed', async () => {
  const s = await setup();
  await s.add({ title: 'Permis', deadline: '2027-04-18' });
  await runReminders(s.env, new Date('2027-04-17T22:00:00Z'), (async () => 410) as never, quiet);
  assert.equal(s.raw.prepare('SELECT COUNT(*) n FROM chore_devices').get()!.n, 0);
});
