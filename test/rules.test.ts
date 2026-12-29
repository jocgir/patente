// The rules shared by the page and the server: recurrences, answers, where a task shows, rounds, the forecast.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMonths, clockIn, nextMonthDay } from '../shared/dates.ts';
import { dayWords } from '../shared/daytext.ts';
import { fallenSince, hourOf, outlook, type Hour } from '../shared/outlook.ts';
import { cellState, parseItems, undoes, type Cell } from '../shared/round.ts';
import {
  answerDate, bucketOf, effectiveDue, firstDue, nextDue, nextPayday, readRepeat, remindDay, seasonOf, type Repeat, type TaskLike,
} from '../shared/task.ts'; // biome-ignore format: one list
import { GEAR_KINDS, gearTasks } from '../shared/templates.ts';

const T = '2027-04-17'; // a Saturday
const every = (n: number, unit: 'day' | 'week' | 'month', more = {}): Repeat => ({ kind: 'interval', n, unit, ...more });
const season = (...dates: string[]): Repeat => ({ kind: 'season', dates });

test('dates: the end of a month, the next day of a year, the clock of a place', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(nextMonthDay('04-17', T), T);
  assert.equal(nextMonthDay('04-16', T), '2028-04-16');
  assert.deepEqual(clockIn('America/Toronto', new Date('2027-04-18T03:30:00Z')), { day: T, minutes: 23 * 60 + 30 });
});
test('an interval counts from the last time it was done, not from when it was due', () => {
  assert.equal(nextDue(every(3, 'month'), T, '2027-01-01'), '2027-07-17');
  assert.equal(firstDue(every(3, 'month'), T, '2027-03-01'), '2027-06-01');
  assert.equal(firstDue(every(3, 'month'), T), T);
});
test('an interval kept to a part of the year waits for it', () => {
  const mow = every(1, 'week', { from: '05-15', to: '10-10' });
  assert.equal(firstDue(mow, T), '2027-05-15');
  assert.equal(nextDue(mow, '2027-10-08', null), '2028-05-15');
  assert.equal(nextDue(every(1, 'week', { from: '11-15', to: '03-31' }), '2027-12-30', null), '2028-01-06');
});
test('a season: done early or late counts once, and a missed one never piles up', () => {
  const gutters = season('04-28', '11-05');
  assert.equal(firstDue(gutters, T), '2027-04-28');
  assert.equal(nextDue(gutters, T, '2027-04-28'), '2027-11-05');
  assert.equal(nextDue(gutters, '2027-05-20', '2027-04-28'), '2027-11-05');
  assert.equal(effectiveDue({ repeat: gutters, due: '2027-04-28' }, '2027-06-01'), '2027-04-28');
  assert.equal(effectiveDue({ repeat: gutters, due: '2027-04-28' }, '2027-08-01'), '2027-11-05');
  assert.equal(effectiveDue({ repeat: gutters, due: '2025-04-28' }, T), '2027-04-28');
});
test('a recurrence from outside is checked', () => {
  assert.equal(readRepeat(null), null);
  assert.deepEqual(readRepeat({ kind: 'season', dates: ['11-05', '04-28', '04-28'] }), season('04-28', '11-05'));
  for (const bad of [
    { kind: 'season', dates: [] },
    { kind: 'season', dates: ['13-01'] },
    { kind: 'interval', n: 0, unit: 'day' },
    { kind: 'interval', n: 1, unit: 'year' },
    { kind: 'interval', n: 1, unit: 'day', from: '05-01' },
    'x',
  ])
    assert.equal(readRepeat(bad), undefined, JSON.stringify(bad));
});
test('an answer stands for a day', () => {
  const d = (kind: string, when?: string, date?: string, payday: string | null = null) => answerDate(kind as 'do', when, date, T, payday);
  assert.equal(d('do', 'weekend'), '2027-04-18');
  assert.equal(d('do', 'month'), '2027-04-30');
  assert.equal(d('do', 'date', '2027-04-16'), undefined);
  assert.equal(d('notBefore', 'summer'), '2027-06-21');
  assert.equal(d('notBefore', 'material'), '2027-05-01');
  assert.equal(d('notBefore', 'payday', undefined, '2027-04-15'), '2027-04-29');
  assert.equal(d('notBefore', 'payday'), undefined);
  assert.equal(d('hire'), '2027-04-19');
  assert.equal(d('never'), null);
  assert.equal(d('someday'), undefined);
  assert.equal(nextPayday('2027-05-06', T), '2027-05-06');
});
test('only a promise is reminded', () => {
  assert.equal(remindDay({ kind: 'do', when: 'month', date: '2027-04-30' }, T), '2027-04-24');
  assert.equal(remindDay({ kind: 'do', when: 'weekend', date: '2027-04-18' }, '2027-04-14'), T);
  assert.equal(remindDay({ kind: 'do', when: 'weekend', date: '2027-04-18' }, T), '2027-04-18');
  assert.equal(remindDay({ kind: 'someday', when: null, date: '2027-05-01' }, T), null);
});
test('where a task shows', () => {
  const t: TaskLike = { repeat: null, due: null, deadline: null, frost: false, answer: null, doneOn: null };
  const at = (more: Partial<TaskLike>, cold = false) => bucketOf({ ...t, ...more }, T, cold);
  assert.equal(at({}), 'inbox');
  assert.equal(at({ answer: { kind: 'do', when: 'month', date: '2027-04-30' } }), 'promised');
  assert.equal(at({ answer: { kind: 'someday', when: null, date: '2027-10-01' } }), 'later');
  assert.equal(at({ answer: { kind: 'someday', when: null, date: T } }), 'inbox');
  assert.equal(at({ answer: { kind: 'never', when: null, date: null } }), 'closed');
  assert.equal(at({ deadline: '2027-04-20' }), 'now');
  const r = every(3, 'month');
  assert.equal(at({ repeat: r, due: '2027-04-01' }), 'now');
  assert.equal(at({ repeat: r, due: '2027-05-01' }), 'soon');
  assert.equal(at({ repeat: r, due: '2027-08-01' }), 'later');
  const tap = { repeat: season('10-20'), due: '2027-10-20', frost: true };
  assert.equal(at(tap, true), 'later', 'frost in April says nothing of a tap closed for the winter');
  assert.equal(at({ ...tap, due: '2027-05-01' }, true), 'alert');
  assert.equal(at({ ...tap, due: '2027-05-01' }), 'soon');
});
test('the cells of a round', () => {
  const c: Cell = { item: 'i', step: 's', every: 5, na: false, missed: false, fresh: 0, day: null, at: null, turn: null };
  const s = (mode: 'continuous' | 'campaign' | 'event', more: Partial<Cell>) => cellState({ mode, turn: 2 }, { ...c, ...more }, 3, T);
  assert.equal(s('continuous', {}), 'due');
  assert.equal(s('continuous', { day: '2027-04-13' }), 'done');
  assert.equal(s('continuous', { day: '2027-04-12' }), 'due');
  assert.equal(s('continuous', { na: true }), 'na');
  assert.equal(s('campaign', { turn: 1 }), 'due');
  assert.equal(s('campaign', { turn: 2 }), 'done');
  assert.equal(s('event', { fresh: 2.4 }), 'wait');
  assert.equal(s('event', { fresh: 2.6 }), 'due');
  assert.equal(s('event', { fresh: 1, turn: 2 }), 'done');
  assert.ok(undoes({ mode: 'event', turn: 2 }, { ...c, turn: 2 }, T));
  assert.ok(!undoes({ mode: 'event', turn: 2 }, { ...c, turn: 2, fresh: 1 }, T));
});
test('items written in a line', () => {
  assert.deepEqual(parseItems('salon 2, cuisine ,, bureau'), ['Salon 1', 'Salon 2', 'Cuisine', 'Bureau']);
  assert.deepEqual(parseItems('salon', ['Salon 1', 'Salon 2']), ['Salon 3']);
  assert.equal(parseItems('salon 999').length, 30);
});
test('the forecast: the next 24 hours only', () => {
  const at = new Date('2027-01-10T12:20:00Z'),
    now = hourOf(at),
    hours: Hour[] = Array.from({ length: 60 }, (_, i) => ({ h: now - 12 + i, s: 0.5, t: i > 40 ? -20 : -3.4 }));
  assert.deepEqual(outlook(hours, at), { snow: 12, frost: -3 });
  assert.equal(fallenSince(hours, now - 4, at), 2);
  assert.deepEqual(outlook([], at), { snow: 0, frost: null });
  assert.deepEqual(outlook([{ h: now + 1, s: 1, t: -1 }], at), { snow: 0, frost: null });
});
test('seasons, and the templates are valid', () => {
  assert.deepEqual(['2027-01-01', T, '2027-07-01', '2027-10-10', '2027-12-25'].map(seasonOf), [
    'winter',
    'spring',
    'summer',
    'autumn',
    'winter',
  ]);
  for (const k of GEAR_KINDS) for (const t of gearTasks(k)) assert.ok(readRepeat(t.repeat), `${k}.${t.key}`);
});

test('days in words', () => {
  assert.deepEqual(
    ['2027-01-01', '2027-04-17', '2027-11-11'].map(d => dayWords('fr', d)),
    ['1er janvier', '17 avril', '11 novembre'],
  );
  assert.equal(dayWords('en', '2027-01-01'), 'January 1');
});
