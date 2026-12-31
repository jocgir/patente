// Entry point: reads the address's hash and draws the matching view.
//   (empty) Home, or the welcome page · #t=<task>[&seen=<reminder>] Home with a task open · #note · #rounds · #new=<kind>
//   #r=<round>[&edit] · #gear[=<kind>] · #house[=new] · #history · #reminders · #signin[&back=…] · #account · #manage=<group>
// h=<house>, in any of them: shows that house (the notifications say which).
import { langOf } from 'descaps-common/i18n';
import { bindAppSwitchers } from 'descaps-common/ui/apps';
import { enableDrag } from 'descaps-common/ui/drag';
import { bindHeaderEnds } from 'descaps-common/ui/header-end';
import { startPwa } from 'descaps-common/ui/pwa';
import { viewAccount } from './account.ts';
import { api } from './api.ts';
import { busy, closeSheet, oops } from './dom.ts';
import { viewGear } from './gear.ts';
import { viewManage } from './group.ts';
import { viewHome } from './home.ts';
import { viewHistory, viewHouse } from './house.ts';
import { lang, onLang, setLang, tx, useLang } from './lang.ts';
import { acts, forms, redraw, setRouter } from './nav.ts';
import { viewNote } from './note.ts';
import { viewReminders } from './reminders.ts';
import { viewRound } from './round.ts';
import { viewNew, viewRounds } from './rounds.ts';
import { known } from './session.ts';
import { viewSignIn } from './signin.ts';
import { chooseHouse, forgetState, needState } from './store.ts';
import { openTask } from './task.ts';

let shown: string | null = null;
async function show(): Promise<void> {
  const h = new URLSearchParams(location.hash.slice(1)),
    moved = shown !== location.hash,
    task = h.get('t'),
    seen = h.get('seen'),
    house = h.get('h'),
    round = h.get('r');
  shown = location.hash;
  if (moved) closeSheet();
  if (house) chooseHouse(house);
  await view(h, round);
  // The same page drawn again (another language, a change made in it) stays where it was scrolled.
  if (!moved) return;
  scrollTo(0, 0);
  if (task && (await needState())) openTask(task);
  if (seen && known()?.signedIn) api('POST', '/reminders/seen', { ref: seen }).catch(() => {});
}
function view(h: URLSearchParams, round: string | null): Promise<void> {
  if (round) return viewRound(round, h.has('edit'));
  if (h.has('note')) return viewNote();
  if (h.has('rounds')) return viewRounds();
  if (h.has('new')) return viewNew(h.get('new')!);
  if (h.has('gear')) return viewGear(h.get('gear')!);
  if (h.has('house')) return viewHouse(h.get('house') === 'new');
  if (h.has('history')) return viewHistory();
  if (h.has('reminders')) return viewReminders();
  if (h.has('signin')) return viewSignIn();
  if (h.has('account')) return viewAccount();
  if (h.has('manage')) return viewManage(h.get('manage')!);
  return viewHome();
}
setRouter(show);
addEventListener('hashchange', () => void show());
// Back on a page left open: someone else may have done something. Only where nothing is being written.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || document.querySelector('dialog[open], form.stack')) return;
  forgetState();
  void show();
});
// Every tap and every form of the app's own (nav.ts). A tap counts once until it is over; a refusal is shown.
document.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLButtonElement>('[data-act]'),
    fn = b && acts[b.dataset.act!];
  if (b && fn) void busy(b, async () => fn(b.dataset, b));
});
document.addEventListener('submit', e => {
  const form = e.target as HTMLFormElement,
    fn = forms[form.dataset.form ?? ''];
  if (!fn) return;
  e.preventDefault();
  void busy(form.querySelector<HTMLButtonElement>('button:not([type=button])'), async () => fn(new FormData(form), form));
});
// A recurrence's fields follow its kind (repeat.ts).
document.addEventListener('change', e => {
  const s = e.target as HTMLSelectElement;
  if (s.dataset && 'rep' in s.dataset) s.closest<HTMLElement>('.rep')!.dataset.kind = s.value;
});
addEventListener('unhandledrejection', e => oops(e.reason));

const describe = (): void => {
  document.querySelector('meta[name="description"]')?.setAttribute('content', tx('layout.description'));
};
bindAppSwitchers();
enableDrag();
// The language menu, in the top bar or on « My account ». Signed in, the choice is kept on the account.
bindHeaderEnds(async l => {
  await setLang(l);
  if (known()?.signedIn) api('PUT', '/lang', { lang: langOf(l) }).catch(() => {});
  describe();
  await redraw();
});
await useLang(lang());
describe();
// Installable: the service worker (dist/sw.js), the « new version » bar, the manifest in the page's language.
const pwa = startPwa({ lang: lang(), name: tx('layout.appName'), classes: { button: 'btn sm', secondary: 'btn ghost sm' } });
onLang(l => pwa.setLang(l, tx('layout.appName')));
void show();
