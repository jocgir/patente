// What the API answers, shared by the server and the page.
import type { Answer, Repeat, Size } from './task.ts';
import type { Cell, Mode, RoundIcon } from './round.ts';
import type { Outlook } from './outlook.ts';

export interface ErrorResponse {
  error: string;
  code: string;
}
export interface Ok {
  ok: true;
}
export interface Created {
  id: string;
}
export interface MyGroup {
  id: string;
  name: string;
  admin: boolean;
}
export interface HouseCard {
  id: string;
  name: string;
}
export interface SessionView {
  enabled: boolean;
  site: string | null;
  signedIn: boolean;
  /** The account's id: who « you » are among the household. */
  id: string | null;
  email: string | null;
  name: string | null;
  lang: string | null;
  needsEmail: boolean;
  image: string | null;
  groups: MyGroup[];
  houses: HouseCard[];
}
export interface Step {
  id: string;
  text: string;
  size: Size | null;
  done: boolean;
}
export interface Task {
  id: string;
  gear: string | null;
  title: string;
  why: string | null;
  note: string | null;
  size: Size | null;
  cost: number | null;
  photo: string | null;
  by: string;
  on: string;
  repeat: Repeat | null;
  due: string | null;
  deadline: string | null;
  frost: boolean;
  answer: Answer | null;
  doneOn: string | null;
  last: string | null;
  steps: Step[];
}
export interface RoundCard {
  id: string;
  name: string;
  mode: Mode;
  icon: RoundIcon;
  opened: string;
  due: number;
  done: number;
  total: number;
  nextOn: string | null;
}
export interface House {
  id: string;
  name: string;
  owner: string;
  group: string | null;
  responder: string | null;
  payday: string | null;
  place: string | null;
}
export interface State {
  house: House;
  me: string;
  /** Account ids and names of the household. */
  people: Record<string, string>;
  today: string;
  tasks: Task[];
  gear: { id: string; kind: string; name: string }[];
  rounds: RoundCard[];
  weather: Outlook | null;
}
export interface RoundItem {
  id: string;
  name: string;
  place: string | null;
  threshold: number | null;
}
export interface RoundStep {
  id: string;
  name: string;
  every: number | null;
}
export interface Round extends RoundCard {
  turn: number;
  today: string;
  repeat: Repeat | null;
  fallen: number;
  falls: number;
  items: RoundItem[];
  steps: RoundStep[];
  cells: Cell[];
  weather: Outlook | null;
  /** The town the weather is read for, if any. */
  place: string | null;
}
export interface Checked {
  round: Round;
  /** The checks just made, to take them back. */
  checks: string[];
}
export interface CheckLog {
  step: string;
  who: string;
  at: string;
  day: string;
}
export interface Done {
  id: string;
  task: string | null;
  title: string;
  who: string;
  day: string;
  cost: number | null;
}
export interface Prefs {
  weekly: boolean;
  weekDay: number;
  weekTime: number;
  alerts: boolean;
  alertTime: number;
  answers: boolean;
  snow: boolean;
}
export interface ReminderStatus {
  publicKey: string | null;
  device: boolean;
  prefs: Prefs;
}
export interface Place {
  name: string;
  lat: number;
  lon: number;
}
