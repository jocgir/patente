// The fields of a recurrence, in a task's form and in the equipment templates: read back from the form as it is.
import type { Repeat } from '../../shared/task.ts';
import { esc } from './dom.ts';
import { h, tx } from './lang.ts';
import { st } from './store.ts';

const asDate = (md?: string): string => (md ? `${st().today.slice(0, 4)}-${md}` : '');
/** `p`: a prefix for the fields' names, when a form has several. `none`: « once » is a choice. */
export function repeatFields(r: Repeat | null, p = '', none = true): string {
  const kind = r?.kind ?? 'none',
    i = r?.kind === 'interval' ? r : null,
    dates = r?.kind === 'season' ? r.dates : [];
  const date = (name: string, v: string, label: string): string =>
    `<input type="date" name="${p}${name}" value="${esc(v)}" aria-label="${esc(label)}">`;
  return `<div class="rep" data-kind="${kind}"><select name="${p}kind" data-rep aria-label="${h('repeat.label')}">${(
    ['none', 'interval', 'season'] as const
  )
    .filter(k => none || k !== 'none')
    .map(k => `<option value="${k}"${k === kind ? ' selected' : ''}>${h(`repeat.kind.${k}`)}</option>`)
    .join('')}</select>
<div class="rep-i"><div class="pair"><input type="number" name="${p}n" min="1" max="400" inputmode="numeric" value="${i?.n ?? 1}" aria-label="${h('repeat.n')}"><select name="${p}unit" aria-label="${h('repeat.unit')}">${(['day', 'week', 'month'] as const).map(u => `<option value="${u}"${(i?.unit ?? 'month') === u ? ' selected' : ''}>${h(`repeat.unit.${u}`)}</option>`).join('')}</select></div>
<p class="hint">${h('repeat.window')}</p><div class="pair">${date('from', asDate(i?.from), tx('repeat.from'))}${date('to', asDate(i?.to), tx('repeat.to'))}</div></div>
<div class="rep-s"><p class="hint">${h('repeat.datesHint')}</p><div class="pair">${[0, 1, 2, 3].map(k => date('date', asDate(dates[k]), tx('repeat.date', { n: k + 1 }))).join('')}</div></div></div>`;
}
export function readFields(f: FormData, p = ''): Repeat | null {
  const get = (k: string): string => String(f.get(p + k) ?? '');
  if (get('kind') === 'season')
    return {
      kind: 'season',
      dates: f
        .getAll(p + 'date')
        .map(d => String(d).slice(5))
        .filter(Boolean),
    };
  if (get('kind') !== 'interval') return null;
  const from = get('from').slice(5),
    to = get('to').slice(5);
  return { kind: 'interval', n: Number(get('n')), unit: get('unit') as 'day', ...(from && to ? { from, to } : {}) };
}
