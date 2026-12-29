// The households, and who is in one. A house is shared with a group of descaps.ca: whoever is an active member of it sees
// and does everything there. Who is in the group is read in the shared database at each request, so someone who leaves
// loses access. A house without a group is its owner's alone. Anyone else gets a 404, as for a house that does not exist.
import { accountGroupIds } from 'descaps-common';
import type { House, HouseCard } from '../shared/api.ts';
import { clockIn, isDay, isTimezone } from '../shared/dates.ts';
import { LIMITS } from '../shared/task.ts';
import { needAccount } from './account.ts';
import type { Body, Env, HouseRow } from './types.ts';
import { clip, fail, json, now, rid } from './util.ts';

/** A request about a house, once checked: who asks, and what day it is there. */
export interface Ctx {
  env: Env;
  house: HouseRow;
  me: string;
  today: string;
  at: Date;
}
/** Now; the tests may say when, only on their own local run. */
export function clock(env: Env, req: Request): Date {
  const said = env.DEV === '1' && env.OFFLINE === '1' && req.headers.get('x-now');
  return said ? new Date(said) : new Date();
}
const MINE_OR_GROUPS = `(group_id IS NULL AND owner=?1) OR group_id IN (SELECT value FROM json_each(?2))`;

export async function housesOf(env: Env, account: string, groups: string[]): Promise<HouseCard[]> {
  return (
    await env.DB.prepare(`SELECT id, name FROM chore_houses WHERE ${MINE_OR_GROUPS} ORDER BY created, id`)
      .bind(account, JSON.stringify(groups))
      .all<HouseCard>()
  ).results;
}
export async function needHouse(env: Env, req: Request, id: string): Promise<Ctx> {
  const me = (await needAccount(env, req)).id,
    groups = env.PL ? await accountGroupIds(env.PL, me) : [];
  const house =
    (await env.DB.prepare(`SELECT * FROM chore_houses WHERE id=?3 AND (${MINE_OR_GROUPS})`)
      .bind(me, JSON.stringify(groups), id)
      .first<HouseRow>()) || fail(404, 'house.notFound');
  const at = clock(env, req);
  return { env, house, me, at, today: clockIn(house.tz, at).day };
}

/** The accounts of a household and their names there (descaps-common's rule for which member an account is). */
export async function peopleOf(env: Env, h: Pick<HouseRow, 'group_id' | 'owner'>): Promise<Record<string, string>> {
  if (!env.PL) return {};
  const rows = h.group_id
    ? await env.PL.prepare(`SELECT m.name, COALESCE(e.account_id, CASE WHEN m.email IS NULL
        OR NOT EXISTS (SELECT 1 FROM account_emails x WHERE x.account_id=m.account_id) THEN m.account_id END) account
        FROM members m LEFT JOIN account_emails e ON e.email=m.email WHERE m.group_id=? AND m.active=1 AND m.in_memory=0 ORDER BY m.name`)
        .bind(h.group_id)
        .all<{ name: string; account: string | null }>()
    : await env.PL.prepare(`SELECT a.id account, COALESCE((SELECT m.name FROM members m JOIN account_emails e ON e.email=m.email
        WHERE e.account_id=a.id AND m.active=1 LIMIT 1), a.email, '?') name FROM accounts a WHERE a.id=?`)
        .bind(h.owner)
        .all<{ name: string; account: string | null }>();
  return Object.fromEntries(rows.results.flatMap(r => (r.account ? [[r.account, r.name.split('@')[0]]] : [])));
}
export const houseView = (h: HouseRow): House => ({
  id: h.id,
  name: h.name,
  owner: h.owner,
  group: h.group_id,
  responder: h.responder,
  payday: h.payday,
  place: h.place,
});

/** One of my groups, or null for myself alone. */
async function chosenGroup(env: Env, me: string, raw: unknown): Promise<string | null> {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string' || !env.PL || !(await accountGroupIds(env.PL, me)).includes(raw)) return fail(403, 'house.notMyGroup');
  return raw;
}
/** POST /api/houses { name, group, tz } */
export async function createHouse(env: Env, req: Request, b: Body): Promise<Response> {
  const me = (await needAccount(env, req)).id,
    name = clip(b.name, LIMITS.name) || fail(400, 'house.nameRequired'),
    group = await chosenGroup(env, me, b.group),
    id = rid();
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM chore_houses WHERE owner=?').bind(me).first<number>('n');
  if ((n ?? 0) >= LIMITS.houses) fail(400, 'house.tooMany', { max: LIMITS.houses });
  await env.DB.prepare('INSERT INTO chore_houses (id, name, owner, group_id, tz, responder, created) VALUES (?,?,?,?,?,?,?)')
    .bind(id, name, me, group, isTimezone(b.tz) ? b.tz : 'America/Toronto', me, now())
    .run();
  return json({ id });
}
/** PATCH /api/houses/:h { name?, group?, responder?, payday?, place? }. Only its owner changes whom it is shared with. */
export async function updateHouse(c: Ctx, b: Body): Promise<Response> {
  const h = { ...c.house };
  if (b.name !== undefined) h.name = clip(b.name, LIMITS.name) || fail(400, 'house.nameRequired');
  if (b.group !== undefined) {
    if (h.owner !== c.me) fail(403, 'house.ownerOnly');
    h.group_id = await chosenGroup(c.env, c.me, b.group);
  }
  if (b.responder !== undefined) {
    if (b.responder !== null && !(String(b.responder) in (await peopleOf(c.env, h)))) fail(400, 'request.bad');
    h.responder = b.responder as string | null;
  }
  if (b.payday !== undefined) h.payday = b.payday === null ? null : isDay(b.payday) ? b.payday : fail(400, 'request.bad');
  const moved = b.place !== undefined;
  if (moved) {
    const p = b.place as { name?: unknown; lat?: unknown; lon?: unknown } | null;
    if (p === null) h.place = h.lat = h.lon = null;
    else {
      const { lat, lon } = p;
      if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180))
        return fail(400, 'request.bad');
      h.place = clip(p.name, LIMITS.name) || fail(400, 'request.bad');
      // Never more precise than the town: about 10 km.
      h.lat = Math.round(lat * 10) / 10;
      h.lon = Math.round(lon * 10) / 10;
    }
  }
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE chore_houses SET name=?, group_id=?, responder=?, payday=?, place=?, lat=?, lon=? WHERE id=?').bind(
      h.name, h.group_id, h.responder, h.payday, h.place, h.lat, h.lon, h.id,
    ), // biome-ignore format: one line
    ...(moved ? [c.env.DB.prepare('DELETE FROM chore_weather WHERE house=?').bind(h.id)] : []),
  ]);
  return json({ ok: true });
}
/** DELETE /api/houses/:h: with everything in it. */
export async function deleteHouse(c: Ctx): Promise<Response> {
  if (c.house.owner !== c.me) fail(403, 'house.ownerOnly');
  await c.env.DB.prepare('DELETE FROM chore_houses WHERE id=?').bind(c.house.id).run();
  return json({ ok: true });
}
