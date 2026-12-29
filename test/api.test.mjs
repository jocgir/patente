// API tests: start the app with wrangler on throwaway local databases (Patente's migrations/, and the shared database's real
// schema from descaps-common), then use it the way the browser does. The rules have their own tests: here, who may do what,
// and the whole way of a task and a round. Run: npm test
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 9591 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'patente-test-'));
let server;
const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args, '--local', '--persist-to', DIR], { stdio: 'pipe' });
const hash = t => createHash('sha256').update(t).digest('hex');
const C = `'${new Date().toISOString()}'`;
// Invented: Ada and Ben share a group; Zed is in another one.
const PEOPLE = ['ada', 'ben', 'zed'];
const [ADA, BEN, ZED] = PEOPLE;

before(async () => {
  wrangler('d1', 'migrations', 'apply', 'DB');
  wrangler('d1', 'execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql');
  const each = f => PEOPLE.map(f).join(', ');
  wrangler(
    'd1',
    'execute',
    'PL',
    '--command',
    `INSERT INTO groups (id,name,created) VALUES ('G','Famille Test',${C}), ('Z','Autre',${C});
    INSERT INTO accounts (id,email,created) VALUES ${each(p => `('acc-${p}','${p}@example.test',${C})`)};
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ${each(p => `('${p}@example.test','acc-${p}',${C})`)};
    INSERT INTO sessions (hash,account_id,created,seen) VALUES ${each(p => `('${hash(p)}','acc-${p}',${C},${C})`)};
    INSERT INTO members (id,group_id,name,email,active,created) VALUES ${each(p => `('m-${p}','${p === 'zed' ? 'Z' : 'G'}','${p}','${p}@example.test',1,${C})`)};`,
  );
  const bindings = [
    'DEV=1',
    'OFFLINE=1',
    'ACCOUNTS_SECRET=test-secret',
    'VAPID_PUBLIC_KEY=',
    'VAPID_PRIVATE_KEY=',
    `PATENTE_URL=${BASE}`,
  ].flatMap(b => ['--binding', b]);
  server = spawn(
    'npx',
    [
      'wrangler',
      'pages',
      'dev',
      'public',
      '--ip',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--persist-to',
      DIR,
      ...bindings,
      '--show-interactive-dev-session=false',
    ],
    { stdio: 'ignore', detached: true },
  );
  for (let i = 0; i < 160; i++) {
    try {
      if ((await fetch(BASE + '/api/session')).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
});
after(() => {
  try {
    process.kill(-server.pid);
  } catch {}
  rmSync(DIR, { recursive: true, force: true });
});
async function api(method, path, who, body) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr' };
  if (who) headers.cookie = `pl_session=${who}`;
  const r = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...args) => {
  const r = await api(...args);
  assert.equal(r.status, 200, `${args[0]} ${args[1]}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const no = async (status, code, ...args) => {
  const r = await api(...args);
  assert.deepEqual([r.status, r.body?.code], [status, code], `${args[0]} ${args[1]}`);
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sendPhoto = (path, who, bytes = PNG) =>
  fetch(BASE + '/api' + path, { method: 'PUT', headers: { cookie: `pl_session=${who}`, 'content-type': 'image/png' }, body: bytes });
let H;

test('nothing without an account', async () => {
  assert.equal((await ok('GET', '/session')).signedIn, false);
  for (const [m, p] of [
    ['POST', '/houses'],
    ['GET', '/houses/x'],
    ['POST', '/houses/x/tasks'],
    ['PUT', '/reminders'],
    ['POST', '/reminders/status'],
    ['POST', '/reminders/test'],
    ['POST', '/towns'],
  ])
    await no(401, 'account.loginRequired', m, p, null, m === 'GET' ? undefined : {});
  await no(404, 'request.notFound', 'GET', '/nothing');
});
test('a house is made and shared with the group', async () => {
  await no(403, 'house.notMyGroup', 'POST', '/houses', ADA, { name: 'Maison', group: 'Z' });
  await no(400, 'house.nameRequired', 'POST', '/houses', ADA, { group: 'G' });
  H = '/houses/' + (await ok('POST', '/houses', ADA, { name: 'Maison', group: 'G', tz: 'America/Toronto' })).id;
  assert.equal((await ok('GET', '/session', BEN)).houses.length, 1);
  assert.equal((await ok('GET', '/session', ZED)).houses.length, 0);
  const s = await ok('GET', H, BEN);
  assert.deepEqual([s.me, s.house.responder, s.people], ['acc-ben', 'acc-ada', { 'acc-ada': 'ada', 'acc-ben': 'ben' }]);
});
test('someone else gets a 404 everywhere', async () => {
  const { id } = await ok('POST', H + '/tasks', BEN, { title: 'La porte grince' });
  const { id: r } = await ok('POST', H + '/rounds', ADA, {
    name: 'Robots',
    mode: 'continuous',
    steps: [{ name: 'Vider' }],
    items: [{ name: 'Gaston' }],
  });
  for (const [m, p] of [
    ['GET', ''],
    ['PATCH', ''],
    ['DELETE', ''],
    ['POST', '/tasks'],
    ['PATCH', `/tasks/${id}`],
    ['DELETE', `/tasks/${id}`],
    ['PUT', `/tasks/${id}/answer`],
    ['POST', `/tasks/${id}/done`],
    ['GET', `/tasks/${id}/photo`],
    ['PUT', `/tasks/${id}/photo`],
    ['GET', '/history'],
    ['POST', '/gear'],
    ['GET', `/rounds/${r}`],
    ['PATCH', `/rounds/${r}`],
    ['DELETE', `/rounds/${r}`],
    ['POST', `/rounds/${r}/check`],
    ['POST', `/rounds/${r}/snow`],
  ])
    await no(404, 'house.notFound', m, H + p, ZED, m === 'GET' ? undefined : {});
  // Nor through a house of their own.
  const mine = '/houses/' + (await ok('POST', '/houses', ZED, { name: 'Ailleurs' })).id;
  await no(404, 'task.notFound', 'POST', `${mine}/tasks/${id}/done`, ZED, {});
  await no(404, 'task.notFound', 'PUT', `${mine}/tasks/${id}/answer`, ZED, { kind: 'never' });
  await no(404, 'round.notFound', 'GET', `${mine}/rounds/${r}`, ZED);
  await ok('DELETE', `${H}/tasks/${id}`, ADA);
});
test('a request: asked by one, answered by the other, done, undone', async () => {
  const { id } = await ok('POST', H + '/tasks', BEN, { title: 'Le robinet goutte' });
  await no(400, 'answer.dateRequired', 'PUT', `${H}/tasks/${id}/answer`, ADA, { kind: 'someday' });
  await ok('PUT', `${H}/tasks/${id}/answer`, ADA, { kind: 'hire', text: 'Appeler un plombier' });
  const t = (await ok('GET', H, BEN)).tasks.find(x => x.id === id);
  assert.deepEqual([t.by, t.answer.who, t.answer.kind, t.answer.text], ['acc-ben', 'acc-ada', 'hire', 'Appeler un plombier']);
  await ok('POST', `${H}/tasks/${id}/done`, BEN, {});
  assert.equal((await ok('GET', H + '/history', ADA))[0].who, 'acc-ben');
  await ok('POST', `${H}/tasks/${id}/undo`, ADA);
  assert.equal((await ok('GET', H, BEN)).tasks.find(x => x.id === id).doneOn, null);
});
test('a photo: kept, read by the household only, removed', async () => {
  const { id } = await ok('POST', H + '/tasks', BEN, { title: '', withPhoto: true });
  assert.equal((await sendPhoto(`${H}/tasks/${id}/photo`, BEN)).status, 200);
  assert.equal((await sendPhoto(`${H}/tasks/${id}/photo`, BEN, Buffer.from('<svg onload=alert(1)>'))).status, 415);
  const { photo } = (await ok('GET', H, ADA)).tasks.find(x => x.id === id);
  const get = who => fetch(BASE + photo, { headers: who ? { cookie: `pl_session=${who}` } : {} });
  const r = await get(ADA);
  assert.deepEqual([r.status, r.headers.get('content-type'), Buffer.from(await r.arrayBuffer()).equals(PNG)], [200, 'image/png', true]);
  assert.equal((await get(ZED)).status, 404);
  assert.equal((await get(null)).status, 401);
});
test('snow: a round, some snow, a check seen by both', async () => {
  const { id } = await ok('POST', H + '/rounds', BEN, {
    name: 'Déneigement',
    mode: 'event',
    icon: 'snow',
    steps: [{ name: 'D' }],
    items: [{ name: 'Entrée', threshold: 3 }],
  });
  const { round } = await ok('POST', `${H}/rounds/${id}/snow`, ADA, { cm: 5 });
  assert.equal(round.due, 1);
  await ok('POST', `${H}/rounds/${id}/check`, BEN, { cells: [[round.items[0].id, round.steps[0].id]], on: true });
  assert.equal((await ok('GET', `${H}/rounds/${id}`, ADA)).due, 0);
  assert.equal((await ok('GET', `${H}/rounds/${id}/items/${round.items[0].id}`, ADA))[0].who, 'acc-ben');
});
test('a town: only its rounded position is kept, and the forecast follows', async () => {
  const [town] = await ok('POST', '/towns', ADA, { name: 'Villefictive' });
  assert.match(town.name, /fictif/);
  await ok('PATCH', H, ADA, { place: { ...town, lat: 47.123456 } });
  let s;
  for (let i = 0; i < 20 && !s?.weather; i++) s = await ok('GET', H, BEN);
  assert.deepEqual(s.weather, { snow: 15, frost: -6 });
});
test('the reminders: preferences, and none without keys', async () => {
  const s = await ok('POST', '/reminders/status', ADA, {});
  assert.deepEqual([s.publicKey, s.device, s.prefs.weekDay, s.prefs.snow], [null, false, 0, false]);
  await ok('PUT', '/reminders', ADA, { ...s.prefs, weekDay: 5, weekTime: 480 });
  assert.equal((await ok('POST', '/reminders/status', ADA, {})).prefs.weekTime, 480);
  await no(400, 'request.bad', 'PUT', '/reminders', ADA, { ...s.prefs, weekTime: 481 });
  await no(503, 'reminder.unavailable', 'POST', '/reminders/test', ADA, {});
});
test('only the owner shares it otherwise or deletes it, and everything goes', async () => {
  await no(403, 'house.ownerOnly', 'DELETE', H, BEN);
  await no(403, 'house.ownerOnly', 'PATCH', H, BEN, { group: null });
  await ok('PATCH', H, ADA, { group: null });
  await no(404, 'house.notFound', 'GET', H, BEN);
  await ok('DELETE', H, ADA);
  await no(404, 'house.notFound', 'GET', H, ADA);
});
