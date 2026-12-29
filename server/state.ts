// GET /api/houses/:h: everything the page shows but the inside of a round, in one answer. A household is small.
import type { State } from '../shared/api.ts';
import { houseView, peopleOf, type Ctx } from './houses.ts';
import { roundCards } from './rounds.ts';
import { tasksOf } from './tasks.ts';
import { knownOutlook } from './weather.ts';

export async function stateOf(c: Ctx): Promise<State> {
  const { env, house, today, at, me } = c;
  const [people, tasks, gear, rounds, weather] = await Promise.all([
    peopleOf(env, house),
    tasksOf(env, house, today),
    env.DB.prepare('SELECT id, kind, name FROM chore_gear WHERE house=? ORDER BY name').bind(house.id).all<State['gear'][number]>(),
    roundCards(env, house.id, today),
    knownOutlook(env, house, at),
  ]);
  return { house: houseView(house), me, people, today, tasks, gear: gear.results, rounds, weather };
}
