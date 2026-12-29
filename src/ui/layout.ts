// The page frame: the top bar (the app switcher, the tabs, the account or language menu), the heading, the footer, and
// the error page.
import { appSwitcher } from 'descaps-common/ui/apps';
import { headerEnd } from 'descaps-common/ui/header-end';
import { icon, LOGO } from './art.ts';
import { app, esc, keepFocus } from './dom.ts';
import { h, lang, tx } from './lang.ts';
import { accountOptions } from './session.ts';

const end = (): string =>
  headerEnd({ lang: lang(), account: accountOptions(), picker: { label: tx('layout.language'), className: 'lang' } });
/** The logo opens the other apps of descaps.ca. Patente is not in descaps-common's list yet: it gives its own name and icon. */
const brand = (): string =>
  appSwitcher(
    { name: tx('layout.appName'), icon: icon('home') },
    { lang: lang(), logo: LOGO + h('layout.appName'), home: '#', className: 'brand' },
  );
export const top = (inner = '', hero = ''): string =>
  `<header class="top"><div class="w bar">${brand()}${inner}${end()}</div>${hero}</header>`;
/** A page's heading, on the sky: HTML, already escaped. */
export const hero = (title: string, sub = '', back = '', art = ''): string =>
  `<div class="w intro">${back}<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${art}`;
export const backTo = (href: string, text: string): string => `<a class="back" href="${esc(href)}">${icon('back')}${esc(text)}</a>`;
export const footer = (): string => `<footer class="w">${h('layout.footer')}</footer>`;
export const pageTitle = (t = ''): void => {
  document.title = (t ? `${t} · ` : '') + tx('layout.appName');
};
/** Draws the whole page; the control in use keeps the focus. */
export const page = (head: string, main: string): void =>
  keepFocus(document, () => {
    app.innerHTML = `${head}<main class="w" id="main" tabindex="-1">${main}</main>${footer()}`;
  });
export function fatal(msg: string, inner = ''): void {
  page(top(inner, hero(h('layout.oops'), esc(msg))), `<a class="btn" href="#">${h('layout.backHome')}</a>`);
}
