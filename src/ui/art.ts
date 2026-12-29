// The drawings: the logo, the icons, and the house of the windows round, one pane per face, lit once clean.
import type { Round } from '../../shared/api.ts';
import { h } from './lang.ts';

/** The house and its key, on a 64×64 square (scripts/pwa.mjs draws the icons with the same shapes). */
export const LOGO =
  '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M4 32L25 12l21 20v21H4z" fill="currentColor"/><path d="M46 40h5" stroke="currentColor" stroke-width="4"/><path d="M50 40c2-10 11-11 11-5s-6 5-11 5c5 0 11-1 11 5s-9 5-11-5z" fill="#ffc94d" stroke="currentColor" stroke-width="2"/><path d="M15 38l8 8 12-15" fill="none" stroke="#ffc94d" stroke-width="6"/></svg>';
const CHECK =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4"><path d="M5 13l5 5 9-11"/></svg>';
export const box = `<span class="box">${CHECK}</span>`;
const PATHS = {
  home: '<path d="M4 11l8-7 8 7v9H4zM10 20v-6h4v6"/>',
  note: '<path d="M5 19l1-4L16 5l3 3L9 18zM13 8l3 3"/>',
  rounds: '<path d="M19.500 9A8 8 0 005 7.500M4.500 15A8 8 0 0019 16.500M5 3.500v4h4M19 20.500v-4h-4"/>',
  round: '<path d="M4 6h3M4 12h3M4 18h3M11 6h9M11 12h9M11 18h9"/>',
  robots: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="9" r="2.5"/><path d="M8 16h8"/>',
  windows: '<path d="M5 3.500h14v17H5zM12 3.500v17M5 12h14"/>',
  snow: '<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500"/>',
  photo: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  gear: '<path d="M14.500 6.500a4 4 0 00-5.300 5L3.500 17.200l3.300 3.300 5.700-5.700a4 4 0 005-5.300L15 12l-3-3z"/>',
};
export type IconName = keyof typeof PATHS;
export const icon = (k: IconName): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round">${PATHS[k]}</svg>`;

/** The house, with the windows of a round; without one, its windows are dark. */
export function house(r: Round | null = null): string {
  const places = r ? [...new Set(r.items.map(i => i.place ?? ''))].slice(0, 3) : [];
  const spots = [
    [90, 178, 130, 14],
    [90, 150, 88, 22],
    [90, 178, 49, 22],
  ];
  // Two floors sit above the ground, a third is the basement.
  const rows = places.length < 3 ? spots.slice(1) : spots;
  const pane = (item: string, step: string): string => {
    const c = r!.cells.find(x => x.item === item && x.step === step);
    return !c || c.na ? 'var(--stone)' : c.turn === r!.turn ? '#ffc94d' : 'var(--pane)';
  };
  const floor = (place: string, [x, width, y, tall]: number[]): string => {
    const list = r!.items.filter(i => (i.place ?? '') === place),
      pitch = Math.min(30, width / Math.max(1, list.length)),
      pw = pitch * 0.74,
      start = x + (width - pitch * list.length) / 2,
      n = r!.steps.length;
    return list
      .map((w, i) => {
        const px = start + i * pitch + (pitch - pw) / 2;
        return `${r!.steps.map((s, k) => `<rect x="${px + (k * pw) / n}" y="${y}" width="${pw / n}" height="${tall}" fill="${pane(w.id, s.id)}"/>`).join('')}<path d="M${px} ${y}h${pw}v${tall}h${-pw}z" fill="none" stroke="#fff" stroke-width="1.500"/>`;
      })
      .join('');
  };
  const dark = [
    [104, 50],
    [148, 50],
    [192, 50],
    [104, 88],
    [148, 88],
    [192, 88],
  ]
    .map(([x, y]) => `<path d="M${x} ${y}h22v22h-22zM${x + 11} ${y}v22" fill="var(--pane)" stroke="#fff" stroke-width="1.500"/>`)
    .join('');
  const label = r ? `role="img" aria-label="${h('campaign.art', { done: r.done, total: r.total })}"` : 'aria-hidden="true"';
  return `<div class="art"><svg viewBox="0 0 360 168" ${label}>
<path d="M36 118V84" stroke="#6b4a33" stroke-width="7"/><circle cx="36" cy="66" r="25" fill="var(--soil)"/><circle cx="54" cy="80" r="15" fill="var(--soil)"/>
<rect x="84" y="118" width="190" height="44" fill="var(--stone)"/><rect x="84" y="38" width="190" height="80" fill="var(--wall)"/>
<rect x="222" y="6" width="16" height="30" fill="var(--stone)"/><path d="M70 42L179 2l109 40z" fill="var(--roof)"/><path d="M84 79h190" stroke="var(--stone)" stroke-width="2"/>
<rect x="246" y="86" width="19" height="32" rx="2" fill="var(--roof)"/><circle cx="260" cy="103" r="1.800" fill="#ffc94d"/>
<path d="M274 92h20" stroke="var(--onsky)" stroke-width="6"/><path d="M294 92c5-26 32-28 32-13s-18 13-32 13c14 0 32-2 32 13s-27 13-32-13z" fill="#ffc94d" stroke="var(--onsky)" stroke-width="3.500"/>
${r ? places.map((p, i) => floor(p, rows[i])).join('') : dark}</svg></div>`;
}
