// The house shown, read whole from the server and again after each change: what someone else just did shows too.
import type { State } from '../../shared/api.ts';
import { api } from './api.ts';
import { closeSheet, redrawSheet, toast } from './dom.ts';
import { tx } from './lang.ts';
import { fatal } from './layout.ts';
import { redraw } from './nav.ts';
import { navLinks, needSession } from './session.ts';

const KEY = 'patente.house';
let state: State | null = null;
let stale = false;
/** The session the state was read under: another sign-in reads it again. */
let under: unknown = null;
/** The state read last. The views call needState() first. */
export const st = (): State => state!;
/** The next needState() reads it again; until then, the page keeps what it shows. */
export const forgetState = (): void => {
  stale = true;
};
const saved = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
export function chooseHouse(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {}
  if (state?.house.id !== id) stale = true;
}
/** The API of the house shown. */
export const inHouse = (path = ''): string => `/houses/${encodeURIComponent(state!.house.id)}${path}`;

/** The state for a view; undefined once the person was sent elsewhere: to sign in, or to make a first house. */
export async function needState(fresh = false): Promise<State | undefined> {
  const s = await needSession();
  if (!s) return;
  if (!s.houses.length) {
    if (location.hash !== '#house') location.replace('#house');
    return;
  }
  if (state && !stale && !fresh && under === s) return state;
  const id = s.houses.find(x => x.id === saved())?.id ?? s.houses[0].id;
  try {
    state = await api<State>('GET', `/houses/${encodeURIComponent(id)}`);
    stale = false;
    under = s;
    return state;
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
  }
}
/** After a change: reads the house again, and draws the page and the sheet. */
export async function reload(): Promise<void> {
  if (!(await needState(true))) return;
  await redraw();
  redrawSheet();
}
/** Changes something in the house, then says so. `undo` takes it back. `close`: the sheet has done its work. */
export async function change(
  fn: () => Promise<unknown>,
  said = '',
  o: { undo?: () => Promise<unknown>; close?: boolean } = {},
): Promise<void> {
  await fn();
  if (o.close) closeSheet();
  await reload();
  const { undo } = o;
  if (said)
    toast(said, 4000, false, undo
        ? async () => {
            await undo();
            await reload();
            toast(tx('common.undone'));
          }
        : null); // biome-ignore format: short enough
}
