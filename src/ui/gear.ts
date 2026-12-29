// The equipment (#gear) and its templates (#gear=<kind>): each suggests a few tasks, whose rhythm can be changed before
// they are added, and after.
import { GEAR_KINDS, gearTasks, type GearKind } from '../../shared/templates.ts';
import type { MessageKey } from './lang.ts';
import { api } from './api.ts';
import { icon } from './art.ts';
import { ask, esc, toast } from './dom.ts';
import { repeatText, when } from './format.ts';
import { h, tx } from './lang.ts';
import { backTo, hero, page, pageTitle, top } from './layout.ts';
import { acts, forms, go } from './nav.ts';
import { readFields, repeatFields } from './repeat.ts';
import { known, navLinks } from './session.ts';
import { forgetState, inHouse, needState, reload, st } from './store.ts';

/** A template's text: the test « every template has its texts » holds the keys. */
const say = (key: string): string => tx(`tpl.${key}` as MessageKey);

export async function viewGear(raw: string): Promise<void> {
  const d = await needState();
  if (!d) return;
  if ((GEAR_KINDS as string[]).includes(raw)) return viewTemplate(raw as GearKind);
  pageTitle(tx('gear.title'));
  page(
    top(navLinks(known()), hero(h('gear.title'), h('gear.intro'), backTo('#', tx('nav.home')))),
    `${d.gear
      .map(
        g =>
          `<section><div class="row between"><h2>${esc(g.name)}</h2><button type="button" class="lk" data-act="gear-off" data-v="${esc(g.id)}" aria-label="${h('gear.removeOf', { name: g.name })}">${h('gear.remove')}</button></div><ul>${d.tasks
            .filter(t => t.gear === g.id)
            .map(
              t =>
                `<li class="task"><button type="button" class="open" data-act="open" data-v="${esc(t.id)}"><b>${esc(t.title)}</b><small>${t.repeat ? esc(repeatText(t.repeat)) : ''}${t.due ? ` · ${t.due <= st().today ? h('continuous.time') : h('gear.next', { when: when(t.due) })}` : ''}</small></button></li>`,
            )
            .join('')}</ul></section>`,
      )
      .join('')}
<section><h2>${h('gear.add')}</h2><p class="soft">${h('gear.addHint')}</p><ul>${GEAR_KINDS.map(
      k =>
        `<li><a class="round" href="#gear=${k}">${icon('gear')}<span><b>${esc(say(k))}</b><small>${esc(
          gearTasks(k)
            .map(t => say(`${k}.${t.key}`))
            .join(', '),
        )}</small></span></a></li>`,
    ).join('')}</ul></section>`,
  );
}
function viewTemplate(kind: GearKind): void {
  pageTitle(say(kind));
  page(
    top(navLinks(known()), hero(esc(say(kind)), h('gear.templateIntro'), backTo('#gear', tx('gear.title')))),
    `<form class="stack" data-form="gear" data-kind="${kind}"><label class="f">${h('gear.name')}<input type="text" name="name" value="${esc(say(kind))}" maxlength="80" required></label>
${gearTasks(kind)
  .map(
    (t, i) =>
      `<fieldset class="tpl"><label class="chk"><input type="checkbox" name="on" value="${i}" checked><span><b>${esc(say(`${kind}.${t.key}`))}</b><small>${esc(repeatText(t.repeat))}</small></span></label><details><summary>${h('gear.change')}</summary>${repeatFields(t.repeat, `t${i}-`, false)}<label class="f">${h('gear.last')}<input type="date" name="t${i}-last" max="${today()}"></label><p class="hint">${h(t.repeat.kind === 'interval' ? 'gear.lastHint' : 'gear.lastSeason')}</p></details></fieldset>`,
  )
  .join(
    '',
  )}<button class="btn">${h('gear.create')}</button></form>${kind === 'robots' ? `<p class="soft mt">${h('gear.robotsToo')} <a href="#new=robots">${h('new.robots')}</a></p>` : ''}`,
  );
}
const today = (): string => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
forms.gear = async (f, form) => {
  const kind = form.dataset.kind as GearKind,
    on = f.getAll('on').map(Number);
  const tasks = gearTasks(kind).flatMap((t, i) => {
    if (!on.includes(i)) return [];
    const key = `${kind}.${t.key}`;
    return [
      {
        title: say(key),
        why: t.why ? say(`${key}.why`) : null,
        steps: t.steps
          ? say(`${key}.steps`)
              .split('|')
              .map(text => ({ text }))
          : [],
        size: t.size,
        frost: !!t.frost,
        repeat: readFields(f, `t${i}-`),
        last: f.get(`t${i}-last`) || undefined,
      },
    ];
  });
  await api('POST', inHouse('/gear'), { kind, name: f.get('name'), tasks });
  forgetState();
  go('gear');
  toast(tx('gear.added', { n: tasks.length }));
};
acts['gear-off'] = ({ v }) =>
  ask(tx('gear.remove'), tx('gear.removeText'), tx('gear.removeYes'), async () => {
    await api('DELETE', inHouse(`/gear/${encodeURIComponent(v!)}`));
    await reload();
  });
