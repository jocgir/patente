// An answer in words, as everyone in the household reads it: the page and the notifications say the same.
import type { Answer } from './task.ts';

export type SaidKey =
  `said.${'weekend' | 'month' | 'date' | 'spring' | 'summer' | 'autumn' | 'winter' | 'payday' | 'material' | 'before' | 'hire' | 'never' | 'neverWhy' | 'someday'}`;
export function said(
  a: Pick<Answer, 'kind' | 'when' | 'date' | 'text'>,
  t: (key: SaidKey, params: Record<string, string>) => string,
  dateText: (day: string) => string,
): string {
  const date = a.date ? dateText(a.date) : '',
    text = a.text ?? '';
  if (a.kind === 'never') return t(text ? 'said.neverWhy' : 'said.never', { text });
  if (a.kind === 'hire') return t('said.hire', { text });
  if (a.kind === 'someday') return t('said.someday', { date });
  if (a.when === 'date') return t(a.kind === 'do' ? 'said.date' : 'said.before', { date });
  return t(`said.${a.when}` as SaidKey, { date });
}
