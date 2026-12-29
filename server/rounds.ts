// The rounds: items × steps, one model for the robots (continuous), the windows (campaign) and the snow (event). When a
// cell is to do is decided in shared/round.ts. Anyone in the household checks; the round says when, only an item's detail
// says who.
import type { Checked, CheckLog, Round, RoundCard, RoundItem, RoundStep } from '../shared/api.ts';
import { addDays } from '../shared/dates.ts';
import type { Outlook } from '../shared/outlook.ts';
import { cellState, ICONS, isMode, undoes, type Cell, type Mode, type RoundIcon } from '../shared/round.ts';
import { firstDue, LIMITS, nextDue, readRepeat, type Repeat } from '../shared/task.ts';
import type { Ctx } from './houses.ts';
import type { Body, Env, RoundRow } from './types.ts';
import { clip, fail, inJson, int, json, now, parse, rid } from './util.ts';

type CellRow = { item_id: string; step_id: string; every: number | null; na: number; missed: number; fresh: number; day: string | null; at: string | null; turn: number | null }; // biome-ignore format: one line
const CELLS = `SELECT x.*, k.day, k.at, k.turn FROM chore_cells x JOIN chore_items i ON i.id=x.item_id
  LEFT JOIN chore_checks k ON k.id=(SELECT id FROM chore_checks WHERE item_id=x.item_id AND step_id=x.step_id ORDER BY at DESC, id LIMIT 1)`;
const cellOf = (x: CellRow): Cell => ({
  item: x.item_id,
  step: x.step_id,
  every: x.every,
  na: !!x.na,
  missed: !!x.missed,
  fresh: x.fresh,
  day: x.day,
  at: x.at,
  turn: x.turn,
});
interface Loaded {
  row: RoundRow;
  items: RoundItem[];
  steps: RoundStep[];
  cells: Cell[];
}
async function load(env: Env, rounds: RoundRow[]): Promise<Loaded[]> {
  if (!rounds.length) return [];
  const ids = JSON.stringify(rounds.map(r => r.id));
  const [items, steps, cells] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM chore_items WHERE round_id ${inJson} ORDER BY pos, id`).bind(ids),
    env.DB.prepare(`SELECT * FROM chore_round_steps WHERE round_id ${inJson} ORDER BY pos, id`).bind(ids),
    env.DB.prepare(`${CELLS} WHERE i.round_id ${inJson}`).bind(ids),
  ]);
  const roundOf = new Map((items.results as { id: string; round_id: string }[]).map(i => [i.id, i.round_id]));
  return rounds.map(row => ({
    row,
    items: (items.results as (RoundItem & { round_id: string })[])
      .filter(i => i.round_id === row.id)
      .map(({ id, name, place, threshold }) => ({ id, name, place, threshold })),
    steps: (steps.results as (RoundStep & { round_id: string })[])
      .filter(s => s.round_id === row.id)
      .map(({ id, name, every }) => ({ id, name, every })),
    cells: (cells.results as CellRow[]).filter(x => roundOf.get(x.item_id) === row.id).map(cellOf),
  }));
}
function card({ row, items, cells }: Loaded, today: string): RoundCard {
  const mode = row.mode as Mode,
    states = cells.map(x => cellState({ mode, turn: row.turn }, x, items.find(i => i.id === x.item)?.threshold ?? null, today)),
    n = (s: string): number => states.filter(x => x === s).length;
  return {
    id: row.id,
    name: row.name,
    mode,
    icon: row.icon as RoundIcon,
    opened: row.opened,
    due: n('due'),
    done: n('done'),
    total: states.length - n('na'),
    nextOn: row.next_on,
  };
}
/** Opens the next turn of the campaigns whose date has come: what was left undone comes first in the new one. */
async function openCampaigns(env: Env, rows: RoundRow[], today: string): Promise<boolean> {
  const due = rows.filter(r => r.mode === 'campaign' && r.next_on && r.next_on <= today);
  for (const r of due) await newTurn(env, r, today);
  return due.length > 0;
}
/** Two people at once open one turn only: every statement asks for the turn it knew. */
async function newTurn(env: Env, r: RoundRow, today: string): Promise<void> {
  const repeat = parse<Repeat>(r.repeat);
  await env.DB.batch([
    env.DB.prepare(`UPDATE chore_cells SET missed=(na=0 AND NOT EXISTS (SELECT 1 FROM chore_checks k
        WHERE k.item_id=chore_cells.item_id AND k.step_id=chore_cells.step_id AND k.turn=?2))
      WHERE item_id IN (SELECT id FROM chore_items WHERE round_id=?1) AND EXISTS (SELECT 1 FROM chore_rounds WHERE id=?1 AND turn=?2)`).bind(
      r.id,
      r.turn,
    ),
    env.DB.prepare('UPDATE chore_rounds SET turn=turn+1, opened=?, next_on=? WHERE id=? AND turn=?').bind(
      today,
      repeat && nextDue(repeat, today, null),
      r.id,
      r.turn,
    ),
  ]);
}
const rowsOf = async (env: Env, house: string): Promise<RoundRow[]> =>
  (await env.DB.prepare('SELECT * FROM chore_rounds WHERE house=? ORDER BY created, id').bind(house).all<RoundRow>()).results;
export async function roundCards(env: Env, house: string, today: string): Promise<RoundCard[]> {
  let rows = await rowsOf(env, house);
  if (await openCampaigns(env, rows, today)) rows = await rowsOf(env, house);
  return (await load(env, rows)).map(l => card(l, today));
}
const needRound = async (c: Ctx, id: string): Promise<RoundRow> =>
  (await c.env.DB.prepare('SELECT * FROM chore_rounds WHERE id=? AND house=?').bind(id, c.house.id).first<RoundRow>()) ||
  fail(404, 'round.notFound');

export async function roundView(c: Ctx, id: string, weather: Outlook | null): Promise<Round> {
  let row = await needRound(c, id);
  if (await openCampaigns(c.env, [row], c.today)) row = await needRound(c, id);
  const [l] = await load(c.env, [row]);
  return {
    ...card(l, c.today),
    turn: row.turn,
    today: c.today,
    repeat: parse<Repeat>(row.repeat),
    fallen: row.fallen,
    falls: row.falls,
    items: l.items,
    steps: l.steps,
    cells: l.cells,
    weather: row.mode === 'event' ? weather : null,
    place: c.house.place,
  };
}

// ---------- Making and changing one ----------
const obj = (x: unknown): Body => (x && typeof x === 'object' ? (x as Body) : {});
const everyOf = (mode: string, raw: unknown): number | null => (mode === 'continuous' ? (int(raw, 1, 400) ?? 7) : null);
const thresholdOf = (mode: string, raw: unknown): number | null => (mode === 'event' ? (int(raw, 1, 100) ?? 5) : null);
const addItem = (env: Env, r: Pick<RoundRow, 'id' | 'mode'>, pos: number, b: Body): { id: string; add: D1PreparedStatement } => {
  const id = rid(),
    name = clip(b.name, LIMITS.name) || fail(400, 'round.nameRequired');
  return {
    id,
    add: env.DB.prepare('INSERT INTO chore_items (id, round_id, pos, name, place, threshold) VALUES (?,?,?,?,?,?)').bind(
      id, r.id, pos, name, clip(b.place, LIMITS.name), thresholdOf(r.mode, b.threshold),
    ), // biome-ignore format: one line
  };
};
const addStep = (env: Env, r: Pick<RoundRow, 'id' | 'mode'>, pos: number, b: Body): { id: string; add: D1PreparedStatement } => {
  const id = rid(),
    name = clip(b.name, LIMITS.name) || fail(400, 'round.nameRequired');
  return {
    id,
    add: env.DB.prepare('INSERT INTO chore_round_steps (id, round_id, pos, name, every) VALUES (?,?,?,?,?)').bind(
      id, r.id, pos, name, everyOf(r.mode, b.every),
    ), // biome-ignore format: one line
  };
};
/** The cells still missing from a round: every item has one for every step, at the step's rhythm. */
const fillCells = (env: Env, round: string): D1PreparedStatement =>
  env.DB.prepare(`INSERT OR IGNORE INTO chore_cells (item_id, step_id, every) SELECT i.id, s.id, s.every
    FROM chore_items i JOIN chore_round_steps s ON s.round_id=i.round_id WHERE i.round_id=?`).bind(round);

/** POST …/rounds { name, mode, icon, repeat?, steps: [{ name, every? }], items: [{ name, place?, threshold?, na?: [step index] }] } */
export async function createRound(c: Ctx, b: Body): Promise<Response> {
  const { env } = c,
    name = clip(b.name, LIMITS.name) || fail(400, 'round.nameRequired'),
    mode = isMode(b.mode) ? b.mode : fail(400, 'request.bad'),
    icon = (ICONS as readonly unknown[]).includes(b.icon) ? (b.icon as string) : 'round',
    repeat = mode === 'campaign' ? readRepeat(b.repeat) : null;
  if (repeat === undefined || repeat?.kind === 'interval') fail(400, 'task.badRepeat');
  const rawSteps = Array.isArray(b.steps) ? b.steps.map(obj) : [],
    rawItems = Array.isArray(b.items) ? b.items.map(obj) : [];
  if (!rawSteps.length || rawSteps.length > LIMITS.roundSteps || rawItems.length > LIMITS.items) fail(400, 'round.badSize');
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM chore_rounds WHERE house=?').bind(c.house.id).first<number>('n');
  if ((n ?? 0) >= LIMITS.rounds) fail(400, 'round.tooMany', { max: LIMITS.rounds });
  const r = { id: rid(), mode },
    steps = rawSteps.map((s, i) => addStep(env, r, i, s)),
    items = rawItems.map((x, i) => addItem(env, r, i, x));
  const na = rawItems.flatMap((x, i) =>
    (Array.isArray(x.na) ? x.na : []).flatMap(s => (steps[s as number] ? [[items[i].id, steps[s as number].id]] : [])),
  );
  await env.DB.batch([
    env.DB.prepare('INSERT INTO chore_rounds (id, house, name, mode, icon, opened, repeat, next_on, created) VALUES (?,?,?,?,?,?,?,?,?)').bind(
      r.id, c.house.id, name, mode, icon, c.today, repeat && JSON.stringify(repeat), repeat && nextDue(repeat, c.today, null), now(),
    ), // biome-ignore format: one line
    ...steps.map(s => s.add),
    ...items.map(i => i.add),
    fillCells(env, r.id),
    ...na.map(([i, s]) => env.DB.prepare('UPDATE chore_cells SET na=1 WHERE item_id=? AND step_id=?').bind(i, s)),
  ]);
  return json({ id: r.id });
}
/** PATCH …/rounds/:id { name?, repeat?, order?: item ids, restart?: a new campaign now, melted?: no snow left anywhere } */
export async function updateRound(c: Ctx, id: string, b: Body): Promise<Response> {
  const { DB } = c.env,
    r = await needRound(c, id),
    todo: D1PreparedStatement[] = [];
  if (b.name !== undefined)
    todo.push(
      DB.prepare('UPDATE chore_rounds SET name=? WHERE id=?').bind(clip(b.name, LIMITS.name) || fail(400, 'round.nameRequired'), id),
    );
  if (b.repeat !== undefined && r.mode === 'campaign') {
    const rep = readRepeat(b.repeat);
    if (rep === undefined || rep?.kind === 'interval') fail(400, 'task.badRepeat');
    todo.push(
      DB.prepare('UPDATE chore_rounds SET repeat=?, next_on=? WHERE id=?').bind(
        rep && JSON.stringify(rep),
        rep && firstDue(rep, addDays(c.today, 1)),
        id,
      ),
    );
  }
  if (Array.isArray(b.order))
    todo.push(
      DB.prepare(
        'UPDATE chore_items SET pos=COALESCE((SELECT key FROM json_each(?1) WHERE value=chore_items.id), pos+1000) WHERE round_id=?2',
      ).bind(JSON.stringify(b.order), id),
    );
  if (b.melted && r.mode === 'event') {
    todo.push(DB.prepare('UPDATE chore_cells SET fresh=0 WHERE item_id IN (SELECT id FROM chore_items WHERE round_id=?)').bind(id));
    todo.push(DB.prepare('UPDATE chore_rounds SET turn=turn+1, opened=?, fallen=0, falls=0 WHERE id=?').bind(c.today, id));
  }
  if (todo.length) await DB.batch(todo);
  if (b.restart && r.mode === 'campaign') await newTurn(c.env, r, c.today);
  return json({ ok: true });
}
export async function deleteRound(c: Ctx, id: string): Promise<Response> {
  await needRound(c, id);
  await c.env.DB.prepare('DELETE FROM chore_rounds WHERE id=?').bind(id).run();
  return json({ ok: true });
}
/** POST …/rounds/:id/items { items: [{ name, place?, threshold? }] } or …/steps { name, every? } */
export async function addToRound(c: Ctx, id: string, what: string, b: Body): Promise<Response> {
  const r = await needRound(c, id),
    table = what === 'items' ? 'chore_items' : 'chore_round_steps',
    raw = what === 'items' ? (Array.isArray(b.items) ? b.items.map(obj) : []) : [b];
  const at = (await c.env.DB.prepare(`SELECT COUNT(*) n, COALESCE(MAX(pos), -1) last FROM ${table} WHERE round_id=?`)
    .bind(id)
    .first<{ n: number; last: number }>())!;
  if (!raw.length || at.n + raw.length > (what === 'items' ? LIMITS.items : LIMITS.roundSteps)) fail(400, 'round.badSize');
  const made = raw.map((x, i) => (what === 'items' ? addItem : addStep)(c.env, r, at.last + 1 + i, x).add);
  await c.env.DB.batch([...made, fillCells(c.env, id)]);
  return json({ ok: true });
}
/** PATCH …/rounds/:id/items/:part { name?, place?, threshold? } or …/steps/:part { name? } */
export async function updatePart(c: Ctx, id: string, what: string, part: string, b: Body): Promise<Response> {
  const r = await needRound(c, id),
    { DB } = c.env,
    todo: D1PreparedStatement[] = [];
  const set = (table: string, col: string, v: string | number | null): number =>
    todo.push(DB.prepare(`UPDATE ${table} SET ${col}=? WHERE id=? AND round_id=?`).bind(v, part, id));
  const table = what === 'items' ? 'chore_items' : 'chore_round_steps';
  if (b.name !== undefined) set(table, 'name', clip(b.name, LIMITS.name) || fail(400, 'round.nameRequired'));
  if (what === 'items' && b.place !== undefined) set(table, 'place', clip(b.place, LIMITS.name));
  if (what === 'items' && b.threshold !== undefined && r.mode === 'event')
    set(table, 'threshold', int(b.threshold, 1, 100) ?? fail(400, 'request.bad'));
  if (todo.length) await DB.batch(todo);
  return json({ ok: true });
}
export async function deletePart(c: Ctx, id: string, what: string, part: string): Promise<Response> {
  await needRound(c, id);
  const table = what === 'items' ? 'chore_items' : 'chore_round_steps';
  if (
    what === 'steps' &&
    ((await c.env.DB.prepare(`SELECT COUNT(*) n FROM ${table} WHERE round_id=?`).bind(id).first<number>('n')) ?? 0) < 2
  )
    fail(400, 'round.lastStep');
  await c.env.DB.prepare(`DELETE FROM ${table} WHERE id=? AND round_id=?`).bind(part, id).run();
  return json({ ok: true });
}
/** PATCH …/rounds/:id/cells/:item/:step { every?, na? } */
export async function updateCell(c: Ctx, id: string, item: string, step: string, b: Body): Promise<Response> {
  const r = await needRound(c, id),
    { DB } = c.env,
    todo: D1PreparedStatement[] = [];
  const set = (col: string, v: number): number =>
    todo.push(
      DB.prepare(`UPDATE chore_cells SET ${col}=? WHERE item_id=? AND step_id=? AND item_id IN (SELECT id FROM chore_items WHERE round_id=?)`).bind(
        v, item, step, id,
      ), // biome-ignore format: one line
    );
  if (b.every !== undefined && r.mode === 'continuous') set('every', int(b.every, 1, 400) ?? fail(400, 'request.bad'));
  if (b.na !== undefined) set('na', b.na ? 1 : 0);
  if (todo.length) await DB.batch(todo);
  return json({ ok: true });
}

// ---------- Checking ----------
/** POST …/rounds/:id/check { cells: [[item, step]], on }. On: each cell not already done today (or in this turn, or since the
 *  last snow) is; two people checking at once count once. Off: takes those last checks back. */
export async function checkCells(c: Ctx, id: string, b: Body, weather: Outlook | null): Promise<Response> {
  const { DB } = c.env,
    r = await needRound(c, id),
    raw = Array.isArray(b.cells) ? b.cells : [];
  if (!raw.length || raw.length > LIMITS.items * LIMITS.roundSteps) fail(400, 'request.bad');
  const wanted = new Set(raw.map(x => (Array.isArray(x) ? `${x[0]} ${x[1]}` : '')));
  const [l] = await load(c.env, [r]),
    like = { mode: r.mode as Mode, turn: r.turn },
    cells = l.cells.filter(x => !x.na && wanted.has(`${x.item} ${x.step}`));
  const checks: string[] = [];
  if (b.on) {
    const todo = cells.filter(x => !undoes(like, x, c.today) && !(like.mode === 'event' && x.fresh === 0));
    await run(
      DB,
      todo.flatMap(x => {
        const check = rid();
        checks.push(check);
        return [
          DB.prepare(`INSERT INTO chore_checks (id, item_id, step_id, who, day, at, turn, cm) SELECT ?,?,?,?,?,?,?,?
            WHERE NOT EXISTS (SELECT 1 FROM chore_checks WHERE item_id=?2 AND step_id=?3 AND at>?9)`).bind(
            check, x.item, x.step, c.me, c.today, c.at.toISOString(), r.turn, x.fresh, x.at ?? '',
          ), // biome-ignore format: one line
          DB.prepare('UPDATE chore_cells SET missed=0, fresh=MAX(0, fresh-?) WHERE item_id=? AND step_id=? AND EXISTS (SELECT 1 FROM chore_checks WHERE id=?)').bind(
            x.fresh, x.item, x.step, check,
          ), // biome-ignore format: one line
        ];
      }),
    );
  } else {
    const back = cells.filter(x => undoes(like, x, c.today));
    const last = await DB.prepare(`SELECT k.id, k.item_id || ' ' || k.step_id cell FROM chore_checks k JOIN chore_items i ON i.id=k.item_id
      WHERE i.round_id=? AND k.id=(SELECT id FROM chore_checks WHERE item_id=k.item_id AND step_id=k.step_id ORDER BY at DESC, id LIMIT 1)`)
      .bind(id)
      .all<{ id: string; cell: string }>();
    await takeBack(
      DB,
      last.results.filter(k => back.some(x => `${x.item} ${x.step}` === k.cell)).map(k => k.id),
    );
  }
  return json({ round: await roundView(c, id, weather), checks } satisfies Checked);
}
/** A batch of any length, or none. */
async function run(db: D1Database, list: D1PreparedStatement[]): Promise<void> {
  if (list.length) await db.batch(list);
}
const takeBack = (db: D1Database, checks: string[]): Promise<void> =>
  run(
    db,
    checks.flatMap(k => [
      db
        .prepare(`UPDATE chore_cells SET fresh=fresh+(SELECT cm FROM chore_checks WHERE id=?1)
        WHERE (item_id, step_id)=(SELECT item_id, step_id FROM chore_checks WHERE id=?1)`)
        .bind(k),
      db.prepare('DELETE FROM chore_checks WHERE id=?').bind(k),
    ]),
  );
/** POST …/rounds/:id/undo { checks }: takes back the checks just made, whatever they were. */
export async function undoChecks(c: Ctx, id: string, b: Body, weather: Outlook | null): Promise<Response> {
  await needRound(c, id);
  const found = await c.env.DB.prepare(
    `SELECT k.id FROM chore_checks k JOIN chore_items i ON i.id=k.item_id WHERE i.round_id=? AND k.id ${inJson}`,
  )
    .bind(id, JSON.stringify(Array.isArray(b.checks) ? b.checks : []))
    .all<{ id: string }>();
  await takeBack(
    c.env.DB,
    found.results.map(k => k.id),
  );
  return json({ round: await roundView(c, id, weather), checks: [] } satisfies Checked);
}
/** GET …/rounds/:id/items/:item: who did it, the last times. */
export async function itemLog(c: Ctx, id: string, item: string): Promise<Response> {
  await needRound(c, id);
  const rows = await c.env.DB.prepare(`SELECT k.step_id step, k.who, k.at, k.day FROM chore_checks k JOIN chore_items i ON i.id=k.item_id
    WHERE i.round_id=? AND k.item_id=? ORDER BY k.at DESC LIMIT 40`)
    .bind(id, item)
    .all<CheckLog>();
  return json(rows.results);
}

// ---------- Snow ----------
/** A round forgets the snow of a spell this many days after its last flake, once nothing is left to clear. */
const SPELL_DAYS = 3;
/** The statements for new snow on a house's event rounds. The same round goes on: each zone adds what fell since it was last
 *  cleared. `guard`: a condition on the database (one bound value) that must still hold, so the same snow never counts twice. */
export async function snowed(
  env: Env,
  house: string,
  cm: number,
  today: string,
  at: Date,
  guard?: { sql: string; value: number },
): Promise<D1PreparedStatement[]> {
  const rows = (await rowsOf(env, house)).filter(r => r.mode === 'event'),
    and = guard ? ` AND ${guard.sql}` : '',
    more = guard ? [guard.value] : [];
  const loaded = await load(env, rows);
  return loaded.flatMap(l => {
    const r = l.row,
      quiet = !r.last_fall || at.getTime() - Date.parse(r.last_fall) > SPELL_DAYS * 864e5,
      fresh = quiet && card(l, today).due === 0,
      sameFall = !fresh && r.last_fall && at.getTime() - Date.parse(r.last_fall) < 6 * 36e5;
    return [
      env.DB.prepare(
        `UPDATE chore_cells SET fresh=fresh+? WHERE na=0 AND item_id IN (SELECT id FROM chore_items WHERE round_id=?)${and}`,
      ).bind(cm, r.id, ...more),
      env.DB.prepare(`UPDATE chore_rounds SET turn=turn+?, opened=?, fallen=?+?, falls=?, last_fall=? WHERE id=?${and}`).bind(
        fresh ? 1 : 0, fresh ? today : r.opened, fresh ? 0 : r.fallen, cm, fresh ? 1 : r.falls + (sameFall ? 0 : 1), at.toISOString(), r.id, ...more,
      ), // biome-ignore format: one line
    ];
  });
}
/** POST …/rounds/:id/snow { cm }: someone says it snowed (without a town, or when the weather is wrong). */
export async function saySnow(c: Ctx, id: string, b: Body, weather: Outlook | null): Promise<Response> {
  if ((await needRound(c, id)).mode !== 'event') fail(400, 'request.bad');
  await run(c.env.DB, await snowed(c.env, c.house.id, int(b.cm, 1, 100) ?? fail(400, 'request.bad'), c.today, c.at));
  return json({ round: await roundView(c, id, weather), checks: [] } satisfies Checked);
}
