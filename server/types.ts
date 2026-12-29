// The environment, the table rows and the request bodies.
export interface Env {
  /** The database with Patente's own tables (chore_…). */
  DB: D1Database;
  /** The shared database of descaps.ca (Potluck's): the accounts, their sessions and addresses, and the groups. */
  PL?: D1Database;
  /** The secret every app of descaps.ca holds: it keys the emailed codes and decrypts the mail key. Never change it. */
  ACCOUNTS_SECRET?: string;
  /** The domain the session cookie is set for (descaps.ca), so that one sign-in is valid in every app. */
  COOKIE_DOMAIN?: string;
  /** '1' on a local run: the codes are shown on the page when there is no mail key, and the weather is invented. */
  DEV?: string;
  /** '1' with DEV=1 (the tests): no check of new passwords against known breaches, and x-now sets the clock. */
  OFFLINE?: string;
  /** Patente's address on the shared domain: elsewhere (pages.dev), people are sent there, to share the session. */
  PATENTE_URL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** 'open-meteo' or 'fake'. Without it: the fake on a local run, Open-Meteo elsewhere. */
  WEATHER?: string;
}
/** An untrusted JSON body: each handler reads the fields it needs and checks them. */
export type Body = Record<string, unknown>;

export interface HouseRow {
  id: string;
  name: string;
  owner: string;
  group_id: string | null;
  tz: string;
  responder: string | null;
  payday: string | null;
  place: string | null;
  lat: number | null;
  lon: number | null;
  created: string;
}
export interface TaskRow {
  id: string;
  house: string;
  gear: string | null;
  title: string;
  why: string | null;
  note: string | null;
  size: string | null;
  cost: number | null;
  photo: number;
  by: string;
  created: string;
  repeat: string | null;
  due: string | null;
  deadline: string | null;
  frost: number;
  ans_kind: string | null;
  ans_when: string | null;
  ans_date: string | null;
  ans_text: string | null;
  ans_by: string | null;
  ans_at: string | null;
  done_on: string | null;
}
export interface RoundRow {
  id: string;
  house: string;
  name: string;
  mode: string;
  icon: string;
  turn: number;
  opened: string;
  repeat: string | null;
  next_on: string | null;
  fallen: number;
  falls: number;
  last_fall: string | null;
  created: string;
}
