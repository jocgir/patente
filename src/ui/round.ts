// A round (#r=<id>): its cells to check, by anyone. It says when, only an item's sheet says who. Three faces of the same
// model: a grid (continuous), floors of windows (campaign), zones of snow (event). #r=<id>&edit changes the round itself.
import { handle, onSort, renameHandle } from 'descaps-common/ui/drag';
import type { Checked, CheckLog, Round, RoundItem } from '../../shared/api.ts';
import { cellState, cm, parseItems, undoes, type Cell } from '../../shared/round.ts';
import { api } from './api.ts';
import { box, house } from './art.ts';
import { ask, closeSheet, esc, oops, openSheet, redrawSheet, sheetHead, toast } from './dom.ts';
import { ago, chip, dayText, everyDays, momentText, nameOf, shortDay } from './format.ts';
import { CREDIT } from './home.ts';
import { h, lang, tx } from './lang.ts';
import { backTo, fatal, hero, page, pageTitle, top } from './layout.ts';
import { acts, forms, go, redraw } from './nav.ts';
import { readFields, repeatFields } from './repeat.ts';
import { roundName } from './rounds.ts';
import { known, navLinks } from './session.ts';
import { forgetState, inHouse, needState } from './store.ts';

let round: Round | null = null;
let place = 'all';
let side = 'all';
const R = (): Round => round!;
const path = (more = ''): string => inHouse(`/rounds/${encodeURIComponent(R().id)}${more}`);
const cellAt = (item: string, step: string): Cell | undefined => R().cells.find(c => c.item === item && c.step === step);
const state = (i: RoundItem, c: Cell) => cellState(R(), c, i.threshold, R().today);
const pairs = (items: RoundItem[], steps = R().steps): [string, string][] =>
  items.flatMap(i => steps.map(s => [i.id, s.id] as [string, string]));

export async function viewRound(id: string, edit: boolean): Promise<void> {
  if (!(await needState())) return;
  if (round?.id !== id) place = side = 'all';
  try {
    round = await api<Round>('GET', inHouse(`/rounds/${encodeURIComponent(id)}`));
  } catch (e) {
    fatal((e as Error).message, navLinks(known(), 'rounds'));
    return;
  }
  draw(edit);
}
function draw(edit = /&edit\b/.test(location.hash)): void {
  const r = R(),
    title = roundName(r);
  pageTitle(title);
  const back = edit ? backTo(`#r=${r.id}`, title) : backTo('#rounds', tx('rounds.back'));
  if (edit) {
    page(top(navLinks(known(), 'rounds'), hero(h('round.edit'), '', back)), editForm(r));
    return;
  }
  const face = { continuous: grid, campaign, event }[r.mode](r);
  page(
    top(navLinks(known(), 'rounds'), hero(esc(title), esc(face.sub), back, r.icon === 'windows' ? house(r) : '')),
    `${r.items.length ? face.main : `<p class="soft">${h('round.empty')}</p>`}<p class="more"><a href="#r=${esc(r.id)}&edit">${h('round.edit')}</a></p>`,
  );
}

// ---------- Continuous ----------
function grid(r: Round): { sub: string; main: string } {
  const all = r.cells.every(c => c.na || c.day === r.today);
  const cell = (i: RoundItem, step: Round['steps'][number]): string => {
    const c = cellAt(i.id, step.id);
    if (!c || c.na) return `<td class="dash"><span aria-hidden="true">–</span><span class="sr">${h('round.na')}</span></td>`;
    const due = state(i, c) === 'due',
      when = c.day ? ago(c.day) : '',
      last = when ? tx('continuous.last', { when }) : tx('continuous.never'),
      every = everyDays(c.every ?? 7),
      main = due ? tx('continuous.time') : tx('continuous.done', { when });
    return `<td><button type="button" class="cell" role="checkbox" aria-checked="${!due}" data-act="cell" data-v="${i.id}" data-step="${step.id}" aria-label="${esc(`${i.name}, ${step.name}. ${main}. ${due ? last : ''} ${every}`)}">${box}<b>${esc(main)}</b><small>${due ? `${esc(last)}, ` : ''}${esc(every)}</small></button></td>`;
  };
  return {
    sub: r.due ? tx('continuous.sub', { n: r.due }) : tx('continuous.allGood'),
    main: `<p class="soft">${h('continuous.hint')}</p><div class="scroll"><table class="grid mt"><thead><tr><th scope="col"><span class="sr">${h('round.item')}</span></th>${r.steps.map(s => `<th scope="col">${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${r.items
      .map(
        i =>
          `<tr><th scope="row"><button type="button" class="name" data-act="row" data-v="${i.id}" aria-label="${h('continuous.row', { name: i.name })}">${esc(i.name)}${i.place ? `<small>${esc(i.place)}</small>` : ''}</button><button type="button" class="lk" data-act="item" data-v="${i.id}" aria-label="${h('round.detailOf', { name: i.name })}">${h('round.detail')}</button></th>${r.steps.map(s => cell(i, s)).join('')}</tr>`,
      )
      .join(
        '',
      )}</tbody></table></div><button type="button" class="btn wide mt" data-act="all"${all ? ' disabled' : ''}>${h(all ? 'continuous.allDone' : 'continuous.all')}</button>`,
  };
}

// ---------- Campaign ----------
const placesOf = (r: Round): string[] => [...new Set(r.items.map(i => i.place ?? ''))];
const progress = (r: Round, keep: (i: RoundItem, step: string) => boolean): { done: number; total: number } => {
  let done = 0,
    total = 0;
  for (const i of r.items)
    for (const s of r.steps) {
      const c = cellAt(i.id, s.id);
      if (!c || c.na || !keep(i, s.id)) continue;
      total++;
      if (c.turn === r.turn) done++;
    }
  return { done, total };
};
function campaign(r: Round): { sub: string; main: string } {
  const { done, total } = progress(r, () => true),
    places = placesOf(r),
    steps = r.steps.filter(s => side === 'all' || s.id === side);
  const face = (i: RoundItem, step: Round['steps'][number]): string => {
    const c = cellAt(i.id, step.id),
      label = `${i.name}, ${step.name}`;
    if (!c || c.na)
      return `<button type="button" class="face na" data-act="item" data-v="${i.id}" aria-label="${esc(`${label}, ${tx('round.na')}`)}">–</button>`;
    const on = c.turn === r.turn,
      text = on ? (c.day === r.today ? tx('date.today') : shortDay(c.day!)) : c.day ? shortDay(c.day) : tx('campaign.fresh');
    const full = on
      ? tx('campaign.faceDone', { when: ago(c.day!) })
      : c.day
        ? tx('campaign.faceLast', { date: dayText(c.day) })
        : tx('campaign.faceNever');
    return `<button type="button" class="face" role="checkbox" aria-checked="${on}" data-act="cell" data-v="${i.id}" data-step="${step.id}" aria-label="${esc(`${label}, ${full}`)}">${box}<span>${esc(text)}</span></button>`;
  };
  const block = (p: string): string => {
    const missed = (i: RoundItem): boolean => steps.some(s => cellAt(i.id, s.id)?.missed && !cellAt(i.id, s.id)?.na),
      list = r.items.filter(i => (i.place ?? '') === p).sort((a, b) => Number(missed(b)) - Number(missed(a))),
      n = progress(r, (i, s) => (i.place ?? '') === p && steps.some(x => x.id === s));
    const batch = (s: Round['steps'][number]): string => {
      const x = progress(r, (i, k) => (i.place ?? '') === p && k === s.id);
      if (!x.total) return '';
      return x.done < x.total
        ? `<button type="button" class="btn ghost" data-act="batch" data-v="${esc(p)}" data-step="${s.id}">${h('campaign.batch', { side: s.name.toLocaleLowerCase() })}</button>`
        : `<p>${h('campaign.batchDone', { side: s.name })}</p>`;
    };
    return `<section style="--n:${steps.length}">${p || places.length > 1 ? `<h2>${esc(p || tx('campaign.elsewhere'))} <span class="soft small">${n.done}/${n.total}</span></h2>` : ''}<div class="batch">${steps.map(batch).join('')}</div>
<div class="win colh" aria-hidden="true"><i></i>${steps.map(s => `<span>${esc(s.name)}</span>`).join('')}</div>${list
      .map(
        i =>
          `<div class="win"><button type="button" class="open" data-act="item" data-v="${i.id}">${esc(i.name)}${missed(i) ? `<small>${h('campaign.missed')}</small>` : ''}</button>${steps.map(s => face(i, s)).join('')}</div>`,
      )
      .join('')}</section>`;
  };
  const filters =
    (places.length > 1
      ? `<div class="chips" role="group" aria-label="${h('campaign.filterPlace')}">${chip('place', 'all', place === 'all', tx('campaign.everywhere'))}${places.map(p => chip('place', p, place === p, p || tx('campaign.elsewhere'))).join('')}</div>`
      : '') +
    (r.steps.length > 1
      ? `<div class="chips" role="group" aria-label="${h('campaign.filterSide')}">${chip('side', 'all', side === 'all', tx('campaign.sides'))}${r.steps.map(s => chip('side', s.id, side === s.id, s.name)).join('')}</div>`
      : '');
  const finished = done === total && total > 0;
  return {
    sub: '',
    main: `<p class="count">${h('campaign.count', { done, total })}</p><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${h('campaign.progress', { done, total })}"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div>
<p class="soft">${finished ? h('campaign.finished') : r.steps.map(s => { const x = progress(r, (_i, k) => k === s.id); return h('campaign.side', { side: s.name, done: x.done, total: x.total }); }).join(' ')} ${r.nextOn ? h('campaign.next', { date: dayText(r.nextOn) }) : ''}</p>
<div class="filters">${filters}</div>${places.filter(p => place === 'all' || place === p).map(block).join('')}
${finished || !r.nextOn ? `<p class="mt"><button type="button" class="btn ghost" data-act="restart">${h('campaign.restart')}</button></p>` : ''}`,
  }; // biome-ignore format: one template
}
acts.place = ({ v }) => {
  place = v!;
  draw();
};
acts.side = ({ v }) => {
  side = v!;
  draw();
};
acts.restart = () =>
  ask(tx('campaign.restart'), tx('campaign.restartText'), tx('campaign.restartYes'), async () => {
    await api('PATCH', path(), { restart: true });
    await redraw();
  });

// ---------- Event ----------
function event(r: Round): { sub: string; main: string } {
  const step = r.steps[0];
  const zone = (i: RoundItem): string => {
    const c = cellAt(i.id, step.id)!,
      s = state(i, c),
      min = i.threshold ?? 1,
      fresh = cm(c.fresh),
      last = c.turn === r.turn && c.day ? tx('event.done', { when: momentText(c.day, c.at!) }) : '';
    const main = s === 'due' ? tx(last ? 'event.redo' : 'event.todo') : last || tx('event.wait'),
      more = !last ? tx('event.ground', { cm: fresh, min }) : fresh ? tx('event.since', { cm: fresh, min }) : tx('event.clear', { min });
    return `<li class="zone"><button type="button" class="cell" role="checkbox" aria-checked="${s === 'done'}" data-act="cell" data-v="${i.id}" data-step="${step.id}" data-due="${s === 'due'}" aria-label="${esc(`${i.name}. ${main}. ${more}`)}">${box}<span><b>${esc(i.name)}</b><strong>${esc(main)}</strong><small>${s === 'due' && last ? `${esc(last)}, ` : ''}${esc(more)}</small></span></button><button type="button" class="lk" data-act="item" data-v="${i.id}" aria-label="${h('round.detailOf', { name: i.name })}">${h('round.detail')}</button></li>`;
  };
  const w = r.weather;
  return {
    sub: r.due ? tx('event.sub', { n: r.due }) : tx('event.allGood'),
    main: `<div class="ask first"><h2>${w ? h(w.snow ? 'event.forecast' : 'event.noForecast', { cm: w.snow }) : h('event.noWeather')}</h2><p>${h(w ? (w.snow ? 'event.forecastText' : 'event.noForecastText') : r.place ? 'event.waiting' : 'event.noPlace')}</p>${w ? CREDIT() : r.place ? '' : `<a class="lk" href="#house">${h('event.setPlace')}</a>`}</div>
<section><h2>${h('event.title')}</h2>${r.falls ? `<p class="soft">${h('event.round', { date: dayText(r.opened), cm: cm(r.fallen), falls: r.falls })}</p>` : ''}<ul class="mt8">${r.items.map(zone).join('')}</ul></section>
<section class="sim"><h3>${h('event.say')}</h3><p class="soft small">${h('event.sayHint')}</p><div class="chips mt8">${[2, 5, 10, 20].map(n => `<button type="button" class="chip" data-act="snow" data-v="${n}">${h('event.cm', { cm: n })}</button>`).join('')}<button type="button" class="chip" data-act="melted">${h('event.melted')}</button></div></section>`,
  };
}
acts.snow = async ({ v }) => {
  const before = R().due;
  round = (await api<Checked>('POST', path('/snow'), { cm: Number(v) })).round;
  forgetState();
  draw();
  toast(tx('event.fell', { cm: Number(v), n: Math.max(0, R().due - before) }));
};
acts.melted = () =>
  ask(tx('event.melted'), tx('event.meltedText'), tx('event.meltedYes'), async () => {
    await api('PATCH', path(), { melted: true });
    forgetState();
    await redraw();
  });

// ---------- Checking ----------
async function check(cells: [string, string][], on: boolean, said: string): Promise<void> {
  const r = await api<Checked>('POST', path('/check'), { cells, on });
  const at = r.round.id;
  if (round?.id !== at) return;
  round = r.round;
  forgetState();
  draw();
  redrawSheet();
  toast(said, 4000, false, r.checks.length
      ? async () => {
          const back = await api<Checked>('POST', inHouse(`/rounds/${encodeURIComponent(at)}/undo`), { checks: r.checks });
          if (round?.id === at) round = back.round;
          forgetState();
          await redraw();
        }
      : null); // biome-ignore format: short enough
}
const item = (id: string): RoundItem => R().items.find(i => i.id === id)!;
acts.cell = async ({ v, step }) => {
  const c = cellAt(v!, step!)!,
    off = undoes(R(), c, R().today),
    name =
      R().steps.length > 1
        ? `${item(v!).name}, ${R()
            .steps.find(s => s.id === step)!
            .name.toLocaleLowerCase()}`
        : item(v!).name;
  if (R().mode === 'event' && !off && !c.fresh) return toast(tx('event.nothing'));
  await check([[v!, step!]], !off, tx(off ? 'round.unchecked' : 'round.checked', { name }));
};
acts.row = async ({ v }) => {
  const cells = R().cells.filter(c => c.item === v && !c.na),
    off = cells.every(c => c.day === R().today);
  await check(pairs([item(v!)]), !off, tx(off ? 'round.unchecked' : 'round.checked', { name: item(v!).name }));
};
acts.all = async () => {
  await check(pairs(R().items), true, tx('continuous.allToast'));
};
acts.batch = async ({ v, step }) => {
  const items = R().items.filter(i => (i.place ?? '') === v),
    n = items.filter(i => cellAt(i.id, step!)?.turn !== R().turn && !cellAt(i.id, step!)?.na).length;
  await check(
    items.map(i => [i.id, step!]),
    true,
    tx('campaign.batchToast', { n }),
  );
};

// ---------- An item ----------
let logs: { item: string; list: CheckLog[] } | null = null;
function itemSheet(id: string): string {
  const i = item(id),
    r = R(),
    log = logs?.item === id ? logs.list : [];
  const part = (s: Round['steps'][number]): string => {
    const c = cellAt(id, s.id);
    if (!c) return '';
    const mine = log.filter(l => l.step === s.id).slice(0, 5);
    const rhythm =
      r.mode === 'continuous' && !c.na
        ? `<div class="stepper"><button type="button" data-act="every" data-v="${id}" data-step="${s.id}" data-d="-1" aria-label="${h('continuous.less', { step: s.name })}">−</button><b aria-live="polite">${esc(everyDays(c.every ?? 7))}</b><button type="button" data-act="every" data-v="${id}" data-step="${s.id}" data-d="1" aria-label="${h('continuous.more', { step: s.name })}">+</button></div>`
        : '';
    const applies =
      r.mode === 'event'
        ? ''
        : `<label class="chk"><input type="checkbox" data-na="${s.id}" data-item="${id}"${c.na ? '' : ' checked'}><span>${h('round.applies')}</span></label>`;
    return `${r.steps.length > 1 ? `<h3>${esc(s.name)}</h3>` : ''}${rhythm}${applies}${mine.length ? `<p class="soft small mt8">${h('round.lastTimes')}</p><ul class="hist">${mine.map(l => `<li>${esc(`${nameOf(l.who)}, ${r.mode === 'event' ? momentText(l.day, l.at) : ago(l.day)}`)}</li>`).join('')}</ul>` : `<p class="soft small mt8">${h('round.never')}</p>`}`;
  };
  return `${sheetHead(i.name)}${i.place ? `<p class="soft">${esc(i.place)}</p>` : ''}${r.mode === 'event' ? `<p>${h('event.from', { min: i.threshold ?? 1 })}</p>` : ''}${r.steps.map(part).join('')}`;
}
acts.item = ({ v }) => {
  logs = null;
  openSheet(() => itemSheet(v!));
  return api<CheckLog[]>('GET', path(`/items/${encodeURIComponent(v!)}`)).then(list => {
    logs = { item: v!, list };
    redrawSheet();
  });
};
async function setCell(id: string, step: string, body: object): Promise<void> {
  await api('PATCH', path(`/cells/${encodeURIComponent(id)}/${encodeURIComponent(step)}`), body);
  round = await api<Round>('GET', path());
  draw();
  redrawSheet();
}
acts.every = ({ v, step, d }) => setCell(v!, step!, { every: Math.min(400, Math.max(1, (cellAt(v!, step!)?.every ?? 7) + Number(d))) });
document.addEventListener('change', e => {
  const i = e.target as HTMLInputElement;
  if (i.dataset?.na)
    void setCell(i.dataset.item!, i.dataset.na, { na: !i.checked }).catch(err => toast((err as Error).message, 6000, true));
});

// ---------- Changing the round ----------
function editForm(r: Round): string {
  const small = (act: string, id: string, sign: string, label: string, more = ''): string =>
    `<button type="button" class="sq" data-act="${act}" data-v="${id}"${more} aria-label="${esc(label)}">${sign}</button>`;
  const line = (i: RoundItem): string =>
    `<li class="eline" data-key="${i.id}">${r.items.length > 1 ? handle(lang(), i.name) : ''}<input type="text" data-part="items" data-id="${i.id}" data-field="name" value="${esc(i.name)}" maxlength="80" aria-label="${h('round.nameOf', { name: i.name })}">
${r.mode === 'event' ? `<input type="number" data-part="items" data-id="${i.id}" data-field="threshold" value="${i.threshold ?? 5}" min="1" max="100" aria-label="${h('event.thresholdOf', { name: i.name })}"><span>cm</span>` : ''}
${small('part-off', i.id, '×', tx('round.removeOf', { name: i.name }), ' data-part="items"')}</li>`;
  const places = placesOf(r).filter(Boolean);
  return `<form class="stack" data-form="round-name"><label class="f">${h('new.name')}<input type="text" name="name" value="${esc(r.name)}" maxlength="80" required></label>
${r.mode === 'campaign' ? `<div class="f">${h('new.dates')}${repeatFields(r.repeat, '', true).replace(/<option value="interval".*?<\/option>/, '')}</div>` : ''}<button class="btn">${h('common.save')}</button></form>
<section><h2>${h(r.mode === 'event' ? 'event.title' : 'round.items')}</h2><p class="soft">${h(r.mode === 'event' ? 'event.editHint' : 'round.editHint')}</p><ul data-sort="items:${r.id}">${r.items.map(line).join('')}</ul></section>
<form class="add" data-form="round-items"><h2>${h('round.addItems')}</h2>${r.mode === 'campaign' ? `<label class="f">${h('campaign.place')}<input type="text" name="place" list="places" maxlength="80" value="${esc(places[0] ?? '')}"></label><datalist id="places">${places.map(p => `<option value="${esc(p)}">`).join('')}</datalist>` : ''}
<label class="f">${h('new.items')}<input type="text" name="list" id="add-list" placeholder="${h('new.itemsPh')}" autocomplete="off" required></label><p class="hint" id="add-preview" aria-live="polite">${h('round.addHint')}</p><button class="btn">${h('common.add')}</button></form>
${
  r.mode === 'event'
    ? ''
    : `<section><h2>${h('round.steps')}</h2><ul>${r.steps.map(s => `<li class="eline"><input type="text" data-part="steps" data-id="${s.id}" data-field="name" value="${esc(s.name)}" maxlength="80" aria-label="${h('round.nameOf', { name: s.name })}">${r.steps.length > 1 ? small('part-off', s.id, '×', tx('round.removeOf', { name: s.name }), ' data-part="steps"') : ''}</li>`).join('')}</ul>
<form class="inline mt" data-form="round-step"><label class="f">${h('round.addStep')}<input type="text" name="name" maxlength="80" required></label>${r.mode === 'continuous' ? `<label class="f short">${h('round.every')}<input type="number" name="every" value="7" min="1" max="400"></label>` : ''}<button class="btn">${h('common.add')}</button></form></section>`
}
<p class="mt2"><button type="button" class="lk" data-act="round-off">${h('round.delete')}</button></p>`;
}
const saved = async (): Promise<void> => {
  forgetState();
  await redraw();
};
forms['round-name'] = async f => {
  await api('PATCH', path(), { name: f.get('name'), ...(R().mode === 'campaign' ? { repeat: readFields(f) } : {}) });
  await saved();
  toast(tx('common.saved'));
};
forms['round-items'] = async f => {
  const names = parseItems(
    String(f.get('list')),
    R()
      .items.filter(i => (i.place ?? '') === String(f.get('place') ?? '').trim())
      .map(i => i.name),
  );
  await api('POST', path('/items'), { items: names.map(name => ({ name, place: f.get('place') })) });
  await saved();
  toast(tx('round.added', { n: names.length }));
};
forms['round-step'] = async f => {
  await api('POST', path('/steps'), { name: f.get('name'), every: Number(f.get('every')) || undefined });
  await saved();
};
// The page already shows the new order, and what is being typed in it stays: it is drawn again only if this is refused.
onSort('items', async (order, name) => {
  const id = name.slice('items:'.length);
  try {
    await api('PATCH', inHouse(`/rounds/${encodeURIComponent(id)}`), { order });
    if (round?.id === id) round.items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    forgetState();
  } catch (e) {
    oops(e);
    await redraw();
  }
});
acts['part-off'] = ({ v, part }) =>
  ask(tx('round.remove'), tx('round.removeText'), tx('common.delete'), async () => {
    await api('DELETE', path(`/${part}/${encodeURIComponent(v!)}`));
    await saved();
  });
acts['round-off'] = () =>
  ask(tx('round.delete'), tx('round.deleteText'), tx('common.delete'), async () => {
    await api('DELETE', path());
    forgetState();
    closeSheet();
    go('rounds');
  });
document.addEventListener('change', e => {
  const i = e.target as HTMLInputElement,
    { part, id, field } = i.dataset ?? {};
  if (!part || !id || !field) return;
  api('PATCH', path(`/${part}/${encodeURIComponent(id)}`), { [field]: field === 'threshold' ? Number(i.value) : i.value })
    .then(() => {
      const g = field === 'name' && i.closest('li')?.querySelector('.grip');
      if (g) renameHandle(g, lang(), i.value);
      forgetState();
      toast(tx('common.saved'));
    })
    .catch(err => toast((err as Error).message, 6000, true));
});
document.addEventListener('input', e => {
  const i = e.target as HTMLInputElement;
  if (i.id !== 'add-list') return;
  const names = parseItems(i.value);
  document.querySelector('#add-preview')!.textContent = names.length
    ? tx('round.preview', { n: names.length, names: names.join(', ') })
    : tx('round.addHint');
});
