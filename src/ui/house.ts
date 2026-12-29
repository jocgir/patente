// The house (#house): making the first one, then its settings: whom it is shared with, who answers the notes, payday, the
// town for the weather. And the history (#history).
import type { Created, Done, Place, SessionView } from '../../shared/api.ts';
import { api } from './api.ts';
import { ask, esc, toast } from './dom.ts';
import { dayText, money, nameOf } from './format.ts';
import { h, tx } from './lang.ts';
import { backTo, fatal, hero, page, pageTitle, top } from './layout.ts';
import { acts, forms, go, redraw } from './nav.ts';
import { forget, known, navLinks, needSession } from './session.ts';
import { chooseHouse, forgetState, inHouse, needState, reload, st } from './store.ts';

let towns: Place[] | null = null;
const groupField = (s: SessionView, value: string | null, off = false): string =>
  `<label class="f">${h('house.group')}<select name="group"${off ? ' disabled' : ''}>${s.groups.map(g => `<option value="${esc(g.id)}"${g.id === value ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}<option value=""${value === null ? ' selected' : ''}>${h('house.alone')}</option></select></label><p class="hint">${h('house.groupHint')}</p>`;

export async function viewHouse(fresh = false): Promise<void> {
  const s = await needSession();
  if (!s) return;
  if (fresh || !s.houses.length) {
    pageTitle(tx('house.new'));
    page(
      top(navLinks(s), hero(h('house.new'), h('house.newIntro'), s.houses.length ? backTo('#house', tx('nav.house')) : '')),
      `<form class="stack" data-form="house-new"><label class="f">${h('house.name')}<input type="text" name="name" value="${h('house.nameDefault')}" maxlength="80" required></label>${groupField(s, s.groups[0]?.id ?? null)}<button class="btn mt">${h('house.create')}</button></form>`,
    );
    return;
  }
  const d = await needState();
  if (!d) return;
  const mine = d.house.owner === d.me;
  pageTitle(tx('nav.house'));
  page(
    top(
      navLinks(s),
      hero(esc(d.house.name), h('house.people', { names: Object.values(d.people).join(', ') }), backTo('#', tx('nav.home'))),
    ),
    `${s.houses.length > 1 ? `<div class="chips">${s.houses.map(x => `<button type="button" class="chip" data-act="house" data-v="${esc(x.id)}" aria-pressed="${x.id === d.house.id}">${esc(x.name)}</button>`).join('')}</div>` : ''}
<form class="stack" data-form="house"><label class="f">${h('house.name')}<input type="text" name="name" value="${esc(d.house.name)}" maxlength="80" required></label>
${groupField(s, d.house.group, !mine)}
<label class="f">${h('house.responder')}<select name="responder"><option value="">${h('house.anyone')}</option>${Object.entries(d.people)
      .map(([id, name]) => `<option value="${esc(id)}"${id === d.house.responder ? ' selected' : ''}>${esc(name)}</option>`)
      .join('')}</select></label><p class="hint">${h('house.responderHint')}</p>
<label class="f">${h('house.payday')}<input type="date" name="payday" value="${esc(d.house.payday)}"></label><p class="hint">${h('house.paydayHint')}</p>
<button class="btn">${h('common.save')}</button></form>
<section><h2>${h('house.weather')}</h2><p>${d.house.place ? h('house.placeIs', { place: d.house.place }) : h('house.noPlace')}</p><p class="hint">${h('house.placeHint')} <a href="https://open-meteo.com/en/terms" target="_blank" rel="noopener">Open-Meteo</a>.</p>
<form class="inline mt" data-form="town"><label class="f">${h('house.town')}<input type="text" name="name" maxlength="80" autocomplete="off" required></label><button class="btn">${h('house.search')}</button></form>
${towns ? `<ul>${towns.map((t, i) => `<li><button type="button" class="opt" data-act="town" data-v="${i}">${esc(t.name)}</button></li>`).join('') || `<li>${h('house.noTown')}</li>`}</ul><p class="hint">${h('house.geonames')}</p>` : ''}
${d.house.place ? `<button type="button" class="lk" data-act="town-off">${h('house.placeOff')}</button>` : ''}</section>
<p class="more"><a href="#gear">${h('home.gear')}</a><a href="#reminders">${h('nav.reminders')}</a><a href="#house=new">${h('house.new')}</a>${mine ? `<button type="button" class="lk" data-act="house-off">${h('house.delete')}</button>` : ''}</p>`,
  );
}
async function enter(id: string): Promise<void> {
  chooseHouse(id);
  forget();
  forgetState();
  go('');
}
forms['house-new'] = async f => {
  const { id } = await api<Created>('POST', '/houses', {
    name: f.get('name'),
    group: f.get('group') || null,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  await enter(id);
};
forms.house = async f => {
  await api('PATCH', inHouse(), {
    name: f.get('name'),
    responder: f.get('responder') || null,
    payday: f.get('payday') || null,
    ...(f.has('group') ? { group: f.get('group') || null } : {}),
  });
  forget();
  await reload();
  toast(tx('common.saved'));
};
acts.house = ({ v }) => {
  chooseHouse(v!);
  return redraw();
};
forms.town = async f => {
  towns = await api<Place[]>('POST', '/towns', { name: f.get('name') });
  await redraw();
};
const setPlace = async (place: Place | null): Promise<void> => {
  await api('PATCH', inHouse(), { place });
  towns = null;
  await reload();
  toast(tx('common.saved'));
};
acts.town = ({ v }) => setPlace(towns![Number(v)]);
acts['town-off'] = () => setPlace(null);
acts['house-off'] = () =>
  ask(tx('house.delete'), tx('house.deleteText', { name: st().house.name }), tx('common.delete'), async () => {
    await api('DELETE', inHouse());
    await enter('');
  });

export async function viewHistory(): Promise<void> {
  if (!(await needState())) return;
  pageTitle(tx('nav.history'));
  let list: Done[];
  try {
    list = await api<Done[]>('GET', inHouse('/history'));
  } catch (e) {
    fatal((e as Error).message, navLinks(known()));
    return;
  }
  const days = [...new Set(list.map(d => d.day))];
  page(
    top(navLinks(known()), hero(h('nav.history'), h('history.intro'), backTo('#', tx('nav.home')))),
    days
      .map(
        day =>
          `<section><h2>${esc(dayText(day))}</h2><ul class="hist">${list
            .filter(d => d.day === day)
            .map(
              d =>
                `<li><b>${esc(d.title || tx('note.photoOnly'))}</b><br><span class="soft">${esc(nameOf(d.who))}${d.cost === null ? '' : ` · ${esc(money(d.cost))}`}</span></li>`,
            )
            .join('')}</ul></section>`,
      )
      .join('') || `<p class="soft">${h('history.none')}</p>`,
  );
}
