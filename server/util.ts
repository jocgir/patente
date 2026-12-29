// Small helpers: responses, errors, ids and validation.
import type { MessageKey, Params } from './i18n.ts';

export const now = (): string => new Date().toISOString();
export const rid = (n = 12): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};
export const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
/** A refusal to show the person: an HTTP status and a message key. The router sends it in the request's language. */
export class HttpError extends Error {
  status: number;
  key: MessageKey;
  params: Params;
  constructor(status: number, key: MessageKey, params: Params = {}) {
    super(key);
    this.status = status;
    this.key = key;
    this.params = params;
  }
}
export function fail(status: number, key: MessageKey, params?: Params): never {
  throw new HttpError(status, key, params);
}
export const clip = (s: unknown, n: number): string | null => (typeof s === 'string' ? s.trim().slice(0, n) : '') || null;
/** `IN (…)` with one bound value, a JSON array: no limit on how many ids, unlike one `?` per id. */
export const inJson = 'IN (SELECT value FROM json_each(?))';
export const parse = <T>(s: string | null): T | null => {
  try {
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
};
/** A whole number between two bounds, or undefined. */
export const int = (x: unknown, min: number, max: number): number | undefined =>
  Number.isInteger(x) && (x as number) >= min && (x as number) <= max ? (x as number) : undefined;
