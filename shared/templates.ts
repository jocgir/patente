// What Patente suggests for common equipment and rounds. Every date, rhythm and threshold is a suggestion that the page
// lets people change before adding it, and after. The texts are in the UI catalogs: tpl.<kind>, tpl.<kind>.<task>, and with
// `steps` or `why`, tpl.<kind>.<task>.steps (separated by « | ») and .why. A test checks they are all there.
import type { Repeat, Size } from './task.ts';

export interface TaskTemplate {
  key: string;
  repeat: Repeat;
  size: Size;
  steps?: true;
  why?: true;
  frost?: true;
}
const months = (n: number): Repeat => ({ kind: 'interval', n, unit: 'month' });
const each = (...dates: string[]): Repeat => ({ kind: 'season', dates });
export const GEAR = {
  gutters: [{ key: 'clean', repeat: each('04-28', '11-05'), size: 'half', why: true }],
  exchanger: [
    { key: 'filter', repeat: months(3), size: 'm15', why: true },
    { key: 'core', repeat: months(12), size: 'h1' },
  ],
  spa: [
    { key: 'water', repeat: months(4), size: 'half', steps: true },
    { key: 'test', repeat: { kind: 'interval', n: 1, unit: 'week' }, size: 'm15' },
    { key: 'filter', repeat: months(1), size: 'm15' },
    { key: 'winter', repeat: each('10-15'), size: 'h1' },
  ],
  pool: [
    { key: 'open', repeat: each('05-15'), size: 'day', steps: true },
    { key: 'test', repeat: { kind: 'interval', n: 1, unit: 'week', from: '05-20', to: '09-10' }, size: 'm15' },
    { key: 'close', repeat: each('09-15'), size: 'day', steps: true },
  ],
  robots: [
    { key: 'brushes', repeat: months(1), size: 'm15' },
    { key: 'filter', repeat: months(3), size: 'm15' },
  ],
  lawn: [
    { key: 'rake', repeat: each('05-01'), size: 'half' },
    { key: 'mow', repeat: { kind: 'interval', n: 1, unit: 'week', from: '05-15', to: '10-10' }, size: 'h1' },
    { key: 'mower', repeat: each('10-25'), size: 'h1' },
  ],
  taps: [
    { key: 'close', repeat: each('10-20'), size: 'm15', steps: true, why: true, frost: true },
    { key: 'open', repeat: each('05-10'), size: 'm15' },
  ],
} as const satisfies Record<string, readonly TaskTemplate[]>;
export type GearKind = keyof typeof GEAR;
export const GEAR_KINDS = Object.keys(GEAR) as GearKind[];
export const gearTasks = (kind: GearKind): readonly TaskTemplate[] => GEAR[kind];

/** The snow zones, in order, each to do from so many centimetres. */
export const SNOW_ZONES = [
  ['entry', 3],
  ['stairs', 2],
  ['flat', 3],
  ['garage', 5],
  ['parking', 8],
  ['patio', 15],
] as const;
export const FLOORS = ['basement', 'ground', 'upper'] as const;
/** Days between two emptyings of the dust, and two changes of the water. */
export const ROBOT_RHYTHM = { dust: 5, water: 2 };
export const WINDOW_DATES = ['04-25', '10-10'];
export const ROUND_KINDS = ['robots', 'windows', 'snow', 'blank'] as const;
export type RoundKind = (typeof ROUND_KINDS)[number];
