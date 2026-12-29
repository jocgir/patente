// Snow and frost. The only module that knows where the weather comes from: Open-Meteo (https://open-meteo.com/en/docs), free
// for an app without subscriptions or ads, 10,000 calls a day, CC BY 4.0 (the page names it, with a link). It is asked for
// the Canadian model (cmc_gem_seamless: Environment Canada's HRDPS, 2.5 km, over the first two days); its default model for
// North America is another one. It only ever receives a position rounded to 0.1 degree (server/houses.ts), of a town that
// someone typed, and that name when they look for it. On a local run and in the tests, a fake answers instead.
import type { Place } from '../shared/api.ts';
import { clockIn } from '../shared/dates.ts';
import { fallenSince, hourOf, outlook, type Hour, type Outlook } from '../shared/outlook.ts';
import { snowed } from './rounds.ts';
import type { Env, HouseRow } from './types.ts';
import { parse } from './util.ts';

export interface Weather {
  /** Hour by hour, from two days ago to two days ahead. */
  hours(lat: number, lon: number, at: Date): Promise<Hour[]>;
  /** The towns of that name. */
  towns(name: string, lang: string): Promise<Place[]>;
}
const ask = async <T>(url: string): Promise<T> => {
  const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  return (await r.json()) as T;
};
/** Open-Meteo's answer in our hours: its `snowfall` at an hour is what fell during the hour before it, in centimetres. */
export function readHours(d: { hourly?: { time?: number[]; snowfall?: (number | null)[]; temperature_2m?: (number | null)[] } }): Hour[] {
  const { time = [], snowfall = [], temperature_2m = [] } = d.hourly ?? {};
  return time.flatMap((s, i) => {
    const t = temperature_2m[i];
    return typeof t === 'number' ? [{ h: Math.round(s / 3600), s: Math.max(0, snowfall[i] ?? 0), t }] : [];
  });
}
export const openMeteo: Weather = {
  async hours(lat, lon) {
    const q = new URLSearchParams({
      latitude: lat.toFixed(1),
      longitude: lon.toFixed(1),
      hourly: 'snowfall,temperature_2m',
      models: 'cmc_gem_seamless',
      past_days: '2',
      forecast_days: '3',
      timeformat: 'unixtime',
      timezone: 'GMT',
    });
    return readHours(await ask(`https://api.open-meteo.com/v1/forecast?${q}`));
  },
  async towns(name, lang) {
    const q = new URLSearchParams({ name, count: '6', language: lang, format: 'json' });
    const d = await ask<{ results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }>(
      `https://geocoding-api.open-meteo.com/v1/search?${q}`,
    );
    return (d.results ?? []).map(p => ({
      name: [p.name, p.admin1, p.country].filter(Boolean).join(', ').slice(0, 80),
      lat: Math.round(p.latitude * 10) / 10,
      lon: Math.round(p.longitude * 10) / 10,
    }));
  },
};
/** An invented winter night: 15 cm in the hours to come, and −6 °C. Nothing has fallen yet. */
export const fakeWeather: Weather = {
  async hours(_lat, _lon, at) {
    const now = hourOf(at);
    return Array.from({ length: 96 }, (_, i) => ({ h: now - 47 + i, s: i > 50 && i <= 60 ? 1.5 : 0, t: i > 50 ? -6 : 1 }));
  },
  async towns(name) {
    return [{ name: `${name}, Québec (fictif)`, lat: 47, lon: -71 }];
  },
};
export const weatherOf = (env: Env): Weather =>
  (env.WEATHER ?? (env.DEV === '1' ? 'fake' : 'open-meteo')) === 'fake' ? fakeWeather : openMeteo;

/** How long a forecast is kept, and how long before trying again after a failure. */
const KEEP = 3 * 36e5,
  RETRY = 30 * 6e4;
interface WeatherRow {
  hours: string;
  tried: string | null;
  fetched: string | null;
  counted: number | null;
}
/** What is known of a house's next 24 hours; null without a town or a recent forecast. Nothing is asked here. */
export async function knownOutlook(env: Env, house: Pick<HouseRow, 'id'>, at: Date): Promise<Outlook | null> {
  const w = await env.DB.prepare('SELECT * FROM chore_weather WHERE house=?').bind(house.id).first<WeatherRow>();
  return w?.fetched && at.getTime() - Date.parse(w.fetched) < 4 * KEEP ? outlook(parse<Hour[]>(w.hours) ?? [], at) : null;
}
/** Asks for a new forecast when the last one is old, and adds the snow fallen since to the event rounds. The page and the
 *  Worker may both run it: each hour of snow is counted once (chore_weather.counted moves in the same transaction). */
export async function refreshWeather(env: Env, h: HouseRow, at: Date, source: Weather = weatherOf(env)): Promise<boolean> {
  if (h.lat === null || h.lon === null) return false;
  await env.DB.prepare('INSERT OR IGNORE INTO chore_weather (house) VALUES (?)').bind(h.id).run();
  const old = (ms: number): string => new Date(at.getTime() - ms).toISOString();
  // Whoever marks the try goes; the others leave it to them.
  const mine = await env.DB.prepare(
    'UPDATE chore_weather SET tried=? WHERE house=? AND (tried IS NULL OR tried<?) AND (fetched IS NULL OR fetched<?)',
  )
    .bind(at.toISOString(), h.id, old(RETRY), old(KEEP))
    .run();
  if (!mine.meta.changes) return false;
  let hours: Hour[];
  try {
    hours = await source.hours(h.lat, h.lon, at);
  } catch (e) {
    console.log('Weather:', (e as Error).message);
    return false;
  }
  if (!hours.length) return false;
  const now = hourOf(at),
    counted = (await env.DB.prepare('SELECT counted FROM chore_weather WHERE house=?').bind(h.id).first<number>('counted')) ?? null,
    fell = counted === null ? 0 : fallenSince(hours, counted, at);
  const still = {
    sql: `EXISTS (SELECT 1 FROM chore_weather WHERE house='${h.id.replaceAll("'", "''")}' AND counted=?)`,
    value: counted ?? 0,
  };
  await env.DB.batch([
    ...(fell > 0 ? await snowed(env, h.id, fell, clockIn(h.tz, at).day, at, still) : []),
    env.DB.prepare('UPDATE chore_weather SET hours=?, fetched=?, counted=MAX(COALESCE(counted, 0), ?) WHERE house=?').bind(
      JSON.stringify(hours),
      at.toISOString(),
      now,
      h.id,
    ),
  ]);
  return true;
}
