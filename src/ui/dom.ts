// DOM helpers, toasts and dialogs.
import { tx } from './lang.ts';
import { acts } from './nav.ts';

/** The first element matching a selector. The callers expect it to exist; use `?.` where it may not. */
export const $ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E => el.querySelector(s) as E;
export const $$ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E[] => [...el.querySelectorAll<E>(s)];
/** The value of an input, by selector. */
export const val = (s: string): string => $<HTMLInputElement>(s).value;
/** Escapes text for HTML (element content and quoted attributes). */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<string, string>)[c],
  );
/** Where every view is drawn. */
export const app = $('#app');

let tt: ReturnType<typeof setTimeout> | undefined;
let undoing: (() => Promise<void>) | null = null;
/** A short message at the bottom of the page; `error`: a refusal. `undo`: what its « Undo » button does. */
export const toast = (m: string, ms = 4000, error = false, undo: (() => Promise<void>) | null = null): void => {
  const t = $('#toast');
  undoing = undo;
  t.innerHTML = `<span>${esc(m)}</span>${undo ? `<button type="button" data-act="undo">${esc(tx('common.undo'))}</button>` : ''}`;
  t.classList.add('on');
  t.classList.toggle('bad', error);
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('on'), undo ? 7000 : ms);
};
acts.undo = async () => {
  const fn = undoing;
  undoing = null;
  $('#toast').classList.remove('on');
  await fn?.();
};
export const oops = (e: unknown): void => toast((e as Error).message, 6000, true);
/** Runs something once per tap: its button is off until it is over; a refusal is shown. */
export async function busy(b: HTMLButtonElement | null | undefined, fn: () => Promise<void>): Promise<void> {
  if (b?.disabled) return;
  if (b) b.disabled = true;
  try {
    await fn();
  } catch (e) {
    oops(e);
  } finally {
    if (b) b.disabled = false;
  }
}
/** The sheet open over the page, drawn again by redrawSheet() when what it shows has changed. */
let sheetHtml: (() => string) | null = null;
const box = (): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>('dialog[data-app]');
export const sheetHead = (title: string): string =>
  `<div class="dh"><h2 id="dlg-title">${esc(title)}</h2><button type="button" class="x" data-act="close" aria-label="${esc(tx('common.close'))}">×</button></div>`;
export function openSheet(html: () => string): void {
  let d = box();
  sheetHtml = html;
  if (!d) {
    d = document.createElement('dialog');
    d.dataset.app = '';
    d.setAttribute('aria-labelledby', 'dlg-title');
    d.addEventListener('close', () => {
      d?.remove();
      sheetHtml = null;
    });
    // A tap beside the sheet.
    d.addEventListener('click', e => {
      if (e.target === d) d?.close();
    });
    document.body.append(d);
  }
  d.innerHTML = html();
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
export const closeSheet = (): void => box()?.close();
export function redrawSheet(): void {
  const d = box();
  if (d && sheetHtml) keepFocus(d, () => (d.innerHTML = sheetHtml!()));
}
acts.close = closeSheet;
/** Draws a part of the page again; the control in use keeps the focus. */
export function keepFocus(root: ParentNode, draw: () => void): void {
  const e = document.activeElement as HTMLElement | null,
    d = e?.dataset;
  const key =
    !e || e === document.body
      ? null
      : e.id
        ? `#${CSS.escape(e.id)}`
        : d?.act
          ? Object.entries(d)
              .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(v ?? '')}"]`)
              .join('')
          : null;
  draw();
  if (key) root.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
}
let confirmed: (() => Promise<void>) | null = null;
/** Asks before doing something that cannot be taken back. */
export function ask(title: string, text: string, yes: string, act: () => Promise<void>): void {
  confirmed = act;
  openSheet(
    () =>
      `${sheetHead(title)}<p>${esc(text)}</p><div class="row mt"><button type="button" class="btn" data-act="confirm">${esc(yes)}</button><button type="button" class="btn ghost" data-act="close">${esc(tx('common.cancel'))}</button></div>`,
  );
}
acts.confirm = async () => {
  await confirmed?.();
  closeSheet();
};
