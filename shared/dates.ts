// Days as YYYY-MM-DD text, without a time or a timezone: they compare as text.
const DAY = 864e5;
const utc = (day: string): number => Date.parse(day + 'T00:00:00Z');
const text = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const isDay = (x: unknown): x is string =>
  typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(utc(x)) && text(utc(x)) === x;
/** A day of any year: « 04-25 ». */
export const isMonthDay = (x: unknown): x is string => typeof x === 'string' && isDay('2028-' + x);
export const addDays = (day: string, n: number): string => text(utc(day) + n * DAY);
/** The same day n months later, or that month's last one. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number),
    last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return text(Date.UTC(y, m - 1 + n, Math.min(d, last)));
}
export const daysBetween = (from: string, to: string): number => Math.round((utc(to) - utc(from)) / DAY);
/** 0 Sunday … 6 Saturday. */
export const weekday = (day: string): number => new Date(utc(day)).getUTCDay();
export const monthEnd = (day: string): string => {
  const [y, m] = day.split('-').map(Number);
  return text(Date.UTC(y, m, 0));
};
/** The first « 04-25 » on or after a day. 02-29 falls on 02-28 in a common year. */
export function nextMonthDay(md: string, from: string): string {
  const in_ = (y: number): string => (isDay(`${y}-${md}`) ? `${y}-${md}` : `${y}-02-28`);
  const y = Number(from.slice(0, 4));
  return in_(y) >= from ? in_(y) : in_(y + 1);
}

/** The day and the minutes after midnight, at a moment, in a timezone. */
export function clockIn(tz: string, at: Date): { day: string; minutes: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(at)
      .map(x => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
export function isTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
