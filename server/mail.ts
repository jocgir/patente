// The accounts' settings, and the frame of the emailed codes. Patente emails nothing else: its reminders are notifications.
import { accountsConfig, type AccountsConfig } from 'descaps-common';
import type { Env } from './types.ts';

/** The breached-password check is skipped only on a local run that asks for it (the tests). */
export const config = (env: Env): AccountsConfig =>
  accountsConfig(env.PL, env.ACCOUNTS_SECRET, env.DEV === '1', env.DEV === '1' && env.OFFLINE === '1' ? { breachCheck: false } : {});

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** An email's content (HTML) in Patente's frame: its name, its colours. */
export const framed = (app: string, html: string, host: string): string =>
  `<div style="background:#dcecf5;padding:24px 12px;font-family:'Nunito Sans',system-ui,sans-serif;color:#15293a">` +
  `<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #c9dce7;border-radius:18px;overflow:hidden">` +
  `<div style="background:#92d0f0;color:#122c40;padding:16px 22px;font:700 24px Fredoka,'Nunito Sans',sans-serif">${esc(app)}</div>` +
  `<div style="padding:8px 22px 18px;font-size:16px;line-height:1.5">${html}</div></div>` +
  `<p style="text-align:center;color:#4c6475;font-size:13px;margin:14px 0 0">${esc(host)}</p></div>`;
