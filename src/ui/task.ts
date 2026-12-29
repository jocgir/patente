// A task's sheet (its answer, its steps, its history), the sheet that asks « when? », and the form that changes it all.
import type { Done, Task } from '../../shared/api.ts';
import { addMonths } from '../../shared/dates.ts';
import { effectiveDue, type AnswerKind } from '../../shared/task.ts';
import { api, upload } from './api.ts';
import { box } from './art.ts';
import { ask, closeSheet, esc, openSheet, sheetHead, toast } from './dom.ts';
import { ago, chip, dayText, follow, money, nameOf, repeatText, saidText, sizes, titleOf, when } from './format.ts';
import { h, lang, tx } from './lang.ts';
import { acts, forms, go } from './nav.ts';
import { shrink } from './photo.ts';
import { readFields, repeatFields } from './repeat.ts';
import { change, inHouse, reload, st } from './store.ts';

const find = (id: string): Task | undefined => st().tasks.find(t => t.id === id);
const path = (id: string, more = ''): string => inHouse(`/tasks/${encodeURIComponent(id)}${more}`);
export const byLine = (t: Task): string =>
  t.by === st().me ? tx('note.byYou', { when: ago(t.on) }) : tx('note.by', { name: nameOf(t.by), when: ago(t.on) });
export const photo = (t: Task, cls = 'thumb'): string =>
  t.photo ? `<img class="${cls}" src="${esc(t.photo)}" alt="${h('note.photoAlt')}">` : '';
export const answerBox = (t: Task): string =>
  t.answer
    ? `<div class="ans"><b>${h('when.by', { name: nameOf(t.answer.who), text: saidText(t.answer) })}</b><span class="soft small">${esc(follow(t.answer))}</span></div>`
    : '';

/** The history of the task open, once read. */
let past: { id: string; list: Done[] } | null = null;
let open: string | null = null;
/** Whether the open task's form shows, and which answer is unfolded. */
let kind: AnswerKind | null = null;

function sheet(id: string): string {
  const t = find(id);
  if (!t) return `${sheetHead(tx('task.gone'))}<p>${h('task.goneText')}</p>`;
  const due = effectiveDue(t, st().today),
    log = past?.id === id ? past.list : [];
  const facts = [
    t.repeat && `${repeatText(t.repeat)}. ${due ? tx(due <= st().today ? 'task.dueNow' : 'task.dueOn', { when: when(due) }) : ''}`,
    t.deadline && tx('task.deadline', { date: dayText(t.deadline) }),
    t.frost && tx('task.frost'),
    t.cost !== null && tx('task.costIs', { cost: money(t.cost) }),
  ].filter(Boolean) as string[];
  return `${sheetHead(titleOf(t))}${photo(t, 'big')}
${t.gear ? '' : `<p class="soft">${esc(byLine(t))}</p>`}
${t.why ? `<h3>${h('task.why')}</h3><p>${esc(t.why)}</p>` : ''}
${facts.map(f => `<p>${esc(f)}</p>`).join('')}${t.note ? `<p class="pre">${esc(t.note)}</p>` : ''}
${answerBox(t)}
${t.doneOn ? '' : `<button type="button" class="${t.answer || t.repeat ? 'lk' : 'btn ghost mt'}" data-act="when" data-v="${esc(id)}">${h(t.answer ? 'task.change' : t.repeat ? 'task.promise' : 'task.give')}</button>`}
${
  t.steps.length
    ? `<h3>${h('task.steps')}</h3>${t.steps
        .map(
          s =>
            `<button type="button" class="step" role="checkbox" aria-checked="${s.done}" data-act="step" data-v="${esc(s.id)}">${box}<span>${esc(s.text)}${s.size ? ` <span class="soft small">${h(`size.${s.size}`)}</span>` : ''}</span></button>`,
        )
        .join('')}`
    : ''
}
<h3 id="size-h">${h('task.size')}</h3><div class="chips" role="group" aria-labelledby="size-h">${sizes()
    .map(([k, l]) => chip('size', k, t.size === k, l))
    .join('')}</div>
${
  log.length
    ? `<h3>${h('task.history')}</h3><ul class="hist">${log
        .slice(0, 6)
        .map(d => `<li>${esc(`${nameOf(d.who)}, ${ago(d.day)}`)}${d.cost === null ? '' : ` · ${esc(money(d.cost))}`}</li>`)
        .join('')}</ul>`
    : ''
}
<div class="acts"><button type="button" class="btn wide" data-act="done" data-v="${esc(id)}">${h(t.doneOn ? 'task.undo' : 'task.done')}</button>
${t.repeat ? `<button type="button" class="btn ghost" data-act="skip" data-v="${esc(id)}">${h('task.skip')}</button>` : ''}
<button type="button" class="btn ghost" data-act="edit" data-v="${esc(id)}">${h('task.edit')}</button></div>`;
}
export function openTask(id: string): void {
  open = id;
  openSheet(() => sheet(id));
  if (past?.id === id) return;
  past = null;
  api<Done[]>('GET', inHouse(`/history?task=${encodeURIComponent(id)}`)).then(
    list => {
      past = { id, list };
      if (open === id && document.querySelector('dialog[data-app] .acts')) openSheet(() => sheet(id));
    },
    () => {},
  );
}
acts.open = ({ v }) => openTask(v!);

// ---------- When? ----------
const dateForm = (label: string, what = 'date'): string =>
  `<form data-form="answer" data-when="${what}" class="inline"><label class="f">${esc(label)}<input type="date" name="date" min="${st().today}" required></label><button class="btn">${h('common.choose')}</button></form>`;
const textForm = (label: string, ph: string, yes: string, need = false): string =>
  `<form data-form="answer"><label class="f">${esc(label)}<input type="text" name="text" maxlength="150" placeholder="${esc(ph)}" autocomplete="off"${need ? ' required' : ''}></label><button class="btn mt">${esc(yes)}</button></form>`;
const KINDS: Record<AnswerKind, () => string> = {
  do: () =>
    `<div class="chips">${chip('ans', 'weekend', false, tx('when.weekend'))}${chip('ans', 'month', false, tx('when.month'))}</div>${dateForm(tx('when.date'))}`,
  notBefore: () =>
    `<div class="chips">${(['spring', 'summer', 'autumn', 'winter', 'material', ...(st().house.payday ? ['payday' as const] : [])] as const)
      .map(k => chip('ans', k, false, tx(`when.${k}`)))
      .join('')}</div>${st().house.payday ? '' : dateForm(tx('when.paydayDate'), 'payday')}${dateForm(tx('when.date'))}`,
  hire: () => textForm(tx('when.whoCall'), tx('when.whoCallPh'), tx('when.hireSave')),
  never: () => textForm(tx('when.why'), tx('when.whyPh'), tx('when.never')),
  someday: () =>
    `<p><b>${h('when.review')}</b></p><div class="chips mt">${[3, 6, 12].map(n => chip('someday', String(n), false, tx('when.in', { n }))).join('')}</div>${dateForm(tx('when.date'))}`,
};
const whenSheet = (id: string): string =>
  `${sheetHead(tx('when.title'))}<p><b>${esc(titleOf(find(id)!))}</b></p><p class="soft small">${h('when.optional')}</p>
${(Object.keys(KINDS) as AnswerKind[])
  .map(
    k =>
      `<button type="button" class="opt" data-act="when-kind" data-v="${k}" aria-expanded="${kind === k}">${h(`when.${k}`)}<small>${h(`when.${k}Sub`)}</small></button>${kind === k ? `<div class="sub">${KINDS[k]()}</div>` : ''}`,
  )
  .join('')}`;
acts.when = ({ v }) => {
  open = v!;
  kind = null;
  openSheet(() => whenSheet(open!));
};
acts['when-kind'] = ({ v }) => {
  kind = kind === v ? null : (v as AnswerKind);
  openSheet(() => whenSheet(open!));
  document.querySelector(`dialog [data-v="${v}"]`)?.scrollIntoView({ block: 'nearest' });
};
async function answer(body: { when?: string; date?: string; text?: string }): Promise<void> {
  const id = open!,
    before = find(id)?.answer;
  await api('PUT', path(id, '/answer'), { kind, ...body });
  closeSheet();
  await reload();
  const a = find(id)?.answer;
  if (!a) return;
  toast(`${tx('when.saved')} ${follow(a)}`, 7000, false, before ? null : async () => {
    await api('DELETE', path(id, '/answer'));
    await reload();
  }); // biome-ignore format: short enough
}
acts.ans = ({ v }) => answer({ when: v });
acts.someday = ({ v }) => answer({ date: addMonths(st().today, Number(v)) });
forms.answer = async (f, form) => {
  const text = String(f.get('text') ?? '').trim(),
    date = String(f.get('date') ?? '') || undefined;
  if (form.dataset.when === 'payday') await api('PATCH', inHouse(), { payday: date });
  if (kind === 'hire')
    return answer({ text: text ? tx('when.call', { who: text[0].toLocaleLowerCase(lang()) + text.slice(1) }) : tx('when.callUnknown') });
  return answer({ when: form.dataset.when, date, text });
};

// ---------- Doing it ----------
acts.done = async ({ v }) => {
  const t = find(v!);
  if (!t) return;
  past = null;
  if (t.doneOn) {
    await change(() => api('POST', path(t.id, '/undo')), tx('common.undone'), { close: true });
    return;
  }
  let due: string | null = null;
  await change(async () => (due = (await api<{ due: string | null }>('POST', path(t.id, '/done'), { due: t.due })).due), '', {
    close: true,
  });
  toast(due ? tx('task.doneNext', { when: when(due) }) : tx('task.doneToast'), 7000, false, async () => {
    await api('POST', path(t.id, '/undo'));
    await reload();
  }); // biome-ignore format: short enough
};
acts.skip = ({ v }) => change(() => api('POST', path(v!, '/skip')), tx('task.skipped'), { close: true });
acts.step = ({ v }) => {
  const t = find(open!),
    s = t?.steps.find(x => x.id === v);
  return change(() => api('PUT', path(open!, `/steps/${encodeURIComponent(v!)}`), { done: !s?.done }));
};
acts.size = ({ v }) => change(() => api('PATCH', path(open!), { size: find(open!)?.size === v ? null : v }));

// ---------- Changing it ----------
const editSheet = (id: string): string => {
  const t = find(id)!;
  return `${sheetHead(tx('task.edit'))}<form data-form="task" class="stack">
<label class="f">${h('task.title')}<input type="text" name="title" maxlength="200" value="${esc(t.title)}"${t.photo ? '' : ' required'}></label>
<label class="f">${h('task.note')}<textarea name="note" rows="3" maxlength="2000">${esc(t.note)}</textarea></label>
<label class="f">${h('task.stepsEdit')}<textarea name="steps" rows="4" placeholder="${h('task.stepsPh')}">${esc(t.steps.map(s => s.text).join('\n'))}</textarea></label>
<label class="f">${h('task.cost')}<input type="text" name="cost" inputmode="decimal" value="${t.cost === null ? '' : t.cost / 100}"></label>
<div class="f">${h('task.repeat')}${repeatFields(t.repeat)}</div>
<label class="f">${h('task.deadlineEdit')}<input type="date" name="deadline" value="${esc(t.deadline)}"></label><p class="hint">${h('task.deadlineHint')}</p>
<label class="chk"><input type="checkbox" name="frost"${t.frost ? ' checked' : ''}><span>${h('task.frostEdit')}</span></label>
<div class="row"><button class="btn">${h('common.save')}</button><button type="button" class="btn ghost" data-act="open" data-v="${esc(id)}">${h('common.cancel')}</button></div></form>
<div class="acts"><label class="btn ghost">${h(t.photo ? 'photo.change' : 'photo.add')}<input class="sr" type="file" accept="image/*" data-photo="${esc(id)}"></label>
${t.photo ? `<button type="button" class="btn ghost" data-act="photo-off" data-v="${esc(id)}">${h('photo.remove')}</button>` : ''}
<button type="button" class="lk" data-act="task-delete" data-v="${esc(id)}">${h('task.delete')}</button></div>`;
};
acts.edit = ({ v }) => {
  open = v!;
  openSheet(() => editSheet(v!));
};
forms.task = async f => {
  const t = find(open!)!,
    get = (k: string): string => String(f.get(k) ?? '').trim(),
    cost = get('cost')
      .replace(/[^\d.,]/g, '')
      .replace(',', '.');
  // A step kept with the same words stays checked, with its size.
  const steps = get('steps')
    .split('\n')
    .map(x => x.trim())
    .filter(Boolean)
    .map(text => ({ ...t.steps.find(s => s.text === text), text }));
  await api('PATCH', path(t.id), {
    title: get('title'),
    note: get('note'),
    steps,
    cost: cost ? Math.round(Number(cost) * 100) : null,
    repeat: readFields(f),
    deadline: get('deadline') || null,
    frost: !!f.get('frost'),
  });
  await reload();
  openTask(t.id);
};
acts['photo-off'] = ({ v }) => change(() => api('DELETE', path(v!, '/photo')));
acts['task-delete'] = ({ v }) =>
  ask(tx('task.delete'), tx('task.deleteText'), tx('common.delete'), async () => {
    await api('DELETE', path(v!));
    go(location.hash.replace(/^#/, '').startsWith('t=') ? '' : location.hash.slice(1));
    await reload();
  });
/** The photo chosen for a task, or for the note being written (note.ts). */
export const sendPhoto = async (id: string, file: Blob): Promise<unknown> => upload(path(id, '/photo'), await shrink(file));
document.addEventListener('change', e => {
  const i = e.target as HTMLInputElement;
  if (i.dataset?.photo && i.files?.[0])
    void change(() => sendPhoto(i.dataset.photo!, i.files![0])).catch(err => toast((err as Error).message, 6000, true));
});
