// The tasks: noting one, answering « when? », doing it, and the history. What an answer or a recurrence means is decided in
// shared/task.ts. Whoever answers « I'll do it » promises for themselves: nobody assigns a task to someone else.
import type { Done, Step, Task } from '../shared/api.ts';
import { clockIn, isDay } from '../shared/dates.ts';
import {
  ANSWERS, answerDate, effectiveDue, firstDue, isSize, LIMITS, nextDue, readRepeat, type Answer, type AnswerKind, type Repeat, type Size,
} from '../shared/task.ts'; // biome-ignore format: one list
import type { Ctx } from './houses.ts';
import { photoAddress } from './photos.ts';
import type { Body, Env, HouseRow, TaskRow } from './types.ts';
import { clip, fail, int, json, now, parse, rid } from './util.ts';

const answerOf = (r: TaskRow): Answer | null =>
  r.ans_kind
    ? { kind: r.ans_kind as AnswerKind, when: r.ans_when, date: r.ans_date, text: r.ans_text, who: r.ans_by!, at: r.ans_at! }
    : null;
const view = (r: TaskRow, tz: string, steps: Step[], last: string | null): Task => ({
  id: r.id,
  gear: r.gear,
  title: r.title,
  why: r.why,
  note: r.note,
  size: r.size as Size | null,
  cost: r.cost,
  photo: photoAddress(r.house, r.id, r.photo),
  by: r.by,
  on: clockIn(tz, new Date(r.created)).day,
  repeat: parse<Repeat>(r.repeat),
  due: r.due,
  deadline: r.deadline,
  frost: !!r.frost,
  answer: answerOf(r),
  doneOn: r.done_on,
  last,
  steps,
});
/** The tasks of a house. A one-time task done before `since` is only in the history. */
export async function tasksOf(env: Env, h: Pick<HouseRow, 'id' | 'tz'>, since: string): Promise<Task[]> {
  const [tasks, steps, last] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM chore_tasks WHERE house=? AND (done_on IS NULL OR done_on>=?) ORDER BY created DESC, id').bind(
      h.id,
      since,
    ),
    env.DB.prepare('SELECT s.* FROM chore_steps s JOIN chore_tasks t ON t.id=s.task_id WHERE t.house=? ORDER BY s.pos').bind(h.id),
    env.DB.prepare('SELECT task_id, MAX(day) day FROM chore_done WHERE house=? AND task_id IS NOT NULL GROUP BY task_id').bind(h.id),
  ]);
  const of = new Map<string, Step[]>();
  for (const s of steps.results as { id: string; task_id: string; text: string; size: Size | null; done: number }[])
    of.set(s.task_id, [...(of.get(s.task_id) ?? []), { id: s.id, text: s.text, size: s.size, done: !!s.done }]);
  const days = new Map((last.results as { task_id: string; day: string }[]).map(x => [x.task_id, x.day]));
  return (tasks.results as TaskRow[]).map(r => view(r, h.tz, of.get(r.id) ?? [], days.get(r.id) ?? null));
}
const needTask = async (c: Ctx, id: string): Promise<TaskRow> =>
  (await c.env.DB.prepare('SELECT * FROM chore_tasks WHERE id=? AND house=?').bind(id, c.house.id).first<TaskRow>()) ||
  fail(404, 'task.notFound');

const COLS = [
  'id', 'house', 'gear', 'title', 'why', 'note', 'size', 'cost', 'photo', 'by', 'created', 'repeat', 'due', 'deadline', 'frost',
  'ans_kind', 'ans_when', 'ans_date', 'ans_text', 'ans_by', 'ans_at', 'done_on',
] as const; // biome-ignore format: one list
/** Every column but the photo's and the ones that never change. */
const CHANGES = COLS.filter(k => !['id', 'house', 'gear', 'photo', 'by', 'created'].includes(k));
const insert = (env: Env, r: TaskRow): D1PreparedStatement =>
  env.DB.prepare(`INSERT INTO chore_tasks (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`).bind(...COLS.map(k => r[k]));
const save = (env: Env, r: TaskRow): D1PreparedStatement =>
  env.DB.prepare(`UPDATE chore_tasks SET ${CHANGES.map(k => `${k}=?`).join(',')} WHERE id=?`).bind(...CHANGES.map(k => r[k]), r.id);

/** The fields a person writes, from untrusted input, over the ones there. */
function edited(r: TaskRow, b: Body, today: string): TaskRow {
  const t = { ...r };
  if (b.title !== undefined) t.title = clip(b.title, LIMITS.title) ?? '';
  if (b.why !== undefined) t.why = clip(b.why, LIMITS.text);
  if (b.note !== undefined) t.note = clip(b.note, LIMITS.text);
  if (b.size !== undefined) t.size = b.size === null ? null : isSize(b.size) ? b.size : fail(400, 'request.bad');
  if (b.cost !== undefined) t.cost = b.cost === null ? null : (int(b.cost, 0, LIMITS.cost) ?? fail(400, 'task.badCost'));
  if (b.deadline !== undefined) t.deadline = b.deadline === null ? null : isDay(b.deadline) ? b.deadline : fail(400, 'request.bad');
  if (b.frost !== undefined) t.frost = b.frost ? 1 : 0;
  if (b.repeat !== undefined) {
    const rep = readRepeat(b.repeat);
    if (rep === undefined) fail(400, 'task.badRepeat');
    const text = rep && JSON.stringify(rep);
    if (text !== t.repeat || b.last !== undefined) {
      if (b.last != null && !(isDay(b.last) && b.last <= today)) fail(400, 'request.bad');
      t.repeat = text;
      t.due = rep && firstDue(rep, today, (b.last as string | undefined) ?? null);
    }
  }
  if (b.due !== undefined && t.repeat) t.due = isDay(b.due) ? b.due : fail(400, 'request.bad');
  return t;
}
function stepRows(env: Env, task: string, raw: unknown): D1PreparedStatement[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > LIMITS.steps) return fail(400, 'task.tooManySteps', { max: LIMITS.steps });
  return (raw as (Partial<Step> | null)[]).flatMap((s, pos) => {
    const text = clip(s?.text, LIMITS.title);
    return text
      ? env.DB.prepare('INSERT INTO chore_steps (id, task_id, pos, text, size, done) VALUES (?,?,?,?,?,?)').bind(
          rid(), task, pos, text, isSize(s?.size) ? s.size : null, s?.done ? 1 : 0,
        ) // biome-ignore format: one line
      : [];
  });
}
/** The statements that add a task, for a note or a piece of equipment. */
export function newTask(c: Ctx, b: Body, gear: string | null = null): { id: string; add: D1PreparedStatement[] } {
  const empty = Object.fromEntries(COLS.map(k => [k, null])) as unknown as TaskRow;
  const r = edited(
    { ...empty, id: rid(), house: c.house.id, gear, title: '', photo: 0, by: c.me, created: c.at.toISOString(), frost: 0 },
    b,
    c.today,
  );
  if (!r.title && !b.withPhoto) fail(400, 'task.titleRequired');
  return { id: r.id, add: [insert(c.env, r), ...stepRows(c.env, r.id, b.steps)] };
}
export async function roomForTasks(c: Ctx, more: number): Promise<void> {
  const n = await c.env.DB.prepare('SELECT COUNT(*) n FROM chore_tasks WHERE house=? AND done_on IS NULL')
    .bind(c.house.id)
    .first<number>('n');
  if ((n ?? 0) + more > LIMITS.tasks) fail(400, 'task.tooMany', { max: LIMITS.tasks });
}
/** POST …/tasks: one sentence is enough; or none, when a photo follows (`withPhoto`). */
export async function createTask(c: Ctx, b: Body): Promise<Response> {
  await roomForTasks(c, 1);
  const { id, add } = newTask(c, b);
  await c.env.DB.batch(add);
  return json({ id });
}
/** PATCH …/tasks/:id; `steps`, when given, replaces them all. */
export async function updateTask(c: Ctx, id: string, b: Body): Promise<Response> {
  const cur = await needTask(c, id),
    r = edited(cur, b, c.today);
  if (!r.title && !cur.photo) fail(400, 'task.titleRequired');
  await c.env.DB.batch([
    save(c.env, r),
    ...(b.steps === undefined
      ? []
      : [c.env.DB.prepare('DELETE FROM chore_steps WHERE task_id=?').bind(id), ...stepRows(c.env, id, b.steps)]),
  ]);
  return json({ ok: true });
}
export async function deleteTask(c: Ctx, id: string): Promise<Response> {
  await needTask(c, id);
  await c.env.DB.prepare('DELETE FROM chore_tasks WHERE id=?').bind(id).run();
  return json({ ok: true });
}
/** PUT …/tasks/:id/steps/:step { done } */
export async function checkStep(c: Ctx, id: string, step: string, b: Body): Promise<Response> {
  await needTask(c, id);
  await c.env.DB.prepare('UPDATE chore_steps SET done=? WHERE id=? AND task_id=?')
    .bind(b.done ? 1 : 0, step, id)
    .run();
  return json({ ok: true });
}

/** PUT …/tasks/:id/answer { kind, when?, date?, text? }. Gives the answer, for the notice to whoever asked. */
export async function answerTask(c: Ctx, id: string, b: Body): Promise<{ task: TaskRow; answer: Answer }> {
  const r = await needTask(c, id),
    kind = (ANSWERS as readonly unknown[]).includes(b.kind) ? (b.kind as AnswerKind) : fail(400, 'answer.bad');
  const date = answerDate(kind, b.when, b.date, c.today, c.house.payday);
  if (date === undefined) return fail(400, 'answer.dateRequired');
  const text = clip(b.text, LIMITS.title);
  if (kind === 'hire' && !text) fail(400, 'answer.stepRequired');
  const answer: Answer = {
    kind,
    when: kind === 'do' || kind === 'notBefore' ? String(b.when) : null,
    date,
    text: kind === 'hire' || kind === 'never' ? text : null,
    who: c.me,
    at: c.at.toISOString(),
  };
  await save(c.env, {
    ...r, ans_kind: kind, ans_when: answer.when, ans_date: date, ans_text: answer.text, ans_by: c.me, ans_at: answer.at, done_on: null,
  }).run(); // biome-ignore format: one line
  return { task: r, answer };
}
/** DELETE …/tasks/:id/answer: it waits for an answer again. */
export async function clearAnswer(c: Ctx, id: string): Promise<Response> {
  await save(c.env, { ...(await needTask(c, id)), ...NO_ANSWER }).run();
  return json({ ok: true });
}
const NO_ANSWER = { ans_kind: null, ans_when: null, ans_date: null, ans_text: null, ans_by: null, ans_at: null };

/** POST …/tasks/:id/done { due? }: done today, by whoever says it. A task that comes back gets its one next day, and its
 *  steps start over. `due`: what the page showed; if someone else just did it, nothing is counted twice. */
export async function doTask(c: Ctx, id: string, b: Body): Promise<Response> {
  const r = await needTask(c, id);
  if (r.done_on || (b.due !== undefined && b.due !== r.due)) return json({ ok: true, due: r.due });
  const repeat = parse<Repeat>(r.repeat),
    steps = (await c.env.DB.prepare('SELECT id FROM chore_steps WHERE task_id=? AND done=1').bind(id).all<{ id: string }>()).results;
  const due = repeat && nextDue(repeat, c.today, effectiveDue({ repeat, due: r.due }, c.today));
  const next: TaskRow = { ...r, ...NO_ANSWER, due, done_on: repeat ? null : c.today, deadline: repeat ? null : r.deadline };
  // A one-time task keeps its answer: whoever asked reads who did it, and why.
  if (!repeat) for (const k of Object.keys(NO_ANSWER) as (keyof typeof NO_ANSWER)[]) Object.assign(next, { [k]: r[k] });
  const prev = JSON.stringify({ row: Object.fromEntries(CHANGES.map(k => [k, r[k]])), steps: steps.map(s => s.id) });
  await c.env.DB.batch([
    save(c.env, next),
    ...(repeat ? [c.env.DB.prepare('UPDATE chore_steps SET done=0 WHERE task_id=?').bind(id)] : []),
    c.env.DB.prepare('INSERT INTO chore_done (id, house, task_id, title, who, day, at, cost, prev) VALUES (?,?,?,?,?,?,?,?,?)').bind(
      rid(), c.house.id, id, r.title, c.me, c.today, c.at.toISOString(), r.cost, prev,
    ), // biome-ignore format: one line
  ]);
  return json({ ok: true, due });
}
/** POST …/tasks/:id/undo: takes the last « done » back, as if nothing had been said. */
export async function undoTask(c: Ctx, id: string): Promise<Response> {
  const r = await needTask(c, id);
  const last =
    (await c.env.DB.prepare('SELECT id, prev FROM chore_done WHERE task_id=? ORDER BY at DESC LIMIT 1')
      .bind(id)
      .first<{ id: string; prev: string }>()) || fail(404, 'task.notDone');
  const prev = parse<{ row: Partial<TaskRow>; steps: string[] }>(last.prev);
  // What was rewritten since (its title, its note) stays; when it is due and what was promised come back.
  const { due, deadline, done_on, ans_kind, ans_when, ans_date, ans_text, ans_by, ans_at } = { ...r, ...prev?.row };
  await c.env.DB.batch([
    save(c.env, { ...r, due, deadline, done_on, ans_kind, ans_when, ans_date, ans_text, ans_by, ans_at }),
    c.env.DB.prepare('UPDATE chore_steps SET done=1 WHERE task_id=? AND id IN (SELECT value FROM json_each(?))').bind(
      id,
      JSON.stringify(prev?.steps ?? []),
    ),
    c.env.DB.prepare('DELETE FROM chore_done WHERE id=?').bind(last.id),
  ]);
  return json({ ok: true });
}
/** POST …/tasks/:id/skip: not this time. Its next day comes, and the history says nothing. */
export async function skipTask(c: Ctx, id: string): Promise<Response> {
  const r = await needTask(c, id),
    repeat = parse<Repeat>(r.repeat) || fail(400, 'request.bad'),
    due = effectiveDue({ repeat, due: r.due }, c.today);
  const from = due && due > c.today ? due : c.today;
  await save(c.env, { ...r, ...NO_ANSWER, due: nextDue(repeat, from, due) }).run();
  return json({ ok: true });
}
/** GET …/history[?task=]: the last things done. */
export async function history(c: Ctx, task: string | null): Promise<Response> {
  const rows =
    await c.env.DB.prepare(`SELECT id, task_id task, title, who, day, cost FROM chore_done WHERE house=?1 AND (?2 IS NULL OR task_id=?2)
    ORDER BY at DESC LIMIT 200`)
      .bind(c.house.id, task)
      .all<Done>();
  return json(rows.results);
}
/** POST …/gear { kind, name, tasks }: a piece of equipment and the tasks chosen for it, as the page wrote them. */
export async function createGear(c: Ctx, b: Body): Promise<Response> {
  const name = clip(b.name, LIMITS.name) || fail(400, 'gear.nameRequired'),
    kind = clip(b.kind, 20) || fail(400, 'request.bad'),
    id = rid();
  if (!Array.isArray(b.tasks) || !b.tasks.length || b.tasks.length > 20) return fail(400, 'gear.noTask');
  const n = await c.env.DB.prepare('SELECT COUNT(*) n FROM chore_gear WHERE house=?').bind(c.house.id).first<number>('n');
  if ((n ?? 0) >= LIMITS.gear) fail(400, 'gear.tooMany', { max: LIMITS.gear });
  await roomForTasks(c, b.tasks.length);
  const tasks = b.tasks.flatMap(t => newTask(c, (t && typeof t === 'object' ? t : {}) as Body, id).add);
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO chore_gear (id, house, kind, name, created) VALUES (?,?,?,?,?)').bind(id, c.house.id, kind, name, now()),
    ...tasks,
  ]);
  return json({ id });
}
/** DELETE …/gear/:id: with its tasks. What was done stays in the history. */
export async function deleteGear(c: Ctx, id: string): Promise<Response> {
  const r = await c.env.DB.prepare('DELETE FROM chore_gear WHERE id=? AND house=?').bind(id, c.house.id).run();
  if (!r.meta.changes) fail(404, 'request.notFound');
  return json({ ok: true });
}
