// Days, people, rhythms and amounts in words.
import { formatList, formatMoney, locale } from 'descaps-common/i18n';
import type { Task } from '../../shared/api.ts';
import { daysBetween, weekday } from '../../shared/dates.ts';
import { dayWords } from '../../shared/daytext.ts';
import { said } from '../../shared/said.ts';
import { remindDay, SIZES, type Answer, type Repeat, type Size } from '../../shared/task.ts';
import { esc } from './dom.ts';
import { lang, tx } from './lang.ts';
import { st } from './store.ts';

/** « 25 avril », with the year when it is another one. */
export const dayText = (day: string): string =>
  dayWords(lang(), day, { month: 'long', ...(day.slice(0, 4) === st().today.slice(0, 4) ? {} : { year: 'numeric' }) });
export const shortDay = (day: string): string => dayWords(lang(), day, { month: 'short' });
export const monthDay = (md: string): string => dayWords(lang(), '2027-' + md);
export function ago(day: string): string {
  const n = daysBetween(day, st().today);
  return n <= 0
    ? tx('date.today')
    : n === 1
      ? tx('date.yesterday')
      : n < 60
        ? tx('date.daysAgo', { n })
        : tx('date.monthsAgo', { n: Math.round(n / 30.4) });
}
/** « demain », « samedi », « le 25 avril ». */
export function when(day: string): string {
  const n = daysBetween(st().today, day);
  if (n === 0) return tx('date.today');
  if (n === 1) return tx('date.tomorrow');
  if (n > 1 && n < 7) return tx('date.weekday', { day: dayName(weekday(day)) });
  return tx('date.on', { date: dayText(day) });
}
/** 0 Sunday … 6 Saturday. */
export const dayName = (n: number): string =>
  new Intl.DateTimeFormat(locale(lang()), { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2027, 0, 3 + n)));
export const timeText = (minutes: number): string =>
  new Intl.DateTimeFormat(locale(lang()), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, 0, minutes)),
  );
/** « aujourd'hui à 7 h 40 », on this device's clock. */
export const momentText = (day: string, at: string): string =>
  tx('date.at', {
    day: ago(day),
    time: new Intl.DateTimeFormat(locale(lang()), { hour: 'numeric', minute: '2-digit' }).format(new Date(at)),
  });

export const nameOf = (account: string): string =>
  account === st().me ? tx('common.you') : (st().people[account] ?? tx('common.someone'));
export const titleOf = (t: Pick<Task, 'title'>): string => t.title || tx('note.photoOnly');
export const sizes = (): [Size, string][] => SIZES.map(s => [s, tx(`size.${s}`)]);
export const money = (cents: number): string => formatMoney(lang(), cents / 100);
export const everyDays = (n: number): string => tx('repeat.days', { n });
export function repeatText(r: Repeat): string {
  if (r.kind === 'season')
    return tx('repeat.season', {
      dates: formatList(
        lang(),
        r.dates.map(d => tx('repeat.seasonDay', { date: monthDay(d) })),
      ),
    });
  const every = tx(`repeat.${r.unit}s`, { n: r.n });
  return r.from && r.to ? tx('repeat.between', { every, from: monthDay(r.from), to: monthDay(r.to) }) : every;
}
export const saidText = (a: Answer): string => said(a, (k, p) => tx(k, p), dayText);
/** What the app will do about an answer, so that nobody has to ask again. */
export function follow(a: Answer): string {
  const today = st().today;
  if (a.kind === 'never') return tx('follow.never');
  if (a.kind === 'notBefore' && a.when === 'material') return tx('follow.material', { when: when(a.date!) });
  if (a.kind === 'notBefore' || a.kind === 'someday')
    return a.date! > today ? tx('follow.quiet', { when: when(a.date!) }) : tx('follow.again');
  const d = remindDay(a, a.at.slice(0, 10)) ?? today;
  if (d < today) return tx('follow.past');
  return a.who === st().me ? tx('follow.you', { when: when(d) }) : tx('follow.other', { name: nameOf(a.who), when: when(d) });
}
export const chip = (act: string, v: string, on: boolean, label: string, more = ''): string =>
  `<button type="button" class="chip" data-act="${act}" data-v="${esc(v)}"${more} aria-pressed="${on}">${esc(label)}</button>`;
