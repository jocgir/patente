// The reminders, by Web Push (server/webpush.ts): the app does the nagging, so that nobody in the house has to.
// - A summary once a week, at the time each person chose.
// - An alert alone only for a day someone promised (to that person), a real deadline or frost (to everyone, or to whoever
//   promised). An alert ignored (not opened, nothing changed) is said once more two days later, then never again.
// - Snow in the forecast, for who asks for it. And whoever noted a task learns its answer at once.
// Pages Functions cannot run on a schedule: the Worker in worker/ calls runReminders() every quarter hour. Times are the
// house's. Touching a notification opens the task; it has no buttons, which iPhone web apps do not have.
import { isLang, type Lang } from 'descaps-common/i18n';
import type { Prefs, ReminderStatus, Task } from '../shared/api.ts';
import { addDays, clockIn, daysBetween, weekday } from '../shared/dates.ts';
import { dayWords } from '../shared/daytext.ts';
import { said } from '../shared/said.ts';
import { bucketOf, effectiveDue, LIMITS, remindDay, type Answer } from '../shared/task.ts';
import { needAccount } from './account.ts';
import { peopleOf } from './houses.ts';
import { t } from './i18n.ts';
import { roundCards } from './rounds.ts';
import { tasksOf } from './tasks.ts';
import type { Body, Env, HouseRow, TaskRow } from './types.ts';
import { fail, inJson, int, json, now } from './util.ts';
import { knownOutlook, refreshWeather, weatherOf, type Weather } from './weather.ts';
import { gone, readTarget, sendPush, type Vapid } from './webpush.ts';

interface Device {
  endpoint: string;
  account: string;
  p256dh: string;
  auth: string;
  lang: string;
}
interface PrefRow {
  account: string;
  weekly: number;
  week_day: number;
  week_time: number;
  alerts: number;
  alert_time: number;
  answers: number;
  snow: number;
}
/** Sunday at 18:00, alerts at 17:00, no snow. */
const DEFAULTS: Omit<PrefRow, 'account'> = { weekly: 1, week_day: 0, week_time: 1080, alerts: 1, alert_time: 1020, answers: 1, snow: 0 };
const prefsView = (p: Omit<PrefRow, 'account'>): Prefs => ({
  weekly: !!p.weekly,
  weekDay: p.week_day,
  weekTime: p.week_time,
  alerts: !!p.alerts,
  alertTime: p.alert_time,
  answers: !!p.answers,
  snow: !!p.snow,
});
/** The VAPID keys, when both are set. */
export const vapidOf = (env: Env): Vapid | null =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.PATENTE_URL || 'https://patente.descaps.ca' }
    : null;

// ---------- The page's routes ----------
/** POST /api/reminders/status { endpoint? } */
export async function reminderStatus(env: Env, req: Request, b: Body): Promise<Response> {
  const me = (await needAccount(env, req)).id;
  const device =
    typeof b.endpoint === 'string' &&
    !!(await env.DB.prepare('SELECT 1 FROM chore_devices WHERE endpoint=? AND account=?').bind(b.endpoint, me).first());
  const prefs = await env.DB.prepare('SELECT * FROM chore_prefs WHERE account=?').bind(me).first<PrefRow>();
  return json({ publicKey: vapidOf(env)?.publicKey ?? null, device, prefs: prefsView(prefs ?? DEFAULTS) } satisfies ReminderStatus);
}
/** PUT /api/reminders { …Prefs }: what this person wants to be told, on all their devices. */
export async function savePrefs(env: Env, req: Request, b: Body): Promise<Response> {
  const me = (await needAccount(env, req)).id,
    bad = (): never => fail(400, 'request.bad');
  const quarter = (x: unknown): number => {
    const n = int(x, 0, 1425) ?? bad();
    return n % 15 ? bad() : n;
  };
  const flag = (x: unknown): number => (x ? 1 : 0);
  await env.DB.prepare(
    `INSERT OR REPLACE INTO chore_prefs (account, weekly, week_day, week_time, alerts, alert_time, answers, snow) VALUES (?,?,?,?,?,?,?,?)`,
  )
    .bind(
      me,
      flag(b.weekly),
      int(b.weekDay, 0, 6) ?? bad(),
      quarter(b.weekTime),
      flag(b.alerts),
      quarter(b.alertTime),
      flag(b.answers),
      flag(b.snow),
    )
    .run();
  return json({ ok: true });
}
/** PUT /api/reminders/device { subscription, lang } */
export async function deviceOn(env: Env, req: Request, b: Body): Promise<Response> {
  const me = (await needAccount(env, req)).id;
  if (!vapidOf(env)) fail(503, 'reminder.unavailable');
  const d = readTarget(b.subscription) || fail(400, 'reminder.badSubscription');
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM chore_devices WHERE account=? AND endpoint<>?')
    .bind(me, d.endpoint)
    .first<number>('n');
  if ((n ?? 0) >= LIMITS.devices) fail(400, 'reminder.tooMany', { max: LIMITS.devices });
  // The same device signed in to another account since: it now reminds this one.
  await env.DB.prepare('INSERT OR REPLACE INTO chore_devices (endpoint, account, p256dh, auth, lang, created) VALUES (?,?,?,?,?,?)')
    .bind(d.endpoint, me, d.p256dh, d.auth, isLang(b.lang) ? b.lang : 'fr', now())
    .run();
  return json({ ok: true });
}
/** POST /api/reminders/off { endpoint } */
export async function deviceOff(env: Env, req: Request, b: Body): Promise<Response> {
  const me = (await needAccount(env, req)).id;
  await env.DB.prepare('DELETE FROM chore_devices WHERE endpoint=? AND account=?')
    .bind(String(b.endpoint ?? ''), me)
    .run();
  return json({ ok: true });
}
/** POST /api/reminders/renew { oldEndpoint, subscription }: the browser replaced its subscription (the service worker). */
export async function deviceRenew(env: Env, req: Request, b: Body): Promise<Response> {
  const me = (await needAccount(env, req)).id,
    d = readTarget(b.subscription) || fail(400, 'reminder.badSubscription');
  await env.DB.prepare('UPDATE OR REPLACE chore_devices SET endpoint=?, p256dh=?, auth=? WHERE endpoint=? AND account=?')
    .bind(d.endpoint, d.p256dh, d.auth, String(b.oldEndpoint ?? ''), me)
    .run();
  return json({ ok: true });
}
/** POST /api/reminders/seen { ref }: the person opened the notification, so it is not said again. */
export async function reminderSeen(env: Env, req: Request, b: Body): Promise<Response> {
  const me = (await needAccount(env, req)).id;
  await env.DB.prepare('UPDATE chore_sends SET seen=1 WHERE account=? AND ref=?')
    .bind(me, String(b.ref ?? ''))
    .run();
  return json({ ok: true });
}
/** POST /api/reminders/test: a notification now, on this person's devices. */
export async function testReminder(env: Env, req: Request): Promise<Response> {
  const me = (await needAccount(env, req)).id;
  if (!vapidOf(env)) fail(503, 'reminder.unavailable');
  const n = await push(env, [me], lang => ({
    title: t(lang, 'push.testTitle'),
    body: t(lang, 'push.testBody'),
    url: '/#reminders',
    tag: 'test',
  }));
  if (!n) fail(502, 'reminder.testFailed');
  return json({ ok: true });
}

// ---------- Sending ----------
export interface Message {
  title: string;
  body: string;
  url: string;
  tag: string;
}
type Send = typeof sendPush;
/** Sends a message to every device of some accounts, each in its language. A device its push service forgot is removed.
 *  Gives how many it reached. */
async function push(env: Env, accounts: string[], message: (lang: Lang) => Message, send: Send = sendPush): Promise<number> {
  const v = vapidOf(env);
  if (!v || !accounts.length) return 0;
  const devices = await env.DB.prepare(`SELECT * FROM chore_devices WHERE account ${inJson}`).bind(JSON.stringify(accounts)).all<Device>();
  let sent = 0;
  for (const d of devices.results)
    try {
      const status = await send(d, JSON.stringify(message(isLang(d.lang) ? d.lang : 'fr')), v, 6 * 3600);
      if (gone(status)) await env.DB.prepare('DELETE FROM chore_devices WHERE endpoint=?').bind(d.endpoint).run();
      else if (status < 400) sent++;
    } catch (e) {
      console.log('Push:', (e as Error).message);
    }
  return sent;
}
const taskUrl = (house: string, task: string, ref?: string): string =>
  `/#h=${encodeURIComponent(house)}&t=${encodeURIComponent(task)}${ref ? `&seen=${encodeURIComponent(ref)}` : ''}`;
const titleOf = (lang: Lang, title: string): string => title || t(lang, 'push.photoOnly');

/** Tells whoever noted a task what was answered, unless they answered it themselves. */
export async function tellAnswer(env: Env, h: HouseRow, task: TaskRow, a: Answer, send?: Send): Promise<number> {
  if (task.by === a.who) return 0;
  const people = await peopleOf(env, h);
  if (!(task.by in people)) return 0;
  const p = await env.DB.prepare('SELECT answers FROM chore_prefs WHERE account=?').bind(task.by).first<number>('answers');
  if (p === 0) return 0;
  return push(
    env,
    [task.by],
    lang => ({
      title: titleOf(lang, task.title),
      body: t(lang, 'push.answer', {
        name: people[a.who] ?? '?',
        answer: said(
          a,
          (k, x) => t(lang, k, x),
          d => dayWords(lang, d),
        ),
      }),
      url: taskUrl(h.id, task.id),
      tag: 'answer-' + task.id,
    }),
    send,
  );
}

/** Something to say alone, from its day on. `to`: null for everyone. `ref` names what it is about: a new promise, a new ref. */
interface Alert {
  ref: string;
  day: string;
  to: string | null;
  message: (lang: Lang) => Message;
}
/** How many days late an alert may still go (the Worker was down), and when an ignored one is said again. */
const LATE = 3,
  AGAIN = 2;
export function alertsOf(
  h: Pick<HouseRow, 'id' | 'tz'>,
  tasks: Task[],
  today: string,
  weather: { snow: number; frost: number | null } | null,
): Alert[] {
  const out: Alert[] = [];
  for (const x of tasks) {
    const bucket = bucketOf(x, today, weather?.frost != null),
      promise = x.answer && remindDay(x.answer, clockIn(h.tz, new Date(x.answer.at)).day),
      about = (ref: string, body: (lang: Lang) => string) => (lang: Lang): Message => ({ title: titleOf(lang, x.title), body: body(lang), url: taskUrl(h.id, x.id, ref), tag: 'task-' + x.id }); // biome-ignore format: one line
    const by = bucket === 'promised' || bucket === 'alert' ? (x.answer?.who ?? null) : null;
    if (bucket === 'done' || bucket === 'closed') continue;
    if (bucket === 'alert') {
      const ref = `frost:${x.id}:${effectiveDue(x, today) ?? ''}`;
      out.push({ ref, day: today, to: by, message: about(ref, lang => t(lang, 'push.frost', { t: weather!.frost! })) });
    } else if (x.deadline && x.deadline >= today) {
      const ref = `deadline:${x.id}:${x.deadline}`;
      out.push({
        ref,
        day: addDays(x.deadline, -1),
        to: by,
        message: about(ref, lang => t(lang, 'push.deadline', { date: dayWords(lang, x.deadline!) })),
      });
    }
    if (promise && bucket === 'promised') {
      const ref = `promise:${x.id}:${x.answer!.at}`;
      out.push({
        ref,
        day: promise,
        to: x.answer!.who,
        message: about(ref, lang =>
          t(lang, 'push.promise', {
            answer: said(
              x.answer!,
              (k, p) => t(lang, k, p),
              d => dayWords(lang, d),
            ),
          }),
        ),
      });
    }
  }
  return out;
}

/** The Worker's run: refreshes the weather, then sends what is due. Marked before it is sent, so that a run that fails
 *  halfway never says the same thing twice. `send`, `source`: stand-ins in the tests. */
export async function runReminders(env: Env, at: Date, send: Send = sendPush, source: Weather = weatherOf(env)): Promise<{ sent: number }> {
  const houses = (await env.DB.prepare('SELECT * FROM chore_houses').all<HouseRow>()).results,
    devices = new Set(
      (await env.DB.prepare('SELECT DISTINCT account FROM chore_devices').all<{ account: string }>()).results.map(d => d.account),
    ),
    prefs = new Map((await env.DB.prepare('SELECT * FROM chore_prefs').all<PrefRow>()).results.map(p => [p.account, p]));
  let sent = 0;
  for (const h of houses)
    try {
      await refreshWeather(env, h, at, source);
      if (vapidOf(env)) sent += await runHouse(env, h, at, send, devices, prefs);
    } catch (e) {
      // One house's trouble is not the others'.
      console.log('Reminders:', (e as Error).message);
    }
  return { sent };
}
async function runHouse(env: Env, h: HouseRow, at: Date, send: Send, devices: Set<string>, prefs: Map<string, PrefRow>): Promise<number> {
  const { day, minutes } = clockIn(h.tz, at),
    pref = (a: string): Omit<PrefRow, 'account'> => prefs.get(a) ?? DEFAULTS;
  const people = await peopleOf(env, h),
    // Someone who left the household answers no more: everyone is asked.
    asked = h.responder && h.responder in people ? h.responder : null;
  const anyone = Object.keys(people).filter(a => devices.has(a)),
    alerted = anyone.filter(a => minutes >= pref(a).alert_time),
    weekly = anyone.filter(a => pref(a).weekly && pref(a).week_day === weekday(day) && minutes >= pref(a).week_time);
  if (!alerted.length && !weekly.length) return 0;
  const tasks = await tasksOf(env, h, day),
    weather = await knownOutlook(env, h, at);
  let sent = 0;
  const alerts = alertsOf(h, tasks, day, weather);
  for (const a of alerts) {
    if (a.day > day || daysBetween(a.day, day) > LATE + AGAIN) continue;
    for (const who of alerted.filter(p => pref(p).alerts && (a.to === null || a.to === p)))
      if (await claim(env, who, a.ref, day, daysBetween(a.day, day) <= LATE)) sent += await push(env, [who], a.message, send);
  }
  if (weather?.snow)
    for (const who of alerted.filter(p => pref(p).snow))
      if (await claim(env, who, `snow:${h.id}:${day}`, day, true, false))
        sent += await push(
          env,
          [who],
          lang => ({
            title: t(lang, 'push.snowTitle', { cm: weather.snow }),
            body: t(lang, 'push.snow'),
            url: `/#h=${encodeURIComponent(h.id)}`,
            tag: 'snow',
          }),
          send,
        );
  for (const who of weekly) {
    if (!(await claim(env, who, `week:${h.id}:${day}`, day, true, false))) continue;
    const n = { now: 0, promised: 0, inbox: 0 };
    for (const x of tasks) {
      const b = bucketOf(x, day, weather?.frost != null);
      if (b === 'now' || b === 'alert') n.now++;
      if (b === 'promised' && x.answer!.who === who) n.promised++;
      if (b === 'inbox' && (asked ?? who) === who) n.inbox++;
    }
    n.now += (await roundCards(env, h.id, day)).filter(r => r.due).length;
    // A week with nothing to say says nothing.
    if (n.now + n.promised + n.inbox)
      sent += await push(
        env,
        [who],
        lang => ({ title: t(lang, 'push.weekTitle'), body: t(lang, 'push.week', n), url: `/#h=${encodeURIComponent(h.id)}`, tag: 'week' }),
        send,
      );
  }
  return sent;
}
/** Whether it is this run's to say: the first time (`first`: not too late for it), or once more when it was ignored. */
async function claim(env: Env, account: string, ref: string, day: string, first: boolean, again = true): Promise<boolean> {
  if (first) {
    const r = await env.DB.prepare('INSERT OR IGNORE INTO chore_sends (account, ref, day) VALUES (?,?,?)').bind(account, ref, day).run();
    if (r.meta.changes) return true;
  }
  if (!again) return false;
  const r = await env.DB.prepare('UPDATE chore_sends SET n=2, day=? WHERE account=? AND ref=? AND n=1 AND seen=0 AND day<=?')
    .bind(day, account, ref, addDays(day, -AGAIN))
    .run();
  return r.meta.changes > 0;
}
