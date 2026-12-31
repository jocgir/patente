# Patente

[Français](LISEZMOI.md)

The jobs around the house and yard, noted in one sentence. The app remembers them and brings them up at the right time: **the
app does the nagging, not the other person**. No overdue counter, no points, no ranking. People take a job on; nobody assigns
it. One of the [descaps.ca](https://descaps.ca) apps, with the same account and the same groups. The name is provisional. No
ads, free software (AGPL-3.0).

## What it does

- **Note it**: one sentence, a photo if you like, and that is all. The “when” comes later.
- **Answer “When?”**: “I'll do it”, “Not before”, “We'll have it done”, “We won't do it” or “Someday”. The person who asked
  sees the answer, and knows the app will follow up.
- **Tasks** with steps, notes, a cost, a duration, a deadline if it is a real one, a recurrence and a history. “I have” shows
  what fits in 15 minutes, an hour, half a day or more.
- **Rounds**, which each household creates and edits:
  - *continuous*: each item has its rhythm (robot vacuums, plants);
  - *a campaign*: everything once, on chosen dates (windows, by floor, inside and outside);
  - *an event*: snow clearing, by zones put in order by dragging, each from so much snow.
- **Equipment**: templates suggest the usual upkeep; everything can be changed before and after.
- **Reminders**: one summary a week, and a single alert for a promise, a real deadline or frost. An ignored alert comes back
  once, no more.
- **The weather**, for snow and frost only.
- French and English, light and dark, installable.

## The defaults

None of this is final.

| | Default | Where to change it |
|---|---|---|
| Who the app asks “when?” | the person who created the house | The house |
| Who sees the house | every member of a descaps.ca group, or only yourself | The house |
| Snow zones, in order | entrance 3 cm, stairs 2, path to the apartment 3, garage doors 5, side parking 8, patio 15 | the round |
| Weekly summary | Sunday, 6 p.m. | Reminders |
| Alert for a date | 5 p.m. | Reminders |
| Snow alert | off | Reminders |
| “Not before the material” | the app asks again after 14 days | `shared/task.ts` |
| A new snow round | after 3 days with no snow and no zone to clear | `server/rounds.ts` |
| Snow and frost worth a word | 2 cm, −2 °C, within 24 hours | `shared/outlook.ts` |

## How it is made

Cloudflare Pages and Functions, D1, TypeScript; no framework in the page. Accounts, groups, languages and the installable app
come from [descaps-common](https://github.com/jocgir/descaps-common).

- `DB` holds Patente's tables (`chore_…`), tracked in `patente_migrations`.
- `PL` is the shared descaps.ca database (Potluck's). Patente reads the groups and signs people in there; it never changes its
  schema.
- `shared/` holds the rules, common to the server and the page: when a task comes back, where it shows, when to remind.
- [worker/](worker/index.ts) is a small Worker that runs every quarter hour: it reads the weather and sends the reminders.
  Pages Functions cannot run on a schedule.
- [server/weather.ts](server/weather.ts) is the only file that knows the weather service, [Open-Meteo](https://open-meteo.com)
  (free for non-commercial use, CC BY 4.0). It only gets the town's rounded position, to about ten kilometres. With `DEV=1`,
  the weather is invented and nothing is sent.
- The texts are in `locales/ui` (the page) and `locales/server` (notifications, errors).
- [maquette/](maquette/index.html) is the original mockup, kept as is but for its zones, now put in order by dragging too.

## Run it

```bash
npm install
cp wrangler.example.toml wrangler.toml
cp worker/wrangler.example.toml worker/wrangler.toml
printf 'ACCOUNTS_SECRET=local-secret\nDEV=1\n' > .dev.vars
npm run db:local
npm run dev:seed
npm run dev
```

The app is at http://127.0.0.1:8802 (not `localhost`). `npm run dev:seed` puts an invented household back in the local
databases, with two people: alex@example.test, whom the app asks “when?”, and camille@example.test. The sign-in code shows on
the page.

For reminders, `npm run vapid-keys` makes a pair of keys to put in `.dev.vars`. `npm run dev:dist` serves the built version,
the only one with the service worker, hence notifications and offline use.

`npm run lint`, `npm run typecheck`, `npm test` and `npm run build` are what CI runs.

## Put it online

Nothing is automatic: pushing to `main` only runs the tests. Its address is `patente.descaps.ca`: the Cloudflare Pages
project `patente`, the Worker `patente-reminders` and the D1 database `patente`, its own.

1. `npx descaps-secrets local --force` writes `wrangler.toml` and `.dev.vars` (test values). `worker/wrangler.toml` is copied
   from its example, with the same databases and the same public key.
2. `npm run db:remote` applies Patente's migrations. The shared database is never touched.
3. `npm run deploy:reminders` publishes the Worker. Without its key, it sends nothing.
4. `npx descaps-secrets push` says which secrets are missing, and `--yes` sends them: [secrets.json](secrets.json) holds
   references to 1Password, never a value. **Never change `ACCOUNTS_SECRET`**: it is the same in every app. Changing the
   notification keys means every device must turn its reminders on again.
5. `npm run deploy` builds the app and publishes it, from an up-to-date `main`. A changed secret counts from the next deploy.
6. The first time, in the Cloudflare dashboard, **Workers & Pages → patente → Custom domains**: add `patente.descaps.ca`.
   Sign-in needs that address.

## What is left

- Ten of the family's languages: es, pt, de, it, zh, ja, ru, ko, hi, ht. Until then, they show English.
- Try a real notification on an iPhone and an Apple Watch, and the real weather.
- Later: noting with Siri, links to Panier and Pissenlit.
