// Patente: the API (Cloudflare Pages Functions + D1). The code lives in server/ (one module per area) and shared/
// (rules shared with the page); this file only routes requests.
// Errors are { error, code }: `error` in the request's language (locales/server/, or descaps-common's catalogs for a
// Refusal of the accounts code), `code` the message key.
import { pickLang, Refusal, type Lang } from 'descaps-common';
import type { ErrorResponse } from '../../shared/api.ts';
import { needAccount, saveLang, sessionView } from '../../server/account.ts';
import { accountRoute, authRoute, manageRoute } from '../../server/auth.ts';
import * as houses from '../../server/houses.ts';
import { t } from '../../server/i18n.ts';
import * as photos from '../../server/photos.ts';
import * as reminders from '../../server/reminders.ts';
import * as rounds from '../../server/rounds.ts';
import { stateOf } from '../../server/state.ts';
import * as tasks from '../../server/tasks.ts';
import type { Body, Env } from '../../server/types.ts';
import { clip, fail, HttpError, json } from '../../server/util.ts';
import { knownOutlook, refreshWeather, weatherOf } from '../../server/weather.ts';
import { LIMITS } from '../../shared/task.ts';

/** `later`: finishes a work after the answer is sent. */
type Later = (p: Promise<unknown>) => void;
type Handler = (env: Env, req: Request, body: Body, params: Record<string, string>, lang: Lang, later: Later) => Promise<Response>;
const routes: { method: string; re: RegExp; fn: Handler; raw: boolean }[] = [];
/** A route. `raw`: the handler reads the body itself (a photo's bytes). */
const on = (method: string, pattern: string, fn: Handler, raw = false): void => {
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, raw });
};
/** A route inside a house, for its household only. */
type Inside = (c: houses.Ctx, body: Body, params: Record<string, string>, req: Request, later: Later) => Promise<Response>;
const at = (method: string, pattern: string, fn: Inside, raw = false): void =>
  on(
    method,
    '/houses/:h' + pattern,
    async (env, req, b, p, _lang, later) => fn(await houses.needHouse(env, req, p.h), b, p, req, later),
    raw,
  );
const after = (req: Request, start: RegExp): string => new URL(req.url).pathname.replace(start, '');
const weather = (c: houses.Ctx) => knownOutlook(c.env, c.house, c.at);

on('GET', '/session', (env, req, _b, _p, lang) => sessionView(env, req, lang));
on('PUT', '/lang', (env, req, b) => saveLang(env, req, b));
// descaps-common's handlers answer their own routes (404 otherwise).
on('POST', '/auth(?:/.*)?', (env, req, b, _p, lang) => authRoute(env, req, after(req, /^\/api\/auth/), b, lang));
for (const m of ['GET', 'POST', 'PUT'])
  on(m, '/account(?:/.*)?', (env, req, b, _p, lang) => accountRoute(env, req, after(req, /^\/api\/account/), b, lang));
for (const m of ['GET', 'POST'])
  on(m, '/groups/:gid/manage(?:/.*)?', (env, req, b, { gid }) =>
    manageRoute(env, req, gid, after(req, /^\/api\/groups\/[^/]+\/manage/), b),
  );

on('POST', '/reminders/status', (env, req, b) => reminders.reminderStatus(env, req, b));
on('PUT', '/reminders', (env, req, b) => reminders.savePrefs(env, req, b));
on('PUT', '/reminders/device', (env, req, b) => reminders.deviceOn(env, req, b));
on('POST', '/reminders/off', (env, req, b) => reminders.deviceOff(env, req, b));
on('POST', '/reminders/renew', (env, req, b) => reminders.deviceRenew(env, req, b));
on('POST', '/reminders/seen', (env, req, b) => reminders.reminderSeen(env, req, b));
on('POST', '/reminders/test', (env, req) => reminders.testReminder(env, req));
// A town by its name, for the weather.
on('POST', '/towns', async (env, req, b, _p, lang) => {
  await needAccount(env, req);
  const name = clip(b.name, LIMITS.name) || fail(400, 'house.townRequired');
  return json(
    await weatherOf(env)
      .towns(name, lang)
      .catch(() => fail(502, 'house.townDown')),
  );
});

on('POST', '/houses', (env, req, b) => houses.createHouse(env, req, b));
at('GET', '', async (c, _b, _p, _req, later) => {
  // An old forecast is replaced after the answer: the next look has it.
  later(refreshWeather(c.env, c.house, c.at).catch(e => console.error(e)));
  return json(await stateOf(c));
});
at('PATCH', '', async (c, b, _p, _req, later) => {
  const r = await houses.updateHouse(c, b);
  if (b.place)
    later(
      houses
        .needHouse(c.env, _req, c.house.id)
        .then(n => refreshWeather(n.env, n.house, n.at))
        .catch(e => console.error(e)),
    );
  return r;
});
at('DELETE', '', c => houses.deleteHouse(c));

at('POST', '/tasks', (c, b) => tasks.createTask(c, b));
at('PATCH', '/tasks/:id', (c, b, { id }) => tasks.updateTask(c, id, b));
at('DELETE', '/tasks/:id', (c, _b, { id }) => tasks.deleteTask(c, id));
at('PUT', '/tasks/:id/steps/:step', (c, b, { id, step }) => tasks.checkStep(c, id, step, b));
at('PUT', '/tasks/:id/answer', async (c, b, { id }, _req, later) => {
  const { task, answer } = await tasks.answerTask(c, id, b);
  later(reminders.tellAnswer(c.env, c.house, task, answer).catch(e => console.error(e)));
  return json({ ok: true });
});
at('DELETE', '/tasks/:id/answer', (c, _b, { id }) => tasks.clearAnswer(c, id));
at('POST', '/tasks/:id/done', (c, b, { id }) => tasks.doTask(c, id, b));
at('POST', '/tasks/:id/undo', (c, _b, { id }) => tasks.undoTask(c, id));
at('POST', '/tasks/:id/skip', (c, _b, { id }) => tasks.skipTask(c, id));
at('GET', '/tasks/:id/photo', (c, _b, { id }) => photos.getPhoto(c, id));
at('PUT', '/tasks/:id/photo', async (c, _b, { id }, req) => photos.putPhoto(c, id, new Uint8Array(await req.arrayBuffer())), true);
at('DELETE', '/tasks/:id/photo', (c, _b, { id }) => photos.deletePhoto(c, id));
at('GET', '/history', (c, _b, _p, req) => tasks.history(c, new URL(req.url).searchParams.get('task')));
at('POST', '/gear', (c, b) => tasks.createGear(c, b));
at('DELETE', '/gear/:id', (c, _b, { id }) => tasks.deleteGear(c, id));

at('POST', '/rounds', (c, b) => rounds.createRound(c, b));
at('GET', '/rounds/:id', async (c, _b, { id }) => json(await rounds.roundView(c, id, await weather(c))));
at('PATCH', '/rounds/:id', (c, b, { id }) => rounds.updateRound(c, id, b));
at('DELETE', '/rounds/:id', (c, _b, { id }) => rounds.deleteRound(c, id));
at('POST', '/rounds/:id/check', async (c, b, { id }) => rounds.checkCells(c, id, b, await weather(c)));
at('POST', '/rounds/:id/undo', async (c, b, { id }) => rounds.undoChecks(c, id, b, await weather(c)));
at('POST', '/rounds/:id/snow', async (c, b, { id }) => rounds.saySnow(c, id, b, await weather(c)));
at('GET', '/rounds/:id/items/:item', (c, _b, { id, item }) => rounds.itemLog(c, id, item));
at('PATCH', '/rounds/:id/cells/:item/:step', (c, b, { id, item, step }) => rounds.updateCell(c, id, item, step, b));
for (const what of ['items', 'steps']) {
  at('POST', `/rounds/:id/${what}`, (c, b, { id }) => rounds.addToRound(c, id, what, b));
  at('PATCH', `/rounds/:id/${what}/:part`, (c, b, { id, part }) => rounds.updatePart(c, id, what, part, b));
  at('DELETE', `/rounds/:id/${what}/:part`, (c, _b, { id, part }) => rounds.deletePart(c, id, what, part));
}

const decoded = (v: string): string => {
  try {
    return decodeURIComponent(v);
  } catch {
    return fail(404, 'request.notFound');
  }
};

/** A JSON body: an account image is about 70 KB, a round with all its items far less. */
const MAX_JSON = 200_000;

export async function onRequest(context: EventContext<Env, 'path', unknown>): Promise<Response> {
  const { request, env, params } = context;
  const path = '/' + ([] as string[]).concat(params.path || []).join('/');
  const lang = pickLang(request);
  try {
    for (const r of routes) {
      const m = r.method === request.method && path.match(r.re);
      if (!m) continue;
      // Untrusted JSON: each handler reads the fields it needs and checks them.
      let body: Body = {};
      if (!r.raw && request.method !== 'GET' && request.method !== 'DELETE') {
        const text = await request.text();
        if (text.length > MAX_JSON) fail(413, 'request.tooBig');
        try {
          body = text ? JSON.parse(text) : {};
        } catch {
          fail(400, 'request.badJson');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      }
      const groups = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decoded(v)]));
      return await r.fn(env, request, body, groups, lang, p => context.waitUntil(p));
    }
    fail(404, 'request.notFound');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: t(lang, e.key, e.params), code: e.key } satisfies ErrorResponse, e.status);
    if (e instanceof Refusal) return json({ error: e.text(lang), code: e.key } satisfies ErrorResponse, e.status);
    console.error(e);
    return json({ error: t(lang, 'request.serverError'), code: 'request.serverError' } satisfies ErrorResponse, 500);
  }
}
