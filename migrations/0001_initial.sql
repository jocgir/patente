-- Patente's tables. Their names start with « chore_ » (not the app's name, which is provisional), so that the database can
-- be shared with another app; they are tracked apart (migrations_table = patente_migrations).
-- An account and a group are descaps.ca's (the shared database, Potluck's): only their ids are kept. Days are YYYY-MM-DD in
-- the house's timezone, moments are ISO 8601 in UTC, costs are in cents.

-- A household: whoever is an active member of its group; without a group, its owner alone.
-- responder: whom the app asks « when? » (an account). payday: one payday, the others follow every two weeks.
-- place, lat, lon: a town someone typed, its position rounded to 0.1 degree (about 10 km); for snow and frost only.
CREATE TABLE chore_houses (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  owner     TEXT NOT NULL,
  group_id  TEXT,
  tz        TEXT NOT NULL,
  responder TEXT,
  payday    TEXT,
  place     TEXT,
  lat       REAL,
  lon       REAL,
  created   TEXT NOT NULL
);
CREATE INDEX chore_houses_group ON chore_houses(group_id);
CREATE INDEX chore_houses_owner ON chore_houses(owner);

CREATE TABLE chore_gear (
  id      TEXT PRIMARY KEY,
  house   TEXT NOT NULL REFERENCES chore_houses(id) ON DELETE CASCADE,
  kind    TEXT NOT NULL,
  name    TEXT NOT NULL,
  created TEXT NOT NULL
);
CREATE INDEX chore_gear_house ON chore_gear(house);

-- A task, once or again and again. repeat: JSON (shared/task.ts, Repeat), due: its one next day; a missed day never adds
-- another. ans_*: the answer to « when? »; ans_date: the day promised, or the day the app speaks of it again.
-- deadline: a real one. frost: to do before it freezes. photo: its version, 0 without one. done_on: a one-time task, done.
CREATE TABLE chore_tasks (
  id       TEXT PRIMARY KEY,
  house    TEXT NOT NULL REFERENCES chore_houses(id) ON DELETE CASCADE,
  gear     TEXT REFERENCES chore_gear(id) ON DELETE CASCADE,
  title    TEXT NOT NULL,
  why      TEXT,
  note     TEXT,
  size     TEXT CHECK (size IN ('m15', 'h1', 'half', 'day')),
  cost     INTEGER,
  photo    INTEGER NOT NULL DEFAULT 0,
  by       TEXT NOT NULL,
  created  TEXT NOT NULL,
  repeat   TEXT,
  due      TEXT,
  deadline TEXT,
  frost    INTEGER NOT NULL DEFAULT 0,
  ans_kind TEXT CHECK (ans_kind IN ('do', 'notBefore', 'hire', 'never', 'someday')),
  ans_when TEXT,
  ans_date TEXT,
  ans_text TEXT,
  ans_by   TEXT,
  ans_at   TEXT,
  done_on  TEXT
);
CREATE INDEX chore_tasks_house ON chore_tasks(house);

CREATE TABLE chore_steps (
  id      TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES chore_tasks(id) ON DELETE CASCADE,
  pos     INTEGER NOT NULL,
  text    TEXT NOT NULL,
  size    TEXT,
  done    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX chore_steps_task ON chore_steps(task_id);

-- The history. title: kept, as the task may be gone. prev: JSON, the task as it was, to undo.
CREATE TABLE chore_done (
  id      TEXT PRIMARY KEY,
  house   TEXT NOT NULL REFERENCES chore_houses(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES chore_tasks(id) ON DELETE SET NULL,
  title   TEXT NOT NULL,
  who     TEXT NOT NULL,
  day     TEXT NOT NULL,
  at      TEXT NOT NULL,
  cost    INTEGER,
  prev    TEXT NOT NULL
);
CREATE INDEX chore_done_house ON chore_done(house, day);
CREATE INDEX chore_done_task ON chore_done(task_id);

CREATE TABLE chore_photos (
  task_id TEXT PRIMARY KEY REFERENCES chore_tasks(id) ON DELETE CASCADE,
  house   TEXT NOT NULL,
  type    TEXT NOT NULL,
  bytes   INTEGER NOT NULL,
  data    BLOB NOT NULL
);
CREATE INDEX chore_photos_house ON chore_photos(house, bytes);

-- A round: items × steps, one cell each. mode: continuous (each cell has its rhythm), campaign (every cell once, then a new
-- turn), event (snow: a cell is to do past its item's threshold). turn: the campaign or the snowy spell under way.
-- repeat: a campaign's dates, JSON; next_on: when its next turn opens. fallen, falls, last_fall: this turn's snow.
CREATE TABLE chore_rounds (
  id        TEXT PRIMARY KEY,
  house     TEXT NOT NULL REFERENCES chore_houses(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  mode      TEXT NOT NULL CHECK (mode IN ('continuous', 'campaign', 'event')),
  icon      TEXT NOT NULL,
  turn      INTEGER NOT NULL DEFAULT 1,
  opened    TEXT NOT NULL,
  repeat    TEXT,
  next_on   TEXT,
  fallen    REAL NOT NULL DEFAULT 0,
  falls     INTEGER NOT NULL DEFAULT 0,
  last_fall TEXT,
  created   TEXT NOT NULL
);
CREATE INDEX chore_rounds_house ON chore_rounds(house);
CREATE TABLE chore_items (
  id        TEXT PRIMARY KEY,
  round_id  TEXT NOT NULL REFERENCES chore_rounds(id) ON DELETE CASCADE,
  pos       INTEGER NOT NULL,
  name      TEXT NOT NULL,
  place     TEXT,
  threshold INTEGER
);
CREATE INDEX chore_items_round ON chore_items(round_id);
CREATE TABLE chore_round_steps (
  id       TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES chore_rounds(id) ON DELETE CASCADE,
  pos      INTEGER NOT NULL,
  name     TEXT NOT NULL,
  every    INTEGER
);
CREATE INDEX chore_round_steps_round ON chore_round_steps(round_id);
-- every: days, continuous. na: does not apply. missed: left undone in the previous campaign. fresh: cm since last cleared.
CREATE TABLE chore_cells (
  item_id TEXT NOT NULL REFERENCES chore_items(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL REFERENCES chore_round_steps(id) ON DELETE CASCADE,
  every   INTEGER,
  na      INTEGER NOT NULL DEFAULT 0,
  missed  INTEGER NOT NULL DEFAULT 0,
  fresh   REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, step_id)
);
-- cm: what was cleared, given back when the check is undone.
CREATE TABLE chore_checks (
  id      TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  who     TEXT NOT NULL,
  day     TEXT NOT NULL,
  at      TEXT NOT NULL,
  turn    INTEGER NOT NULL,
  cm      REAL NOT NULL DEFAULT 0,
  FOREIGN KEY (item_id, step_id) REFERENCES chore_cells(item_id, step_id) ON DELETE CASCADE
);
CREATE INDEX chore_checks_cell ON chore_checks(item_id, step_id, at);

-- Snow and frost. hours: the last forecast, JSON. counted: up to when (unix hours) fallen snow was added to the rounds.
CREATE TABLE chore_weather (
  house   TEXT PRIMARY KEY REFERENCES chore_houses(id) ON DELETE CASCADE,
  hours   TEXT NOT NULL DEFAULT '[]',
  tried   TEXT,
  fetched TEXT,
  counted INTEGER
);

-- Web Push: the devices of an account, and what it wants to be told. Times are minutes after midnight at the house.
CREATE TABLE chore_devices (
  endpoint TEXT PRIMARY KEY,
  account  TEXT NOT NULL,
  p256dh   TEXT NOT NULL,
  auth     TEXT NOT NULL,
  lang     TEXT NOT NULL,
  created  TEXT NOT NULL
);
CREATE INDEX chore_devices_account ON chore_devices(account);
CREATE TABLE chore_prefs (
  account    TEXT PRIMARY KEY,
  weekly     INTEGER NOT NULL DEFAULT 1,
  week_day   INTEGER NOT NULL DEFAULT 0 CHECK (week_day BETWEEN 0 AND 6),
  week_time  INTEGER NOT NULL DEFAULT 1080,
  alerts     INTEGER NOT NULL DEFAULT 1,
  alert_time INTEGER NOT NULL DEFAULT 1020,
  answers    INTEGER NOT NULL DEFAULT 1,
  snow       INTEGER NOT NULL DEFAULT 0
);
-- What was sent: once, and once more when it was ignored (not opened, nothing changed). Never a third time.
CREATE TABLE chore_sends (
  account TEXT NOT NULL,
  ref     TEXT NOT NULL,
  n       INTEGER NOT NULL DEFAULT 1,
  day     TEXT NOT NULL,
  seen    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account, ref)
);
