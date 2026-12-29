// Tournées (#rounds): the list of rounds, and making a new one (#new, #new=<kind>) from a suggestion or from nothing.
import type { Created, RoundCard } from '../../shared/api.ts';
import { MODES, parseItems } from '../../shared/round.ts';
import { seasonOf } from '../../shared/task.ts';
import { FLOORS, ROBOT_RHYTHM, ROUND_KINDS, SNOW_ZONES, WINDOW_DATES, type RoundKind } from '../../shared/templates.ts';
import { api } from './api.ts';
import { icon } from './art.ts';
import { esc, toast } from './dom.ts';
import { dayText } from './format.ts';
import { h, tx } from './lang.ts';
import { backTo, hero, page, pageTitle, top } from './layout.ts';
import { forms, go } from './nav.ts';
import { readFields, repeatFields } from './repeat.ts';
import { known, navLinks } from './session.ts';
import { forgetState, inHouse, needState, st } from './store.ts';

/** « Fenêtres, printemps 2027 »: a campaign is named after the season it opened in. */
export const roundName = (r: Pick<RoundCard, 'name' | 'mode' | 'opened'>): string =>
  r.mode === 'campaign'
    ? tx('campaign.name', { name: r.name, season: tx(`season.${seasonOf(r.opened)}`), year: r.opened.slice(0, 4) })
    : r.name;
export function roundState(r: RoundCard): string {
  if (!r.total) return tx('round.empty');
  if (r.mode === 'campaign')
    return r.due
      ? tx('campaign.progress', { done: r.done, total: r.total })
      : tx('campaign.finished') + (r.nextOn ? ` ${tx('campaign.next', { date: dayText(r.nextOn) })}` : '');
  if (r.mode === 'event')
    return (
      (r.due ? tx('event.zones', { n: r.due }) : tx('event.none')) +
      (st().weather?.snow ? `, ${tx('event.coming', { cm: st().weather!.snow })}` : '')
    );
  return r.due ? tx('continuous.cells', { n: r.due }) : tx('continuous.none');
}
export async function viewRounds(): Promise<void> {
  const d = await needState();
  if (!d) return;
  pageTitle(tx('nav.rounds'));
  page(
    top(navLinks(known(), 'rounds'), hero(h('rounds.title'), h('rounds.intro'))),
    `${d.rounds.length ? `<ul>${d.rounds.map(r => `<li><a class="round" href="#r=${esc(r.id)}">${icon(r.icon)}<span><b>${esc(roundName(r))}</b><small>${esc(roundState(r))}</small></span></a></li>`).join('')}</ul>` : `<p class="soft">${h('rounds.none')}</p>`}
<section><h2>${h('rounds.add')}</h2><ul>${ROUND_KINDS.map(k => `<li><a class="round" href="#new=${k}">${icon(k === 'blank' ? 'round' : k)}<span><b>${h(`new.${k}`)}</b><small>${h(`new.${k}Sub`)}</small></span></a></li>`).join('')}</ul></section>`,
  );
}

const field = (name: string, label: string, value = '', more = ''): string =>
  `<label class="f">${esc(label)}<input type="text" name="${name}" value="${esc(value)}" maxlength="80" autocomplete="off" ${more}></label>`;
const number = (name: string, label: string, value: number): string =>
  `<label class="f">${esc(label)}<input type="number" name="${name}" value="${value}" min="1" max="400" inputmode="numeric" required></label>`;
const FORMS: Record<RoundKind, () => string> = {
  robots: () =>
    field('list', tx('new.robotNames'), '', `placeholder="${h('new.robotNamesPh')}" required`) +
    field('mops', tx('new.robotMops'), '', `placeholder="${h('new.robotMopsPh')}"`) +
    `<div class="pair">${number('dust', tx('new.dustEvery'), ROBOT_RHYTHM.dust)}${number('water', tx('new.waterEvery'), ROBOT_RHYTHM.water)}</div><p class="hint">${h('new.rhythmHint')}</p>`,
  windows: () =>
    `<p class="hint">${h('new.windowsHint')}</p>${FLOORS.map(f => field(`floor-${f}`, tx(`floor.${f}`), '', `placeholder="${h('new.windowsPh')}"`)).join('')}<div class="f">${h('new.dates')}${repeatFields({ kind: 'season', dates: WINDOW_DATES }, '', false)}</div>`,
  snow: () =>
    `<p class="hint">${h('new.snowHint')}</p>${[
      ...SNOW_ZONES.map(([k, cm]) => [tx(`zone.${k}`), cm] as const),
      ['', 5] as const,
      ['', 5] as const,
    ]
      .map(
        ([name, cm], i) =>
          `<div class="zrow"><input type="text" name="zone" value="${esc(name)}" maxlength="80" aria-label="${h('new.zone', { n: i + 1 })}" placeholder="${h('new.zonePh')}"><input type="number" name="cm" value="${cm}" min="1" max="100" aria-label="${h('new.zoneCm', { n: i + 1 })}"><span>cm</span></div>`,
      )
      .join('')}`,
  blank: () =>
    `<label class="f">${h('new.mode')}<select name="mode">${MODES.map(m => `<option value="${m}">${h(`mode.${m}`)}</option>`).join('')}</select></label>
${field('list', tx('new.items'), '', `placeholder="${h('new.itemsPh')}" required`)}${field('steps', tx('new.steps'), '', `placeholder="${h('new.stepsPh')}"`)}<p class="hint">${h('new.blankHint')}</p>`,
};
export async function viewNew(raw: string): Promise<void> {
  if (!(await needState())) return;
  const kind = (ROUND_KINDS as readonly string[]).includes(raw) ? (raw as RoundKind) : 'blank';
  pageTitle(tx(`new.${kind}`));
  page(
    top(navLinks(known(), 'rounds'), hero(h(`new.${kind}`), h(`new.${kind}Sub`), backTo('#rounds', tx('rounds.back')))),
    `<form class="stack" data-form="round-new" data-kind="${kind}">${field('name', tx('new.name'), kind === 'blank' ? '' : tx(`new.${kind}`), 'required')}${FORMS[kind]()}<button class="btn mt">${h('new.create')}</button></form>`,
  );
}
forms['round-new'] = async (f, form) => {
  const kind = form.dataset.kind as RoundKind,
    get = (k: string): string => String(f.get(k) ?? '').trim();
  const body: Record<string, unknown> = { name: get('name'), icon: kind === 'blank' ? 'round' : kind };
  if (kind === 'robots') {
    const mops = parseItems(get('mops')).map(x => x.toLocaleLowerCase()),
      names = parseItems(get('list'));
    for (const m of mops) if (!names.some(n => n.toLocaleLowerCase() === m)) return toast(tx('new.unknownRobot', { name: m }), 6000, true);
    // Without any that mops, there is no water to change.
    const steps = [
      { name: tx('new.dust'), every: Number(get('dust')) },
      { name: tx('new.water'), every: Number(get('water')) },
    ];
    body.mode = 'continuous';
    body.steps = mops.length ? steps : steps.slice(0, 1);
    body.items = names.map(name => ({ name, na: mops.length && !mops.includes(name.toLocaleLowerCase()) ? [1] : [] }));
  } else if (kind === 'windows') {
    body.mode = 'campaign';
    body.repeat = readFields(f);
    body.steps = [{ name: tx('new.inside') }, { name: tx('new.outside') }];
    body.items = FLOORS.flatMap(fl => parseItems(get(`floor-${fl}`)).map(name => ({ name, place: tx(`floor.${fl}`) })));
  } else if (kind === 'snow') {
    const cm = f.getAll('cm').map(Number);
    body.mode = 'event';
    body.steps = [{ name: tx('new.clear') }];
    body.items = f.getAll('zone').flatMap((z, i) => (String(z).trim() ? [{ name: String(z).trim(), threshold: cm[i] }] : []));
  } else {
    body.mode = get('mode');
    const steps = parseItems(get('steps'));
    body.steps = (steps.length ? steps : [tx('new.stepDefault')]).map(name => ({ name }));
    body.items = parseItems(get('list')).map(name => ({ name }));
  }
  const { id } = await api<Created>('POST', inHouse('/rounds'), body);
  forgetState();
  go(`r=${id}`);
};
