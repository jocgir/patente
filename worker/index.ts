// Patente's reminders Worker: Pages Functions cannot run on a schedule, so this small Worker, bound to the same databases,
// runs every quarter hour (its cron trigger): it refreshes the forecasts and sends the reminders due (server/reminders.ts).
// Deploy: npm run deploy:reminders. It needs the secret VAPID_PRIVATE_KEY.
import { runReminders } from '../server/reminders.ts';
import type { Env } from '../server/types.ts';

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runReminders(env, new Date(controller.scheduledTime)).then(r => {
        if (r.sent) console.log('Reminders:', JSON.stringify(r));
      }),
    );
  },
} satisfies ExportedHandler<Env>;
