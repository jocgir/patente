// What the app reads in a forecast: the snow and the frost of the next 24 hours, nothing else.
/** One hour: `h`, hours since 1970 (UTC), its end; `s`, the centimetres of snow that fell during it; `t`, °C. */
export interface Hour {
  h: number;
  s: number;
  t: number;
}
export interface Outlook {
  /** Centimetres, whole; 0 when it is not worth a word. */
  snow: number;
  /** The lowest temperature when it freezes hard enough to harm a pipe, else null. */
  frost: number | null;
}
export const WORTH_SAYING = 2;
export const FROST_AT = -2;
export const hourOf = (at: Date): number => Math.floor(at.getTime() / 36e5);

export function outlook(hours: readonly Hour[], at: Date): Outlook {
  const now = hourOf(at),
    next = hours.filter(x => x.h > now && x.h <= now + 24),
    snow = Math.round(next.reduce((n, x) => n + x.s, 0)),
    low = Math.min(...next.map(x => x.t));
  return { snow: snow >= WORTH_SAYING ? snow : 0, frost: next.length && low <= FROST_AT ? Math.round(low) : null };
}
/** The snow fallen after hour `from`, up to now. */
export const fallenSince = (hours: readonly Hour[], from: number, at: Date): number => {
  const now = hourOf(at);
  return hours.filter(x => x.h > from && x.h <= now).reduce((n, x) => n + x.s, 0);
};
