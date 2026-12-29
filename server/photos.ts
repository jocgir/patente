// The photos: at most one per task, kept in the database, in a table of their own. Only this module reads or writes them,
// so they could move elsewhere (R2) without touching the rest. The page shrinks a photo before sending it, which also
// drops where it was taken. The type is read from the bytes, never from what the sender says.
import { LIMITS } from '../shared/task.ts';
import type { Ctx } from './houses.ts';
import { fail, json } from './util.ts';

/** The image type of some bytes: JPEG, PNG, WebP or GIF, else null. */
export function imageType(b: Uint8Array): string | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  return null;
}
export const photoAddress = (house: string, task: string, version: number): string | null =>
  version ? `/api/houses/${encodeURIComponent(house)}/tasks/${encodeURIComponent(task)}/photo?v=${version}` : null;

/** PUT …/photo: keeps a photo in place of the one it had. */
export async function putPhoto(c: Ctx, task: string, bytes: Uint8Array): Promise<Response> {
  const { DB } = c.env;
  if (!(await DB.prepare('SELECT 1 FROM chore_tasks WHERE id=? AND house=?').bind(task, c.house.id).first())) fail(404, 'task.notFound');
  if (bytes.length > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const type = imageType(bytes) || fail(415, 'photo.badType');
  const used = await DB.prepare('SELECT COALESCE(SUM(bytes), 0) n FROM chore_photos WHERE house=? AND task_id<>?')
    .bind(c.house.id, task)
    .first<number>('n');
  if ((used ?? 0) + bytes.length > LIMITS.houseBytes) fail(413, 'photo.full');
  await DB.batch([
    DB.prepare(`INSERT INTO chore_photos (task_id, house, type, bytes, data) VALUES (?,?,?,?,?)
      ON CONFLICT (task_id) DO UPDATE SET type=excluded.type, bytes=excluded.bytes, data=excluded.data`).bind(
      task,
      c.house.id,
      type,
      bytes.length,
      bytes,
    ),
    DB.prepare('UPDATE chore_tasks SET photo=MAX(photo+1, ?) WHERE id=?').bind(Date.now(), task),
  ]);
  return json({ ok: true });
}
export async function deletePhoto(c: Ctx, task: string): Promise<Response> {
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM chore_photos WHERE task_id=? AND house=?').bind(task, c.house.id),
    c.env.DB.prepare('UPDATE chore_tasks SET photo=0 WHERE id=? AND house=?').bind(task, c.house.id),
  ]);
  return json({ ok: true });
}
export async function getPhoto(c: Ctx, task: string): Promise<Response> {
  const p =
    (await c.env.DB.prepare('SELECT type, data FROM chore_photos WHERE task_id=? AND house=?')
      .bind(task, c.house.id)
      .first<{ type: string; data: ArrayBuffer | number[] }>()) || fail(404, 'photo.none');
  return new Response(p.data instanceof ArrayBuffer ? p.data : new Uint8Array(p.data), {
    headers: { 'content-type': p.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
  });
}
