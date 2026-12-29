// The catalogs: French and English are complete and say the same things; the other languages of the family are to come.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { createI18n, type Params } from 'descaps-common/i18n';
import { checkCatalogs } from 'descaps-common/i18n/check';
import { FLOORS, GEAR_KINDS, gearTasks, ROUND_KINDS, SNOW_ZONES } from '../shared/templates.ts';
import { UI_CATALOGS, type UiKey } from './catalogs.ts';

const read = (l: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../locales/server/${l}.json`, import.meta.url), 'utf8'));
const SERVER = { fr: read('fr'), en: read('en') };
const LANGS = ['fr', 'en'] as const;

test('French and English are complete and consistent', () => {
  // The shared check names every language of the family: only the two of Patente count here.
  const problems = (c: unknown): string[] =>
    checkCatalogs(c as never)
      .filter(p => /\b(fr|en)\b/.test(String(p)))
      .map(String);
  assert.deepEqual(problems(SERVER), []);
  assert.deepEqual(problems(UI_CATALOGS), []);
  for (const c of [SERVER, UI_CATALOGS]) assert.deepEqual(Object.keys(c.en).sort(), Object.keys(c.fr).sort());
});
function sample(text: string, into: Record<string, unknown> = {}): Record<string, unknown> {
  const walk = (els: MessageFormatElement[]): void => {
    for (const el of els)
      if (el.type === TYPE.tag) {
        into[el.value] = (chunks: string[]) => chunks.join('');
        walk(el.children);
      } else if (el.type === TYPE.plural || el.type === TYPE.select) {
        into[el.value] = 2;
        for (const o of Object.values(el.options)) walk(o.value);
      } else if (el.type !== TYPE.literal && el.type !== TYPE.pound) into[el.value] = 2;
  };
  walk(parse(text));
  return into;
}
test('every message formats, with the same parameters in both languages', () => {
  for (const c of [SERVER, UI_CATALOGS] as { fr: Record<string, string>; en: Record<string, string> }[]) {
    const i18n = createI18n(c as never);
    for (const [key, text] of Object.entries(c.fr)) {
      assert.deepEqual(Object.keys(sample(c.en[key])).sort(), Object.keys(sample(text)).sort(), key);
      for (const l of LANGS) assert.ok(!/[{}]/.test(i18n.t(l, key as never, sample(text) as Params)), `${l} ${key}`);
    }
  }
});
test('an answer reads the same on the page and in a notification', () => {
  for (const l of LANGS)
    for (const [k, v] of Object.entries(SERVER[l])) if (k.startsWith('said.')) assert.equal(UI_CATALOGS[l][k as UiKey], v, `${l} ${k}`);
});
test('every template has its texts', () => {
  const need = [
    ...ROUND_KINDS.flatMap(k => [`new.${k}`, `new.${k}Sub`]),
    ...FLOORS.map(f => `floor.${f}`),
    ...SNOW_ZONES.map(([k]) => `zone.${k}`),
    ...GEAR_KINDS.flatMap(k => [
      `tpl.${k}`,
      ...gearTasks(k).flatMap(t => [
        `tpl.${k}.${t.key}`,
        ...(t.steps ? [`tpl.${k}.${t.key}.steps`] : []),
        ...(t.why ? [`tpl.${k}.${t.key}.why`] : []),
      ]),
    ]),
  ];
  for (const key of need) assert.ok(key in UI_CATALOGS.fr, key);
  for (const key of Object.keys(UI_CATALOGS.fr).filter(k => k.startsWith('tpl.'))) assert.ok(need.includes(key), `${key} is not used`);
  for (const key of need.filter(k => k.endsWith('.steps')))
    assert.equal(UI_CATALOGS.en[key as UiKey].split('|').length, UI_CATALOGS.fr[key as UiKey].split('|').length, key);
});
test('every text of the page is used', () => {
  const dir = new URL('../src/ui/', import.meta.url),
    code = readdirSync(dir)
      .filter(f => f.endsWith('.ts'))
      .map(f => readFileSync(new URL(f, dir), 'utf8'))
      .join('\n');
  // Keys made from a variable: `size.${s}`.
  const made = [...code.matchAll(/`([a-z]+(?:\.[a-z]+)*\.)\$\{/gi)].map(m => m[1]);
  const idle = Object.keys(UI_CATALOGS.fr).filter(
    k => !code.includes(`'${k}'`) && !made.some(m => k.startsWith(m)) && !/^(said|tpl)\./.test(k),
  );
  assert.deepEqual(idle, []);
});
