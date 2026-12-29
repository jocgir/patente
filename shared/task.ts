// The rules of a task, shared by the server, the reminders and the page: when it comes back, what its answer means, and
// where it shows on Home. Pure functions: `today` is always given.
import { addDays, addMonths, daysBetween, isDay, isMonthDay, monthEnd, nextMonthDay, weekday } from './dates.ts';

export const SIZES = ['m15', 'h1', 'half', 'day'] as const;
export type Size = (typeof SIZES)[number];
export const isSize = (x: unknown): x is Size => (SIZES as readonly unknown[]).includes(x);

export const LIMITS = {
  title: 200, text: 2000, name: 80, steps: 30, tasks: 1000, gear: 60, rounds: 30, items: 200, roundSteps: 8,
  photoBytes: 1_200_000, houseBytes: 150_000_000, cost: 100_000_000, houses: 10, devices: 20,
}; // biome-ignore format: one table

// ---------- Recurrence ----------
/** « interval »: so long after it was last done, only between two dates of the year when `from` and `to` are given (the
 *  lawn). « season »: at these dates of the year. */
export type Repeat =
  { kind: 'interval'; n: number; unit: 'day' | 'week' | 'month'; from?: string; to?: string } | { kind: 'season'; dates: string[] };

/** A recurrence from untrusted input: null for none, undefined when it is not valid. */
export function readRepeat(raw: unknown): Repeat | null | undefined {
  if (raw == null) return null;
  const r = raw as Record<string, unknown>;
  if (r.kind === 'season') {
    const dates = Array.isArray(r.dates) ? [...new Set(r.dates)].sort() : [];
    return dates.length && dates.length <= 12 && dates.every(isMonthDay) ? { kind: 'season', dates: dates as string[] } : undefined;
  }
  if (r.kind !== 'interval' || !Number.isInteger(r.n) || (r.n as number) < 1 || (r.n as number) > 400) return undefined;
  if (r.unit !== 'day' && r.unit !== 'week' && r.unit !== 'month') return undefined;
  const out: Repeat = { kind: 'interval', n: r.n as number, unit: r.unit };
  if (r.from == null && r.to == null) return out;
  return isMonthDay(r.from) && isMonthDay(r.to) ? { ...out, from: r.from, to: r.to } : undefined;
}
const after = (day: string, r: Repeat & { kind: 'interval' }): string =>
  r.unit === 'month' ? addMonths(day, r.n) : addDays(day, r.n * (r.unit === 'week' ? 7 : 1));
/** A day kept inside the recurrence's part of the year: else that part's next first day. */
function inSeason(day: string, r: Repeat & { kind: 'interval' }): string {
  if (!r.from || !r.to) return day;
  const md = day.slice(5),
    ok = r.from <= r.to ? md >= r.from && md <= r.to : md >= r.from || md <= r.to;
  return ok ? day : nextMonthDay(r.from, day);
}
const nextDate = (dates: string[], from: string): string => dates.map(d => nextMonthDay(d, from)).sort()[0];
/** A date of the year counts as done when it was done up to this many days before it. */
const EARLY = 30;
/** How long after its date a seasonal task stays: then it waits for its next date, in silence. */
export const SEASON_WINDOW = 60;

/** The first day of a new recurrence. `last`: when it was last done, if known. Unknown, an interval starts now. */
export const firstDue = (r: Repeat, today: string, last: string | null = null): string =>
  r.kind === 'interval' ? inSeason(last ? after(last, r) : today, r) : last ? nextDue(r, last, null) : nextDate(r.dates, today);
/** The one next day, once done (or skipped) on `day`; `due` is the day it answered for. */
export function nextDue(r: Repeat, day: string, due: string | null): string {
  if (r.kind === 'interval') return inSeason(after(day, r), r);
  const past = addDays(day, EARLY);
  return nextDate(r.dates, due && due >= past ? addDays(due, 1) : past);
}
/** The day a task is really due: a season gone by gives way to the next one, so nothing piles up. */
export function effectiveDue(t: Pick<TaskLike, 'repeat' | 'due'>, today: string): string | null {
  if (!t.due || t.repeat?.kind !== 'season') return t.due;
  let due = t.due;
  while (daysBetween(due, today) > SEASON_WINDOW) due = nextDate(t.repeat.dates, addDays(due, 1));
  return due;
}

// ---------- The answer to « when? » ----------
export const ANSWERS = ['do', 'notBefore', 'hire', 'never', 'someday'] as const;
export type AnswerKind = (typeof ANSWERS)[number];
export const SEASONS = { spring: '03-20', summer: '06-21', autumn: '09-22', winter: '12-21' } as const;
export type Season = keyof typeof SEASONS;
export const DO_WHEN = ['weekend', 'month', 'date'] as const;
export const BEFORE = ['spring', 'summer', 'autumn', 'winter', 'payday', 'material', 'date'] as const;
export interface Answer {
  kind: AnswerKind;
  /** do: weekend, month, date. notBefore: a season, payday, material, date. */
  when: string | null;
  /** The day promised (the last one of a weekend or a month), or the day the app speaks of it again. */
  date: string | null;
  /** hire: the next step. never: why, if said. */
  text: string | null;
  who: string;
  at: string;
}
/** « Is it delivered? », and paydays: every two weeks. */
export const FORTNIGHT = 14;
export const nextPayday = (payday: string, today: string): string =>
  payday > today ? payday : addDays(payday, (Math.floor(daysBetween(payday, today) / FORTNIGHT) + 1) * FORTNIGHT);
/** The season a day is in, for « Windows, spring 2027 ». */
export function seasonOf(day: string): Season {
  const md = day.slice(5);
  return md < SEASONS.spring
    ? 'winter'
    : md < SEASONS.summer
      ? 'spring'
      : md < SEASONS.autumn
        ? 'summer'
        : md < SEASONS.winter
          ? 'autumn'
          : 'winter';
}

/** The day an answer stands for; undefined when the answer is not valid or lacks its date. */
export function answerDate(
  kind: AnswerKind,
  when: unknown,
  date: unknown,
  today: string,
  payday: string | null,
): string | null | undefined {
  const given = isDay(date) && date >= today ? date : undefined;
  if (kind === 'never') return null;
  if (kind === 'someday') return given;
  if (kind === 'hire') {
    let d = addDays(today, 1);
    while (weekday(d) % 6 === 0) d = addDays(d, 1);
    return d;
  }
  if (when === 'date') return given;
  if (kind === 'do') return when === 'weekend' ? addDays(today, (7 - weekday(today)) % 7) : when === 'month' ? monthEnd(today) : undefined;
  if (when === 'material') return addDays(today, FORTNIGHT);
  if (when === 'payday') return payday ? nextPayday(payday, today) : given;
  return typeof when === 'string' && when in SEASONS ? nextMonthDay(SEASONS[when as Season], addDays(today, 1)) : undefined;
}
/** The day the person who promised is reminded; null when nothing was promised. `answered`: the day of the answer. */
export function remindDay(a: Pick<Answer, 'kind' | 'when' | 'date'>, answered: string): string | null {
  if (!a.date || (a.kind !== 'do' && a.kind !== 'hire')) return null;
  if (a.kind === 'hire') return a.date;
  const day = a.when === 'weekend' ? addDays(a.date, -1) : a.when === 'month' ? addDays(a.date, -6) : a.date;
  return day > answered ? day : a.date;
}

// ---------- Where it shows ----------
export interface TaskLike {
  repeat: Repeat | null;
  due: string | null;
  deadline: string | null;
  frost: boolean;
  answer: Pick<Answer, 'kind' | 'when' | 'date'> | null;
  doneOn: string | null;
}
/** inbox: waits for an answer, the first or a new one. closed: we will not do it. */
export type Bucket = 'alert' | 'now' | 'soon' | 'later' | 'promised' | 'inbox' | 'done' | 'closed';
export const SOON = 30;
export const DEADLINE_NEAR = 7;

/** `freezing`: frost is forecast. */
export function bucketOf(t: TaskLike, today: string, freezing = false): Bucket {
  if (t.doneOn) return 'done';
  const a = t.answer;
  if (a?.kind === 'never') return 'closed';
  const due = effectiveDue(t, today);
  if (t.frost && freezing && (!due || daysBetween(today, due) <= SOON)) return 'alert';
  if (a?.kind === 'do' || a?.kind === 'hire') return 'promised';
  if (t.deadline && daysBetween(today, t.deadline) <= DEADLINE_NEAR) return 'now';
  if (a?.date && a.date > today) return 'later';
  if (!t.repeat) return 'inbox';
  const left = due ? daysBetween(today, due) : 0;
  return left <= 0 ? 'now' : left <= SOON ? 'soon' : 'later';
}
