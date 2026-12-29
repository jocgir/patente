// Home (#): what it is time for, what was promised, what comes next; and the welcome page, signed out. Nothing here counts
// what is late: a task is there, or it can wait. The time at hand filters it all.
import type { RoundCard, State, Task } from '../../shared/api.ts';
import { effectiveDue, bucketOf, SIZES, type Bucket, type Size } from '../../shared/task.ts';
import { box, house, icon } from './art.ts';
import { esc } from './dom.ts';
import { ago, chip, dayText, nameOf, repeatText, saidText, sizes, titleOf } from './format.ts';
import { h, tx } from './lang.ts';
import { fatal, hero, page, pageTitle, top } from './layout.ts';
import { acts, redraw } from './nav.ts';
import { roundName } from './rounds.ts';
import { getSession, loginUrl, navLinks } from './session.ts';
import { needState, st } from './store.ts';
import { byLine } from './task.ts';

let time: Size | null = null;
const rank = (s: Size | null | undefined): number => (s ? SIZES.indexOf(s) : 9);
export const bucket = (t: Task): Bucket => bucketOf(t, st().today, st().weather?.frost != null);
const nextStep = (t: Task) => t.steps.find(s => !s.done);
/** Whether the app waits for my answer: whoever answers the notes, or anyone when nobody was named. */
export const iAnswer = (s: State): boolean => s.house.responder === null || s.house.responder === s.me || !(s.house.responder in s.people);

function row(t: Task): string {
  const done = !!t.doneOn,
    b = bucket(t),
    due = effectiveDue(t, st().today),
    step = nextStep(t),
    lines: string[] = [];
  if (t.repeat && !t.answer) {
    const last = t.last ? tx('home.last', { when: ago(t.last) }) : '';
    lines.push(
      `<small>${esc(b === 'soon' || b === 'later' ? tx('home.around', { date: dayText(due!) }) : repeatText(t.repeat))}${last ? `, ${esc(last)}` : ''}</small>`,
    );
  }
  if (t.deadline) lines.push(`<small>${h('task.deadline', { date: dayText(t.deadline) })}</small>`);
  if (t.answer)
    lines.push(
      `<small class="said">${t.answer.who === st().me ? esc(saidText(t.answer)) : h('when.by', { name: nameOf(t.answer.who), text: saidText(t.answer) })}</small>`,
    );
  if (t.answer && !t.gear && t.by !== st().me) lines.push(`<small>${esc(byLine(t))}</small>`);
  if (step && t.steps.length > 1)
    lines.push(`<small>${esc(tx('home.nextStep', { step: step.text }))}${step.size ? ` (${h(`size.${step.size}`)})` : ''}</small>`);
  return `<li class="task${done ? ' done' : ''}"><button type="button" class="tick" role="checkbox" aria-checked="${done}" data-act="done" data-v="${esc(t.id)}" aria-label="${esc(tx(done ? 'home.uncheck' : 'home.check', { task: titleOf(t) }))}">${box}</button>
<button type="button" class="open" data-act="open" data-v="${esc(t.id)}"><b>${esc(titleOf(t))}</b>${done ? '' : lines.join('')}</button><span class="size">${t.size && !done ? h(`size.short.${t.size}`) : ''}</span></li>`;
}
interface Line {
  size: Size | null;
  /** A shorter way in: the next step, or a part of a round. */
  part: Size | null;
  html: string;
}
const taskLine = (t: Task): Line => ({ size: t.size, part: nextStep(t)?.size ?? null, html: row(t) });
function roundLine(r: RoundCard): Line {
  const size: Size = r.mode === 'campaign' ? 'day' : r.mode === 'event' ? 'h1' : 'm15',
    sub =
      r.mode === 'campaign'
        ? tx('campaign.progress', { done: r.done, total: r.total })
        : r.mode === 'event'
          ? tx('event.zones', { n: r.due })
          : tx('continuous.cells', { n: r.due });
  return {
    size,
    part: r.mode === 'campaign' ? 'h1' : null,
    html: `<li class="task"><a class="go" href="#r=${esc(r.id)}" tabindex="-1" aria-hidden="true">${icon(r.icon)}</a><a class="open" href="#r=${esc(r.id)}"><b>${esc(roundName(r))}</b><small>${esc(sub)}</small></a><span class="size">${h(`size.short.${size}`)}</span></li>`,
  };
}
/** What fits in the time at hand, the best use of it first. */
function fit(list: Line[]): Line[] {
  if (!time) return list;
  const max = rank(time),
    whole = (l: Line): boolean => rank(l.size) <= max;
  return list
    .filter(l => whole(l) || rank(l.part) <= max)
    .sort((a, b) => Number(whole(b)) - Number(whole(a)) || rank(b.size) - rank(a.size));
}

export async function viewHome(): Promise<void> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') return fatal(tx('common.serverDown'));
  pageTitle();
  if (!s.signedIn) {
    page(
      top('', hero(h('home.headline'), h('home.pitch'), '', house())),
      `${s.enabled ? `<a class="btn" href="${esc(loginUrl(s))}">${h('nav.login')}</a>` : ''}<p class="soft mt">${h(s.enabled ? 'home.loginHint' : 'home.noLogin')}</p>`,
    );
    return;
  }
  const d = await needState();
  if (!d) return;
  const of = (b: Bucket): Task[] => d.tasks.filter(t => bucket(t) === b),
    byDue = (a: Task, b: Task): number =>
      (effectiveDue(a, d.today) ?? a.answer?.date ?? '9').localeCompare(effectiveDue(b, d.today) ?? b.answer?.date ?? '9');
  const alerts = of('alert'),
    promised = of('promised').sort((a, b) => a.answer!.date!.localeCompare(b.answer!.date!)),
    mine = promised.filter(t => t.answer!.who === d.me),
    others = promised.filter(t => t.answer!.who !== d.me);
  const now = [
    ...d.rounds.filter(r => r.due && r.mode === 'event'),
    ...d.rounds.filter(r => r.due && r.mode !== 'event'),
  ].map(roundLine); // biome-ignore format: two kinds
  now.push(...of('now').sort(byDue).map(taskLine));
  const inbox = iAnswer(d) ? of('inbox').length : 0,
    snow = d.weather?.snow && d.rounds.some(r => r.mode === 'event') ? d.weather.snow : 0,
    later = fit(of('later').sort(byDue).map(taskLine)),
    done = of('done');
  const section = (title: string, list: Line[]): string => {
    const l = fit(list);
    return l.length ? `<section><h2>${title}</h2><ul>${l.map(x => x.html).join('')}</ul></section>` : '';
  };
  const sections =
    section(h('home.now'), now) +
    section(h('home.promised'), mine.map(taskLine)) +
    section(h('home.soon'), of('soon').sort(byDue).map(taskLine));
  const sizeless = time ? [...mine, ...of('now')].filter(t => !t.size && !nextStep(t)?.size).length : 0;
  const empty = !d.tasks.length && !d.rounds.length;
  page(
    top(
      navLinks(s, 'home'),
      hero(
        h('home.hello', { name: d.people[d.me] ?? s.name ?? '' }),
        `${h('home.sum', { now: now.length, promised: mine.length })} ${h(alerts.length ? 'home.frostOnly' : 'home.calm')}`,
        '',
        house(),
      ),
    ),
    `${alerts
      .map(
        t =>
          `<div class="alert"><h2>${h('home.frost', { t: d.weather!.frost! })}</h2><p><b>${esc(titleOf(t))}.</b> ${esc(t.why)}</p><button type="button" class="btn" data-act="done" data-v="${esc(t.id)}">${h('task.done')}</button><button type="button" class="lk" data-act="open" data-v="${esc(t.id)}">${h('home.see')}</button></div>`,
      )
      .join(
        '',
      )}${snow ? `<p class="ask first"><b>${h('home.snow', { cm: snow })}</b> ${h('home.snowText')} ${CREDIT()}</p>` : alerts.length ? `<p>${CREDIT()}</p>` : ''}
${empty ? `<div class="ask first"><h3>${h('home.emptyTitle')}</h3><p class="soft">${h('home.empty')}</p><div class="row mt"><a class="btn" href="#note">${h('home.emptyNote')}</a><a class="btn ghost" href="#gear">${h('home.emptyGear')}</a></div></div>` : ''}
<h2 id="time-h">${h('home.time')}</h2><div class="chips mt8" role="group" aria-labelledby="time-h">${sizes()
      .map(([k, l]) => chip('time', k, time === k, l))
      .join('')}</div>${time ? `<p class="soft small mt8">${h('home.timeHint')}</p>` : ''}
${inbox ? `<div class="ask"><h3>${h('home.askTitle', { n: inbox })}</h3><p class="soft">${h('home.askText')}</p><a class="btn ghost mt" href="#note">${h('home.askGo')}</a></div>` : ''}
${sections || (empty ? '' : `<section><p>${h(time ? 'home.nothingFits' : 'home.nothing')}</p></section>`)}
${sizeless ? `<p class="soft small mt">${h('home.noSize', { n: sizeless })}</p>` : ''}
${section(h('home.others'), others.map(taskLine))}
${later.length ? `<details data-keep="later"${kept.has('later') ? ' open' : ''}><summary>${h('home.later', { n: later.length })}</summary><ul>${later.map(x => x.html).join('')}</ul></details>` : ''}
${done.length ? `<section><h2>${h('home.doneToday')}</h2><ul>${done.map(row).join('')}</ul></section>` : ''}
<p class="more"><a href="#gear">${h('home.gear')}</a><a href="#history">${h('nav.history')}</a></p>`,
  );
}
/** Open-Meteo's licence asks for its name, with a link, wherever its data shows. */
export const CREDIT = (): string =>
  `<a class="credit" href="https://open-meteo.com/" target="_blank" rel="noopener">${h('weather.credit')}</a>`;
const kept = new Set<string>();
document.addEventListener(
  'toggle',
  e => {
    const d = e.target as HTMLDetailsElement,
      k = d.dataset?.keep;
    if (k) kept[d.open ? 'add' : 'delete'](k);
  },
  true,
);
acts.time = ({ v }) => {
  time = time === v ? null : (v as Size);
  void redraw();
};
