// The reminders (#reminders): this device on or off (the permission is asked only then), and what each person wants to be
// told. On an iPhone they work only once Patente is on the home screen (iOS 16.4+); an Apple Watch then shows the same ones.
import { langOf } from 'descaps-common/i18n';
import type { ReminderStatus } from '../../shared/api.ts';
import { api } from './api.ts';
import { esc, toast } from './dom.ts';
import { dayName, timeText } from './format.ts';
import { h, lang, tx } from './lang.ts';
import { backTo, fatal, hero, page, pageTitle, top } from './layout.ts';
import { acts, forms, redraw } from './nav.ts';
import { currentSubscription, isIos, pushOff, pushSupported, standalone, worker } from './push.ts';
import { navLinks, needSession } from './session.ts';

let status: ReminderStatus;
const TIMES = Array.from({ length: 96 }, (_, i) => i * 15);
export async function viewReminders(): Promise<void> {
  const s = await needSession();
  if (!s) return;
  pageTitle(tx('nav.reminders'));
  const sub = await currentSubscription();
  try {
    status = await api<ReminderStatus>('POST', '/reminders/status', { endpoint: sub?.endpoint });
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  const p = status.prefs,
    on = !!sub && status.device;
  const check = (name: string, v: boolean, label: string, hint = ''): string =>
    `<label class="chk"><input type="checkbox" name="${name}"${v ? ' checked' : ''}><span>${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</span></label>`;
  const time = (name: string, v: number): string =>
    `<select name="${name}" aria-label="${h('reminders.time')}">${TIMES.map(t => `<option value="${t}"${t === v ? ' selected' : ''}>${esc(timeText(t))}</option>`).join('')}</select>`;
  const device = !status.publicKey
    ? `<p>${h('reminders.unavailable')}</p>`
    : !pushSupported()
      ? `<p>${h(isIos() && !standalone() ? 'reminders.iosFirst' : 'reminders.unsupported')}</p>`
      : Notification.permission === 'denied'
        ? `<p>${h('reminders.blocked')}</p>`
        : `<p>${h(on ? 'reminders.isOn' : 'reminders.isOff')}</p><div class="row mt"><button type="button" class="btn${on ? ' ghost' : ''}" data-act="${on ? 'push-off' : 'push-on'}">${h(on ? 'reminders.turnOff' : 'reminders.turnOn')}</button>${on ? `<button type="button" class="btn ghost" data-act="push-test">${h('reminders.test')}</button>` : ''}</div>`;
  page(
    top(navLinks(s), hero(h('nav.reminders'), h('reminders.intro'), backTo('#', tx('nav.home')))),
    `<div class="ask first"><h2>${h('reminders.device')}</h2>${device}</div>
<form class="stack mt" data-form="reminders"><h2>${h('reminders.what')}</h2>
${check('weekly', p.weekly, tx('reminders.weekly'), tx('reminders.weeklyHint'))}<div class="pair"><select name="weekDay" aria-label="${h('reminders.day')}">${[1, 2, 3, 4, 5, 6, 0].map(d => `<option value="${d}"${d === p.weekDay ? ' selected' : ''}>${esc(dayName(d))}</option>`).join('')}</select>${time('weekTime', p.weekTime)}</div>
${check('alerts', p.alerts, tx('reminders.alerts'), tx('reminders.alertsHint'))}<div class="pair">${time('alertTime', p.alertTime)}</div>
${check('answers', p.answers, tx('reminders.answers'))}${check('snow', p.snow, tx('reminders.snow'), tx('reminders.snowHint'))}
<button class="btn mt">${h('common.save')}</button></form><p class="soft small mt">${h('reminders.ios')}</p>`,
  );
}
forms.reminders = async f => {
  const flag = (k: string): boolean => f.has(k),
    n = (k: string): number => Number(f.get(k));
  await api('PUT', '/reminders', {
    weekly: flag('weekly'), weekDay: n('weekDay'), weekTime: n('weekTime'), alerts: flag('alerts'), alertTime: n('alertTime'),
    answers: flag('answers'), snow: flag('snow'),
  }); // biome-ignore format: one line each
  toast(tx('common.saved'));
};
const bytes = (b64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array): boolean => !!a && new Uint8Array(a).every((x, i) => x === b[i]);
acts['push-on'] = async () => {
  if ((await Notification.requestPermission()) !== 'granted') return void redraw();
  const reg = await worker();
  if (!reg) throw new Error(tx('reminders.failed'));
  const key = bytes(status.publicKey!);
  let sub = await reg.pushManager.getSubscription();
  // Made with another key (the server's changed): replaced.
  if (sub && !same(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('PUT', '/reminders/device', { subscription: sub.toJSON(), lang: langOf(lang()) });
  await redraw();
  toast(tx('reminders.saved'));
};
acts['push-off'] = async () => {
  await pushOff();
  await redraw();
};
acts['push-test'] = async () => {
  await api('POST', '/reminders/test');
  toast(tx('reminders.testSent'));
};
