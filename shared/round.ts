// The rules of a round, shared by the server and the page. Every round is items × steps; its mode says when a cell is to do:
// continuous: `every` days after its last check; campaign: once per turn; event: past the item's threshold of new snow.
import { daysBetween } from './dates.ts';

export const MODES = ['continuous', 'campaign', 'event'] as const;
export type Mode = (typeof MODES)[number];
export const isMode = (x: unknown): x is Mode => (MODES as readonly unknown[]).includes(x);
export const ICONS = ['robots', 'windows', 'snow', 'round'] as const;
export type RoundIcon = (typeof ICONS)[number];

/** A cell as everyone sees it: when, never who. */
export interface Cell {
  item: string;
  step: string;
  every: number | null;
  na: boolean;
  missed: boolean;
  /** Centimetres since it was last cleared. */
  fresh: number;
  /** The last check: its day, its moment, its turn. */
  day: string | null;
  at: string | null;
  turn: number | null;
}
export type CellState = 'na' | 'due' | 'done' | 'wait';
export interface RoundLike {
  mode: Mode;
  turn: number;
}
/** What shows and what counts are the same: whole centimetres. */
export const cm = (n: number): number => Math.round(n);
export function cellState(r: RoundLike, c: Cell, threshold: number | null, today: string): CellState {
  if (c.na) return 'na';
  if (r.mode === 'continuous') return c.day && daysBetween(c.day, today) < (c.every ?? 7) ? 'done' : 'due';
  if (r.mode === 'campaign') return c.turn === r.turn ? 'done' : 'due';
  if (cm(c.fresh) >= (threshold ?? 1)) return 'due';
  return c.turn === r.turn ? 'done' : 'wait';
}
/** Whether a tap takes the last check back rather than adding one. */
export function undoes(r: RoundLike, c: Cell, today: string): boolean {
  if (r.mode === 'continuous') return c.day === today;
  if (r.mode === 'campaign') return c.turn === r.turn;
  return c.turn === r.turn && c.fresh === 0;
}

/** « salon 2, cuisine » → one name per item, numbered when there are several alike. `taken`: the names already there. */
export function parseItems(text: string, taken: readonly string[] = []): string[] {
  const names: string[] = [];
  for (const part of text.split(/[,;\n]/)) {
    const [, room = '', n = ''] = part.trim().match(/^(.*?)\s*(\d*)$/) ?? [];
    if (!room) continue;
    const name = (room[0].toUpperCase() + room.slice(1)).slice(0, 70),
      count = Math.min(30, n === '' ? 1 : Number(n));
    const same = (): number => [...taken, ...names].filter(x => x === name || x.replace(/ \d+$/, '') === name).length;
    const numbered = count > 1 || same() > 0;
    for (let i = 0; i < count; i++) names.push(numbered ? `${name} ${same() + 1}` : name);
  }
  return names;
}
